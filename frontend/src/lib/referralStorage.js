/**
 * Remembers a referral code from a /r/:code link until signup completes,
 * so it survives the user browsing around or reloading before they register.
 */
const KEY = 'ke_pending_referral_code'
const MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000

export function normalizeReferralCode(raw) {
  return String(raw ?? '').trim().toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 16)
}

export function savePendingReferralCode(code, authGroup = null) {
  const c = normalizeReferralCode(code)
  if (!c) return
  try {
    localStorage.setItem(KEY, JSON.stringify({ code: c, authGroup, savedAt: Date.now() }))
  } catch {
    // storage unavailable (private mode) — the ?ref= query still carries the code
  }
}

export function readPendingReferralCode(expectedAuthGroup = null) {
  try {
    const raw = localStorage.getItem(KEY)
    if (!raw) return ''
    const { code, authGroup, savedAt } = JSON.parse(raw)
    if (!code || Date.now() - Number(savedAt) > MAX_AGE_MS) {
      localStorage.removeItem(KEY)
      return ''
    }
    if (expectedAuthGroup && authGroup && authGroup !== expectedAuthGroup) {
      return ''
    }
    return normalizeReferralCode(code)
  } catch {
    return ''
  }
}

export function clearPendingReferralCode() {
  try {
    localStorage.removeItem(KEY)
  } catch {
    // ignore
  }
}

const DEFAULT_PUBLIC_ORIGIN = 'https://kaamexpert.in'

function isLocalOrigin(url) {
  if (!url) return true
  return (
    /^https?:\/\/(localhost|127\.0\.0\.1|0\.0\.0\.0)(:\d+)?$/i.test(url) ||
    /^(capacitor|ionic|file):\/\//i.test(url)
  )
}

function normalizePublicOrigin(raw) {
  const val = String(raw ?? '').trim().replace(/\/+$/, '')
  if (!val) return ''
  try {
    const parsed = new URL(val.startsWith('http') ? val : `https://${val}`)
    if (isLocalOrigin(parsed.origin)) return ''
    return parsed.origin
  } catch {
    return ''
  }
}

export function getPublicAppOrigin(preferredWebsite = '') {
  const envOrigin = normalizePublicOrigin(import.meta.env?.VITE_PUBLIC_URL)
  if (envOrigin) return envOrigin

  const currentOrigin = typeof window !== 'undefined' ? window.location.origin : ''
  if (currentOrigin && !isLocalOrigin(currentOrigin)) {
    return currentOrigin
  }

  const configuredOrigin = normalizePublicOrigin(preferredWebsite)
  if (configuredOrigin) return configuredOrigin

  return DEFAULT_PUBLIC_ORIGIN
}

/** Public share link for a code — `/r/:code` opens the referral landing page */
export function buildReferralLink(code, preferredWebsite = '') {
  return `${getPublicAppOrigin(preferredWebsite)}/r/${encodeURIComponent(code)}`
}
