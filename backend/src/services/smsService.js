/**
 * SMS India Hub (cloud.smsindiahub.in) — transactional OTP SMS over DLT.
 *
 * Auth uses the panel API key (APIKey). The username/password pair is NOT accepted
 * by this gateway with the API key as password, so it is not used here.
 *
 * Required env:
 *   SMS_INDIA_HUB_API_KEY          panel → API key
 *   SMS_INDIA_HUB_SENDER_ID        6-char DLT-approved header (e.g. ABCDEF)
 *   SMS_INDIA_HUB_DLT_TEMPLATE_ID  DLT template id of the OTP message
 *   SMS_INDIA_HUB_OTP_MESSAGE      the approved template text, with {#var#} where the OTP goes.
 *                                  It must match the DLT template character-for-character,
 *                                  otherwise operators silently drop the SMS.
 * Optional env:
 *   SMS_INDIA_HUB_ENTITY_ID        DLT principal entity id (PEId), if your account needs it
 *   SMS_INDIA_HUB_ROUTE            route id from the panel (default: 1)
 */

const SEND_URL = 'https://cloud.smsindiahub.in/api/mt/SendSMS'
const TIMEOUT_MS = 10_000

function cfg() {
  return {
    apiKey: process.env.SMS_INDIA_HUB_API_KEY?.trim(),
    senderId: process.env.SMS_INDIA_HUB_SENDER_ID?.trim(),
    templateId: process.env.SMS_INDIA_HUB_DLT_TEMPLATE_ID?.trim(),
    message: process.env.SMS_INDIA_HUB_OTP_MESSAGE?.trim(),
    entityId: process.env.SMS_INDIA_HUB_ENTITY_ID?.trim(),
    route: process.env.SMS_INDIA_HUB_ROUTE?.trim() || '1',
  }
}

/** Names of required env vars that are missing (empty array = ready to send). */
export function missingSmsConfig() {
  const c = cfg()
  const missing = []
  if (!c.apiKey) missing.push('SMS_INDIA_HUB_API_KEY')
  if (!c.senderId) missing.push('SMS_INDIA_HUB_SENDER_ID')
  if (!c.templateId) missing.push('SMS_INDIA_HUB_DLT_TEMPLATE_ID')
  if (!c.message || !(c.message.match(VAR_RE) || []).length) missing.push('SMS_INDIA_HUB_OTP_MESSAGE (with ##var## or {#var#})')
  return missing
}

// DLT variable placeholders: panel format ##var## or DLT-portal format {#var#}
const VAR_RE = /##var##|\{#var#\}/gi

/**
 * Fills the template: the LAST variable is the OTP, any earlier ones get the app name
 * (SMS_INDIA_HUB_APP_NAME, default "Kaam Expert"). e.g.
 * "Welcome to the ##var## powered by X.Your OTP is ##var##." → "...the Kaam Expert ... is 123456."
 */
export function buildOtpMessage(template, code) {
  const appName = process.env.SMS_INDIA_HUB_APP_NAME?.trim() || 'Kaam Expert'
  const total = (template.match(VAR_RE) || []).length
  let i = 0
  return template.replace(VAR_RE, () => (++i === total ? code : appName))
}

export function isSmsConfigured() {
  return missingSmsConfig().length === 0
}

/**
 * Sends the OTP to a 10-digit Indian mobile. Throws an Error with code SMS_SEND_FAILED on failure.
 */
export async function sendOtpSms(phone10, code) {
  const c = cfg()
  const missing = missingSmsConfig()
  if (missing.length) {
    throw smsError(`SMS not configured — missing ${missing.join(', ')}`)
  }

  const params = new URLSearchParams({
    APIKey: c.apiKey,
    senderid: c.senderId,
    channel: 'Trans',
    DCS: '0',
    flashsms: '0',
    number: `91${phone10}`,
    text: buildOtpMessage(c.message, code),
    route: c.route,
    DLTTemplateId: c.templateId,
  })
  if (c.entityId) params.set('PEId', c.entityId)

  let body
  try {
    const res = await fetch(`${SEND_URL}?${params}`, { signal: AbortSignal.timeout(TIMEOUT_MS) })
    body = await res.json().catch(() => null)
    if (!res.ok) throw new Error(`HTTP ${res.status}`)
  } catch (e) {
    throw smsError(`SMS gateway unreachable: ${e.message}`)
  }

  // Success is ErrorCode "000" ("0" on some endpoints)
  if (!body || Number(body.ErrorCode) !== 0) {
    throw smsError(`SMS gateway rejected: ${body?.ErrorCode} ${body?.ErrorMessage || 'unknown error'}`)
  }
  return { jobId: body.JobId }
}

function smsError(message) {
  const err = new Error(message)
  err.code = 'SMS_SEND_FAILED'
  return err
}
