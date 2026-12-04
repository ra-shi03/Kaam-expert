import { Booking } from '../models/Booking.js'
import { BroadcastLog } from '../models/BroadcastLog.js'
import { asyncHandler } from '../utils/asyncHandler.js'
import { HTTP_STATUS, sendError, sendSuccess } from '../utils/apiResponse.js'
import { KYC_STATUS, USER_ROLES } from '../constants/roles.js'
import { getBroadcastTimeoutMs } from '../services/broadcastService.js'
import { Wallet } from '../models/Wallet.js'
import { notifyBookingAccepted, notifyBookingFailed, notifyBookingAssigned } from '../services/notificationService.js'
import {
  checkCashJobEligibility,
  computeOnlineAssignmentShare,
  getCashWalletSettings,
  perLabourCashCut,
  refundBookingWalletUsage,
  summarizeWallet,
} from '../services/walletService.js'

/**
 * Validate that labour can receive/accept bookings.
 * Chain: KYC approved → trial OR subscription active → within hours → available
 */
async function validateLabourBookingAccess(labour) {
  const { SystemSetting } = await import('../models/SystemSetting.js')
  // [DISABLED-SUBSCRIPTION] — commented out for now; uncomment to re-enable
  // const { UserSubscription } = await import('../models/UserSubscription.js')
  // [/DISABLED-SUBSCRIPTION]

  // 1. KYC check
  const isDev = process.env.NODE_ENV !== 'production'
  const isVerified =
    labour.labourProfile?.kycStatus === KYC_STATUS.VERIFIED ||
    labour.contractorProfile?.kycStatus === KYC_STATUS.VERIFIED ||
    (isDev && (!labour.labourProfile?.kycStatus || labour.labourProfile?.kycStatus === KYC_STATUS.PENDING))

  if (!isVerified) {
    return { allowed: false, code: 'KYC_NOT_APPROVED', message: 'KYC not approved. Cannot receive bookings.' }
  }

  // [DISABLED-SUBSCRIPTION] — commented out for now; uncomment to re-enable
  // const settings = await SystemSetting.findOne({ configKey: 'master_config' })
  // const isSubEnabled = settings?.isUserSubscriptionEnabled ?? false
  // const startHour = settings?.subscriptionStartHour ?? 8
  // const endHour = settings?.subscriptionEndHour ?? 20

  // // 2. Check free trial
  // const trialEndsAt = labour.labourProfile?.trialEndsAt
  // const now = new Date()
  // const inTrial = trialEndsAt && new Date(trialEndsAt) > now

  // // 3. If subscription feature is disabled — skip subscription check
  // if (!isSubEnabled || inTrial) {
  //   return { allowed: true }
  // }

  // // 4. Check today's subscription
  // const todayIST = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' })
  // const subscription = await UserSubscription.findOne({ 
  //   labour: labour._id, 
  //   status: 'active',
  //   date: { $lte: todayIST },
  //   endDate: { $gte: todayIST }
  // })

  // if (!subscription) {
  //   return {
  //     allowed: false,
  //     code: 'SUBSCRIPTION_REQUIRED',
  //     message: 'Daily subscription required to receive bookings.',
  //   }
  // }

  // // 5. Check operating window
  // const currentHour = parseInt(
  //   new Date().toLocaleString('en-US', { timeZone: 'Asia/Kolkata', hour: 'numeric', hour12: false })
  // )
  // if (currentHour < startHour || currentHour >= endHour) {
  //   return {
  //     allowed: false,
  //     code: 'OUTSIDE_OPERATING_HOURS',
  //     message: `Bookings are only available between ${startHour}:00 and ${endHour}:00.`,
  //   }
  // }

  // return { allowed: true, subscription }
  // [/DISABLED-SUBSCRIPTION]
  return { allowed: true } // subscription / trial / operating-hours chain is disabled (see DISABLED-SUBSCRIPTION above)
}

