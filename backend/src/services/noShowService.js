import { Booking } from '../models/Booking.js'
import { BroadcastLog } from '../models/BroadcastLog.js'
import { AdminWallet } from '../models/AdminWallet.js'
import { refundBookingWalletUsage } from './walletService.js'
import { sendNotificationToUser } from '../utils/pushNotificationHelper.js'
import { emitToUser, emitToAdmins } from '../socket.js'

/**
 * Auto-clears accepted jobs that never started ("no-shows").
 *
 *  INSTANT   → the worker has INSTANT_GRACE minutes after accepting to start (OTP + photo).
 *  SCHEDULED → the worker has SCHEDULED_GRACE minutes after the start time the customer/contractor chose.
 *
 * Only the worker's own assignment is cancelled. The booking itself is cancelled (and money refunded) only
 * when no worker is left on it — so a bulk booking keeps running for the workers who did turn up.
 */
const mins = (envName, fallback) => {
  const n = Number(process.env[envName])
  return Number.isFinite(n) && n > 0 ? n : fallback
}
export const INSTANT_GRACE_MIN = () => mins('NOSHOW_INSTANT_MINUTES', 60)
export const SCHEDULED_GRACE_MIN = () => mins('NOSHOW_SCHEDULED_MINUTES', 30)

const NOT_STARTED = ['ACCEPTED', 'EN_ROUTE']
export const NO_SHOW_REASON = 'The worker did not start the job on time'

/** The moment after which a worker who has not started loses the job. */
export function noShowDeadline(booking, acceptedAt) {
  const accepted = acceptedAt ? new Date(acceptedAt) : new Date(booking.updatedAt || booking.createdAt)
  if (booking.type === 'SCHEDULED' && booking.scheduledAt) {
    const start = Math.max(new Date(booking.scheduledAt).getTime(), accepted.getTime())
    return new Date(start + SCHEDULED_GRACE_MIN() * 60000)
  }
  return new Date(accepted.getTime() + INSTANT_GRACE_MIN() * 60000)
}

async function cancelWholeBooking(booking, now) {
  const done = await Booking.findOneAndUpdate(
    { _id: booking._id, status: { $in: ['ACCEPTED', 'ASSIGNED', 'EN_ROUTE'] } },
    {
      $set: {
        status: 'CANCELLED',
        cancellation: {
          cancelledByRole: 'system',
          reasonCode: 'WORKER_NO_SHOW',
          reasonLabel: NO_SHOW_REASON,
          cancelledAt: now,
        },
      },
    },
    { new: true },
  )
  if (!done) return null
  if (done.walletAmountUsed > 0) {
    await refundBookingWalletUsage(done._id).catch((e) => console.error(`[NOSHOW] wallet refund failed ${done._id}:`, e?.message || e))
  }
  const gatewayPaid = done.paymentStatus === 'PAID' && done.paymentMethod === 'ONLINE'
    && Number(done.totalAmount || 0) > Number(done.walletAmountUsed || 0)
  if (gatewayPaid) {
    await Booking.updateOne({ _id: done._id }, { $set: { 'cancellation.refundNote': 'Online payment was already made — refund to customer needed (worker did not turn up)' } })
  }
  sendNotificationToUser(done.userId, {
    title: 'Booking cancelled',
    body: gatewayPaid
      ? 'The assigned worker did not arrive, so your booking was cancelled. Your online payment will be refunded by our team.'
      : 'The assigned worker did not arrive, so your booking was cancelled. Any wallet amount used has been returned. Please book again.',
    data: { type: 'booking_cancelled', bookingId: String(done._id), url: '/app/bookings' },
  })
  emitToUser(done.userId, 'BOOKING_STATUS_UPDATE', { bookingId: done._id, status: 'CANCELLED', bookingStatus: 'CANCELLED' })
  return done
}

/** Settles a partly-cancelled bulk booking: marks it done if only finished workers are left. */
async function settleAfterPartialCancel(bookingId) {
  const b = await Booking.findById(bookingId)
  if (!b || !['ACCEPTED', 'ASSIGNED', 'EN_ROUTE', 'STARTED'].includes(b.status)) return
  const active = (b.assignments || []).filter((a) => !['CANCELLED', 'REJECTED'].includes(a.status))
  if (active.length === 0) {
    await cancelWholeBooking(b, new Date())
    return
  }
  if (active.every((a) => a.status === 'COMPLETED')) {
    b.status = 'COMPLETED'
    await b.save()
    // same admin-wallet split the normal completion path logs once the whole booking is finished
    if (b.paymentMethod === 'ONLINE' && b.paymentStatus === 'PAID' && (b.platformFee > 0 || b.commissionAmount > 0 || b.basePrice > 0 || b.taxes > 0)) {
      let w = await AdminWallet.findOne()
      if (!w) w = new AdminWallet()
      w.totalPlatformFeesCollected += b.platformFee || 0
      w.totalCommissionsCollected += b.commissionAmount || 0
      w.totalTaxesCollected += b.taxes || 0
      w.totalServiceAmountCollected += b.basePrice || 0
      await w.save()
    }
    return
  }
  let next = b.status
  if (active.some((a) => ['STARTED', 'COMPLETED'].includes(a.status))) next = 'STARTED'
  else if (active.some((a) => a.status === 'EN_ROUTE')) next = 'EN_ROUTE'
  if (next !== b.status) await Booking.updateOne({ _id: b._id }, { $set: { status: next } })
}

