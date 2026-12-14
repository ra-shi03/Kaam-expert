import { User } from '../models/User.js'
import { Booking } from '../models/Booking.js'
import { BroadcastLog } from '../models/BroadcastLog.js'
import { SystemSetting } from '../models/SystemSetting.js'
import { getRoadDistances } from '../utils/googleMapsDistance.js'
import { UserSubscription } from '../models/UserSubscription.js'
import { Review } from '../models/Review.js'
import { sendNotificationToUser } from '../utils/pushNotificationHelper.js'
import { notifyBookingAccepted, notifyBookingFailed } from './notificationService.js'
import { emitToAdmins, emitToUser, getIo } from '../socket.js'
import { LabourService } from '../models/LabourService.js'
import { Wallet } from '../models/Wallet.js'
import { computeOnlineAssignmentShare, getCashWalletSettings, perLabourCashCut, refundBookingWalletUsage, summarizeWallet } from './walletService.js'
import { formatTime12, calculateEndTime } from '../utils/dateHelper.js'

// Track active broadcast timeouts (shared with cron for orphan recovery)
const RECHARGE_NOTICE_COOLDOWN_MS = 10 * 60 * 1000
const lastRechargeNotice = new Map()

/** Tells labourers who missed a cash booking because of their wallet how to get cash jobs (throttled per labourer) */
function notifyRechargeRequired(lowBalance, fee, required) {
  const now = Date.now()
  for (const { labor, balance } of lowBalance) {
    const key = String(labor._id)
    if (now - (lastRechargeNotice.get(key) || 0) < RECHARGE_NOTICE_COOLDOWN_MS) continue
    lastRechargeNotice.set(key, now)
    const shortfall = Math.max(1, Math.ceil(required - balance))
    const title = 'Recharge your wallet to receive cash bookings'
    const body = `A cash booking nearby needs a wallet balance of at least ₹${Math.ceil(required)} (platform fee ₹${fee}). Recharge ₹${shortfall} or more to start receiving cash job requests.`
    try {
      emitToUser(labor._id, 'CASH_WALLET_RECHARGE_REQUIRED', { title, body, shortfall, required: Math.ceil(required), balance })
      sendNotificationToUser(labor._id, { title, body, data: { type: 'wallet_recharge_required', url: `/app/wallet?recharge=${shortfall}` } })
    } catch (err) {
      console.warn('[BROADCAST] recharge notice failed:', err.message || err)
    }
  }
}

export const activeBroadcastTimeouts = new Set()


export const BROADCAST_TIMEOUT_MS = 300000 // 5 minutes flash broadcast timeout

export function getBroadcastTimeoutMs(booking) {
  if (booking?.type === 'SCHEDULED' && booking.scheduledAt) {
    const remaining = new Date(booking.scheduledAt).getTime() - Date.now()
    return Math.max(60 * 1000, remaining + 2 * 60 * 1000)
  }
  return BROADCAST_TIMEOUT_MS
}

/**
 * Starts the flash broadcast for a new booking based on a radius zone.
 */
