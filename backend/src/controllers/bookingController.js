import { Booking } from '../models/Booking.js'
import { LabourSubcategory } from '../models/LabourSubcategory.js'
import { LabourService } from '../models/LabourService.js'
import { SystemSetting } from '../models/SystemSetting.js'
import { Zone } from '../models/Zone.js'
import { AdminWallet } from '../models/AdminWallet.js'
import { Invoice } from '../models/Invoice.js'
import { INVOICE_STATUS } from '../constants/workforceConstants.js'
import { asyncHandler } from '../utils/asyncHandler.js'
import { HTTP_STATUS, sendError, sendSuccess } from '../utils/apiResponse.js'
import { parseISTDateTime, calculateEndTime } from '../utils/dateHelper.js'
import { qualifyReferralsInBackground } from '../services/referralService.js'
import { computeOnlineAssignmentShare, creditEarnings, debitBookingWallet, refundBookingWalletUsage, runInTransaction, settleCashBooking, summarizeWallet } from '../services/walletService.js'
import { Wallet } from '../models/Wallet.js'
import { sendNotificationToUser } from '../utils/pushNotificationHelper.js'
import { notifyAdmins } from '../services/notificationService.js'
import { emitToAdmins, emitToUser, getIo } from '../socket.js'
import { findActiveReason, getReasonsForRole } from '../services/cancellationReasonService.js'

/**
 * Resolve price for a specific slot duration.
 * Priority: matchedZone.durationPricing[exact minutes] → service.durationPricing[exact minutes] → zone hourly × fraction → basePrice × fraction
 */
function resolveSlotPrice(service, durationMinutes, matchedZone) {
  // 1. Zone-specific duration slot price
  if (matchedZone && Array.isArray(service.zones) && service.zones.length > 0) {
    const zonePricing = service.zones.find((z) => String(z.zone) === String(matchedZone._id))
    if (zonePricing && Array.isArray(zonePricing.durationPricing) && zonePricing.durationPricing.length > 0) {
      const zoneSlot = zonePricing.durationPricing.find(
        (d) => d.minutes === durationMinutes && d.isActive && d.price > 0
      )
      if (zoneSlot) return zoneSlot.price
    }
  }
  // 2. Service duration pricing (exact minutes match)
  if (Array.isArray(service.durationPricing) && service.durationPricing.length > 0) {
    const slotEntry = service.durationPricing.find(
      (d) => d.minutes === durationMinutes && d.isActive && d.price > 0
    )
    if (slotEntry) return slotEntry.price
  }
  // 3. Zone hourly rate fallback
  if (matchedZone && Array.isArray(service.zones) && service.zones.length > 0) {
    const zonePricing = service.zones.find((z) => String(z.zone) === String(matchedZone._id))
    if (zonePricing && typeof zonePricing.price === 'number' && zonePricing.price > 0) {
      return zonePricing.price * (durationMinutes / 60)
    }
  }
  // 4. Fallback: base hourly rate × fraction
  return (service.basePrice || 0) * (durationMinutes / 60)
}

export const calculateBill = asyncHandler(async (req, res) => {
  const {
    serviceId,
    durationMinutes: rawMins,
    hours: rawHours,
    quantity = 1,
    address,
    contractorServices,
    timeSlot,
  } = req.body

  console.log('[calculateBill] Request received:', {
    serviceId,
    durationMinutes: rawMins,
    hours: rawHours,
    quantity,
    address,
    timeSlot,
    contractorServicesCount: contractorServices?.length,
  })

  // Accept durationMinutes (new) OR hours (legacy) — always work in minutes internally
  const durationMinutes = rawMins
    ? Math.max(1, parseInt(rawMins))
    : Math.round((parseFloat(rawHours) || 1) * 60)
  const hours = durationMinutes / 60 // keep for discount threshold comparison

  let matchedZone = null
  if (address) {
    const activeZones = await Zone.find({ isActive: true }).lean()
    matchedZone = activeZones.find((z) =>
      address.toLowerCase().includes(z.city.toLowerCase())
    )
  }

  const resolveItemPrice = async (sId) => {
    const service = await LabourService.findById(sId)
    let slotPrice = 0
    let name = ''
    let categoryId = null

    if (service) {
      slotPrice = resolveSlotPrice(service, durationMinutes, matchedZone)
      name = service.name
      const sub = await LabourSubcategory.findById(service.subcategoryId)
      if (sub) categoryId = sub.categoryId
    } else {
      const subcategory = await LabourSubcategory.findById(sId)
      if (subcategory) {
        slotPrice = (subcategory.basePrice || 800) * (durationMinutes / 60)
        name = subcategory.name
        categoryId = subcategory.categoryId
      } else {
        const { LabourCategory } = await import('../models/LabourCategory.js')
        const category = await LabourCategory.findById(sId)
        if (category) {
          slotPrice = 800 * (durationMinutes / 60)
          name = category.name
          categoryId = category._id
        } else {
          return { error: 'Service or Category not found' }
        }
      }
    }
    return { slotPrice, name, categoryId }
  }

  let subTotal = 0
  let breakdown = []

  const servicesToCalculate =
    contractorServices && contractorServices.length > 0
      ? contractorServices
      : [{ serviceId, quantity }]

  let primaryCategoryId = null
  for (const item of servicesToCalculate) {
    if (!item.serviceId) continue
    const { slotPrice, name, categoryId, error } = await resolveItemPrice(item.serviceId)
    if (error) return sendError(res, { message: error, statusCode: HTTP_STATUS.NOT_FOUND })
    if (!primaryCategoryId && categoryId) primaryCategoryId = categoryId

    const itemTotal = slotPrice * item.quantity
    subTotal += itemTotal
    breakdown.push({
      serviceId: item.serviceId,
      name,
      slotPrice,
      hourlyRate: Math.round(slotPrice / (durationMinutes / 60)),
      hours: +(durationMinutes / 60).toFixed(2),
      durationMinutes,
      quantity: item.quantity,
      subTotal: itemTotal,
    })
  }

  let settings = await SystemSetting.findOne({ configKey: 'master_config' })
  if (!settings) {
    settings = await SystemSetting.create({ configKey: 'master_config' })
  }

  // Get slot label from systemSettings durationOptions
  const slotDef = (settings.durationOptions || []).find((d) => d.minutes === durationMinutes)
  const selectedSlotLabel = slotDef?.label || `${hours.toFixed(1)} hr(s)`

  // Zone-specific & Time-specific discount
  let zoneDiscount = 0
  let zoneDiscountLabel = ''
  let zoneDiscountDetails = null

  let slotDisc = null
  const primaryServiceId = serviceId || (contractorServices && contractorServices.length > 0 ? contractorServices[0].serviceId : null)
  if (primaryServiceId) {
    const primarySrv = await LabourService.findById(primaryServiceId).lean()
    if (primarySrv) {
      if (matchedZone && Array.isArray(primarySrv.zones)) {
        const zoneItem = primarySrv.zones.find(
          (z) => String(z.zone?._id || z.zone) === String(matchedZone._id)
        )
        if (zoneItem) {
          // 1. Time-specific slot discount in this zone (Zone + Time based)
          const zoneSlot = (zoneItem.durationPricing || []).find(
            (d) => d.minutes === durationMinutes && d.isActive && Number(d.discountValue) > 0
          )
          if (zoneSlot) {
            slotDisc = {
              type: zoneSlot.discountType || 'PERCENTAGE',
              value: Number(zoneSlot.discountValue),
              source: 'zone_slot',
            }
          }
        }
      }

      // 2. Service-level duration slot discount fallback
      if (!slotDisc && Array.isArray(primarySrv.durationPricing)) {
        const serviceSlot = primarySrv.durationPricing.find(
          (d) => d.minutes === durationMinutes && d.isActive && Number(d.discountValue) > 0
        )
        if (serviceSlot) {
          slotDisc = {
            type: serviceSlot.discountType || 'PERCENTAGE',
            value: Number(serviceSlot.discountValue),
            source: 'service_slot',
          }
        }
      }

      // 3. Zone-level discount fallback
      if (!slotDisc && matchedZone && Array.isArray(primarySrv.zones)) {
        const zoneItem = primarySrv.zones.find(
          (z) => String(z.zone?._id || z.zone) === String(matchedZone._id)
        )
        if (zoneItem && Number(zoneItem.discountValue) > 0) {
          slotDisc = {
            type: zoneItem.discountType || 'PERCENTAGE',
            value: Number(zoneItem.discountValue),
            source: 'zone',
          }
        }
      }

      // 4. Service-level general discount fallback
      if (!slotDisc && Number(primarySrv.discountValue) > 0) {
        slotDisc = {
          type: primarySrv.discountType || 'PERCENTAGE',
          value: Number(primarySrv.discountValue),
          source: 'service_general',
        }
      }

      if (slotDisc && slotDisc.value > 0) {
        if (slotDisc.type === 'FIXED') {
          zoneDiscount = Math.min(subTotal, Math.round(slotDisc.value))
          zoneDiscountLabel = `₹${slotDisc.value} Off`
        } else {
          zoneDiscount = Math.round((subTotal * slotDisc.value) / 100)
          zoneDiscountLabel = `${slotDisc.value}% Off`
        }
        zoneDiscountDetails = {
          type: slotDisc.type,
          value: slotDisc.value,
          zoneName: matchedZone?.name || 'Time Slot',
          amount: zoneDiscount,
        }
      }
    }
  }

  // Max hour discount triggers at 480 min (8 hrs) or above, ONLY for standard hourly bookings without slot discount
  let maxHourDiscount = 0
  if (!slotDisc && durationMinutes >= 480 && settings.maxHourDiscountPercentage > 0) {
    maxHourDiscount = Math.round((subTotal * settings.maxHourDiscountPercentage) / 100)
    if (!zoneDiscountLabel) {
      zoneDiscountLabel = `${settings.maxHourDiscountPercentage}% Off (8+ Hours)`
    }
  }

  const totalDiscount = zoneDiscount + maxHourDiscount
  let basePrice = Math.max(0, Math.round(subTotal - totalDiscount))

  console.log('[calculateBill] Discount & Price breakdown:', {
    subTotal,
    slotDisc,
    zoneDiscount,
    zoneDiscountLabel,
    maxHourDiscount,
    totalDiscount,
    basePrice,
  })
  let platformFee = 0
  if (settings.platformFee.isActive) {
    platformFee =
      settings.platformFee.type === 'fixed'
        ? Math.round(settings.platformFee.value)
        : Math.round((basePrice * settings.platformFee.value) / 100)
  }

  const baseAmount = basePrice + platformFee
  let taxes = 0
  let gstPercentage = 0
  if (primaryCategoryId) {
    const { LabourCategory } = await import('../models/LabourCategory.js')
    const category = await LabourCategory.findById(primaryCategoryId)
    if (category && category.isGstActive) {
      gstPercentage = category.gstPercentage || 0
    }
  } else if (settings.gstPercentage > 0) {
    gstPercentage = settings.gstPercentage
  }
  if (gstPercentage > 0) {
    taxes = Math.round((basePrice * gstPercentage) / 100)
  }

  const totalAmount = Math.round(baseAmount + taxes)

  let commissionAmount = 0
  if (settings.commission.isActive && settings.commission.type === 'global') {
    commissionAmount = Math.round((basePrice * settings.commission.globalPercentage) / 100)
  }
  const laborShare = Math.round(basePrice - commissionAmount)

  // Also return available slots for the primary service (so frontend avoids a separate call)
  let availableSlots = []
  if (serviceId) {
    const primaryService = await LabourService.findById(serviceId).lean()
    if (primaryService && Array.isArray(primaryService.durationPricing) && primaryService.durationPricing.length > 0) {
      availableSlots = primaryService.durationPricing
        .filter((dp) => dp.isActive && dp.price > 0)
        .map((dp) => ({
          minutes: dp.minutes,
          label: dp.label || `${dp.minutes} min`,
          tag: dp.tag || null,
          price: dp.price,
        }))
        .sort((a, b) => a.minutes - b.minutes)
    }
  }

  const computedEndTime = timeSlot && durationMinutes ? calculateEndTime(timeSlot, durationMinutes) : ''

  let walletAvailable = 0
  if (req.user?._id) {
    const userWallet = await Wallet.findOne({ userId: req.user._id }).lean()
    walletAvailable = summarizeWallet(userWallet).withdrawable
  }
  const wantWallet = Boolean(req.body.useWallet)
  const walletApplied = wantWallet ? Math.min(walletAvailable, totalAmount) : 0
  const payableAmount = Math.max(0, totalAmount - walletApplied)

  return sendSuccess(res, {
    data: {
      durationMinutes,
      selectedSlotLabel,
      endTime: computedEndTime,
      subTotal,
      zoneDiscount,
      zoneDiscountLabel,
      zoneDiscountDetails,
      maxHourDiscount,
      discount: totalDiscount,
      basePrice,
      platformFee,
      taxes,
      totalAmount,
      walletAvailable,
      walletApplied,
      payableAmount,
      commissionAmount,
      laborShare: basePrice - commissionAmount,
      paymentModes: settings.paymentModes || { cashEnabled: true, onlineEnabled: true },
      breakdown,
      availableSlots, // service's enabled slots — helps frontend avoid extra API call
    },
  })
})