export const acceptBroadcast = asyncHandler(async (req, res) => {
  const { bookingId } = req.params
  const labour = req.user

  // Subscription validation chain
  const accessCheck = await validateLabourBookingAccess(labour)
  if (!accessCheck.allowed) {
    return sendError(res, {
      message: accessCheck.message,
      statusCode: HTTP_STATUS.FORBIDDEN,
      code: accessCheck.code,
    })
  }

  // Dues limit: with too much outstanding debt to the platform, no new jobs at all (cash or online)
  const cashSettings = await getCashWalletSettings()
  const walletState = summarizeWallet(await Wallet.findOne({ userId: labour._id }).lean())
  if (walletState.outstandingDues > 0 && walletState.outstandingDues >= cashSettings.labourCashLimit) {
    return sendError(res, {
      message: `Cannot accept new bookings. You owe the platform ₹${walletState.outstandingDues}. Recharge your wallet to clear your dues.`,
      statusCode: HTTP_STATUS.FORBIDDEN,
      code: 'DUES_LIMIT_REACHED',
      data: { shortfall: Math.ceil(walletState.outstandingDues) },
    })
  }

  // Fetch booking first to check quantity logic
  let booking = await Booking.findOne({ _id: bookingId, status: 'BROADCASTING' })
  
  if (!booking) {
    const currentBooking = await Booking.findById(bookingId)
    if (!currentBooking) {
      return sendError(res, { message: 'Booking not found', statusCode: HTTP_STATUS.NOT_FOUND })
    }
    if (currentBooking.status === 'ACCEPTED') {
      return sendError(res, { message: 'Booking was already fully accepted', statusCode: HTTP_STATUS.CONFLICT })
    }
    if (currentBooking.status === 'CANCELLED') {
      return sendError(res, { message: 'Booking was cancelled by the customer', statusCode: HTTP_STATUS.BAD_REQUEST })
    }
    return sendError(res, {
      message: `Cannot accept booking. Current status is ${currentBooking.status}`,
      statusCode: HTTP_STATUS.BAD_REQUEST,
    })
  }

  // Check if labourer already accepted
  if (booking.acceptedLabourIds && booking.acceptedLabourIds.includes(labour._id)) {
    return sendError(res, { message: 'You have already accepted this booking', statusCode: HTTP_STATUS.CONFLICT })
  }

  // Cash bookings: the labourer keeps the customer's cash, so their wallet must already hold this job's
  // platform fee (deducted when the customer confirms payment). Online bookings are not affected.
  if (booking.paymentMethod === 'CASH' && labour.role === USER_ROLES.LABOUR && cashSettings.isEnabled) {
    const check = await checkCashJobEligibility(labour._id, perLabourCashCut(booking), cashSettings)
    if (!check.allowed) {
      return sendError(res, {
        message: `Recharge your wallet with at least ₹${check.shortfall} to accept this cash booking. The ₹${check.fee} platform fee is deducted from your wallet when the customer pays you in cash.`,
        statusCode: HTTP_STATUS.FORBIDDEN,
        code: 'LOW_WALLET_BALANCE',
        data: check,
      })
    }
  }

  // === Service Assignment Logic ===
  let assignedServiceId = booking.serviceId
  let assignedPricePerHour = 0
  let assignedSlotPrice = 0
  let assignedServiceName = ''
  let assignedLabourShare = 0

  const isContractorBooking = booking.contractorInfo?.services?.length > 0

  if (isContractorBooking) {
    const currentAssignments = booking.assignments || []
    const { LabourService } = await import('../models/LabourService.js')

    // Labour's registered service IDs
    const fullLabour = await (await import('../models/User.js')).User.findById(labour._id).lean()
    const labourServiceIds = (fullLabour?.labourProfile?.serviceIds || []).map(id => String(id))

    // The serviceId explicitly chosen by the labour from the popup (if multi-match)
    const chosenServiceId = req.body?.serviceId ? String(req.body.serviceId) : null

    // Build open slot map for contractor services
    const openServices = booking.contractorInfo.services.filter(s => {
      const filled = currentAssignments.filter(a => String(a.serviceId) === String(s.serviceId)).length
      return filled < (s.quantity || 1)
    })

    if (openServices.length === 0) {
      return sendError(res, { message: 'All service slots are already filled', statusCode: HTTP_STATUS.CONFLICT })
    }

    // Find matching open services for this labourer
    const matchingOpen = openServices.filter(s => labourServiceIds.includes(String(s.serviceId)))

    let chosenService = null
    if (chosenServiceId) {
      // Labourer explicitly chose a service
      chosenService = openServices.find(s => String(s.serviceId) === chosenServiceId)
      if (!chosenService) {
        return sendError(res, { message: 'Chosen service is not available or already full', statusCode: HTTP_STATUS.BAD_REQUEST })
      }
    } else if (matchingOpen.length === 1) {
      // Only one matching service — auto-assign
      chosenService = matchingOpen[0]
    } else if (matchingOpen.length > 1) {
      // Multiple matching services and no explicit choice — require front-end to send serviceId
      return sendError(res, {
        message: 'Multiple matching services. Please choose a service to accept.',
        code: 'SERVICE_SELECTION_REQUIRED',
        data: { services: matchingOpen.map(s => ({ serviceId: s.serviceId, price: s.price })) },
        statusCode: 400
      })
    } else {
      // Labour has no matching service, fall back to first open slot
      chosenService = openServices[0]
    }

    assignedServiceId = chosenService.serviceId
    assignedPricePerHour = chosenService.price || 0
    assignedSlotPrice = chosenService.slotPrice || 0

    // Fetch service name
    const svcDoc = await LabourService.findById(assignedServiceId).lean()
    assignedServiceName = svcDoc?.name || ''

    // Compute net worker share from booking.laborShare proportionally (fallback to 90% if unavailable)
    const bookingHours = booking.duration || booking.hours || 1
    const baseShare = chosenService.slotPrice || Math.round(assignedPricePerHour * bookingHours)
    const computedShare = computeOnlineAssignmentShare(booking, { serviceId: assignedServiceId })
    assignedLabourShare = computedShare > 0 ? computedShare : Math.round(baseShare * 0.90)
  } else {
    // Simple single-service booking
    const bookingHours = booking.duration || booking.hours || 1
    assignedLabourShare = booking.laborShare || 0
    assignedPricePerHour = booking.basePrice ? Math.round(booking.basePrice / bookingHours) : 0
  }

  // Push to accepted lists
  booking.acceptedLabourIds = booking.acceptedLabourIds || []
  booking.acceptedLabourIds.push(labour._id)

  const startOtp = Math.floor(1000 + Math.random() * 9000).toString()
  const completionOtp = Math.floor(1000 + Math.random() * 9000).toString()

  booking.assignments = booking.assignments || []
  booking.assignments.push({
    labourId: labour._id,
    serviceId: assignedServiceId,
    serviceName: assignedServiceName,
    pricePerHour: assignedPricePerHour,
    slotPrice: isContractorBooking ? (assignedSlotPrice || (assignedPricePerHour * (booking.duration || booking.hours || 1))) : undefined,
    labourShare: assignedLabourShare,
    status: 'ACCEPTED',
    startOtp,
    completionOtp
  })

  console.log('[acceptBroadcast] Assigned labour to booking:', {
    bookingId: booking._id,
    isContractor: isContractorBooking,
    labourId: labour._id,
    assignedServiceId,
    assignedServiceName,
    assignedLabourShare,
    totalAssigned: booking.assignments.length,
    status: booking.status,
  })

  // For backward compatibility (quantity=1)
  booking.acceptedLabourId = labour._id
  booking.laborId = labour._id
  
  // Determine total expected assignments to decide if fully ACCEPTED
  const totalRequested = isContractorBooking
    ? booking.contractorInfo.services.reduce((acc, s) => acc + (s.quantity || 1), 0)
    : (booking.quantity || 1)

  if (booking.assignments.length >= totalRequested) {
    booking.status = 'ACCEPTED'
  }

  await booking.save()

  await BroadcastLog.findOneAndUpdate(
    { bookingId: booking._id, laborId: labour._id },
    { $set: { status: 'ACCEPTED', respondedAt: new Date() } }
  )

  // [DISABLED-SUBSCRIPTION] — commented out for now; uncomment to re-enable
  // // Increment subscription bookingsAccepted count
  // if (accessCheck.subscription) {
  //   const { UserSubscription } = await import('../models/UserSubscription.js')
  //   await UserSubscription.findByIdAndUpdate(accessCheck.subscription._id, {
  //     $inc: { bookingsReceived: 1, bookingOpportunitiesAccepted: 1 },
  //   })
  // }
  // [/DISABLED-SUBSCRIPTION]

  // Increment lifetime broadcasts accepted
  const { User } = await import('../models/User.js')
  await User.findByIdAndUpdate(labour._id, {
    $inc: { 'labourProfile.lifetimeBroadcastsAccepted': 1 }
  })

  // Push + inbox: the customer is told even if their app is closed; the labourer gets the job confirmation
  notifyBookingAccepted(booking, { labourName: labour.fullName })
  notifyBookingAssigned(labour._id, booking, assignedServiceName)

  // Notify customer
  import('../socket.js')
    .then(({ emitToAdmins, emitToUser, getIo }) => {
      emitToUser(booking.userId, 'BOOKING_ACCEPTED', { bookingId: booking._id, laborId: labour._id, quantity: booking.quantity, acceptedCount: booking.acceptedLabourIds.length })
      emitToAdmins('ADMIN_BOOKINGS_UPDATED', { bookingId: booking._id, action: 'accepted', status: booking.status, paymentMethod: booking.paymentMethod })
      
      if (booking.status === 'ACCEPTED') {
        const io = getIo()
        if (io) {
          io.emit('BOOKING_EXPIRED', { bookingId: booking._id, winnerId: labour._id })
        }
      }
    })
    .catch((err) => console.error('Failed to notify sockets:', err))

  return sendSuccess(res, { message: 'Booking accepted successfully', data: { booking } })
})