export async function startBroadcastCycle(bookingId) {
  const booking = await Booking.findById(bookingId).populate('userId', 'fullName phone')
  if (!booking || booking.status !== 'CREATED') return

  // 1. Get Radius Setting
  const settings = await SystemSetting.findOne({ configKey: 'master_config' })
  const radiusKm = settings?.globalBroadcastRadius || 10

  // Log snapshot of radius onto booking
  booking.broadcastRadius = radiusKm

  // Validate coordinates
  const bookingLng = booking.address?.coordinates?.coordinates[0]
  const bookingLat = booking.address?.coordinates?.coordinates[1]

  if (!bookingLng || !bookingLat) {
    await markBookingFailed(booking, 'Invalid location')
    return
  }

  booking.status = 'BROADCASTING'
  await booking.save()
  console.log(`[BROADCAST] Booking ${bookingId} status -> BROADCASTING (type=${booking.type}, scheduledAt=${booking.scheduledAt})`)

  // 2. Pre-filter labourers by bounding box (rough estimate to avoid hitting Google Maps for everyone)
  const latDiff = radiusKm / 111
  const lngDiff = radiusKm / (111 * Math.cos(bookingLat * (Math.PI / 180)))

  // Multiply radius slightly to ensure we don't accidentally cut off corners in the rough box
  const bufferLatDiff = latDiff * 1.2
  const bufferLngDiff = lngDiff * 1.2

  // EXCLUDE labourers who are actively on-site / travelling on an ongoing job (do not block workers who only accepted a future scheduled job)
  const busyBookings = await Booking.find({
    $or: [
      { status: { $in: ['EN_ROUTE', 'STARTED'] } },
      { 'assignments.status': { $in: ['EN_ROUTE', 'STARTED'] } },
    ],
  }).select('acceptedLabourId assignments').lean()
  const busyLabourIdSet = new Set()
  for (const b of busyBookings) {
    if (b.acceptedLabourId && (!b.assignments || b.assignments.length === 0)) {
      busyLabourIdSet.add(String(b.acceptedLabourId))
    }
    for (const a of (b.assignments || [])) {
      if ((a.status === 'EN_ROUTE' || a.status === 'STARTED') && a.labourId) {
        busyLabourIdSet.add(String(a.labourId))
      }
    }
  }
  const busyLabourIds = [...busyLabourIdSet]

  const andClauses = [
    // skip labourers busy on another active job, anyone who already rejected, and anyone who already accepted a slot on this booking
    { _id: { $nin: [...busyLabourIds, ...(booking.rejectedBy || []), ...(booking.acceptedLabourIds || [])] } },
    { role: { $in: ['labour', 'contractor'] } },
    { 'labourProfile.availabilityStatus': { $nin: ['busy', 'offline'] } },
  ]

  // Location filter: worker coordinates can be in labourProfile or savedAddress
  andClauses.push({
    $or: [
      {
        'labourProfile.currentLatitude': { $gte: bookingLat - bufferLatDiff, $lte: bookingLat + bufferLatDiff },
        'labourProfile.currentLongitude': { $gte: bookingLng - bufferLngDiff, $lte: bookingLng + bufferLngDiff }
      },
      {
        'savedAddress.lat': { $gte: bookingLat - bufferLatDiff, $lte: bookingLat + bufferLatDiff },
        'savedAddress.lng': { $gte: bookingLng - bufferLngDiff, $lte: bookingLng + bufferLngDiff }
      }
    ]
  })

  // KYC filter
  andClauses.push({
    $or: [
      { role: 'labour', 'labourProfile.kycStatus': 'verified' },
      { role: 'contractor', 'contractorProfile.kycStatus': 'verified' }
    ]
  })

  // Service / Subcategory skill filter:
  if (booking.contractorInfo && booking.contractorInfo.services && booking.contractorInfo.services.length > 0) {
    const requestedServiceIds = booking.contractorInfo.services.map(s => s.serviceId)
    andClauses.push(
      booking.subcategoryId
        ? { $or: [{ 'labourProfile.serviceIds': { $in: requestedServiceIds } }, { 'labourProfile.subcategoryIds': booking.subcategoryId }] }
        : { 'labourProfile.serviceIds': { $in: requestedServiceIds } }
    )
  } else if (booking.serviceId && booking.subcategoryId) {
    andClauses.push({
      $or: [
        { 'labourProfile.serviceIds': booking.serviceId },
        { 'labourProfile.subcategoryIds': booking.subcategoryId }
      ]
    })
  } else if (booking.serviceId) {
    andClauses.push({ 'labourProfile.serviceIds': booking.serviceId })
  } else if (booking.subcategoryId) {
    andClauses.push({ 'labourProfile.subcategoryIds': booking.subcategoryId })
  }

  const query = { $and: andClauses }

  const potentialLaborersRaw = await User.find(query).lean()

  const to24Hour = (timeStr) => {
    if (!timeStr) return ''
    const match = timeStr.match(/(\d+):(\d+)\s?(AM|PM)?/i)
    if (!match) return timeStr
    let [ , h, m, ampm ] = match
    h = parseInt(h, 10)
    if (ampm) {
      if (ampm.toUpperCase() === 'PM' && h < 12) h += 12
      if (ampm.toUpperCase() === 'AM' && h === 12) h = 0
    }
    return `${String(h).padStart(2, '0')}:${m}`
  }

  const getIstDayAndTime = (dateObj) => {
    const options = { timeZone: 'Asia/Kolkata', weekday: 'long', hour: '2-digit', minute: '2-digit', hour12: false }
    const formatter = new Intl.DateTimeFormat('en-US', options)
    const parts = formatter.formatToParts(dateObj)
    let day = '', hour = '', minute = ''
    for (const part of parts) {
      if (part.type === 'weekday') day = part.value
      if (part.type === 'hour') hour = part.value
      if (part.type === 'minute') minute = part.value
    }
    if (hour === '24') hour = '00'
    return { day, timeStr: `${hour}:${minute}` }
  }

  const targetDate = (booking.type === 'SCHEDULED' && booking.scheduledAt) ? new Date(booking.scheduledAt) : new Date()
  const { day: targetDayName, timeStr: currentIstTimeStr } = getIstDayAndTime(targetDate)
  const targetStartTimeStr = currentIstTimeStr
  const targetEndTimeStr = to24Hour(booking.endTime)

  const scheduleFiltered = potentialLaborersRaw.filter(labor => {
    const schedule = labor.labourProfile?.schedule || []
    if (schedule.length === 0) return true // Assume available if no schedule set

    const dayEntry = schedule.find(s => s.day === targetDayName)
    if (!dayEntry || dayEntry.isAvailable === false) return false

    const sTime = to24Hour(dayEntry.startTime || '00:00')
    const eTime = to24Hour(dayEntry.endTime || '23:59')

    if (targetStartTimeStr < sTime || targetStartTimeStr > eTime) return false

    if (targetEndTimeStr) {
      if (targetEndTimeStr > eTime) return false
    }

    return true
  })

  // Prioritize workers whose schedule matches the target shift; fall back to available pool if none customized
  const potentialLaborers = scheduleFiltered.length > 0 ? scheduleFiltered : potentialLaborersRaw

  if (potentialLaborers.length === 0) {
    await markBookingFailed(booking, 'No laborers in area')
    return
  }

  // Cash bookings only reach labourers whose wallet already covers the platform fee.
  // Online bookings are never filtered here. Labourers who are skipped are told to recharge.
  let walletEligible = potentialLaborers
  if (booking.paymentMethod === 'CASH') {
    const cashSettings = await getCashWalletSettings()
    if (cashSettings.isEnabled) {
      const workers = Math.max(1, booking.quantity || 1)
      const fee = Math.max(0, Math.round((perLabourCashCut(booking) - (booking.walletAmountUsed || 0) / workers) * 100) / 100)
      const required = fee + (cashSettings.minBalance || 0)
      const wallets = await Wallet.find({ userId: { $in: potentialLaborers.map((l) => l._id) } }).lean()
      const walletByUser = new Map(wallets.map((w) => [String(w.userId), w]))
      const lowBalance = []
      walletEligible = potentialLaborers.filter((labor) => {
        const { balance } = summarizeWallet(walletByUser.get(String(labor._id)))
        if (balance >= required) return true
        lowBalance.push({ labor, balance })
        return false
      })
      console.log(`[BROADCAST] Cash booking ${booking._id}: ${walletEligible.length} eligible, ${lowBalance.length} skipped for low wallet (needs ₹${required})`)
      notifyRechargeRequired(lowBalance, fee, required)
      if (walletEligible.length === 0) {
        await markBookingFailed(booking, 'No laborers with enough wallet balance')
        return
      }
    }
  }

  // 3b. Subscription Eligibility Filter
  const isSubEnabled = settings?.isUserSubscriptionEnabled ?? false
  let subEligible = []
  const activeSubsMap = {} // Store to increment bookingsReceived later

  if (!isSubEnabled) {
    console.log(`[BROADCAST] Subscription check disabled in master_config. All ${walletEligible.length} labourers eligible.`)
    subEligible = walletEligible
  } else {
    const today = new Date().toISOString().split('T')[0]
    console.log(`[BROADCAST-DEBUG] Wallet eligible labourers count: ${walletEligible.length}`)

    for (const labor of walletEligible) {
      const trialEnds = labor.labourProfile?.trialEndsAt
      const now = new Date()
      
      console.log(`[BROADCAST-DEBUG] Checking labour ${labor._id} | trialEndsAt: ${trialEnds} | now: ${now}`)
      if (trialEnds && now <= new Date(trialEnds)) {
        subEligible.push(labor) // Free trial
        console.log(`[BROADCAST-DEBUG] Labour ${labor._id} eligible via free trial`)
        continue
      }

      const activeSub = await UserSubscription.findOne({
        labour: labor._id,
        date: { $lte: today },
        endDate: { $gte: today },
        status: 'active'
      })
      
      if (activeSub) {
        console.log(`[BROADCAST-DEBUG] Labour ${labor._id} eligible via active subscription ${activeSub._id}`)
        subEligible.push(labor)
        activeSubsMap[labor._id] = activeSub
      } else {
        console.log(`[BROADCAST-DEBUG] Labour ${labor._id} NOT eligible. No active sub for today (${today}).`)
      }
    }
  }

  if (subEligible.length === 0) {
    console.log(`[BROADCAST-DEBUG] Booking ${booking._id} failed: No eligible laborers found (Subscription)`)
    await markBookingFailed(booking, 'No eligible laborers found (Subscription)')
    return
  }

  // 4. Precise Distance Filter (Google Maps)
  const destinations = subEligible.map(l => ({
    id: String(l._id),
    lat: l.labourProfile?.currentLatitude ?? l.savedAddress?.lat ?? bookingLat,
    lng: l.labourProfile?.currentLongitude ?? l.savedAddress?.lng ?? bookingLng
  }))

  const distances = await getRoadDistances(bookingLat, bookingLng, destinations)
  
  const eligibleLaborers = subEligible.filter(labor => {
    const distData = distances.find(d => d.id === String(labor._id))
    // Include them if distance is within radius. 
    // If FALLBACK or error, we still include if Haversine said it's within radius
    return distData && distData.distanceKm <= radiusKm
  })

  if (eligibleLaborers.length === 0) {
    await markBookingFailed(booking, 'No laborers within actual driving radius')
    return
  }

  // --- Calculate Secondary Match Scores ---
  const eligibleIds = eligibleLaborers.map(l => l._id)

  const reviews = await Review.aggregate([
    { $match: { revieweeId: { $in: eligibleIds } } },
    { $group: { _id: '$revieweeId', avgRating: { $avg: '$rating' } } }
  ])
  const ratingMap = {}
  reviews.forEach(r => ratingMap[String(r._id)] = r.avgRating)

  const completedBookings = await Booking.aggregate([
    { $match: { acceptedLabourId: { $in: eligibleIds }, status: 'COMPLETED' } },
    { $group: { _id: '$acceptedLabourId', count: { $sum: 1 } } }
  ])
  const completedMap = {}
  completedBookings.forEach(c => completedMap[String(c._id)] = c.count)

  eligibleLaborers.forEach(labor => {
    const idStr = String(labor._id)
    const distData = distances.find(d => d.id === idStr)
    const dist = distData ? distData.distanceKm : radiusKm
    
    // Distance (closer is better)
    const distScore = Math.max(0, radiusKm - dist) * 2 
    
    // Experience
    const exp = labor.labourProfile?.experienceYears || 0
    const expScore = exp * 1.5 
    
    // Rating
    const rating = ratingMap[idStr] || 0
    const ratingScore = rating * 3
    
    // Completed Bookings
    const completed = completedMap[idStr] || 0
    const completedScore = Math.min(completed, 100) * 0.1
    
    // Response Rate
    const received = labor.labourProfile?.lifetimeBroadcastsReceived || 0
    const accepted = labor.labourProfile?.lifetimeBroadcastsAccepted || 0
    const responseRate = received > 0 ? (accepted / received) : 0
    const responseScore = responseRate * 10
    
    labor.matchScore = distScore + expScore + ratingScore + completedScore + responseScore
    labor.approximateDistance = dist
  })

  // Sort by highest score first
  eligibleLaborers.sort((a, b) => b.matchScore - a.matchScore)

  // 5. Update eligible count
  booking.eligibleLabourCount = eligibleLaborers.length
  await booking.save()

  const timeoutMs = getBroadcastTimeoutMs(booking)
  const bookingType = booking.type || (booking.scheduledAt ? 'SCHEDULED' : 'INSTANT')

  // 6. Flash Broadcast via WebSockets
  console.log(`[BROADCAST] Booking ${booking._id}: broadcasting to ${eligibleLaborers.length} laborers (type=${bookingType}, timeoutMs=${timeoutMs}, ~${Math.round(timeoutMs/60000)} min)`)

  // Notify customer
  emitToUser(booking.userId, 'BOOKING_BROADCAST_STARTED', { 
    bookingId: booking._id,
    radiusKm: radiusKm,
    eligibleCount: eligibleLaborers.length
  })

  // Pre-fetch service names for all contractor services
  let serviceNameMap = {}
  let singleServiceName = 'Requested Service'

  if (booking.contractorInfo?.services?.length > 0) {
    const svcDocs = await LabourService.find({
      _id: { $in: booking.contractorInfo.services.map(s => s.serviceId) }
    }).select('_id name').lean()
    svcDocs.forEach(s => { serviceNameMap[String(s._id)] = s.name })
  } else {
    const service = await LabourService.findById(booking.serviceId).select('name').lean()
    if (service) singleServiceName = service.name
  }

  // Count current open slots per service
  const currentAssignments = booking.assignments || []
  const openSlotsMap = {}
  if (booking.contractorInfo?.services?.length > 0) {
    booking.contractorInfo.services.forEach(s => {
      const filled = currentAssignments.filter(a => String(a.serviceId) === String(s.serviceId)).length
      openSlotsMap[String(s.serviceId)] = Math.max(0, (s.quantity || 1) - filled)
    })
  }

  const totalDurationMins = booking.durationMinutes
    || (booking.hours ? Math.round(booking.hours * 60) : 60)

  let broadcastStartTime = booking.timeSlot
  if (!broadcastStartTime) {
    if (booking.type === 'SCHEDULED' && booking.scheduledAt) {
      broadcastStartTime = new Date(booking.scheduledAt).toLocaleTimeString('en-IN', {
        timeZone: 'Asia/Kolkata',
        hour: '2-digit',
        minute: '2-digit',
        hour12: true,
      })
    } else {
      const createdDate = booking.createdAt ? new Date(booking.createdAt) : new Date()
      const instantStr = createdDate.toLocaleTimeString('en-IN', {
        timeZone: 'Asia/Kolkata',
        hour: '2-digit',
        minute: '2-digit',
        hour12: true,
      })
      broadcastStartTime = `ASAP (${instantStr})`
    }
  }

  let cleanStartTime = booking.timeSlot
  if (!cleanStartTime) {
    const refDate = (booking.type === 'SCHEDULED' && booking.scheduledAt)
      ? new Date(booking.scheduledAt)
      : (booking.createdAt ? new Date(booking.createdAt) : new Date())
    cleanStartTime = refDate.toLocaleTimeString('en-IN', {
      timeZone: 'Asia/Kolkata',
      hour: '2-digit',
      minute: '2-digit',
      hour12: true,
    })
  }

  const broadcastEndTime = booking.endTime || calculateEndTime(cleanStartTime, totalDurationMins)
  const broadcastTimeRange = broadcastStartTime && broadcastEndTime
    ? `${broadcastStartTime} – ${broadcastEndTime}`
    : (broadcastStartTime || 'Earliest available')

  const laborUpdates = []

  for (const labor of eligibleLaborers) {
    const laborServiceIds = labor.labourProfile?.serviceIds?.map(id => String(id)) || []
    const bookingHours = booking.duration || booking.hours || 1
    const hasContractorServices = !!(booking.contractorInfo?.services?.length > 0)
    const displayDuration = booking.selectedSlotLabel
      || (booking.durationMinutes
          ? (booking.durationMinutes < 60
              ? `${booking.durationMinutes} Minutes`
              : `${+(booking.durationMinutes / 60).toFixed(1)} Hours`)
          : (booking.hours
              ? (booking.hours < 1
                  ? `${Math.round(booking.hours * 60)} Minutes`
                  : `${+Number(booking.hours).toFixed(1)} Hours`)
              : '1 Hour'))

    if (hasContractorServices) {
      const toServiceOffer = (s) => {
        const sId = String(s.serviceId)
        const unitSlotPrice = s.slotPrice || Math.round((s.price || 0) * bookingHours)
        const computedShare = computeOnlineAssignmentShare(booking, { serviceId: s.serviceId })
        const labourShare = computedShare > 0 ? computedShare : Math.round(unitSlotPrice * 0.90)
        return {
          serviceId: sId,
          name: serviceNameMap[sId] || 'Service',
          pricePerHour: s.price || 0,
          slotPrice: unitSlotPrice,
          estimatedEarnings: labourShare,
          openSlots: openSlotsMap[sId] || 0,
        }
      }

      // Find open services that match this labourer's skills
      const matchingOpenServices = booking.contractorInfo.services
        .filter(s => openSlotsMap[String(s.serviceId)] > 0 && laborServiceIds.includes(String(s.serviceId)))
        .map(toServiceOffer)

      // Fall back to all open services if no skill match (e.g. matched via subcategoryId)
      const servicesPayload = matchingOpenServices.length > 0
        ? matchingOpenServices
        : booking.contractorInfo.services
            .filter(s => openSlotsMap[String(s.serviceId)] > 0)
            .map(toServiceOffer)

      if (servicesPayload.length === 0) continue

      // Show highest earning as the headline earnings figure
      const bestEarning = servicesPayload.reduce((max, s) => Math.max(max, s.estimatedEarnings), 0)

      const payload = {
        bookingId: booking._id,
        type: bookingType,
        customerName: booking.userId?.fullName || 'Customer',
        serviceName: servicesPayload.length === 1 ? servicesPayload[0].name : 'Multiple Services',
        services: servicesPayload,
        isContractorBooking: true,
        requiresServiceSelection: servicesPayload.length > 1,
        date: booking.scheduledAt || booking.createdAt,
        scheduledAt: booking.scheduledAt,
        time: broadcastTimeRange,
        timeSlot: booking.timeSlot || broadcastStartTime,
        startTime: broadcastStartTime,
        endTime: broadcastEndTime,
        timeRange: broadcastTimeRange,
        duration: displayDuration,
        durationMinutes: booking.durationMinutes,
        selectedSlotLabel: booking.selectedSlotLabel || displayDuration,
        durationKind: booking.durationKind,
        address: booking.address,
        customerLocation: booking.address?.locationText || 'Service Location',
        approximateDistance: labor.approximateDistance,
        estimatedEarnings: bestEarning,
        laborShare: bestEarning,
        paymentMethod: booking.paymentMethod,
        cashPlatformFee: booking.paymentMethod === 'CASH' ? perLabourCashCut(booking) : 0,
        timeoutMs: timeoutMs
      }

      emitToUser(labor._id, 'BOOKING_RECEIVED', payload)

      try {
        await BroadcastLog.findOneAndUpdate(
          { bookingId: booking._id, laborId: labor._id },
          {
            $set: {
              payload,
              status: 'PENDING'
            }
          },
          { upsert: true, new: true }
        )
      } catch (err) {
        console.error(`[BROADCAST] Failed to save BroadcastLog for booking=${booking._id} labor=${labor._id}:`, err.message)
      }

      sendNotificationToUser(labor._id, {
        title: 'New Job Offer!',
        body: `New ${servicesPayload.length === 1 ? servicesPayload[0].name : 'Multiple Services'} job available near you. Estimated earnings: ₹${bestEarning}`,
        data: { type: 'booking_received', bookingId: String(booking._id), url: '/app/jobs' }
      })
    } else {
      // Single-service booking
      const singleShare = booking.laborShare || booking.basePrice || 0
      const payload = {
        bookingId: booking._id,
        type: bookingType,
        customerName: booking.userId?.fullName || 'Customer',
        serviceName: singleServiceName,
        isContractorBooking: false,
        requiresServiceSelection: false,
        date: booking.scheduledAt || booking.createdAt,
        scheduledAt: booking.scheduledAt,
        time: broadcastTimeRange,
        timeSlot: booking.timeSlot || broadcastStartTime,
        startTime: broadcastStartTime,
        endTime: broadcastEndTime,
        timeRange: broadcastTimeRange,
        duration: displayDuration,
        durationMinutes: booking.durationMinutes,
        selectedSlotLabel: booking.selectedSlotLabel || displayDuration,
        durationKind: booking.durationKind,
        address: booking.address,
        customerLocation: booking.address?.locationText || 'Service Location',
        approximateDistance: labor.approximateDistance,
        estimatedEarnings: singleShare,
        laborShare: singleShare,
        paymentMethod: booking.paymentMethod,
        // Cash jobs: the customer pays the worker directly and this fee is deducted from the worker's wallet
        cashPlatformFee: booking.paymentMethod === 'CASH' ? perLabourCashCut(booking) : 0,
        timeoutMs: timeoutMs
      }

      emitToUser(labor._id, 'BOOKING_RECEIVED', payload)

      try {
        await BroadcastLog.findOneAndUpdate(
          { bookingId: booking._id, laborId: labor._id },
          {
            $set: {
              payload,
              status: 'PENDING'
            }
          },
          { upsert: true, new: true }
        )
      } catch (err) {
        console.error(`[BROADCAST] Failed to save BroadcastLog for booking=${booking._id} labor=${labor._id}:`, err.message)
      }


      sendNotificationToUser(labor._id, {
        title: 'New Job Offer!',
        body: `New ${singleServiceName} job available near you. Estimated earnings: ₹${singleShare}`,
        data: { type: 'booking_received', bookingId: String(booking._id), url: '/app/jobs' }
      })
    }

    const sub = activeSubsMap[labor._id]
    if (sub) {
      sub.bookingsReceived += 1
      sub.save().catch(err => console.error('Failed to increment bookingsReceived', err))
    }

    laborUpdates.push(
      User.findByIdAndUpdate(labor._id, {
        $inc: { 'labourProfile.lifetimeBroadcastsReceived': 1 }
      }).exec()
    )
  }

  Promise.all(laborUpdates).catch(err => console.error('Failed to update lifetime received', err))

  // Set timeout to expire broadcast if no one accepts
  const bookingIdStr = String(booking._id)
  activeBroadcastTimeouts.add(bookingIdStr)
  console.log(`[BROADCAST] Setting expiry timeout for booking ${booking._id}: ${Math.round(timeoutMs/60000)} min`)
  
  setTimeout(async () => {
    activeBroadcastTimeouts.delete(bookingIdStr)
    try {
      const currentBooking = await Booking.findById(booking._id)
      if (currentBooking && currentBooking.status === 'BROADCASTING') {
        if (currentBooking.acceptedLabourIds && currentBooking.acceptedLabourIds.length > 0) {
          // Partially accepted, but timeout reached. Finalize the partial match.
          currentBooking.status = 'ACCEPTED'
          await currentBooking.save()
          console.log(`[BROADCAST] Booking ${booking._id} EXPIRED with partial acceptance (${currentBooking.acceptedLabourIds.length}/${currentBooking.quantity || 1}).`)
          
          emitToUser(currentBooking.userId, 'BOOKING_ACCEPTED', { bookingId: currentBooking._id, partial: true, acceptedCount: currentBooking.acceptedLabourIds.length })
          emitToAdmins('ADMIN_BOOKINGS_UPDATED', { bookingId: currentBooking._id, action: 'accepted', status: currentBooking.status })
          notifyBookingAccepted(currentBooking, { partial: true, acceptedCount: currentBooking.acceptedLabourIds.length })
          
          const io = getIo()
          if (io) io.emit('BOOKING_EXPIRED', { bookingId: currentBooking._id })
        } else {
          await markBookingFailed(currentBooking, 'Expired')

          // Notify laborers that it expired
          eligibleLaborers.forEach(labor => {
            emitToUser(labor._id, 'BOOKING_EXPIRED', { bookingId: currentBooking._id })
          })
        }
      } else {
        console.log(`[BROADCAST] Booking ${booking._id} timeout fired but status is ${currentBooking?.status || 'NOT_FOUND'} - no action needed`)
      }
    } catch (err) {
      console.error(`[BROADCAST] Error in expiry timeout for booking ${booking._id}:`, err)
    }
  }, timeoutMs)

}