/**
 * @param {Date} now
 * @param {{dryRun?: boolean, extraMinutes?: number}} [opts] dryRun lists what would be removed without changing
 *   anything; extraMinutes only touches jobs that are at least this long past their deadline.
 */
export async function runNoShowSweep(now = new Date(), { dryRun = false, extraMinutes = 0 } = {}) {
  const found = []
  const instantCutoff = new Date(now.getTime() - 1000)
  const scheduledCutoff = new Date(now.getTime() - SCHEDULED_GRACE_MIN() * 60000)
  const candidates = await Booking.find({
    status: { $in: ['ACCEPTED', 'ASSIGNED', 'EN_ROUTE', 'BROADCASTING'] },
    assignments: { $elemMatch: { status: { $in: NOT_STARTED } } },
    $or: [
      { type: { $ne: 'SCHEDULED' }, createdAt: { $lt: instantCutoff } },
      { type: 'SCHEDULED', scheduledAt: { $lt: scheduledCutoff } },
      // scheduled job accepted after its start time: deadline counts from acceptance
      { type: 'SCHEDULED', scheduledAt: { $gte: scheduledCutoff }, 'assignments.acceptedAt': { $lt: scheduledCutoff } },
    ],
  }).limit(200)

  let cancelled = 0
  for (const booking of candidates) {
    for (const a of booking.assignments || []) {
      if (!NOT_STARTED.includes(a.status) || !a.labourId) continue
      let acceptedAt = a.acceptedAt
      if (!acceptedAt) {
        const log = await BroadcastLog.findOne({ bookingId: booking._id, laborId: a.labourId, status: 'ACCEPTED' }).select('respondedAt').lean()
        acceptedAt = log?.respondedAt
      }
      const deadline = noShowDeadline(booking, acceptedAt)
      if (now.getTime() < deadline.getTime() + extraMinutes * 60000) continue
      if (dryRun) {
        found.push({ bookingId: String(booking._id), type: booking.type, status: booking.status, assignment: a.status, labourId: String(a.labourId), deadline })
        continue
      }

      // Atomic on the assignment's own status: if the worker starts at this very moment, nothing matches
      const res = await Booking.updateOne(
        { _id: booking._id, assignments: { $elemMatch: { labourId: a.labourId, status: { $in: NOT_STARTED } } } },
        {
          $set: {
            'assignments.$[a].status': 'CANCELLED',
            'assignments.$[a].cancelledAt': now,
            'assignments.$[a].cancelReason': 'NO_SHOW',
          },
          $pull: { acceptedLabourIds: a.labourId },
          $addToSet: { rejectedBy: a.labourId },
        },
        { arrayFilters: [{ 'a.labourId': a.labourId, 'a.status': { $in: NOT_STARTED } }] },
      )
      if (!res.modifiedCount) continue
      cancelled += 1
      const ref = String(booking._id).slice(-6).toUpperCase()
      console.log(`[NOSHOW] Booking ${booking._id} (${booking.type}) — worker ${a.labourId} removed (did not start by deadline)`)

      // Free the legacy single-worker pointers if they pointed at this worker
      await Booking.updateOne(
        { _id: booking._id, acceptedLabourId: a.labourId },
        { $unset: { acceptedLabourId: '' } },
      )
      await Booking.updateOne({ _id: booking._id, laborId: a.labourId }, { $unset: { laborId: '' } })

      sendNotificationToUser(a.labourId, {
        title: 'Job removed',
        body: `Job #${ref} was removed because you did not start it on time.`,
        data: { type: 'booking_update', bookingId: String(booking._id), url: '/app/jobs' },
      })
      emitToUser(a.labourId, 'BOOKING_STATUS_UPDATE', { bookingId: booking._id, status: 'CANCELLED', bookingStatus: booking.status })
      if ((booking.quantity || 1) > 1 || booking.contractorInfo?.services?.length) {
        sendNotificationToUser(booking.userId, {
          title: 'A worker did not arrive',
          body: `One worker on booking #${ref} did not start on time and was removed. The rest of your crew is unaffected.`,
          data: { type: 'booking_update', bookingId: String(booking._id), url: '/app/bookings' },
        })
      }
      await settleAfterPartialCancel(booking._id)
      emitToUser(booking.userId, 'BOOKING_STATUS_UPDATE', { bookingId: booking._id, status: booking.status })
      emitToAdmins('ADMIN_BOOKINGS_UPDATED', { bookingId: booking._id, action: 'no_show', status: booking.status })
    }
  }
  if (cancelled) console.log(`[NOSHOW] Removed ${cancelled} no-show assignment(s)`)
  return dryRun ? found : cancelled
}
