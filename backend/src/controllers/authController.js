import bcrypt from 'bcryptjs'
import { User } from '../models/User.js'
import { USER_ROLES } from '../constants/roles.js'
import { createOtpChallenge, validateOtpChallenge, deleteOtpChallengeDoc } from '../services/otpService.js'
import { revokeAccessToken, signAccessToken } from '../services/tokenService.js'
import { asyncHandler } from '../utils/asyncHandler.js'
import { HTTP_STATUS, sendError, sendSuccess } from '../utils/apiResponse.js'
import { populateLabourCategories } from '../utils/populateLabourCategories.js'
import {
  attachReferralOnSignup,
  ensureReferralCode,
  findReferrerByCode,
  getReferralSettings,
} from '../services/referralService.js'

function buildAuthPayload(user, token) {
  const safe = user.toSafeObject()
  return {
    user: safe,
    token,
  }
}

/** POST /auth/register/request-otp */
export const registerRequestOtp = asyncHandler(async (req, res) => {
  const { phone, role, authGroup, referralCode } = req.body
  const existing = await User.findOne({ phone })
  if (existing) {
    return sendError(res, {
      message: 'An account with this phone already exists. Please login.',
      statusCode: HTTP_STATUS.CONFLICT,
      code: 'USER_EXISTS',
    })
  }

  if (authGroup === 'users' && role === USER_ROLES.LABOUR) {
    return sendError(res, {
      message: 'Please register using the Labour app.',
      statusCode: HTTP_STATUS.FORBIDDEN,
      code: 'WRONG_PORTAL',
    })
  }
  if (authGroup === 'labours' && role !== USER_ROLES.LABOUR) {
    return sendError(res, {
      message: 'Please register using the User app.',
      statusCode: HTTP_STATUS.FORBIDDEN,
      code: 'WRONG_PORTAL',
    })
  }
  // Reject a mistyped or wrong-portal referral code before the OTP goes out
  if (referralCode) {
    const referralSettings = await getReferralSettings()
    if (referralSettings.isEnabled) {
      const referrer = await findReferrerByCode(referralCode)
      if (!referrer) {
        return sendError(res, {
          message: 'This referral code is not valid. Check it or leave the field empty.',
          statusCode: HTTP_STATUS.BAD_REQUEST,
          code: 'INVALID_REFERRAL_CODE',
        })
      }
      const referrerIsLabour = referrer.role === USER_ROLES.LABOUR
      const refereeIsLabour = role === USER_ROLES.LABOUR
      if (referrerIsLabour !== refereeIsLabour) {
        return sendError(res, {
          message: referrerIsLabour
            ? 'This referral code is only valid for Labour Partner signups.'
            : 'This referral code is only valid for Customer or Contractor signups.',
          statusCode: HTTP_STATUS.BAD_REQUEST,
          code: 'INVALID_REFERRAL_ROLE',
        })
      }
    }
  }
  const { challengeId } = await createOtpChallenge(phone, 'register', { role })
  return sendSuccess(res, {
    message: 'OTP sent to your mobile number',
    data: { phone, role, challengeId },
  })
})

/** POST /auth/register/verify */
export const registerVerify = asyncHandler(async (req, res) => {
  const { phone, code, role, fullName, companyName, gstNumber, businessName, challengeId, referralCode } = req.body

  const existing = await User.findOne({ phone })
  if (existing) {
    return sendError(res, {
      message: 'Account already registered',
      statusCode: HTTP_STATUS.CONFLICT,
      code: 'USER_EXISTS',
    })
  }

  const otp = await validateOtpChallenge({ phone, purpose: 'register', code, challengeId })
  if (!otp.ok) {
    const map = {
      INVALID_CHALLENGE: 'OTP session invalid — request a new OTP',
      NO_OTP: 'Request OTP first',
      EXPIRED: 'OTP expired — request a new one',
      TOO_MANY_ATTEMPTS: 'Too many attempts — request a new OTP',
      INVALID_CODE: 'Invalid OTP',
    }
    return sendError(res, {
      message: map[otp.reason] || 'OTP verification failed',
      statusCode: HTTP_STATUS.BAD_REQUEST,
      code: otp.reason,
    })
  }

  const doc = {
    phone,
    role,
    fullName,
    isPhoneVerified: true,
    lastLoginAt: new Date(),
  }

  if (role === USER_ROLES.LABOUR) {
    doc.labourProfile = {}
  }

  let user
  try {
    user = await User.create(doc)
  } catch (e) {
    if (e?.code === 11000) {
      return sendError(res, {
        message: 'Account already registered',
        statusCode: HTTP_STATUS.CONFLICT,
        code: 'USER_EXISTS',
      })
    }
    return sendError(res, {
      message: 'Could not create account — try again',
      statusCode: HTTP_STATUS.SERVER_ERROR,
      code: 'REGISTER_FAILED',
    })
  }
  await deleteOtpChallengeDoc(otp.doc)

  // Referral setup must never block account creation
  try {
    await ensureReferralCode(user)
    if (referralCode) await attachReferralOnSignup(user, referralCode)
  } catch (e) {
    console.error('[referral] signup hook failed:', e?.message || e)
  }

  const token = signAccessToken(user)
  return sendSuccess(res, {
    message: 'Account created',
    statusCode: HTTP_STATUS.CREATED,
    data: buildAuthPayload(user, token),
  })
})

