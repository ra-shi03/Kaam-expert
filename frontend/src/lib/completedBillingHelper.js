/**
 * Central helper to compute completed-only dynamic billing for contractor bookings.
 * 
 * For contractor multi-service bookings (contractorInfo.services):
 * - Loops through requested services
 * - Counts how many assigned labourers reached 'COMPLETED' status
 * - Calculates completed base price + extra hours for completed labourers
 * - Deducts pending, unassigned, or incomplete labour slots
 * - Prorates platform fees and taxes
 * 
 * @param {Object} booking - The booking document
 * @returns {Object} Calculated billing breakdown
 */
export function calculateCompletedBookingBill(booking) {
  if (!booking) {
    return {
      isContractorBooking: false,
      completedOriginalBasePrice: 0,
      completedDiscount: 0,
      discountLabel: '',
      completedBasePrice: 0,
      deductedBasePrice: 0,
      completedPlatformFee: 0,
      completedTaxes: 0,
      completedTotalAmount: 0,
      originalBasePrice: 0,
      originalTotalAmount: 0,
      totalRequestedLabours: 0,
      totalCompletedLabours: 0,
      serviceBreakdown: [],
    }
  }

  const isContractorBooking = Boolean(
    booking.contractorInfo?.services && booking.contractorInfo.services.length > 0
  )

  const originalBasePrice = booking.basePrice || 0
  const originalPlatformFee = booking.platformFee || 0
  const originalTaxes = booking.taxes || 0
  const originalTotalAmount = booking.totalAmount || 0
  const rawDiscount = Math.max(
    0,
    Number(booking.discount ?? ((Number(booking.zoneDiscount) || 0) + (Number(booking.maxHourDiscount) || 0))) || 0
  )
  const rawOriginalSubTotal = Number(booking.subTotal) > 0 ? Number(booking.subTotal) : originalBasePrice + rawDiscount
  const discountLabel =
    booking.discountLabel ||
    booking.zoneDiscountLabel ||
    (rawDiscount > 0 && rawOriginalSubTotal > 0 ? `${Math.round((rawDiscount / rawOriginalSubTotal) * 100)}% Off` : '')

  // For regular (non-contractor) bookings, retain original billing behavior
  if (!isContractorBooking) {
    const extraHours =
      (booking.extraHours || 0) +
      (booking.assignments || []).reduce((acc, a) => acc + (a.extraHours || 0), 0)
    return {
      isContractorBooking: false,
      completedOriginalBasePrice: rawOriginalSubTotal,
      completedDiscount: rawDiscount,
      discountLabel,
      completedBasePrice: originalBasePrice,
      deductedBasePrice: 0,
      completedPlatformFee: originalPlatformFee,
      completedTaxes: originalTaxes,
      completedTotalAmount: originalTotalAmount,
      originalBasePrice,
      originalTotalAmount,
      totalRequestedLabours: booking.quantity || 1,
      totalCompletedLabours: booking.status === 'COMPLETED' ? (booking.quantity || 1) : 0,
      extraHours,
      serviceBreakdown: [],
    }
  }

  const services = booking.contractorInfo.services || []
  const assignments = booking.assignments || []
  const bookingHours = booking.duration || booking.hours || 1

  let totalRequestedLabours = 0
  let totalCompletedLabours = 0
  let completedOriginalBasePrice = 0
  let regularCompletedOriginal = 0
  let requestedBasePrice = 0
  let totalExtraHours = 0

  const serviceBreakdown = services.map((svc, idx) => {
    const sId = svc.serviceId?._id ? String(svc.serviceId._id) : String(svc.serviceId || '')
    const sName = svc.serviceId?.name || svc.name || `Service ${idx + 1}`
    const requestedQty = Number(svc.quantity) || 1
    totalRequestedLabours += requestedQty
    const pricePerHour = Number(svc.price) || 0

    const slotPrice = Number(svc.slotPrice) > 0 ? Number(svc.slotPrice) : (pricePerHour * bookingHours)
    const expectedServiceBase = slotPrice * requestedQty
    requestedBasePrice += expectedServiceBase

    // Find assignments matching this service.
    // In contractor bookings, assignments map by serviceId or index
    let matchedAssignments = assignments.filter((a) => {
      const aServiceId = a.serviceId?._id ? String(a.serviceId._id) : String(a.serviceId || '')
      return aServiceId && aServiceId === sId
    })

    // If assignments don't have explicit serviceId, slice by quantity index
    if (matchedAssignments.length === 0 && assignments.length > 0) {
      let offset = 0
      for (let i = 0; i < idx; i++) {
        offset += Number(services[i].quantity) || 1
      }
      matchedAssignments = assignments.slice(offset, offset + requestedQty)
    }

    const completedAssignments = matchedAssignments.filter((a) => a.status === 'COMPLETED')
    const completedQty = completedAssignments.length
    totalCompletedLabours += completedQty

    const extraHoursForService = completedAssignments.reduce(
      (acc, a) => acc + (Number(a.extraHours) || 0),
      0
    )
    totalExtraHours += extraHoursForService

    const regularCompletedAmount = slotPrice * completedQty
    const unitHourly = bookingHours > 0 ? (slotPrice / bookingHours) : pricePerHour
    const extraCompletedAmount = unitHourly * extraHoursForService
    const serviceCompletedAmount = regularCompletedAmount + extraCompletedAmount
    const pendingQty = Math.max(0, requestedQty - completedQty)
    const serviceDeductedAmount = slotPrice * pendingQty

    regularCompletedOriginal += regularCompletedAmount
    completedOriginalBasePrice += serviceCompletedAmount

    return {
      serviceId: sId,
      name: sName,
      requestedQty,
      completedQty,
      pendingQty,
      pricePerHour,
      slotPrice,
      bookingHours,
      selectedSlotLabel: booking.selectedSlotLabel || '',
      extraHours: extraHoursForService,
      completedAmount: serviceCompletedAmount,
      deductedAmount: serviceDeductedAmount,
      isFullyCompleted: completedQty >= requestedQty && requestedQty > 0,
      isPartiallyCompleted: completedQty > 0 && completedQty < requestedQty,
      isPending: completedQty === 0,
      assignments: matchedAssignments,
    }
  })

  // Apply offer discount proportionally to completed base services
  const requestedOriginalTotal = requestedBasePrice > 0 ? requestedBasePrice : rawOriginalSubTotal
  const completedDiscount =
    rawDiscount > 0 && requestedOriginalTotal > 0
      ? Math.min(
          regularCompletedOriginal,
          Math.round(rawDiscount * Math.min(1, regularCompletedOriginal / requestedOriginalTotal))
        )
      : 0

  const completedBasePrice = Math.max(0, completedOriginalBasePrice - completedDiscount)
  const expectedDiscountedBase = originalBasePrice > 0
    ? originalBasePrice
    : Math.max(0, requestedOriginalTotal - rawDiscount)

  // Calculate deductions for unfulfilled/pending slots
  const deductedBasePrice = Math.max(0, expectedDiscountedBase - completedBasePrice)

  // Prorate platform fees & taxes based on completed ratio
  const completionRatio =
    expectedDiscountedBase > 0 ? completedBasePrice / expectedDiscountedBase : 0

  // Platform fee is a fixed dynamic fee from admin settings/booking — do not scale down unless 0 work was completed
  let completedPlatformFee = originalPlatformFee
  let completedTaxes = originalTaxes

  if (completionRatio === 0 && totalCompletedLabours === 0) {
    completedPlatformFee = 0
    completedTaxes = 0
  } else if (completionRatio < 1) {
    // Taxes are calculated on the completed base price / ratio
    completedTaxes = Math.round(originalTaxes * completionRatio)
  }

  const completedTotalAmount = Math.round(
    completedBasePrice + completedPlatformFee + completedTaxes
  )

  return {
    isContractorBooking: true,
    completedOriginalBasePrice,
    completedDiscount,
    discountLabel,
    completedBasePrice,
    deductedBasePrice,
    completedPlatformFee,
    completedTaxes,
    completedTotalAmount,
    originalBasePrice,
    originalTotalAmount,
    totalRequestedLabours,
    totalCompletedLabours,
    extraHours: totalExtraHours,
    serviceBreakdown,
  }
}
