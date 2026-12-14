/**
 * Remembers which workers the customer has already rated for a booking, so the rating pop-up is asked once
 * (it used to come back after paying online, or once per payment/status event).
 * The server is the source of truth; localStorage makes the answer instant and survives a failed request.
 */
import { reviewsApi } from '../api/reviewsApi.js'

const key = (bookingId) => `ke_reviewed_${bookingId}`

export function readReviewed(bookingId) {
  if (!bookingId) return []
  try {
    const raw = JSON.parse(localStorage.getItem(key(bookingId)) || '[]')
    return Array.isArray(raw) ? raw.map(String) : []
  } catch {
    return []
  }
}

export function markReviewed(bookingId, revieweeId) {
  if (!bookingId) return readReviewed(bookingId)
  const next = Array.from(new Set([...readReviewed(bookingId), String(revieweeId || 'any')]))
  try {
    localStorage.setItem(key(bookingId), JSON.stringify(next))
  } catch {
    /* storage unavailable */
  }
  return next
}

/** Merge what the server knows into the local record and return the combined list of reviewee ids. */
export async function syncReviewed(bookingId) {
  if (!bookingId) return []
  try {
    const res = await reviewsApi.getMyBookingReviews(bookingId)
    const ids = res?.data?.revieweeIds || []
    ids.forEach((id) => markReviewed(bookingId, id))
  } catch {
    /* offline: rely on the local record */
  }
  return readReviewed(bookingId)
}

/** True when every worker in `targetIds` (or the single worker, when empty) has been rated. */
export function allReviewed(reviewedIds, targetIds) {
  const set = new Set((reviewedIds || []).map(String))
  const targets = (targetIds || []).filter(Boolean).map(String)
  if (targets.length === 0) return set.size > 0
  return targets.every((t) => set.has(t) || set.has('any'))
}
