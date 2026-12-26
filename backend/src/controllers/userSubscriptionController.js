import Razorpay from 'razorpay'
import crypto from 'crypto'
import { UserSubscription } from '../models/UserSubscription.js'
import { SubscriptionPlan } from '../models/SubscriptionPlan.js'
import { SystemSetting } from '../models/SystemSetting.js'
import { asyncHandler } from '../utils/asyncHandler.js'
import { HTTP_STATUS, sendError, sendSuccess } from '../utils/apiResponse.js'
import { KYC_STATUS } from '../constants/roles.js'

const getRazorpayInstance = () => {
  if (!process.env.RAZORPAY_KEY_ID || !process.env.RAZORPAY_KEY_SECRET) {
    throw new Error('Razorpay credentials not configured in environment')
  }
  return new Razorpay({
    key_id: process.env.RAZORPAY_KEY_ID,
    key_secret: process.env.RAZORPAY_KEY_SECRET,
  })
}

/** Helper — get today string in IST */
function getTodayIST() {
  return new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' })
}

/** Helper — get current IST hour */
function getCurrentISTHour() {
  return parseInt(new Date().toLocaleString('en-US', { timeZone: 'Asia/Kolkata', hour: 'numeric', hour12: false }))
}

/**
 * GET /user-subscriptions/my-subscription
 * Returns today's subscription + settings info for the labour
 */
export const getMySubscription = asyncHandler(async (req, res) => {
  const today = getTodayIST()
  const subscription = await UserSubscription.findOne({ 
    labour: req.user.id, 
    status: 'active',
    date: { $lte: today },
    endDate: { $gte: today }
  }).populate('planId')

  // Every paid/active period that has not finished yet, oldest first (current one, then the ones queued after it)
  const queued = await UserSubscription.find({
    labour: req.user.id,
    status: 'active',
    endDate: { $gte: today },
  }).sort({ date: 1, createdAt: 1 }).populate('planId').lean()

  const dayMs = 24 * 60 * 60 * 1000
  const toUtc = (str) => Date.parse(`${str}T00:00:00Z`)
  const upcoming = queued.map((q) => {
    const from = q.date > today ? q.date : today
    const remainingDays = Math.max(0, Math.round((toUtc(q.endDate) - toUtc(from)) / dayMs) + 1)
    return { ...q, isCurrent: q.date <= today, remainingDays }
  })
  const totalRemainingDays = upcoming.reduce((sum, q) => sum + q.remainingDays, 0)
  const validUntil = upcoming.length ? upcoming[upcoming.length - 1].endDate : null
  // The newest purchase (last created) — shown first on the card
  const latestSubscription = upcoming.length
    ? upcoming.reduce((a, b) => (new Date(b.createdAt) > new Date(a.createdAt) ? b : a))
    : null

  // Find the most recent rejected refund
  const recentRejectedRefund = await UserSubscription.findOne({
    labour: req.user.id,
    refundStatus: 'manually_rejected'
  }).sort({ refundProcessedAt: -1 }).select('date amountPaid adminActionNote refundProcessedAt')

  // Also return system settings for the labour to display window info
  const settings = await SystemSetting.findOne({ configKey: 'master_config' })

  return sendSuccess(res, {
    data: {
      subscription,
      upcoming,
      latestSubscription,
      totalRemainingDays,
      validUntil,
      recentRejectedRefund,
      settings: {
        dailySubscriptionPrice: settings?.dailySubscriptionPrice || 19,
        subscriptionStartHour: settings?.subscriptionStartHour ?? 8,
        subscriptionEndHour: settings?.subscriptionEndHour ?? 20,
        isUserSubscriptionEnabled: settings?.isUserSubscriptionEnabled ?? true,
        freeTrialDays: settings?.freeTrialDays ?? 3,
      },
    },
  })
})

/**
 * POST /user-subscriptions/order
 * Create Razorpay order for daily subscription
 */
