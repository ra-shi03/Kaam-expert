/** Format checks for contractor booking fields. Each returns an error string, or '' when valid / empty-optional. */

const GST_RE = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/

export function normalizeGst(value) {
  return String(value || '').toUpperCase().replace(/[^0-9A-Z]/g, '').slice(0, 15)
}

export function gstError(value) {
  const v = normalizeGst(value)
  if (!v) return '' // optional
  if (v.length < 15) return `GST number must be 15 characters (${v.length}/15 entered).`
  if (!GST_RE.test(v)) return 'Invalid GST number. Example format: 22AAAAA0000A1Z5'
  return ''
}

/** Indian mobile: 10 digits starting 6-9. Accepts optional +91 / 0 prefix when pasted. */
export function normalizePhone(value) {
  let d = String(value || '').replace(/\D/g, '')
  if (d.length > 10 && d.startsWith('91')) d = d.slice(2)
  if (d.length > 10 && d.startsWith('0')) d = d.slice(1)
  return d.slice(0, 10)
}

export function phoneError(value, { required = true } = {}) {
  const v = normalizePhone(value)
  if (!v) return required ? 'Please enter a Site Contact Number.' : ''
  if (v.length < 10) return `Enter a 10-digit mobile number (${v.length}/10 entered).`
  if (!/^[6-9]/.test(v)) return 'Mobile number must start with 6, 7, 8 or 9.'
  return ''
}