const createBookingCore = async (req, res) => {
  const {
    serviceId, type, scheduledAt, timeSlot, endTime,
    locationText, lat, lng, paymentMethod, notes,
    hours: rawHours,
    durationMinutes: rawMins,
    quantity = 1, imageNames = [], contractorInfo,
  } = req.body

  // Accept durationMinutes (new) OR hours (legacy)
  const durationMinutes = rawMins
    ? Math.max(1, parseInt(rawMins))
    : Math.round((parseFloat(rawHours) || 1) * 60)
  const hours = durationMinutes / 60 // kept for backward compat

  if (!serviceId || !type || !locationText || !paymentMethod) {
    return sendError(res, { message: 'Missing required fields', statusCode: HTTP_STATUS.BAD_REQUEST })
  }

  if (lat === undefined || lng === undefined) {
    return sendError(res, { message: 'Latitude and Longitude are required for accurate matching', statusCode: HTTP_STATUS.BAD_REQUEST })
  }

  if (type === 'SCHEDULED') {
    if (!scheduledAt || !timeSlot) {
      return sendError(res, { message: 'scheduledAt date and timeSlot (startTime) are required for SCHEDULED bookings', statusCode: HTTP_STATUS.BAD_REQUEST })
    }
    const parsedScheduled = parseISTDateTime(scheduledAt, timeSlot)
    // Scheduled booking must be strictly at least 1 hour (60 minutes) from current time (zero tolerance delay)
    if (isNaN(parsedScheduled.getTime()) || parsedScheduled.getTime() < Date.now() + 60 * 60 * 1000) {
      return sendError(res, {
        message: 'Scheduled bookings must be at least 1 hour from the current time so workers can be notified 1 hour before. For immediate service, please choose Instant booking.',
        statusCode: HTTP_STATUS.BAD_REQUEST
      })
    }
  }

  // Double-tap / network-retry guard: an identical open booking created seconds ago is returned instead of a new one
  const recentDuplicate = await Booking.findOne({
    userId: req.user._id,
    status: { $in: ['CREATED', 'BROADCASTING'] },
    type,
    'address.locationText': String(locationText).trim(),
    createdAt: { $gte: new Date(Date.now() - 30 * 1000) },
    $expr: { $in: [String(serviceId), [{ $toString: '$serviceId' }, { $toString: '$subcategoryId' }]] },
  })
  if (recentDuplicate) {
    return sendSuccess(res, { message: 'Booking already created', statusCode: HTTP_STATUS.OK, data: { booking: recentDuplicate } })
  }

  let service = await LabourService.findById(serviceId)
  if (!service) {
    service = await LabourService.findOne({ subcategoryId: serviceId, isActive: true })
  }
  if (!service && contractorInfo?.services?.length > 0) {
    service = await LabourService.findById(contractorInfo.services[0].serviceId)
  }
  if (!service || !service.isActive) {
    return sendError(res, { message: 'Valid and active Service required', statusCode: HTTP_STATUS.BAD_REQUEST })
  }

  let settings = await SystemSetting.findOne({ configKey: 'master_config' })
  
  const parsedLng = parseFloat(lng)
  const parsedLat = parseFloat(lat)

  // Enforce Zone matching
  const activeZones = await Zone.find({ isActive: true })
  const normalizedLocation = locationText.toLowerCase()
  const matchingZone = activeZones.find(z => normalizedLocation.includes(z.city.toLowerCase()))

  if (!matchingZone) {
    return sendError(res, { message: 'We currently do not provide service in this area (Zone not found).', statusCode: HTTP_STATUS.BAD_REQUEST })
  }
  
  const resolveServiceSlotPrice = (srv) => resolveSlotPrice(srv, durationMinutes, matchingZone)

  if (contractorInfo) {
    const gst = String(contractorInfo.gstNumber || '').trim().toUpperCase()
    if (gst && !/^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/.test(gst)) {
      return sendError(res, { message: 'Please enter a valid 15-character GST number.', statusCode: HTTP_STATUS.BAD_REQUEST })
    }
    contractorInfo.gstNumber = gst || undefined
    const sitePhone = String(contractorInfo.siteContactNumber || '').replace(/\D/g, '').replace(/^(91|0)(?=\d{10}$)/, '')
    if (sitePhone && !/^[6-9]\d{9}$/.test(sitePhone)) {
      return sendError(res, { message: 'Please enter a valid 10-digit site contact number.', statusCode: HTTP_STATUS.BAD_REQUEST })
    }
    if (sitePhone) contractorInfo.siteContactNumber = sitePhone
  }

  let subTotal = 0
  if (contractorInfo && Array.isArray(contractorInfo.services) && contractorInfo.services.length > 0) {
    contractorInfo.services = contractorInfo.services.filter((item) => item && item.serviceId)
    for (const item of contractorInfo.services) {
      const srv = await LabourService.findById(item.serviceId)
      const sp = srv ? resolveServiceSlotPrice(srv) : 0
      item.price = srv?.basePrice || 0    // hourly rate snapshot (legacy)
      item.slotPrice = sp                 // slot price snapshot
      subTotal += sp * (item.quantity || 1)
    }
  } else {
    const sp = resolveServiceSlotPrice(service)
    subTotal = sp * quantity
  }

  // Zone-specific & Time-specific discount
  let zoneDiscount = 0
  let zoneDiscountLabel = ''
  let slotDisc = null
  if (service) {
    if (matchingZone && Array.isArray(service.zones)) {
      const zoneItem = service.zones.find(
        (z) => String(z.zone?._id || z.zone) === String(matchingZone._id)
      )
      if (zoneItem) {
        // 1. Time-specific slot discount in this zone (Zone + Time based)
        const zoneSlot = (zoneItem.durationPricing || []).find(
          (d) => d.minutes === durationMinutes && d.isActive && Number(d.discountValue) > 0
        )
        if (zoneSlot) {
          slotDisc = {
            type: zoneSlot.discountType || 'PERCENTAGE',
            value: Number(zoneSlot.discountValue),
          }
        }
      }
    }

    // 2. Service-level duration slot discount fallback
    if (!slotDisc && Array.isArray(service.durationPricing)) {
      const serviceSlot = service.durationPricing.find(
        (d) => d.minutes === durationMinutes && d.isActive && Number(d.discountValue) > 0
      )
      if (serviceSlot) {
        slotDisc = {
          type: serviceSlot.discountType || 'PERCENTAGE',
          value: Number(serviceSlot.discountValue),
        }
      }
    }

    // 3. Zone-level discount fallback
    if (!slotDisc && matchingZone && Array.isArray(service.zones)) {
      const zoneItem = service.zones.find(
        (z) => String(z.zone?._id || z.zone) === String(matchingZone._id)
      )
      if (zoneItem && Number(zoneItem.discountValue) > 0) {
        slotDisc = {
          type: zoneItem.discountType || 'PERCENTAGE',
          value: Number(zoneItem.discountValue),
        }
      }
    }

    // 4. Service-level general discount fallback
    if (!slotDisc && Number(service.discountValue) > 0) {
      slotDisc = {
        type: service.discountType || 'PERCENTAGE',
        value: Number(service.discountValue),
      }
    }

    if (slotDisc && slotDisc.value > 0) {
      if (slotDisc.type === 'FIXED') {
        zoneDiscount = Math.min(subTotal, Math.round(slotDisc.value))
      } else {
        zoneDiscount = Math.round((subTotal * slotDisc.value) / 100)
      }
      zoneDiscountLabel = slotDisc.type === 'FIXED' ? `₹${slotDisc.value} Off` : `${slotDisc.value}% Off`
    }
  }

  // Max hour discount: 480 min (8 hrs) threshold — only if no slot/zone discount already applied
  let maxHourDiscount = 0
  if (!slotDisc && durationMinutes >= 480 && settings?.maxHourDiscountPercentage > 0) {
    maxHourDiscount = Math.round((subTotal * settings.maxHourDiscountPercentage) / 100)
    zoneDiscountLabel = `${settings.maxHourDiscountPercentage}% Off (8+ Hours)`
  }

  const totalDiscount = zoneDiscount + maxHourDiscount
  const basePrice = Math.max(0, Math.round(subTotal - totalDiscount))

  console.log('[createBooking] Booking Price & Discount Breakdown:', {
    serviceId: service._id,
    durationMinutes,
    subTotal,
    slotDisc,
    zoneDiscount,
    maxHourDiscount,
    totalDiscount,
    basePrice,
  })
  let platformFee = 0
  if (settings?.platformFee?.isActive) {
    platformFee = settings.platformFee.type === 'fixed'
      ? Math.round(settings.platformFee.value)
      : Math.round((basePrice * settings.platformFee.value) / 100)
  }

  const baseAmount = basePrice + platformFee
  let taxes = 0
  let gstPercentage = 0
  const subcategory = await LabourSubcategory.findById(service.subcategoryId)
  if (subcategory) {
    const { LabourCategory } = await import('../models/LabourCategory.js')
    const category = await LabourCategory.findById(subcategory.categoryId)
    if (category && category.isGstActive) {
      gstPercentage = category.gstPercentage || 0
    }
  } else if (settings?.gstPercentage > 0) {
    gstPercentage = settings.gstPercentage
  }
  if (gstPercentage > 0) {
    taxes = Math.round((basePrice * gstPercentage) / 100)
  }

  const totalAmount = Math.round(baseAmount + taxes)

  let commissionAmount = 0
  if (settings?.commission?.isActive && settings.commission.type === 'global') {
    commissionAmount = Math.round((basePrice * settings.commission.globalPercentage) / 100)
  }
  const laborShare = Math.round(basePrice - commissionAmount)

  // Resolve slot metadata for storage
  const slotDef = (settings?.durationOptions || []).find((d) => d.minutes === durationMinutes)
  const serviceSlotDef = (service?.durationPricing || []).find((d) => d.minutes === durationMinutes)
  const selectedSlotLabel = req.body.selectedSlotLabel || serviceSlotDef?.label || slotDef?.label || `${hours.toFixed(1)} hr(s)`
  const slotTag = serviceSlotDef?.tag || slotDef?.tag || null
  const durationKind = slotTag === 'half_day' ? 'half_day'
    : slotTag === 'full_day' ? 'full_day'
    : 'few_hours'
  const slotPriceSnapshot = Math.round(subTotal / (contractorInfo?.services?.length
    ? contractorInfo.services.reduce((s, i) => s + (i.quantity || 1), 0)
    : quantity))

  const startOtp = Math.floor(1000 + Math.random() * 9000).toString()
  const completionOtp = Math.floor(1000 + Math.random() * 9000).toString()

  let totalQuantity = quantity
  if (contractorInfo && contractorInfo.services) {
    totalQuantity = contractorInfo.services.reduce((acc, curr) => acc + (curr.quantity || 1), 0)
  }

  const nowIST = new Date()
  const instantStartStr = nowIST.toLocaleTimeString('en-IN', { timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit', hour12: true })
  const bookingTimeSlot = type === 'SCHEDULED' ? timeSlot : (timeSlot || instantStartStr)
  const bookingEndTime = endTime || (bookingTimeSlot ? calculateEndTime(bookingTimeSlot, durationMinutes) : undefined)

  const useWallet = Boolean(req.body.useWallet)

  const booking = await runInTransaction(async (session) => {
    let walletAmountUsed = 0
    if (useWallet && totalAmount > 0) {
      const userWallet = await Wallet.findOne({ userId: req.user._id }).session(session)
      const available = summarizeWallet(userWallet).withdrawable
      walletAmountUsed = Math.min(available, totalAmount)
    }

    const payableRemaining = Math.max(0, totalAmount - walletAmountUsed)
    const initialPaymentStatus = payableRemaining === 0 && totalAmount > 0 ? 'PAID' : 'PENDING'

    const [created] = await Booking.create(
      [
        {
          userId: req.user._id,
          subcategoryId: service.subcategoryId,
          serviceId: service._id,
          type,
          scheduledAt: type === 'SCHEDULED' ? parseISTDateTime(scheduledAt, timeSlot) : undefined,
          timeSlot: bookingTimeSlot,
          endTime: bookingEndTime,
          images: Array.isArray(imageNames) ? imageNames : [],
          notes,
          hours,               // backward compat (= durationMinutes / 60)
          durationMinutes,     // new primary field
          selectedSlotLabel,   // "30 Minutes", "Half Day (6 hrs)", etc.
          slotPriceSnapshot,   // per-worker slot price at booking time
          durationKind,        // auto from slot tag
          quantity: totalQuantity,
          contractorInfo,
          subTotal,
          maxHourDiscount,
          zoneDiscount,
          discount: totalDiscount,
          discountLabel: req.body.zoneDiscountLabel || zoneDiscountLabel || '',
          address: {
            locationText,
            coordinates: {
              type: 'Point',
              coordinates: [parseFloat(lng), parseFloat(lat)],
            },
          },
          basePrice,
          platformFee,
          taxes,
          totalAmount,
          walletAmountUsed,
          commissionAmount,
          laborShare,
          paymentMethod,
          paymentStatus: initialPaymentStatus,
          status: 'CREATED',
          startOtp,
          completionOtp,
        },
      ],
      { session },
    )

    if (walletAmountUsed > 0) {
      const jobRef = String(created._id).slice(-6).toUpperCase()
      await debitBookingWallet({
        userId: req.user._id,
        amount: walletAmountUsed,
        referenceId: created._id,
        description: `Applied wallet balance to booking #${jobRef}`,
        session,
      })
    }

    return created
  })



  // Phase 3: Trigger the Broadcast Engine asynchronously
  // Trigger immediately for:
  // 1. INSTANT bookings
  // 2. SCHEDULED bookings if scheduledAt is within 1 hour (<= 60 mins from now)
  // Future SCHEDULED bookings (> 60 mins) are queued and picked up by broadcastCron exactly 1 hour before scheduledAt.
  const isScheduledWithinOneHour = type === 'SCHEDULED' && booking.scheduledAt && 
    (new Date(booking.scheduledAt).getTime() - Date.now() <= 61 * 60 * 1000)

  if (type === 'INSTANT' || isScheduledWithinOneHour) {
    import('../services/broadcastService.js').then(({ startBroadcastCycle }) => {
      startBroadcastCycle(booking._id).catch(err => console.error('Broadcast Error:', err))
    })
  } else {
    // For scheduled > 1 hr, emit a socket event to let the user know it is confirmed and queued
    import('../socket.js').then(({ emitToUser }) => {
      emitToUser(booking.userId, 'BOOKING_SCHEDULED_QUEUED', { bookingId: booking._id, scheduledAt: booking.scheduledAt })
    }).catch(err => console.error(err))
    sendNotificationToUser(booking.userId, {
      title: 'Booking scheduled 📅',
      body: `Your booking for ${new Date(booking.scheduledAt).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', dateStyle: 'medium', timeStyle: 'short' })} is confirmed. We'll find a labourer an hour before.`,
      data: { type: 'booking_scheduled', bookingId: String(booking._id), url: '/app/bookings' },
    })
  }

  // Save the address for future use if requested
  if (req.body.saveAddress) {
    import('../models/User.js').then(({ User }) => {
      User.findByIdAndUpdate(req.user._id, {
        'savedAddress.text': locationText,
        'savedAddress.lat': lat,
        'savedAddress.lng': lng
      }).catch(err => console.error('Update savedAddress error:', err))
    })
  }

  emitToAdmins('ADMIN_BOOKINGS_UPDATED', {
    bookingId: booking._id,
    action: 'created',
    paymentMethod: booking.paymentMethod,
    status: booking.status,
  })
  const jobRef = String(booking._id).slice(-6).toUpperCase()
  notifyAdmins({
    title: 'New booking created',
    body: `${type === 'SCHEDULED' ? 'Scheduled' : 'Instant'} booking #${jobRef} (₹${Math.round(booking.totalAmount || 0)}, ${paymentMethod}).`,
    data: { type: 'admin_new_booking', bookingId: String(booking._id), url: '/admin/bookings' },
  })

  return sendSuccess(res, { message: 'Booking created successfully', statusCode: HTTP_STATUS.CREATED, data: { booking } })
}

/**
 * The same person sending the same booking twice (double tap, slow network retry) used to create two or three
 * identical bookings — and as many "Booking scheduled" notifications — because the second request arrived
 * before the first had been saved. Identical requests from one user are now processed one after another, so the
 * duplicate check inside createBookingCore always sees the booking that was just created.
 */
const inflightCreates = new Map()
export const createBooking = asyncHandler(async (req, res) => {
  const b = req.body || {}
  const key = JSON.stringify([
    String(req.user._id), b.serviceId, b.type, b.locationText, b.scheduledAt, b.timeSlot, b.quantity,
    b.durationMinutes ?? b.hours, b.paymentMethod,
    (b.contractorInfo?.services || []).map((x) => [x?.serviceId, x?.quantity]),
  ])
  const previous = inflightCreates.get(key)
  if (previous) await previous.catch(() => {})
  const current = createBookingCore(req, res)
  inflightCreates.set(key, current)
  try {
    return await current
  } finally {
    if (inflightCreates.get(key) === current) inflightCreates.delete(key)
  }
})

export const getBookingStatus = asyncHandler(async (req, res) => {
  const booking = await Booking.findById(req.params.id)
    .populate('subcategoryId')
    .populate('serviceId').populate('contractorInfo.services.serviceId')
    .populate('laborId', 'fullName phone profileImageUrl gender')
    .populate('userId', 'fullName phone')
    .populate('assignments.labourId', 'fullName phone profileImageUrl gender serviceIds labourProfile')
    .lean()

  if (!booking) {
    return sendError(res, { message: 'Booking not found', statusCode: HTTP_STATUS.NOT_FOUND })
  }

  // Hide OTPs from labourer
  if (['labour', 'contractor'].includes(req.user.role)) {
    // Only hide if the requesting user is the labourer. If it's the contractor, they SHOULD see the OTPs to share with labourer or verify?
    // Wait, the contractor IS the customer in this scenario. The contractor role acts as the buyer. 
    // If the req.user._id matches booking.userId, they are the customer, they should see OTPs.
    if (String(req.user._id) !== String(booking.userId?._id || booking.userId)) {
      delete booking.startOtp
      delete booking.completionOtp
      if (booking.assignments) {
        booking.assignments.forEach(a => {
          delete a.startOtp;
          delete a.completionOtp;
        })
      }
    }
  }

  // Ensure clean integer amounts without raw floating point decimals
  if (typeof booking.totalAmount === 'number') booking.totalAmount = Math.round(booking.totalAmount)
  if (typeof booking.basePrice === 'number') booking.basePrice = Math.round(booking.basePrice)
  if (typeof booking.taxes === 'number') booking.taxes = Math.round(booking.taxes)
  if (typeof booking.platformFee === 'number') booking.platformFee = Math.round(booking.platformFee)

  return sendSuccess(res, { data: { booking } })
})

export const getMyBookings = asyncHandler(async (req, res) => {
  const { role, _id } = req.user
  
  let query = {}
  if (role === 'customer' || role === 'contractor') {
    query = { userId: _id }
  } else if (role === 'labour' || role === 'contractor') {
    // A contractor could also be a labourer for some jobs if configured that way, but mainly they are customers.
    // We'll use an OR query to support both if they act as both.
    query = { 
      $or: [
        { userId: _id },
        { laborId: _id, status: { $in: ['ACCEPTED', 'ASSIGNED', 'EN_ROUTE', 'STARTED', 'COMPLETED', 'CANCELLED'] } },
        { acceptedLabourIds: _id },
        { 'assignments.labourId': _id },
      ] 
    }
  } else {
    return sendError(res, { message: 'Unauthorized role for fetching bookings', statusCode: HTTP_STATUS.FORBIDDEN })
  }

  const bookings = await Booking.find(query)
    .populate('subcategoryId')
    .populate('serviceId').populate('contractorInfo.services.serviceId')
    .populate('userId', 'fullName phone')
    .populate('laborId', 'fullName phone profileImageUrl gender')
    .populate('assignments.labourId', 'fullName phone profileImageUrl gender serviceIds labourProfile')
    .sort({ createdAt: -1 })
    .lean()

  // Retry chains: every "Retry search" after an unanswered booking creates a new booking that fails on its own.
  // Showing all of them looks like duplicate cards, so a FAILED attempt is hidden once the same customer
  // has booked the same service again afterwards (only the latest attempt stays visible).
  const RETRY_WINDOW_MS = 3 * 60 * 60 * 1000
  const idOf = (v) => String(v?._id || v || '')
  const mine = bookings.filter((b) => idOf(b.userId) === String(_id))
  const visibleBookings = bookings.filter((b) => {
    if (b.status !== 'FAILED' || idOf(b.userId) !== String(_id)) return true
    const t = new Date(b.createdAt).getTime()
    return !mine.some(
      (o) =>
        String(o._id) !== String(b._id) &&
        idOf(o.serviceId) === idOf(b.serviceId) &&
        o.type === b.type &&
        new Date(o.createdAt).getTime() > t &&
        new Date(o.createdAt).getTime() - t <= RETRY_WINDOW_MS,
    )
  })
  bookings.length = 0
  bookings.push(...visibleBookings)

  bookings.forEach(b => {
    // Hide OTPs if the requesting user is NOT the customer
    if (String(_id) !== String(b.userId?._id || b.userId)) {
      delete b.startOtp
      delete b.completionOtp
      if (b.assignments) {
        b.assignments.forEach(a => {
          delete a.startOtp;
          delete a.completionOtp;
        })
      }
    }
  })

  return sendSuccess(res, { data: { bookings } })
})

// @desc    Update booking payment method
// @route   PATCH /api/v1/bookings/:id/payment-method
// @access  Private (User)
export const updatePaymentMethod = asyncHandler(async (req, res) => {
  const { paymentMethod } = req.body
  const booking = await Booking.findById(req.params.id)

  if (!booking) {
    return sendError(res, { message: 'Booking not found', statusCode: HTTP_STATUS.NOT_FOUND })
  }

  // Only allow updating if it belongs to the user
  if (booking.userId.toString() !== req.user.id) {
    return sendError(res, { message: 'Not authorized', statusCode: HTTP_STATUS.FORBIDDEN })
  }

  // Settlement already happened for the current method (cash fee deducted / online payout made)
  if (booking.paymentStatus === 'PAID' && booking.paymentMethod !== paymentMethod) {
    return sendError(res, { message: 'Payment is already completed for this booking', statusCode: HTTP_STATUS.CONFLICT })
  }

  booking.paymentMethod = paymentMethod
  await booking.save()

  emitToAdmins('ADMIN_BOOKINGS_UPDATED', {
    bookingId: booking._id,
    action: 'payment_method_updated',
    paymentMethod: booking.paymentMethod,
  })

  res.json({ success: true, paymentMethod: booking.paymentMethod })
})

export const updateBookingStatus = asyncHandler(async (req, res) => {
  const { id } = req.params
  const { status, otp, startWorkImage, endWorkImage, beforeImage, afterImage } = req.body
  const booking = await Booking.findById(id)
  
  if (!booking) return sendError(res, { message: 'Booking not found', statusCode: HTTP_STATUS.NOT_FOUND })
  
  const isLabourer = String(req.user._id) !== String(booking.userId);
  const labourIdStr = String(req.user._id);

  if (isLabourer && !booking.acceptedLabourIds?.includes(labourIdStr) && String(booking.laborId) !== labourIdStr) {
    return sendError(res, { message: 'Unauthorized', statusCode: HTTP_STATUS.FORBIDDEN })
  }

  const validTransitions = {
    'ACCEPTED': ['EN_ROUTE', 'CANCELLED'],
    'EN_ROUTE': ['STARTED', 'CANCELLED'],
    'STARTED': ['COMPLETED']
  }

  // Find specific assignment if bulk booking
  let assignment = booking.assignments?.find(a => String(a.labourId) === labourIdStr);
  const currentStatus = assignment ? assignment.status : booking.status;

  if (currentStatus === status) {
    return sendSuccess(res, { message: `Status is already ${status}`, data: { booking } })
  }

  if (!validTransitions[currentStatus]?.includes(status)) {
    return sendError(res, { message: `Invalid transition from ${currentStatus} to ${status}`, statusCode: HTTP_STATUS.BAD_REQUEST })
  }

  const startOtp = assignment ? assignment.startOtp : booking.startOtp;
  const completionOtp = assignment ? assignment.completionOtp : booking.completionOtp;

  // OTP Verification
  if (status === 'STARTED') {
    if (!otp) return sendError(res, { message: 'OTP is required to start the job', statusCode: HTTP_STATUS.BAD_REQUEST })
    if (otp !== startOtp) return sendError(res, { message: 'Invalid Start OTP', statusCode: HTTP_STATUS.BAD_REQUEST })
    const finalStartImg = startWorkImage || beforeImage
    
    if (assignment) {
      if (finalStartImg) assignment.startWorkImage = finalStartImg;
      assignment.startedAt = new Date();
    } else {
      if (finalStartImg) booking.startWorkImage = finalStartImg;
      booking.startedAt = new Date();
    }
  }

  if (status === 'COMPLETED') {
    if (!otp) return sendError(res, { message: 'OTP is required to complete the job', statusCode: HTTP_STATUS.BAD_REQUEST })
    if (otp !== completionOtp) return sendError(res, { message: 'Invalid Completion OTP', statusCode: HTTP_STATUS.BAD_REQUEST })
    const finalEndImg = endWorkImage || afterImage
    
    if (assignment) {
      if (finalEndImg) assignment.endWorkImage = finalEndImg;
      assignment.completedAt = new Date();
    } else {
      if (finalEndImg) booking.endWorkImage = finalEndImg;
    }
  }

  if (assignment) {
    assignment.status = status;
  } else {
    booking.status = status;
  }

  // Calculate top-level booking status based on assignments if it's a bulk booking
  if (booking.assignments && booking.assignments.length > 0) {
    // Workers removed (cancelled / rejected / no-show) no longer count towards the booking's overall status
    const allStatuses = booking.assignments.map(a => a.status).filter(s => s !== 'CANCELLED' && s !== 'REJECTED');
    const expectedQuantity = booking.quantity || 1;
    if (allStatuses.length > 0 && allStatuses.every(s => s === 'COMPLETED')) {
      booking.status = 'COMPLETED';
    } else if (allStatuses.some(s => s === 'STARTED' || s === 'COMPLETED')) {
      booking.status = 'STARTED';
    } else if (allStatuses.some(s => s === 'EN_ROUTE')) {
      booking.status = 'EN_ROUTE';
    } else if (allStatuses.length === expectedQuantity && allStatuses.every(s => s === 'ACCEPTED')) {
      booking.status = 'ACCEPTED';
    }
  } else if (!assignment) {
    booking.status = status;
  }

  await booking.save()

  if (booking.status === 'CANCELLED' && booking.walletAmountUsed > 0) {
    await refundBookingWalletUsage(booking._id).catch((err) =>
      console.error(`[WALLET] Failed to refund cancelled booking ${booking._id}:`, err?.message || err),
    )
  }

  // Refer & earn: the worker who just finished qualifies; the customer qualifies once the whole booking is done
  if (status === 'COMPLETED') {
    qualifyReferralsInBackground(
      isLabourer ? req.user._id : null,
      booking.status === 'COMPLETED' ? booking.userId : null,
    )
  }

  // Phase 4: Handle Commission if Cash Payment and Completed
  if (status === 'COMPLETED') {
    if (booking.paymentMethod === 'CASH') {
      // NOTE: Admin dues for CASH bookings are now collected only when the customer explicitly clicks "Paid",
      // and are processed inside confirmCashPayment to prevent charging the labourer before they collect the cash.
    } else if (booking.paymentMethod === 'ONLINE') {
      // ONLY payout if the customer has actually completed the online payment.
      // If they haven't paid yet, the paymentController will handle this payout later once they pay.
      if (booking.paymentStatus === 'PAID') {
        const jobRef = String(booking._id).slice(-6).toUpperCase()
        // Add laborShare to labor's wallet — recovers any outstanding cash-job dues first
        if (assignment?.labourId) {
          const lid = typeof assignment.labourId === 'object' ? assignment.labourId._id : assignment.labourId
          const workerShare = computeOnlineAssignmentShare(booking, assignment)
          if (workerShare > 0) {
            await creditEarnings({
              userId: lid,
              amount: workerShare,
              context: 'PAYOUT',
              referenceId: booking._id,
              description: 'Online Payment Payout for Completed Assignment',
            })
            sendNotificationToUser(lid, {
              title: 'Payment received 💰',
              body: `₹${workerShare} credited to your wallet for job #${jobRef}.`,
              data: { type: 'payout_credited', bookingId: String(booking._id), url: '/app/earnings' },
            })
          }
        } else if (booking.laborId && booking.laborShare > 0) {
          const payoutAmt = Math.round(booking.laborShare)
          await creditEarnings({
            userId: booking.laborId,
            amount: payoutAmt,
            context: 'PAYOUT',
            referenceId: booking._id,
            description: 'Payout for Online Booking'
          })
          sendNotificationToUser(booking.laborId, {
            title: 'Payment received 💰',
            body: `₹${payoutAmt} credited to your wallet for job #${jobRef}.`,
            data: { type: 'payout_credited', bookingId: String(booking._id), url: '/app/earnings' },
          })
        }

        // Log splits to AdminWallet once the whole booking finishes
        if (booking.status === 'COMPLETED' && (booking.platformFee > 0 || booking.commissionAmount > 0 || booking.basePrice > 0 || booking.taxes > 0)) {
          let adminWallet = await AdminWallet.findOne()
          if (!adminWallet) adminWallet = new AdminWallet()
          
          adminWallet.totalPlatformFeesCollected += (booking.platformFee || 0)
          adminWallet.totalCommissionsCollected += (booking.commissionAmount || 0)
          adminWallet.totalTaxesCollected += (booking.taxes || 0)
          adminWallet.totalServiceAmountCollected += (booking.basePrice || 0)
          await adminWallet.save()
        }
      }
    }
  }

  const updatedLabourId = assignment
    ? String(typeof assignment.labourId === 'object' ? assignment.labourId._id : assignment.labourId)
    : (booking.laborId ? String(typeof booking.laborId === 'object' ? booking.laborId._id : booking.laborId) : null)

  // Notify customer
  emitToUser(booking.userId, 'BOOKING_STATUS_UPDATE', {
    bookingId: booking._id,
    status: booking.status,
    bookingStatus: booking.status,
    ...(updatedLabourId ? { labourId: updatedLabourId, assignmentStatus: status } : {}),
  })
  if (booking.assignments && booking.assignments.length > 0) {
    booking.assignments.forEach((a) => {
      const lid = typeof a.labourId === 'object' ? a.labourId._id : a.labourId
      if (lid) {
        emitToUser(lid, 'BOOKING_STATUS_UPDATE', {
          bookingId: booking._id,
          status: a.status,
          bookingStatus: booking.status,
          ...(updatedLabourId ? { labourId: updatedLabourId, assignmentStatus: status } : {}),
        })
      }
    })
  } else if (booking.laborId) {
    emitToUser(booking.laborId, 'BOOKING_STATUS_UPDATE', {
      bookingId: booking._id,
      status: booking.status,
      bookingStatus: booking.status,
    })
  }
  emitToAdmins('ADMIN_BOOKINGS_UPDATED', {
    bookingId: booking._id,
    action: 'status_updated',
    status: booking.status,
    paymentMethod: booking.paymentMethod,
  })

  // Also send Push Notification
  import('../utils/pushNotificationHelper.js').then(({ sendNotificationToUser }) => {
    // To Customer
    if (status === 'COMPLETED' && booking.status === 'COMPLETED') {
      // Replaces the generic update (same booking tag): tell the customer what to do next
      const payLine = booking.paymentMethod === 'CASH' && booking.paymentStatus !== 'PAID'
        ? `Please pay ₹${booking.totalAmount} in cash to the labourer, then rate your experience.`
        : 'Thanks for booking with KaamExpert. Please rate your experience.'
      sendNotificationToUser(booking.userId, {
        title: 'Job completed ✅',
        body: payLine,
        data: { type: 'payment_due', bookingId: String(booking._id), url: '/app/bookings' },
      })
    } else {
      sendNotificationToUser(booking.userId, {
        title: 'Booking Update',
        body: `Your booking status is now ${String(status).replace('_', ' ')}`,
        data: { type: 'booking_update', bookingId: String(booking._id), url: '/app/bookings' }
      })
    }
    
    // To Labourers: notify only the worker whose assignment updated (or all if single booking)
    if (assignment?.labourId) {
      const lid = typeof assignment.labourId === 'object' ? assignment.labourId._id : assignment.labourId
      if (lid) {
        sendNotificationToUser(lid, {
          title: 'Job Status Update',
          body: `Your job status has been updated to ${String(status).replace('_', ' ')}`,
          data: { type: 'booking_update', bookingId: String(booking._id), url: `/app/active-job/${booking._id}` }
        })
      }
    } else if (booking.assignments && booking.assignments.length > 0) {
      booking.assignments.forEach(a => {
        const lid = typeof a.labourId === 'object' ? a.labourId._id : a.labourId;
        if (lid) {
          sendNotificationToUser(lid, {
            title: 'Job Status Update',
            body: `The job status has been updated to ${String(status).replace('_', ' ')}`,
            data: { type: 'booking_update', bookingId: String(booking._id), url: `/app/active-job/${booking._id}` }
          })
        }
      });
    } else if (booking.laborId) {
      sendNotificationToUser(booking.laborId, {
        title: 'Job Status Update',
        body: `The job status has been updated to ${String(status).replace('_', ' ')}`,
        data: { type: 'booking_update', bookingId: String(booking._id), url: `/app/active-job/${booking._id}` }
      })
    }
  }).catch(err => console.error(err))

  return sendSuccess(res, { message: `Booking marked as ${status}`, data: { booking } })
})

export const confirmCashPayment = asyncHandler(async (req, res) => {
  const { id } = req.params
  
  const booking = await Booking.findById(id)
  if (!booking) {
    return sendError(res, { message: 'Booking not found', statusCode: HTTP_STATUS.NOT_FOUND })
  }
  
  if (booking.userId.toString() !== req.user._id.toString()) {
    return sendError(res, { message: 'Unauthorized', statusCode: HTTP_STATUS.FORBIDDEN })
  }

  if (booking.status !== 'COMPLETED') {
    return sendError(res, { message: 'Booking must be completed before payment', statusCode: HTTP_STATUS.BAD_REQUEST })
  }
  
  if (booking.paymentMethod !== 'CASH') {
    return sendError(res, { message: 'Not a cash booking', statusCode: HTTP_STATUS.BAD_REQUEST })
  }

  if (booking.paymentStatus === 'PAID') {
    return sendSuccess(res, { message: 'Already paid', data: { booking } })
  }

  // Rapido-style: the labourer kept the full cash, so the platform's cut is deducted from their wallet
  // (recharge first, then earnings; anything uncovered becomes dues). PAID flip + deduction are one transaction.
  const settled = await settleCashBooking(booking._id)
  if (!settled) {
    return sendSuccess(res, { message: 'Already paid', data: { booking: await Booking.findById(id) } })
  }
  booking.paymentStatus = 'PAID'
  booking.adminSettlementStatus = settled.booking.adminSettlementStatus

  import('../utils/pushNotificationHelper.js').then(({ sendNotificationToUser }) => {
    for (const c of settled.charges) {
      sendNotificationToUser(c.labourId, {
        title: 'Cash job settled',
        body: c.balance < 0
          ? `₹${c.amount} platform fee deducted. Wallet is at -₹${Math.abs(c.balance)} — recharge to keep taking cash jobs.`
          : `₹${c.amount} platform fee deducted from your wallet. Balance: ₹${c.balance}.`,
        data: { type: 'cash_fee_deducted', bookingId: String(booking._id), url: '/app/wallet' }
      }).catch(() => {})
    }
  }).catch(err => console.error(err))

  // Notify both
  emitToUser(booking.laborId, 'BOOKING_STATUS_UPDATE', { bookingId: booking._id, status: booking.status, paymentStatus: 'PAID' })
  emitToUser(booking.userId, 'BOOKING_STATUS_UPDATE', { bookingId: booking._id, status: booking.status, paymentStatus: 'PAID' })
  if (booking.assignments && booking.assignments.length > 0) {
    booking.assignments.forEach((a) => {
      const lid = typeof a.labourId === 'object' ? a.labourId._id : a.labourId
      if (lid) emitToUser(lid, 'BOOKING_STATUS_UPDATE', { bookingId: booking._id, status: booking.status, paymentStatus: 'PAID' })
    })
  }
  for (const c of settled.charges) {
    emitToUser(c.labourId, 'WALLET_UPDATED', { reason: 'cash_commission', bookingId: booking._id, amount: c.amount })
  }
  emitToAdmins('ADMIN_BOOKINGS_UPDATED', {
    bookingId: booking._id,
    action: 'cash_paid',
    status: booking.status,
    paymentStatus: 'PAID',
    adminSettlementStatus: booking.adminSettlementStatus,
  })
  emitToAdmins('ADMIN_WALLETS_UPDATED', { reason: 'cash_booking_settled', bookingId: booking._id })

  return sendSuccess(res, { message: 'Cash payment confirmed', data: { booking } })
})

export const addExtraTime = asyncHandler(async (req, res) => {
  const { id } = req.params
  const {
    extraHours: rawExtra,
    extraMinutes: rawExtraMins,
    extraSlotLabel: rawExtraLabel,
    assignmentId,
  } = req.body

  // Accept extraMinutes (new, from slot picker) OR extraHours (legacy 0.5 step)
  const extraMinutes = rawExtraMins
    ? Math.max(1, parseInt(rawExtraMins))
    : Math.round((parseFloat(rawExtra) || 0) * 60)
  const extraHours = extraMinutes / 60 // kept for legacy wallet/billing calculations

  if (extraMinutes < 10) {
    return sendError(res, { message: 'Extra time must be at least 10 minutes', statusCode: HTTP_STATUS.BAD_REQUEST })
  }

  const booking = await Booking.findById(id)
  if (!booking) {
    return sendError(res, { message: 'Booking not found', statusCode: HTTP_STATUS.NOT_FOUND })
  }

  if (booking.userId.toString() !== req.user._id.toString()) {
    return sendError(res, { message: 'Unauthorized', statusCode: HTTP_STATUS.FORBIDDEN })
  }

  if (!['ACCEPTED', 'EN_ROUTE', 'STARTED', 'COMPLETED'].includes(booking.status)) {
    return sendError(res, { message: 'Cannot add extra time at this status', statusCode: HTTP_STATUS.BAD_REQUEST })
  }

  if (booking.paymentStatus === 'PAID') {
    return sendError(res, { message: 'Booking is already paid', statusCode: HTTP_STATUS.BAD_REQUEST })
  }

  const totalExtraAmount = (booking.assignments && booking.assignments.length > 0) 
    ? booking.assignments.reduce((sum, a) => sum + (a.extraAmount || 0), 0) 
    : (booking.extraAmount || 0)
  
  const originalBasePrice = booking.basePrice - totalExtraAmount
  
  let totalProfessionals = booking.quantity || 1
  if (booking.contractorInfo && booking.contractorInfo.services && booking.contractorInfo.services.length > 0) {
    totalProfessionals = booking.contractorInfo.services.reduce((sum, s) => sum + (s.quantity || 1), 0)
  }

  // Resolve matching zone if address contains city
  let matchedZone = null
  if (booking.address?.locationText) {
    const activeZones = await Zone.find({ isActive: true })
    const normalizedLocation = (booking.address.locationText || '').toLowerCase()
    matchedZone = activeZones.find(z => normalizedLocation.includes(z.city.toLowerCase()))
  }

  let addedBasePrice = 0

  // 1. Try to resolve slot price from service duration pricing
  if (booking.serviceId) {
    const service = await LabourService.findById(booking.serviceId)
    if (service) {
      addedBasePrice = resolveSlotPrice(service, extraMinutes, matchedZone)
    }
  }

  // 2. For contractor booking with specific assignment
  if (assignmentId && booking.assignments && booking.contractorInfo && booking.contractorInfo.services) {
    const assignment = booking.assignments.find(a => String(a.labourId) === String(assignmentId) || String(a._id) === String(assignmentId))
    if (assignment && assignment.serviceId) {
      const srv = await LabourService.findById(assignment.serviceId)
      if (srv) {
        addedBasePrice = resolveSlotPrice(srv, extraMinutes, matchedZone)
      }
    }
  }

  // 3. If client sent extraPrice / slotPrice
  if (!addedBasePrice && typeof req.body.extraPrice === 'number' && req.body.extraPrice > 0) {
    addedBasePrice = req.body.extraPrice
  }

  // 4. Fallback: hourly rate
  if (!addedBasePrice) {
    const hourlyRate = (booking.hours && booking.hours > 0)
      ? originalBasePrice / (booking.hours * totalProfessionals)
      : originalBasePrice
    addedBasePrice = extraHours * hourlyRate
  }

  addedBasePrice = Math.round(addedBasePrice)
  const newBasePrice = Math.round(booking.basePrice + addedBasePrice)

  const settings = await SystemSetting.findOne({ configKey: 'master_config' })

  let platformFee = booking.platformFee || 0
  if (settings?.platformFee?.isActive) {
    platformFee = settings.platformFee.type === 'fixed' 
      ? Math.round(settings.platformFee.value) 
      : Math.round((newBasePrice * settings.platformFee.value) / 100)
  }
  
  const baseAmount = newBasePrice + platformFee
  let taxes = 0

  let gstPercentage = 0
  if (booking.subcategoryId) {
    const subcategory = await LabourSubcategory.findById(booking.subcategoryId)
    if (subcategory) {
      const { LabourCategory } = await import('../models/LabourCategory.js')
      const category = await LabourCategory.findById(subcategory.categoryId)
      if (category && category.isGstActive) {
        gstPercentage = category.gstPercentage || 0
      }
    }
  } else if (settings?.gstPercentage > 0) {
    gstPercentage = settings.gstPercentage
  }

  if (gstPercentage > 0) {
    taxes = Math.round((newBasePrice * gstPercentage) / 100)
  }

  const newTotalAmount = Math.round(baseAmount + taxes)

  let commissionAmount = booking.commissionAmount || 0
  if (settings?.commission?.isActive && settings.commission.type === 'global') {
    commissionAmount = Math.round((newBasePrice * settings.commission.globalPercentage) / 100)
  }

  const laborShare = Math.round(newBasePrice - commissionAmount)

  // Update specific assignment or the whole booking
  const extraLabel = rawExtraLabel || (extraMinutes < 60
    ? `${extraMinutes} Min`
    : `${(extraMinutes / 60).toFixed(1)} Hr`)

  if (assignmentId && booking.assignments && booking.assignments.length > 0) {
    const assignment = booking.assignments.find(a => String(a.labourId) === String(assignmentId) || String(a._id) === String(assignmentId))
    if (!assignment) return sendError(res, { message: 'Assignment not found', statusCode: HTTP_STATUS.NOT_FOUND })
    assignment.extraHours = +((assignment.extraHours || 0) + extraHours).toFixed(2)
    assignment.extraMinutes = (assignment.extraMinutes || 0) + extraMinutes
    assignment.extraAmount = Math.round((assignment.extraAmount || 0) + addedBasePrice)
    assignment.extraSlotLabel = extraLabel

    // Also update root booking extra totals from all assignments
    booking.extraHours = +(booking.assignments.reduce((sum, a) => sum + (a.extraHours || 0), 0)).toFixed(2)
    booking.extraMinutes = booking.assignments.reduce((sum, a) => sum + (a.extraMinutes || 0), 0)
    booking.extraAmount = booking.assignments.reduce((sum, a) => sum + (a.extraAmount || 0), 0)
    const withExtra = booking.assignments.filter(a => (a.extraMinutes || 0) > 0 || (a.extraHours || 0) > 0)
    if (withExtra.length === 1) {
      booking.extraSlotLabel = withExtra[0].extraSlotLabel || extraLabel
    } else {
      booking.extraSlotLabel = `${booking.extraMinutes} Min`
    }
  } else {
    booking.extraHours = +((booking.extraHours || 0) + extraHours).toFixed(2)
    booking.extraMinutes = (booking.extraMinutes || 0) + extraMinutes
    booking.extraAmount = Math.round((booking.extraAmount || 0) + addedBasePrice)
    booking.extraSlotLabel = extraLabel
  }

  booking.basePrice = newBasePrice
  booking.platformFee = platformFee
  booking.taxes = taxes
  booking.totalAmount = newTotalAmount
  booking.commissionAmount = commissionAmount
  booking.laborShare = laborShare

  if (booking.timeSlot) {
    const totalJobMinutes = (booking.durationMinutes || (booking.hours ? Math.round(booking.hours * 60) : 60)) + (booking.extraMinutes || 0)
    booking.endTime = calculateEndTime(booking.timeSlot, totalJobMinutes)
  }

  console.log('[addExtraTime] Extra time applied:', {
    bookingId: booking._id,
    extraMinutes,
    extraHours,
    addedBasePrice,
    newTotalAmount,
    newEndTime: booking.endTime,
  })

  await booking.save()

  // Notify socket
  emitToUser(booking.userId, 'BOOKING_UPDATED', { bookingId: booking._id })
  emitToAdmins('ADMIN_BOOKINGS_UPDATED', {
    bookingId: booking._id,
    action: 'extra_time_added',
    paymentMethod: booking.paymentMethod,
  })
  // Both sides are told the time/price changed
  sendNotificationToUser(booking.userId, {
    title: 'Booking updated',
    body: 'Extra time was added to your booking. Tap to see the new total.',
    data: { type: 'booking_updated', bookingId: String(booking._id), url: '/app/bookings' },
  })
  ;(booking.assignments?.length ? booking.assignments.map((a) => a.labourId) : [booking.laborId]).filter(Boolean).forEach((lid) => {
    sendNotificationToUser(lid, {
      title: 'Extra time added',
      body: 'The customer added extra time to your job. Your earnings were updated.',
      data: { type: 'booking_updated', bookingId: String(booking._id), url: `/app/active-job/${booking._id}` },
    })
  })

  return sendSuccess(res, { message: 'Extra time added successfully', data: { booking } })
})

function generateInvoiceNumber() {
  return `INV-${Math.random().toString(36).substring(2, 10).toUpperCase()}`
}

export const generateMyInvoice = asyncHandler(async (req, res) => {
  const { id } = req.params

  const booking = await Booking.findById(id)
    .populate('subcategoryId')
    .populate('serviceId').populate('contractorInfo.services.serviceId')
    .populate('laborId', 'fullName phone profileImageUrl gender')
    .populate('userId', 'fullName phone')
    .populate('assignments.labourId', 'fullName phone profileImageUrl gender serviceIds labourProfile')
    .lean()

  if (!booking) {
    return sendError(res, { message: 'Booking not found', statusCode: HTTP_STATUS.NOT_FOUND })
  }

  // Ensure it's the user's booking
  if (!booking.userId || String(booking.userId._id || booking.userId) !== String(req.user._id)) {
    return sendError(res, { message: 'Unauthorized', statusCode: HTTP_STATUS.FORBIDDEN })
  }

  let invoice = await Invoice.findOne({ requestId: id }).lean()
  const isContractorBooking = booking.contractorInfo?.services?.length > 0

  // Contractor invoices depend on how many workers completed, so they are recalculated on every view
  // (a cached copy from an earlier view would show stale amounts after more workers finish).
  if (!invoice || isContractorBooking) {
    let lines = []
    if (isContractorBooking) {
      const services = booking.contractorInfo.services || []
      const assignments = booking.assignments || []
      const bookingHours = booking.duration || booking.hours || 1

      let originalCompletedSubtotal = 0
      let regularCompletedSubtotal = 0
      let requestedOriginalSubtotal = 0

      lines = services.map((s, idx) => {
        const sId = s.serviceId?._id ? String(s.serviceId._id) : String(s.serviceId || '')
        const requestedQty = Number(s.quantity) || 1
        const slotPrice = Number(s.slotPrice) > 0 ? Number(s.slotPrice) : ((s.price || 0) * bookingHours)
        requestedOriginalSubtotal += slotPrice * requestedQty

        let matched = assignments.filter(a => {
          const aSvcId = a.serviceId?._id ? String(a.serviceId._id) : String(a.serviceId || '')
          return aSvcId && aSvcId === sId
        })
        if (matched.length === 0 && assignments.length > 0) {
          let offset = 0
          for (let i = 0; i < idx; i++) offset += Number(services[i].quantity) || 1
          matched = assignments.slice(offset, offset + requestedQty)
        }

        const completedAssignments = matched.filter(a => a.status === 'COMPLETED')
        const completedCount = completedAssignments.length
        const extraHours = completedAssignments.reduce((acc, a) => acc + (Number(a.extraHours) || 0), 0)
        const unitHourly = bookingHours > 0 ? (slotPrice / bookingHours) : (s.price || 0)
        const regularAmount = slotPrice * completedCount
        const lineAmount = regularAmount + (unitHourly * extraHours)
        regularCompletedSubtotal += regularAmount
        originalCompletedSubtotal += lineAmount

        return {
          description: `Service - ${s.serviceId?.name || 'Contractor Service'} (${completedCount}/${requestedQty} completed)`,
          categoryId: booking.subcategoryId,
          billableUnits: completedCount,
          ratePerUnit: slotPrice,
          amount: lineAmount,
          gstAmount: 0,
        }
      })

      const rawDiscount = Math.max(
        0,
        Number(booking.discount ?? ((Number(booking.zoneDiscount) || 0) + (Number(booking.maxHourDiscount) || 0))) || 0,
      )
      const requestedBase = requestedOriginalSubtotal > 0 ? requestedOriginalSubtotal : (Number(booking.subTotal) || 0)
      const appliedDiscount = rawDiscount > 0 && requestedBase > 0
        ? Math.min(regularCompletedSubtotal, Math.round(rawDiscount * Math.min(1, regularCompletedSubtotal / requestedBase)))
        : 0
      const subtotal = Math.max(0, originalCompletedSubtotal - appliedDiscount)

      const originalBase = booking.basePrice || subtotal
      const ratio = originalBase > 0 ? subtotal / originalBase : 0
      const gstTotal = Math.round((booking.taxes || 0) * ratio)
      const platformFee = subtotal > 0 ? (booking.platformFee || 0) : 0
      const total = subtotal + gstTotal + platformFee

      if (invoice) {
        invoice = await Invoice.findByIdAndUpdate(
          invoice._id,
          { $set: { lines, subtotal, gstTotal, total } },
          { new: true },
        ).lean()
      } else {
        invoice = await Invoice.create({
          invoiceNumber: generateInvoiceNumber(),
          contractorId: booking.userId._id || booking.userId,
          requestId: booking._id,
          type: 'attendance',
          billingMode: 'postpaid',
          status: INVOICE_STATUS.ISSUED,
          lines,
          subtotal,
          gstTotal,
          total,
          issuedAt: new Date(),
          dueDate: new Date(Date.now() + 15 * 24 * 60 * 60 * 1000),
        })
      }
    } else {
      lines = [
        {
          description: `Service - ${booking.serviceId?.name || 'Booking Service'}`,
          categoryId: booking.subcategoryId,
          billableUnits: booking.quantity || 1,
          ratePerUnit: booking.basePrice || 0,
          amount: booking.basePrice || 0,
          gstAmount: booking.taxes || 0,
        }
      ]

      invoice = await Invoice.create({
        invoiceNumber: generateInvoiceNumber(),
        contractorId: undefined,
        requestId: booking._id,
        type: 'attendance',
        billingMode: 'postpaid',
        status: INVOICE_STATUS.ISSUED,
        lines,
        subtotal: booking.basePrice || 0,
        gstTotal: booking.taxes || 0,
        total: booking.totalAmount || 0,
        issuedAt: new Date(),
        dueDate: new Date(Date.now() + 15 * 24 * 60 * 60 * 1000),
      })
    }
  }

  // Hide OTPs
  delete booking.startOtp
  delete booking.completionOtp
  if (booking.assignments) {
    booking.assignments.forEach(a => {
      delete a.startOtp;
      delete a.completionOtp;
    })
  }

  return sendSuccess(res, { data: { invoice, booking }, statusCode: HTTP_STATUS.CREATED })
})


/** Customer / contractor cancels their own booking — only while no worker has accepted it. */
export const cancelMyBooking = asyncHandler(async (req, res) => {
  const { id } = req.params
  const reasonCode = String(req.body?.reasonCode || '').trim().toUpperCase()
  const reasonText = String(req.body?.reasonText || '').trim().slice(0, 300)

  const chosenReason = await findActiveReason(reasonCode, req.user.role)
  if (!chosenReason) {
    return sendError(res, { message: 'Please select a reason for cancelling.', statusCode: HTTP_STATUS.BAD_REQUEST, code: 'REASON_REQUIRED' })
  }
  if (reasonCode === 'OTHER' && reasonText.length < 3) {
    return sendError(res, { message: 'Please tell us your reason for cancelling.', statusCode: HTTP_STATUS.BAD_REQUEST, code: 'REASON_TEXT_REQUIRED' })
  }

  const existing = await Booking.findById(id).select('userId status').lean()
  if (!existing) return sendError(res, { message: 'Booking not found', statusCode: HTTP_STATUS.NOT_FOUND })
  if (String(existing.userId) !== String(req.user._id)) {
    return sendError(res, { message: 'You can only cancel your own bookings.', statusCode: HTTP_STATUS.FORBIDDEN })
  }

  // Atomic: only succeeds while nobody has accepted — a worker accepting at the same moment cannot be overridden
  const booking = await Booking.findOneAndUpdate(
    {
      _id: id,
      userId: req.user._id,
      status: { $in: ['CREATED', 'BROADCASTING'] },
      laborId: null,
      'acceptedLabourIds.0': { $exists: false },
      'assignments.0': { $exists: false },
    },
    {
      $set: {
        status: 'CANCELLED',
        cancellation: {
          cancelledBy: req.user._id,
          cancelledByRole: req.user.role,
          reasonCode,
          reasonLabel: chosenReason.label,
          reasonText: reasonCode === 'OTHER' ? reasonText : reasonText || undefined,
          cancelledAt: new Date(),
        },
      },
    },
    { new: true },
  )

  if (!booking) {
    const msg = existing.status === 'CANCELLED'
      ? 'This booking is already cancelled.'
      : ['COMPLETED', 'FAILED', 'REFUNDED'].includes(existing.status)
        ? 'This booking is already closed and cannot be cancelled.'
        : 'A worker has already accepted this booking, so it can no longer be cancelled.'
    return sendError(res, { message: msg, statusCode: HTTP_STATUS.CONFLICT, code: 'CANCEL_NOT_ALLOWED' })
  }

  // Give back wallet money used on this booking
  if (booking.walletAmountUsed > 0) {
    await refundBookingWalletUsage(booking._id).catch((err) =>
      console.error(`[WALLET] Failed to refund cancelled booking ${booking._id}:`, err?.message || err),
    )
  }
  // Money already paid through the gateway has to be refunded by the team
  const gatewayPaid = booking.paymentStatus === 'PAID' && booking.paymentMethod === 'ONLINE'
    && Number(booking.totalAmount || 0) > Number(booking.walletAmountUsed || 0)
  if (gatewayPaid) {
    await Booking.updateOne({ _id: booking._id }, { $set: { 'cancellation.refundNote': 'Online payment was already made — refund to customer needed' } })
  }

  const label = chosenReason.label
  const jobRef = String(booking._id).slice(-6).toUpperCase()
  try {
    emitToAdmins('ADMIN_BOOKINGS_UPDATED', { bookingId: booking._id, action: 'cancelled', status: 'CANCELLED' })
    emitToUser(booking.userId, 'BOOKING_STATUS_UPDATE', { bookingId: booking._id, status: 'CANCELLED' })
    // take the job offer off every worker's screen
    const io = getIo()
    if (io) io.emit('BOOKING_EXPIRED', { bookingId: booking._id })
  } catch {
    /* sockets are best effort */
  }
  notifyAdmins({
    title: 'Booking cancelled by customer',
    body: `#${jobRef} — ${reasonCode === 'OTHER' ? reasonText : label}`,
    data: { type: 'booking_cancelled', bookingId: String(booking._id), url: '/admin/bookings' },
  })

  return sendSuccess(res, {
    message: gatewayPaid
      ? 'Booking cancelled. Your online payment will be refunded by our team.'
      : booking.walletAmountUsed > 0
        ? 'Booking cancelled. Your wallet amount has been refunded.'
        : 'Booking cancelled.',
    data: { booking },
  })
})

export const getCancellationReasons = asyncHandler(async (req, res) => {
  return sendSuccess(res, { data: { reasons: await getReasonsForRole(req.user?.role) } })
})