/** Machine code + plain-language explanation for every way a search can end without a worker. */
export const FAILURE_REASONS = {
  'Invalid location': ['INVALID_LOCATION', "The booking location could not be read, so no workers could be matched"],
  'No laborers in area': ['NO_WORKERS_IN_AREA', 'No workers are available in the customer\'s area for this service'],
  'No eligible laborers found (Subscription)': ['NO_SUBSCRIBED_WORKERS', 'Nearby workers have no active subscription, so they could not receive the job'],
  'No laborers within actual driving radius': ['NO_WORKERS_IN_RADIUS', 'No workers are within driving distance of the location'],
  'No laborers with enough wallet balance': ['LOW_WORKER_WALLET', "Nearby workers' wallet balance is too low to take this cash job"],
  Expired: ['EXPIRED', 'Workers were notified but none accepted within the time limit'],
  'All declined': ['ALL_DECLINED', 'Every notified worker declined the job'],
  'Search timed out': ['TIMEOUT', 'The search timed out — no worker responded'],
}
export function describeFailure(reason) {
  const [code, text] = FAILURE_REASONS[reason] || ['OTHER', String(reason || 'Unknown reason')]
  return { failureCode: code, failureReason: text }
}

export async function markBookingFailed(booking, reason) {
  booking.status = 'FAILED'
  Object.assign(booking, describeFailure(reason))
  await booking.save()
  if (booking.walletAmountUsed > 0) {
    await refundBookingWalletUsage(booking._id).catch((err) =>
      console.error(`[WALLET] Failed to refund booking ${booking._id}:`, err?.message || err),
    )
  }
  const customerId = booking.userId?._id || booking.userId
  console.log(`Booking ${booking._id} FAILED: ${reason}`)
  emitToUser(customerId, 'BOOKING_FAILED', { bookingId: booking._id, reason })
  emitToAdmins('ADMIN_BOOKINGS_UPDATED', { bookingId: booking._id, action: 'failed', status: 'FAILED' })
  notifyBookingFailed({ ...booking.toObject?.() || booking, userId: customerId }, reason)
}
