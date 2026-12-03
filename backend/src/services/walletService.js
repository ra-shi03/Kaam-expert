import mongoose from 'mongoose'
import { Wallet } from '../models/Wallet.js'
import { WalletTransaction } from '../models/WalletTransaction.js'
import { SystemSetting } from '../models/SystemSetting.js'
import { Booking } from '../models/Booking.js'
import { AdminWallet } from '../models/AdminWallet.js'
import { emitToUser } from '../socket.js'
import { sendNotificationToUser } from '../utils/pushNotificationHelper.js'

/**
 * Labour wallet (Rapido-style). One balance made of three buckets:
 *   selfBalance     — withdrawable earnings (online payouts, refunds, referral, bonus)
 *   rechargeBalance — prepaid top-ups; spent on platform fees for cash jobs, never withdrawn
 *   adminBalance    — dues: platform fees the buckets above could not cover
 * Net balance = earnings + recharge − dues (negative ⇒ labourer owes the platform).
 *
 * Rules: credits clear dues first; cash-job fees drain recharge, then earnings, and only the
 * uncovered rest becomes dues. Every change writes a WalletTransaction in the same DB transaction.
 */

export const DEFAULT_CASH_WALLET_SETTINGS = {
  isEnabled: true,
  minBalance: 0,
  minRecharge: 100,
  maxRecharge: 10000,
}

const round2 = (n) => Math.round((Number(n) || 0) * 100) / 100

export class WalletError extends Error {
  constructor(message, { statusCode = 400, code = 'WALLET_ERROR' } = {}) {
    super(message)
    this.name = 'WalletError'
    this.statusCode = statusCode
    this.code = code
  }
}

/** Display-ready numbers. Safe on legacy wallets whose buckets were never netted against each other. */
export function summarizeWallet(wallet) {
  const earnings = round2(wallet?.selfBalance)
  const recharge = round2(wallet?.rechargeBalance)
  const dues = round2(wallet?.adminBalance)
  const balance = round2(earnings + recharge - dues)
  return {
    balance,
    earningsBalance: earnings,
    rechargeBalance: recharge,
    dues,
    /** Only earnings can be withdrawn, and never more than the net balance (dues are recovered first) */
    withdrawable: Math.max(0, Math.floor(Math.min(earnings, balance))),
    outstandingDues: Math.max(0, round2(-balance)),
  }
}

/** Folds negative buckets into dues, then nets dues against recharge and earnings. Net balance is unchanged. */
function normalize({ self, recharge, dues }) {
  let s = round2(self)
  let r = round2(recharge)
  let d = Math.max(0, round2(dues))
  if (s < 0) { d += -s; s = 0 }
  if (r < 0) { d += -r; r = 0 }
  const fromRecharge = Math.min(r, d)
  r -= fromRecharge
  d -= fromRecharge
  const fromEarnings = Math.min(s, d)
  s -= fromEarnings
  d -= fromEarnings
  return { self: round2(s), recharge: round2(r), dues: round2(d) }
}

function planCredit(buckets, amount, bucket) {
  const n = normalize(buckets)
  const toDues = Math.min(n.dues, amount)
  return { next: { ...n, dues: round2(n.dues - toDues), [bucket]: round2(n[bucket] + amount - toDues) } }
}

function planDebit(buckets, amount, order) {
  const next = normalize(buckets)
  let remaining = round2(amount)
  for (const bucket of order) {
    const take = Math.min(next[bucket], remaining)
    next[bucket] = round2(next[bucket] - take)
    remaining = round2(remaining - take)
  }
  next.dues = round2(next.dues + remaining)
  return { next, uncovered: remaining }
}

/** Runs `fn(session)` in a MongoDB transaction (retried automatically on transient write conflicts). */
export async function runInTransaction(fn) {
  const session = await mongoose.startSession()
  try {
    let result
    await session.withTransaction(async () => {
      result = await fn(session)
    })
    return result
  } finally {
    await session.endSession()
  }
}

const withSession = (session, fn) => (session ? fn(session) : runInTransaction(fn))

