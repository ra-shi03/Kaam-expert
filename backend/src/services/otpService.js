import bcrypt from 'bcryptjs'
import mongoose from 'mongoose'
import { OtpChallenge } from '../models/OtpChallenge.js'
import { normalizeIndianPhone } from '../utils/phone.js'
import { USER_ROLES } from '../constants/roles.js'
import { isSmsConfigured, missingSmsConfig, sendOtpSms } from './smsService.js'

const OTP_TTL_MS = 10 * 60 * 1000
const MAX_ATTEMPTS = 5

function generateSixDigitCode() {
  return String(Math.floor(100000 + Math.random() * 900000))
}

/** Demo / client review: OTP = last 6 digits of the normalized 10-digit mobile. */
export function isOtpBypassLast6Enabled() {
  if (process.env.OTP_BYPASS_LAST6 === 'true') return true
  if (process.env.OTP_BYPASS_LAST6 === 'false') return false
  return process.env.NODE_ENV !== 'production'
}

export function otpFromPhoneLast6(phone) {
  const normalized = normalizeIndianPhone(phone) || String(phone || '').replace(/\D/g, '').slice(-10)
  const digits = normalized.replace(/\D/g, '')
  if (digits.length < 6) return null
  return digits.slice(-6)
}

function resolvePlainOtpCode(phone) {
  if (isOtpBypassLast6Enabled()) {
    const bypass = otpFromPhoneLast6(phone)
    if (bypass) return bypass
  }
  return generateSixDigitCode()
}

/**
 * Whether this role gets a real OTP by SMS.
 * - Customer / contractor (User app): on by default (USER_SMS_OTP_ENABLED=false turns it off).
 * - Labour app: off until LABOUR_SMS_OTP_ENABLED=true — keeps the App Store review login
 *   (OTP = last 6 digits of the phone) working while the build is in review.
 */
export function isSmsOtpEnabledForRole(role) {
  if (role === USER_ROLES.LABOUR) return process.env.LABOUR_SMS_OTP_ENABLED === 'true'
  return process.env.USER_SMS_OTP_ENABLED !== 'false'
}

export async function createOtpChallenge(phone, purpose, { role } = {}) {
  const useSms = isSmsOtpEnabledForRole(role)
  if (useSms && !isSmsConfigured()) {
    // Fail closed: never silently fall back to the last-6 bypass for SMS roles.
    // To test without SMS locally, set USER_SMS_OTP_ENABLED=false.
    console.error(`[OTP] SMS OTP is on for role=${role} but SMS is not configured (missing ${missingSmsConfig().join(', ')}).`)
    const err = new Error('OTP service is temporarily unavailable. Please try again later.')
    err.statusCode = 503
    err.code = 'SMS_NOT_CONFIGURED'
    throw err
  }

  await OtpChallenge.deleteMany({ phone, purpose })
  const plain = useSms ? generateSixDigitCode() : resolvePlainOtpCode(phone)
  const codeHash = await bcrypt.hash(plain, 10)
  const expiresAt = new Date(Date.now() + OTP_TTL_MS)
  const created = await OtpChallenge.create({
    phone,
    purpose,
    codeHash,
    expiresAt,
    deliveredVia: useSms ? 'sms' : 'none',
  })

  if (useSms) {
    try {
      await sendOtpSms(phone, plain)
    } catch (e) {
      await created.deleteOne().catch(() => {})
      console.error(`[OTP] SMS send failed for phone=${phone}: ${e.message}`)
      const err = new Error('Could not send OTP SMS. Please try again in a moment.')
      err.statusCode = 502
      err.code = 'SMS_SEND_FAILED'
      throw err
    }
  }

  const printOtpForTesting =
    process.env.NODE_ENV !== 'production' || process.env.OTP_DEV_LOG === 'true'
  if (printOtpForTesting) {
    const mode = useSms ? 'sms' : isOtpBypassLast6Enabled() ? 'last-6-of-phone' : 'random'
    console.info(
      `\n[OTP testing] mode=${mode} purpose=${purpose} phone=${phone} code=${plain} challengeId=${created._id}\n`,
    )
  }

  return { expiresAt, challengeId: created._id.toString() }
}

/**
 * Validates OTP for a specific challenge issued by createOtpChallenge.
 * On success, returns the challenge document — caller must delete it only after DB work succeeds.
 */
export async function validateOtpChallenge({ phone, purpose, code, challengeId }) {
  if (!challengeId || !mongoose.Types.ObjectId.isValid(challengeId)) {
    return { ok: false, reason: 'INVALID_CHALLENGE' }
  }

  const doc = await OtpChallenge.findOne({ _id: challengeId, phone, purpose })
  if (!doc) {
    return { ok: false, reason: 'NO_OTP' }
  }
  if (doc.expiresAt < new Date()) {
    await doc.deleteOne()
    return { ok: false, reason: 'EXPIRED' }
  }
  if (doc.attempts >= MAX_ATTEMPTS) {
    await doc.deleteOne()
    return { ok: false, reason: 'TOO_MANY_ATTEMPTS' }
  }

  const submitted = String(code).trim()
  let match = await bcrypt.compare(submitted, doc.codeHash)
  // Never accept the last-6 bypass for a code that was really sent by SMS
  if (!match && doc.deliveredVia !== 'sms' && isOtpBypassLast6Enabled()) {
    const bypass = otpFromPhoneLast6(phone)
    if (bypass && submitted === bypass) {
      match = true
    }
  }
  if (!match) {
    doc.attempts += 1
    await doc.save()
    return { ok: false, reason: 'INVALID_CODE' }
  }

  return { ok: true, doc }
}

export async function deleteOtpChallengeDoc(doc) {
  await doc.deleteOne()
}
