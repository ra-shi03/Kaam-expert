/**
 * Turns technical errors (network failures, timeouts, 5xx, JS exceptions, database/JWT leaks)
 * into short messages a customer, worker or admin can understand and act on.
 * Clear business messages from the API for 4xx ("Wrong OTP", "Slot unavailable"…) pass through untouched.
 */

const GENERIC = 'Something went wrong on our side. Please try again in a moment.'
const NETWORK = 'Could not connect. Please check your internet connection and try again.'
const TIMEOUT = 'This is taking longer than usual. Your connection may be slow — please try again.'

// Anything that looks like a developer message rather than something meant for people
const TECHNICAL = [
  /network\s?error/i,
  /failed to fetch/i,
  /load failed/i,
  /timeout of \d+/i,
  /\btimed? ?out\b/i,
  /status code \d{3}/i,
  /request failed/i,
  /cannot read propert/i,
  /undefined|\bnull\b is not|is not a function|is not defined|is not iterable/i,
  /unexpected token|JSON\.parse|in JSON at position/i,
  /\bE11000\b|duplicate key|\bMongo|mongoose|\bcast to objectid|\bobjectid\b/i,
  /jwt|jsonwebtoken|invalid signature/i,
  /ECONN|ENOTFOUND|ETIMEDOUT|EAI_AGAIN|socket hang up/i,
  /\bat \S+ \(.*:\d+:\d+\)/,
  /dynamically imported module|importing a module script|chunk/i,
  /ResizeObserver|AbortError|NetworkError when attempting/i,
  /<!doctype|<html/i,
  /validation failed: .*path `/i,
  /internal server error/i,
]

const BY_STATUS = {
  401: 'Your session has expired. Please log in again.',
  403: "You don't have permission to do this.",
  404: "We couldn't find what you were looking for.",
  408: TIMEOUT,
  413: 'That file is too large. Please choose a smaller one.',
  429: 'Too many attempts. Please wait a minute and try again.',
  502: 'Our service is temporarily unavailable. Please try again shortly.',
  503: 'Our service is temporarily unavailable. Please try again shortly.',
  504: TIMEOUT,
}

export function looksTechnical(message) {
  const m = String(message || '')
  return TECHNICAL.some((re) => re.test(m))
}

/**
 * @param {unknown} input Error, string, or axios error
 * @param {{ status?: number, code?: string, fallback?: string }} [meta]
 */
export function friendlyMessage(input, meta = {}) {
  const raw = typeof input === 'string' ? input : input?.message
  const status = meta.status ?? input?.status ?? input?.response?.status
  const code = String(meta.code ?? input?.code ?? '')
  const fallback = meta.fallback || GENERIC

  if (code === 'ECONNABORTED' || code === 'ETIMEDOUT' || /timeout of \d+/i.test(raw || '')) return TIMEOUT
  if (code === 'ERR_NETWORK' || (!status && /network\s?error|failed to fetch|load failed|ECONN|ENOTFOUND/i.test(raw || ''))) {
    return typeof navigator !== 'undefined' && navigator.onLine === false
      ? 'You are offline. Please connect to the internet and try again.'
      : NETWORK
  }
  if (status >= 500 && !BY_STATUS[status]) return fallback
  if (BY_STATUS[status] && (!raw || looksTechnical(raw) || status !== 403)) {
    // Keep a specific server message for 403/404 only when it is readable; always replace 5xx/timeouts
    if (status === 401 || status >= 408) return BY_STATUS[status]
    if (!raw || looksTechnical(raw)) return BY_STATUS[status]
  }
  if (!raw || looksTechnical(raw)) return fallback
  return raw
}
