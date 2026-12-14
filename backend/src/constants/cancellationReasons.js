/** Reasons a customer / contractor can pick when cancelling a booking before any worker accepts it. */
export const CANCELLATION_REASONS = [
  { code: 'CHANGED_MIND', label: 'I changed my mind' },
  { code: 'BOOKED_BY_MISTAKE', label: 'I booked by mistake' },
  { code: 'WRONG_DETAILS', label: 'Wrong address, service or time selected' },
  { code: 'TAKING_TOO_LONG', label: 'Taking too long to find a worker' },
  { code: 'FOUND_ELSEWHERE', label: 'Found another service provider' },
  { code: 'PRICE_TOO_HIGH', label: 'Price is higher than expected' },
  { code: 'OTHER', label: 'Other' },
]

export const CANCELLATION_REASON_LABELS = Object.fromEntries(CANCELLATION_REASONS.map((r) => [r.code, r.label]))