export const rejectBroadcast = asyncHandler(async (req, res) => {
  const { bookingId } = req.params
  const labour = req.user

  const booking = await Booking.findOneAndUpdate(
    { _id: bookingId, status: 'BROADCASTING' },
    { $addToSet: { rejectedBy: labour._id } },
    { new: true }
  )

  if (!booking) {
    return sendSuccess(res, { message: 'Booking already handled or no longer broadcasting' })
  }

  await BroadcastLog.findOneAndUpdate(
    { bookingId: booking._id, laborId: labour._id },
    { $set: { status: 'REJECTED', respondedAt: new Date() } }
  )

  // [DISABLED-SUBSCRIPTION] — commented out for now; uncomment to re-enable
  // // Track booking opportunities offered to this labour (even if rejected)
  // // Per spec: a booking offered but rejected still counts as an opportunity
  // try {
  //   const { SystemSetting } = await import('../models/SystemSetting.js')
  //   const { UserSubscription } = await import('../models/UserSubscription.js')
  //   const settings = await SystemSetting.findOne({ configKey: 'master_config' })
  //   const isSubEnabled = settings?.isUserSubscriptionEnabled ?? true

  //   if (isSubEnabled) {
  //     const trialEndsAt = labour.labourProfile?.trialEndsAt
  //     const inTrial = trialEndsAt && new Date(trialEndsAt) > new Date()
  //     if (!inTrial) {
  //       const todayIST = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' })
  //       await UserSubscription.findOneAndUpdate(
  //         { 
  //           labour: labour._id, 
  //           status: 'active',
  //           date: { $lte: todayIST },
  //           endDate: { $gte: todayIST }
  //         },
  //         { $inc: { bookingOpportunitiesOffered: 1 } }
  //       )
  //     }
  //   }
  // } catch (e) {
  //   console.error('[broadcastController] Failed to track booking opportunity:', e)
  // }
  // [/DISABLED-SUBSCRIPTION]

  // One labourer declining must never end the search while other labourers are still deciding.
  // Resolve the booking only once EVERY labourer who was offered it has answered:
  //  - nobody accepted  -> FAILED  (customer sees "not available")
  //  - some accepted    -> ACCEPTED with the partial crew (multi-labour bookings), never FAILED
  // Applies to instant and scheduled bookings alike (scheduled offers a worker merely lets lapse stay PENDING).
  {
    const [offered, pending] = await Promise.all([
      BroadcastLog.countDocuments({ bookingId: booking._id }),
      BroadcastLog.countDocuments({ bookingId: booking._id, status: { $in: ['PENDING', 'pending'] } }),
    ])
    // BroadcastLog is the source of truth for who was offered the job. Only fall back to the stored
    // eligible count if logs are missing, and never treat an unset (0) count as "everyone declined".
    const eligible = booking.eligibleLabourCount || 0
    const everyoneAnswered = offered > 0
      ? pending === 0
      : eligible > 0 && booking.rejectedBy.length >= eligible

    if (everyoneAnswered) {
      const noAcceptances = [{ acceptedLabourIds: { $exists: false } }, { acceptedLabourIds: { $size: 0 } }]
      // Atomic status flips so a labourer accepting at the same moment can't be overwritten
      const failed = await Booking.findOneAndUpdate(
        { _id: booking._id, status: 'BROADCASTING', $or: noAcceptances },
        { $set: { status: 'FAILED' } },
        { new: true }
      )
      const partial = failed
        ? null
        : await Booking.findOneAndUpdate(
            { _id: booking._id, status: 'BROADCASTING', 'acceptedLabourIds.0': { $exists: true } },
            { $set: { status: 'ACCEPTED' } },
            { new: true }
          )

      if (failed) {
        if (failed.walletAmountUsed > 0) {
          await refundBookingWalletUsage(failed._id).catch((err) =>
            console.error(`[WALLET] Failed to refund booking ${failed._id}:`, err?.message || err),
          )
        }
        notifyBookingFailed(booking, 'All available labourers declined')
      } else if (partial) notifyBookingAccepted(partial, { partial: true, acceptedCount: partial.acceptedLabourIds.length })

      if (failed || partial) {
        import('../socket.js')
          .then(({ emitToAdmins, emitToUser, getIo }) => {
            if (failed) {
              emitToUser(booking.userId, 'BOOKING_FAILED', {
                bookingId: booking._id,
                reason: 'All available labourers declined',
              })
              emitToAdmins('ADMIN_BOOKINGS_UPDATED', { bookingId: booking._id, action: 'failed', status: 'FAILED' })
            } else {
              emitToUser(booking.userId, 'BOOKING_ACCEPTED', {
                bookingId: booking._id,
                partial: true,
                acceptedCount: partial.acceptedLabourIds.length,
              })
              emitToAdmins('ADMIN_BOOKINGS_UPDATED', { bookingId: booking._id, action: 'accepted', status: partial.status })
            }
            const io = getIo()
            if (io) io.emit('BOOKING_EXPIRED', { bookingId: booking._id })
          })
          .catch((err) => console.error('Failed to notify sockets on reject:', err))
      }
    }
  }

  return sendSuccess(res, { message: 'Booking rejected successfully' })
})