async function mutateWallet({ userId, session, plan, ledger }) {
  await Wallet.updateOne({ userId }, { $setOnInsert: { userId } }, { upsert: true, session })
  const wallet = await Wallet.findOne({ userId }).session(session)
  const before = { self: wallet.selfBalance || 0, recharge: wallet.rechargeBalance || 0, dues: wallet.adminBalance || 0 }
  const { next, uncovered = 0 } = plan(before)

  wallet.selfBalance = next.self
  wallet.rechargeBalance = next.recharge
  wallet.adminBalance = next.dues
  await wallet.save({ session })

  const [transaction] = await WalletTransaction.create(
    [{ walletId: wallet._id, balanceAfter: round2(next.self + next.recharge - next.dues), ...ledger }],
    { session },
  )

  // Dues just reached zero → cash bookings that were waiting on this labourer's fee are now settled
  if (before.dues > 0 && next.dues === 0) {
    await Booking.updateMany(
      {
        paymentMethod: 'CASH',
        paymentStatus: 'PAID',
        adminSettlementStatus: 'PENDING',
        $or: [{ laborId: userId }, { 'assignments.labourId': userId }],
      },
      { $set: { adminSettlementStatus: 'SETTLED' } },
      { session },
    )
  }

  return { wallet, transaction, uncovered, summary: summarizeWallet(wallet) }
}

function assertAmount(amount) {
  if (!(Number(amount) > 0)) throw new WalletError('Amount must be greater than zero', { code: 'INVALID_AMOUNT' })
  return round2(amount)
}

/** Withdrawable credit (payout, bonus, referral, refund). Clears dues first. */
export async function creditEarnings({ userId, amount, context, referenceId, description, session }) {
  const value = assertAmount(amount)
  return withSession(session, (s) =>
    mutateWallet({
      userId,
      session: s,
      plan: (b) => planCredit(b, value, 'self'),
      ledger: { amount: value, type: 'CREDIT', targetWallet: 'SELF', context, referenceId, description },
    }),
  )
}

/** Prepaid top-up. Clears dues first; the rest is kept for future cash-job fees. */
export async function rechargeWallet({ userId, amount, referenceId, session }) {
  const value = assertAmount(amount)
  return withSession(session, (s) =>
    mutateWallet({
      userId,
      session: s,
      plan: (b) => planCredit(b, value, 'recharge'),
      ledger: {
        amount: value,
        type: 'CREDIT',
        targetWallet: 'SELF',
        context: 'RECHARGE',
        referenceId,
        description: 'Wallet recharge',
      },
    }),
  )
}

/** Debit that may exceed the balance — whatever the buckets in `order` can't cover becomes dues. */
export async function debitWallet({ userId, amount, context, referenceId, description, order = ['recharge', 'self'], session }) {
  const value = assertAmount(amount)
  return withSession(session, (s) =>
    mutateWallet({
      userId,
      session: s,
      plan: (b) => planDebit(b, value, order),
      ledger: { amount: value, type: 'DEBIT', targetWallet: 'SELF', context, referenceId, description },
    }),
  )
}

export async function getCashWalletSettings() {
  const cfg = await SystemSetting.findOne({ configKey: 'master_config' }).select('cashWallet labourCashLimit').lean()
  return {
    ...DEFAULT_CASH_WALLET_SETTINGS,
    ...(cfg?.cashWallet || {}),
    labourCashLimit: cfg?.labourCashLimit ?? 500,
  }
}

/** Platform's cut of a booking — what the labourer keeps aside from the cash they collect */
export function cashCutForBooking(booking) {
  return round2((booking.platformFee || 0) + (booking.taxes || 0) + (booking.commissionAmount || 0))
}

/** Expected fee for one labourer on a (possibly multi-worker) booking — used before assignments exist */
export function perLabourCashCut(booking) {
  const workers = Math.max(1, booking.quantity || 1)
  return Math.ceil((cashCutForBooking(booking) / workers) * 100) / 100
}

/** Splits the booking's platform cut evenly across the labourers who worked it */
export function splitCashCut(booking) {
  const total = cashCutForBooking(booking)
  const ids = [
    ...new Set((booking.assignments || []).map((a) => String(a.labourId?._id || a.labourId || '')).filter(Boolean)),
  ]
  if (!ids.length && booking.laborId) ids.push(String(booking.laborId))
  if (!ids.length || total <= 0) return []
  const each = Math.floor((total / ids.length) * 100) / 100
  return ids.map((labourId, i) => ({
    labourId,
    amount: i === ids.length - 1 ? round2(total - each * (ids.length - 1)) : each,
  }))
}