/** POST /auth/login/request-otp */
export const loginRequestOtp = asyncHandler(async (req, res) => {
  const { phone, authGroup } = req.body
  const user = await User.findOne({ phone })
  if (!user) {
    return sendError(res, {
      message: 'No account found for this number. Please register.',
      statusCode: HTTP_STATUS.NOT_FOUND,
      code: 'USER_NOT_FOUND',
    })
  }

  if (authGroup === 'users' && user.role === USER_ROLES.LABOUR) {
    return sendError(res, {
      message: 'Please log in using the Labour app.',
      statusCode: HTTP_STATUS.FORBIDDEN,
      code: 'WRONG_PORTAL',
    })
  }
  if (authGroup === 'labours' && user.role !== USER_ROLES.LABOUR) {
    return sendError(res, {
      message: 'Please log in using the User app.',
      statusCode: HTTP_STATUS.FORBIDDEN,
      code: 'WRONG_PORTAL',
    })
  }
  if (!user.isActive) {
    return sendError(res, {
      message: 'Account is disabled',
      statusCode: HTTP_STATUS.FORBIDDEN,
      code: 'ACCOUNT_DISABLED',
    })
  }
  if (user.role === USER_ROLES.ADMIN) {
    return sendError(res, {
      message: 'Admin accounts must use email login on the admin panel',
      statusCode: HTTP_STATUS.BAD_REQUEST,
      code: 'USE_ADMIN_LOGIN',
    })
  }
  const { challengeId } = await createOtpChallenge(phone, 'login', { role: user.role })
  return sendSuccess(res, {
    message: 'OTP sent to your mobile number',
    data: { phone, role: user.role, challengeId },
  })
})

/** POST /auth/login/verify */
export const loginVerify = asyncHandler(async (req, res) => {
  const { phone, code, challengeId } = req.body
  const user = await User.findOne({ phone })
  if (!user) {
    return sendError(res, {
      message: 'User not found',
      statusCode: HTTP_STATUS.NOT_FOUND,
      code: 'USER_NOT_FOUND',
    })
  }

  const otp = await validateOtpChallenge({ phone, purpose: 'login', code, challengeId })
  if (!otp.ok) {
    const map = {
      INVALID_CHALLENGE: 'OTP session invalid — request a new OTP',
      NO_OTP: 'Request OTP first',
      EXPIRED: 'OTP expired — request a new one',
      TOO_MANY_ATTEMPTS: 'Too many attempts — request a new OTP',
      INVALID_CODE: 'Invalid OTP',
    }
    return sendError(res, {
      message: map[otp.reason] || 'OTP verification failed',
      statusCode: HTTP_STATUS.BAD_REQUEST,
      code: otp.reason,
    })
  }

  user.isPhoneVerified = true
  user.lastLoginAt = new Date()
  await user.save()
  await deleteOtpChallengeDoc(otp.doc)

  const token = signAccessToken(user)
  return sendSuccess(res, {
    message: 'Login successful',
    data: buildAuthPayload(user, token),
  })
})

/** POST /auth/admin/login — web admin panel */
export const adminLogin = asyncHandler(async (req, res) => {
  const { email, password } = req.body
  const user = await User.findOne({ email, role: USER_ROLES.ADMIN }).select('+passwordHash')
  if (!user || !user.passwordHash) {
    return sendError(res, {
      message: 'Invalid credentials',
      statusCode: HTTP_STATUS.UNAUTHORIZED,
      code: 'INVALID_CREDENTIALS',
    })
  }
  const ok = await user.comparePassword(password)
  if (!ok) {
    return sendError(res, {
      message: 'Invalid credentials',
      statusCode: HTTP_STATUS.UNAUTHORIZED,
      code: 'INVALID_CREDENTIALS',
    })
  }
  if (!user.isActive) {
    return sendError(res, {
      message: 'Account disabled',
      statusCode: HTTP_STATUS.FORBIDDEN,
      code: 'ACCOUNT_DISABLED',
    })
  }
  user.lastLoginAt = new Date()
  await user.save()
  const token = signAccessToken(user)
  return sendSuccess(res, {
    message: 'Admin login successful',
    data: buildAuthPayload(user, token),
  })
})

/** GET /auth/me */
export const getMe = asyncHandler(async (req, res) => {
  await populateLabourCategories(req.user)
  return sendSuccess(res, { data: { user: req.user.toSafeObject() } })
})

/** POST /auth/logout */
export const logout = asyncHandler(async (req, res) => {
  // Revoke the presented token so a device that failed to clear its local storage can't resume the session.
  const header = req.headers.authorization
  if (header?.startsWith('Bearer ')) {
    await revokeAccessToken(header.slice(7)).catch((e) => console.error('[logout] revoke failed', e.message))
  }
  return sendSuccess(res, { message: 'Logged out successfully' })
})