export const getPendingBroadcasts = asyncHandler(async (req, res) => {
  const logs = await BroadcastLog.find({
    laborId: req.user._id,
    status: { $in: ['PENDING', 'pending'] },
  }).sort({ createdAt: -1 }).lean()

  if (!logs.length) {
    return sendSuccess(res, { data: { offers: [] } })
  }

  const bookingIds = logs.map((l) => l.bookingId)
  const bookings = await Booking.find({
    _id: { $in: bookingIds },
    status: 'BROADCASTING',
  }).select('_id type scheduledAt createdAt duration hours quantity laborShare basePrice paymentMethod contractorInfo assignments').lean()

  const liveById = {}
  bookings.forEach((b) => {
    liveById[String(b._id)] = b
  })

  // Cleanup stale logs whose bookings are no longer broadcasting
  const staleBookingIds = bookingIds.filter((id) => !liveById[String(id)])
  if (staleBookingIds.length > 0) {
    BroadcastLog.updateMany(
      { laborId: req.user._id, bookingId: { $in: staleBookingIds }, status: { $in: ['PENDING', 'pending'] } },
      { $set: { status: 'TIMEOUT' } }
    ).catch((e) => console.error('Failed to cleanup stale broadcast logs:', e))
  }

  const offers = logs
    .filter((l) => liveById[String(l.bookingId)])
    .map((l) => {
      const booking = liveById[String(l.bookingId)]
      const baseTimeoutMs = getBroadcastTimeoutMs(booking)
      const isInstant = (l.payload?.type || booking.type) !== 'SCHEDULED'
      const elapsedMs = booking.createdAt ? Math.max(0, Date.now() - new Date(booking.createdAt).getTime()) : 0
      const remainingMs = isInstant ? Math.max(5000, baseTimeoutMs - elapsedMs) : baseTimeoutMs
      const storedPayload = l.payload || {}
      let refreshedServices = storedPayload.services
      let refreshedEarnings = storedPayload.estimatedEarnings
      if (booking.contractorInfo?.services?.length > 0 && Array.isArray(storedPayload.services)) {
        refreshedServices = storedPayload.services.map((s) => {
          const share = computeOnlineAssignmentShare(booking, { serviceId: s.serviceId })
          return share > 0 ? { ...s, estimatedEarnings: share } : s
        })
        const best = refreshedServices.reduce((max, s) => Math.max(max, Number(s.estimatedEarnings) || 0), 0)
        if (best > 0) refreshedEarnings = best
      } else if (booking.laborShare > 0) {
        refreshedEarnings = Math.round(booking.laborShare)
      }
      return {
        ...storedPayload,
        ...(refreshedServices ? { services: refreshedServices } : {}),
        estimatedEarnings: refreshedEarnings,
        laborShare: refreshedEarnings,
        paymentMethod: storedPayload.paymentMethod || booking.paymentMethod,
        cashPlatformFee:
          storedPayload.cashPlatformFee ??
          ((storedPayload.paymentMethod || booking.paymentMethod) === 'CASH' ? perLabourCashCut(booking) : 0),
        bookingId: l.bookingId,
        type: storedPayload.type || booking.type,
        scheduledAt: storedPayload.scheduledAt || booking.scheduledAt,
        timeoutMs: remainingMs,
      }
    })

  return sendSuccess(res, { data: { offers } })
})