/** Can this labourer take a cash job whose fee is `fee`? */
export async function checkCashJobEligibility(userId, fee, settings) {
  const cfg = settings || (await getCashWalletSettings())
  const wallet = await Wallet.findOne({ userId }).lean()
  const { balance } = summarizeWallet(wallet)
  const required = round2(fee + (cfg.minBalance || 0))
  const allowed = balance >= required
  return { allowed, balance, required, fee: round2(fee), shortfall: allowed ? 0 : Math.ceil(required - balance) }
}

/**
 * Customer confirmed they paid cash: mark the booking PAID and deduct the platform fee from the
 * labourer wallet(s) — all in one transaction, so a double tap can never charge twice.
 * @returns null if the booking was already paid (or is not an unpaid completed cash booking)
 */
export async function settleCashBooking(bookingId) {
  return runInTransaction(async (session) => {
    const booking = await Booking.findOneAndUpdate(
      { _id: bookingId, status: 'COMPLETED', paymentMethod: 'CASH', paymentStatus: { $ne: 'PAID' } },
      { $set: { paymentStatus: 'PAID' } },
      { new: true, session },
    )
    if (!booking) return null

    const jobRef = String(booking._id).slice(-6).toUpperCase()
    const totalCut = cashCutForBooking(booking)
    const walletUsed = Math.max(0, round2(booking.walletAmountUsed || 0))
    const netPlatformDue = round2(totalCut - walletUsed)
    const charges = []

    const shares = splitCashCut(booking)
    if (netPlatformDue > 0) {
      const ratio = totalCut > 0 ? netPlatformDue / totalCut : 0
      for (let i = 0; i < shares.length; i++) {
        const share = shares[i]
        const adjusted = i === shares.length - 1
          ? round2(netPlatformDue - shares.slice(0, i).reduce((acc, s) => acc + round2(s.amount * ratio), 0))
          : round2(share.amount * ratio)
        if (adjusted <= 0) continue
        const feeLabel =
          (booking.platformFee || 0) > 0 && (booking.commissionAmount || 0) > 0
            ? 'Commission & platform fee'
            : (booking.commissionAmount || 0) > 0
              ? 'Commission fee'
              : 'Platform fee'
        const { uncovered, summary } = await debitWallet({
          userId: share.labourId,
          amount: adjusted,
          context: 'CASH_COMMISSION',
          referenceId: booking._id,
          description: `${feeLabel} for cash job #${jobRef}`,
          order: ['recharge', 'self'],
          session,
        })
        charges.push({ labourId: share.labourId, amount: adjusted, uncovered, balance: summary.balance })
      }
    } else if (netPlatformDue < 0 && shares.length > 0) {
      // Wallet credit exceeded platform cut: credit the remaining difference to the worker(s)
      const payoutAmount = round2(Math.abs(netPlatformDue))
      const perWorker = Math.floor((payoutAmount / shares.length) * 100) / 100
      for (let i = 0; i < shares.length; i++) {
        const amt = i === shares.length - 1 ? round2(payoutAmount - perWorker * (shares.length - 1)) : perWorker
        if (amt <= 0) continue
        await creditEarnings({
          userId: shares[i].labourId,
          amount: amt,
          context: 'PAYOUT',
          referenceId: booking._id,
          description: `Wallet portion for cash job #${jobRef}`,
          session,
        })
      }
    }

    booking.adminSettlementStatus = charges.every((c) => c.uncovered === 0) ? 'SETTLED' : 'PENDING'
    await booking.save({ session })

    if (booking.platformFee > 0 || booking.commissionAmount > 0 || booking.basePrice > 0 || booking.taxes > 0) {
      await AdminWallet.findOneAndUpdate(
        {},
        {
          $inc: {
            totalPlatformFeesCollected: booking.platformFee || 0,
            totalCommissionsCollected: booking.commissionAmount || 0,
            totalTaxesCollected: booking.taxes || 0,
            totalServiceAmountCollected: booking.basePrice || 0,
          },
        },
        { upsert: true, session },
      )
    }

    return { booking, charges }
  })
}