export const createRazorpayOrder = asyncHandler(async (req, res) => {
  const { planId } = req.body
  const labour = req.user
  const today = getTodayIST()

  // Validate KYC is approved
  if (labour.labourProfile?.kycStatus !== KYC_STATUS.VERIFIED) {
    return sendError(res, {
      message: 'KYC must be approved before purchasing subscription',
      statusCode: HTTP_STATUS.FORBIDDEN,
    })
  }

  // Check if already subscribed today
  const existing = await UserSubscription.findOne({ 
    labour: labour.id, 
    status: 'active',
    date: { $lte: today },
    endDate: { $gte: today }
  })

  let targetStartDate = today
  if (existing && existing.endDate && existing.endDate >= today) {
    const nextDay = new Date(existing.endDate)
    nextDay.setDate(nextDay.getDate() + 1)
    targetStartDate = nextDay.toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' })
  }

  const settings = await SystemSetting.findOne({ configKey: 'master_config' })
  
  let price = settings?.dailySubscriptionPrice || 19
  let durationDays = 1

  if (planId) {
    const plan = await SubscriptionPlan.findById(planId)
    if (!plan || !plan.isActive) {
      return sendError(res, { message: 'Invalid or inactive subscription plan', statusCode: HTTP_STATUS.BAD_REQUEST })
    }
    price = plan.price
    durationDays = plan.durationDays
  }

  const startHour = settings?.subscriptionStartHour ?? 8
  const endHour = settings?.subscriptionEndHour ?? 20
  const currentHour = getCurrentISTHour()

  // Validate subscription window only if starting today
  if (targetStartDate === today) {
    if (currentHour < startHour) {
      return sendError(res, {
        message: `Subscription can only be purchased from ${startHour}:00 AM onwards`,
        statusCode: HTTP_STATUS.BAD_REQUEST,
      })
    }
    if (currentHour >= endHour) {
      return sendError(res, {
        message: `Subscription window has closed for today. It was valid until ${endHour}:00 PM`,
        statusCode: HTTP_STATUS.BAD_REQUEST,
      })
    }
  }

  const amountInPaise = price * 100

  const options = {
    amount: amountInPaise,
    currency: 'INR',
    receipt: `receipt_sub_${Date.now()}`,
    notes: {
      userId: labour.id.toString(),
      type: 'labour_subscription',
      date: targetStartDate,
    },
  }

  const razorpay = getRazorpayInstance()
  const order = await razorpay.orders.create(options)
  return sendSuccess(res, {
    data: {
      order,
      keyId: process.env.RAZORPAY_KEY_ID,
      price,
      durationDays,
      planId,
      startDate: targetStartDate
    },
  })
})

/**
 * POST /user-subscriptions/verify
 * Verify Razorpay payment and activate subscription
 */
export const verifyRazorpayPayment = asyncHandler(async (req, res) => {
  const { razorpay_order_id, razorpay_payment_id, razorpay_signature, planId } = req.body
  const today = getTodayIST()

  const generatedSignature = crypto
    .createHmac('sha256', process.env.RAZORPAY_KEY_SECRET)
    .update(`${razorpay_order_id}|${razorpay_payment_id}`)
    .digest('hex')

  if (generatedSignature !== razorpay_signature) {
    return sendError(res, { message: 'Payment verification failed', statusCode: HTTP_STATUS.BAD_REQUEST })
  }

  let durationDays = 1
  let price = 19
  if (planId) {
    const plan = await SubscriptionPlan.findById(planId)
    if (plan) {
      durationDays = plan.durationDays
      price = plan.price
    }
  } else {
    const settings = await SystemSetting.findOne({ configKey: 'master_config' })
    price = settings?.dailySubscriptionPrice || 19
  }

  // Find if there is an active subscription
  const existing = await UserSubscription.findOne({ 
    labour: req.user.id, 
    status: 'active',
    endDate: { $gte: today }
  }).sort({ endDate: -1 })

  let startDateStr = today
  if (existing && existing.endDate && existing.endDate >= today) {
    const nextDay = new Date(existing.endDate)
    nextDay.setDate(nextDay.getDate() + 1)
    startDateStr = nextDay.toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' })
  }

  const startD = new Date(startDateStr)
  const endD = new Date(startD)
  endD.setDate(startD.getDate() + (durationDays - 1))
  const endDateStr = endD.toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' })

  const subscription = await UserSubscription.create({
    labour: req.user.id,
    date: startDateStr,
    endDate: endDateStr,
    durationDays,
    planId: planId || undefined,
    amountPaid: price,
    status: 'active',
    transactionId: razorpay_payment_id,
    subscriptionStartHour: 8,
    subscriptionEndHour: 20,
  })

  return sendSuccess(res, { message: 'Subscription purchased successfully', data: { subscription } })
})

