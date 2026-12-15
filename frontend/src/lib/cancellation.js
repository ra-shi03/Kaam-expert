/** Mirrors backend/src/constants/cancellationReasons.js */
export const CANCEL_REASONS = [
  { code: 'CHANGED_MIND', label: 'I changed my mind' },
  { code: 'BOOKED_BY_MISTAKE', label: 'I booked by mistake' },
  { code: 'WRONG_DETAILS', label: 'Wrong address, service or time selected' },
  { code: 'TAKING_TOO_LONG', label: 'Taking too long to find a worker' },
  { code: 'FOUND_ELSEWHERE', label: 'Found another service provider' },
  { code: 'PRICE_TOO_HIGH', label: 'Price is higher than expected' },
  { code: 'OTHER', label: 'Other' },
]

export const CANCEL_REASON_LABELS = Object.fromEntries(CANCEL_REASONS.map((r) => [r.code, r.label]))

/** Human text for a stored cancellation (admin + customer views). */
export function cancellationReasonText(booking) {
  const c = booking?.cancellation
  if (!c) return ''
  if (c.reasonCode === 'OTHER') return c.reasonText || 'Other'
  return c.reasonLabel || CANCEL_REASON_LABELS[c.reasonCode] || c.reasonText || 'Not specified'
}

/**
 * A booking can be cancelled by the customer/contractor only until a worker accepts it.
 * Once any worker has accepted (even one of several for a bulk booking) it is locked.
 */
export function canCancelBooking(booking) {
  if (!booking) return false
  const status = String(booking.status || '').toUpperCase()
  if (status !== 'CREATED' && status !== 'BROADCASTING') return false
  if (booking.laborId) return false
  if (booking.acceptedLabourIds?.length > 0) return false
  if (booking.assignments?.length > 0) return false
  return true
}

/** True when a worker has taken the job, so the "can't cancel" hint applies. */
export function isCancelLocked(booking) {
  const status = String(booking?.status || '').toUpperCase()
  if (['COMPLETED', 'CANCELLED', 'FAILED', 'REFUNDED', 'DRAFT'].includes(status)) return false
  return !canCancelBooking(booking)
}