/** Safely spend from withdrawable balance (`selfBalance`) without creating dues — for booking checkout. */
export async function debitBookingWallet({ userId, amount, referenceId, description, session }) {
  const value = assertAmount(amount)
  return withSession(session, async (s) => {
    await Wallet.updateOne({ userId }, { $setOnInsert: { userId } }, { upsert: true, session: s })
    const wallet = await Wallet.findOne({ userId }).session(s)
    const { withdrawable } = summarizeWallet(wallet)
    if (value > withdrawable) {
      throw new WalletError(`Only ₹${withdrawable} wallet balance is available`, { code: 'INSUFFICIENT_WALLET' })
    }
    return mutateWallet({
      userId,
      session: s,
      plan: (b) => planDebit(b, value, ['self']),
      ledger: { amount: value, type: 'DEBIT', targetWallet: 'SELF', context: 'BOOKING', referenceId, description },
    })
  })
}

/** Refunds `walletAmountUsed` back to the customer/contractor once if a booking fails or is cancelled. */
export async function refundBookingWalletUsage(bookingId) {
  const booking = await Booking.findOneAndUpdate(
    {
      _id: bookingId,
      walletAmountUsed: { $gt: 0 },
      walletRefunded: { $ne: true },
      status: { $in: ['FAILED', 'CANCELLED'] },
    },
    { $set: { walletRefunded: true } },
    { new: true },
  )
  if (!booking) return null
  const jobRef = String(booking._id).slice(-6).toUpperCase()
  const reasonLabel =
    booking.status === 'FAILED'
      ? `Wallet refund — booking #${jobRef} was not accepted`
      : `Wallet refund for cancelled booking #${jobRef}`
  const res = await creditEarnings({
    userId: booking.userId,
    amount: booking.walletAmountUsed,
    context: 'REFUND',
    referenceId: booking._id,
    description: reasonLabel,
  })
  try {
    emitToUser(booking.userId, 'WALLET_UPDATED', {
      bookingId: booking._id,
      amount: booking.walletAmountUsed,
      reason: booking.status === 'FAILED' ? 'booking_failed' : 'booking_cancelled',
    })
  } catch {
    /* socket may not be initialized in standalone scripts */
  }
  sendNotificationToUser(booking.userId, {
    title: 'Wallet balance restored',
    body: `₹${booking.walletAmountUsed} from booking #${jobRef} is back in your wallet and ready for your next booking.`,
    data: { type: 'wallet_refund', bookingId: String(booking._id), url: '/app/wallet' },
  }).catch(() => {})
  return res
}

export async function listWalletTransactions(userId, { page = 1, limit = 20 } = {}) {
  const wallet = await Wallet.findOne({ userId }).select('_id').lean()
  if (!wallet) return { items: [], total: 0, page, pages: 1 }
  const [rawItems, total] = await Promise.all([
    WalletTransaction.find({ walletId: wallet._id })
      .sort({ createdAt: -1, _id: -1 })
      .skip((page - 1) * limit)
      .limit(limit)
      .lean(),
    WalletTransaction.countDocuments({ walletId: wallet._id }),
  ])

  const bookingRefIds = rawItems
    .filter((t) => t.context === 'BOOKING' && t.referenceId)
    .map((t) => t.referenceId)

  let bookingMap = new Map()
  if (bookingRefIds.length > 0) {
    const bookings = await Booking.find({ _id: { $in: bookingRefIds } })
      .select('_id status walletRefunded')
      .lean()
    bookingMap = new Map(bookings.map((b) => [String(b._id), b]))
  }

  const items = rawItems.map((t) => {
    if (t.context !== 'BOOKING' || !t.referenceId) return t
    const b = bookingMap.get(String(t.referenceId))
    if (!b) return t
    let settlementStatus = 'IN_PROGRESS'
    if (b.status === 'COMPLETED') settlementStatus = 'COMPLETED'
    else if (b.status === 'FAILED' || b.status === 'CANCELLED' || b.walletRefunded) {
      settlementStatus = 'REFUNDED'
    }
    return { ...t, bookingStatus: b.status, settlementStatus }
  })

  return { items, total, page, pages: Math.max(1, Math.ceil(total / limit)) }
}