/**
 * GET /user-subscriptions/check-access
 * Check if the current labour can access the marketplace
 * Used by frontend to gate dashboard access
 */
export const checkLabourAccess = asyncHandler(async (req, res) => {
  const labour = req.user
  const settings = await SystemSetting.findOne({ configKey: 'master_config' })

  const isSubscriptionEnabled = settings?.isUserSubscriptionEnabled ?? true
  const startHour = settings?.subscriptionStartHour ?? 8
  const endHour = settings?.subscriptionEndHour ?? 20
  const currentHour = getCurrentISTHour()

  // 1. Check KYC
  if (labour.labourProfile?.kycStatus !== KYC_STATUS.VERIFIED) {
    return sendSuccess(res, {
      data: {
        hasAccess: false,
        reason: 'kyc_pending',
        message: 'KYC approval required',
      },
    })
  }

  // 2. Check free trial
  const trialEndsAt = labour.labourProfile?.trialEndsAt
  const now = new Date()
  if (trialEndsAt && new Date(trialEndsAt) > now) {
    return sendSuccess(res, {
      data: {
        hasAccess: true,
        reason: 'free_trial',
        message: 'Free trial active',
        trialEndsAt,
        daysRemaining: Math.ceil((new Date(trialEndsAt) - now) / (1000 * 60 * 60 * 24)),
      },
    })
  }

  // 3. If subscription is disabled globally, allow access
  if (!isSubscriptionEnabled) {
    return sendSuccess(res, {
      data: {
        hasAccess: true,
        reason: 'subscription_disabled',
        message: 'Subscription feature is not active',
      },
    })
  }

  // 4. Check today's subscription
  const today = getTodayIST()
  const subscription = await UserSubscription.findOne({ 
    labour: labour.id, 
    status: 'active',
    date: { $lte: today },
    endDate: { $gte: today }
  })

  if (subscription) {
    const withinWindow = currentHour >= startHour && currentHour < endHour
    return sendSuccess(res, {
      data: {
        hasAccess: true,
        reason: 'subscription_active',
        message: withinWindow ? 'Subscription active and within window' : 'Subscription active but outside window',
        withinWindow,
        subscription,
        startHour,
        endHour,
      },
    })
  }

  // 5. No access — trial ended, no subscription
  return sendSuccess(res, {
    data: {
      hasAccess: false,
      reason: 'subscription_required',
      message: 'Daily subscription required',
      startHour,
      endHour,
      price: settings?.dailySubscriptionPrice || 19,
      canPurchaseNow: currentHour >= startHour && currentHour < endHour,
    },
  })
})

export const getActiveSubscriptionPlans = asyncHandler(async (req, res) => {
  const plans = await SubscriptionPlan.find({ isActive: true }).sort({ durationDays: 1 }).lean()
  return sendSuccess(res, { data: { plans } })
})

/** GET /user-subscriptions/status — is the daily-subscription feature switched on by the admin? */
export const getSubscriptionStatus = asyncHandler(async (_req, res) => {
  const settings = await SystemSetting.findOne({ configKey: 'master_config' }).select('isUserSubscriptionEnabled').lean()
  return sendSuccess(res, { data: { enabled: Boolean(settings?.isUserSubscriptionEnabled) } })
})
