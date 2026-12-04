import { PaymentTransaction } from '../models/PaymentTransaction.js'
import { Booking } from '../models/Booking.js'
import { createOrder, verifyPaymentSignature } from '../services/paymentService.js'
import { asyncHandler } from '../utils/asyncHandler.js'
import { HTTP_STATUS, sendError, sendSuccess } from '../utils/apiResponse.js'
import { qualifyReferralsInBackground } from '../services/referralService.js'
import { computeOnlineAssignmentShare, creditEarnings, getCashWalletSettings, rechargeWallet, runInTransaction } from '../services/walletService.js'
import { emitToAdmins, emitToUser } from '../socket.js'
import { USER_ROLES } from '../constants/roles.js'
import { sendNotificationToUser } from '../utils/pushNotificationHelper.js'

/** Paid top-ups of the labour wallet. WALLET_CLEARANCE is the legacy "pay dues" purpose — same behaviour. */
const WALLET_TOPUP_PURPOSES = new Set(['WALLET_RECHARGE', 'WALLET_CLEARANCE'])

export const initPayment = asyncHandler(async (req, res) => {
  const { amount, purpose, bookingId } = req.body

  // Labour app online payments (wallet recharge) are set up but kept off while the
  // Labour app is in App Store review. Set LABOUR_ONLINE_PAYMENTS_ENABLED=true to turn on.
  if (req.user.role === USER_ROLES.LABOUR && process.env.LABOUR_ONLINE_PAYMENTS_ENABLED !== 'true') {
    return sendError(res, {
      message: 'Online payments are not available in the Labour app yet',
      statusCode: HTTP_STATUS.FORBIDDEN,
      code: 'ONLINE_PAYMENTS_DISABLED',
    })
  }

  if (purpose === 'BOOKING' && !bookingId) {
    return sendError(res, { message: 'bookingId is required for BOOKING purpose', statusCode: HTTP_STATUS.BAD_REQUEST })
  }
  if (purpose === 'INVOICE' && !req.body.invoiceId) {
    return sendError(res, { message: 'invoiceId is required for INVOICE purpose', statusCode: HTTP_STATUS.BAD_REQUEST })
  }
  if (purpose === 'SUBSCRIPTION' && !req.body.planId) {
    return sendError(res, { message: 'planId is required for SUBSCRIPTION purpose', statusCode: HTTP_STATUS.BAD_REQUEST })
  }
  if (purpose === 'WORKFORCE_REQUEST' && !req.body.requestId) {
    return sendError(res, { message: 'requestId is required for WORKFORCE_REQUEST purpose', statusCode: HTTP_STATUS.BAD_REQUEST })
  }
  if (purpose === 'WALLET_RECHARGE') {
    if (req.user.role !== USER_ROLES.LABOUR) {
      return sendError(res, { message: 'Only labour accounts can recharge a wallet', statusCode: HTTP_STATUS.FORBIDDEN })
    }
    const { minRecharge, maxRecharge } = await getCashWalletSettings()
    const value = Number(amount)
    if (!Number.isInteger(value) || value < minRecharge || value > maxRecharge) {
      return sendError(res, {
        message: `Recharge amount must be a whole number between ₹${minRecharge} and ₹${maxRecharge}`,
        statusCode: HTTP_STATUS.BAD_REQUEST,
        code: 'INVALID_RECHARGE_AMOUNT',
      })
    }
  }

  const numericAmount = Math.max(1, Math.round(Number(amount) || 0))

  // Generate Razorpay Order
  const receiptId = `rcpt_${req.user._id.toString().slice(-4)}_${Date.now().toString().slice(-4)}`
  const order = await createOrder(numericAmount, 'INR', receiptId)

  // Record Transaction intent
  const pTx = await PaymentTransaction.create({
    userId: req.user._id,
    bookingId: purpose === 'BOOKING' ? bookingId : undefined,
    invoiceId: purpose === 'INVOICE' ? req.body.invoiceId : undefined,
    planId: purpose === 'SUBSCRIPTION' ? req.body.planId : undefined,
    requestId: purpose === 'WORKFORCE_REQUEST' ? req.body.requestId : undefined,
    razorpayOrderId: order.id,
    amount: numericAmount,
    purpose,
    status: 'CREATED'
  })

  // keyId lets the app open checkout with the key that matches the server secret (live vs test)
  return sendSuccess(res, { data: { order, keyId: process.env.RAZORPAY_KEY_ID, paymentTransactionId: pTx._id } })
})

export const verifyPayment = asyncHandler(async (req, res) => {
  const { razorpayOrderId, razorpayPaymentId, razorpaySignature } = req.body

  const pTx = await PaymentTransaction.findOne({ razorpayOrderId })
  if (!pTx) {
    return sendError(res, { message: 'Payment transaction not found', statusCode: HTTP_STATUS.NOT_FOUND })
  }

  const isValid = verifyPaymentSignature(razorpayOrderId, razorpayPaymentId, razorpaySignature)

  if (!isValid) {
    // Never downgrade a payment that was already captured
    if (pTx.status !== 'CAPTURED') {
      pTx.status = 'FAILED'
      await pTx.save()
    }
    return sendError(res, { message: 'Payment verification failed', statusCode: HTTP_STATUS.BAD_REQUEST })
  }

  const claim = (session) =>
    PaymentTransaction.findOneAndUpdate(
      { _id: pTx._id, status: { $ne: 'CAPTURED' } },
      { $set: { status: 'CAPTURED', razorpayPaymentId, razorpaySignature } },
      { new: true, session },
    )

  // Wallet top-up: capture + credit atomically, so a replayed verify can never credit twice
  if (WALLET_TOPUP_PURPOSES.has(pTx.purpose)) {
    if (String(pTx.userId) !== String(req.user._id)) {
      return sendError(res, { message: 'This payment belongs to another account', statusCode: HTTP_STATUS.FORBIDDEN })
    }
    const credited = await runInTransaction(async (session) => {
      const claimed = await claim(session)
      if (!claimed) return null
      const { summary } = await rechargeWallet({ userId: pTx.userId, amount: pTx.amount, referenceId: pTx._id, session })
      return { claimed, summary }
    })
    if (credited) {
      emitToUser(pTx.userId, 'WALLET_UPDATED', {
        reason: 'wallet_recharge',
        amount: pTx.amount,
        paymentTransactionId: String(pTx._id),
      })
      emitToAdmins('ADMIN_WALLETS_UPDATED', {
        userId: pTx.userId,
        reason: 'wallet_recharge',
        amount: pTx.amount,
      })
      emitToAdmins('ADMIN_BOOKINGS_UPDATED', {
        action: 'dues_cleared',
        userId: pTx.userId,
      })
      sendNotificationToUser(pTx.userId, {
        title: 'Wallet recharged ✅',
        body: `₹${Math.round(pTx.amount)} added to your cash wallet.`,
        data: { type: 'wallet_recharged', url: '/app/wallet' },
      })
    }
    return sendSuccess(res, {
      message: credited ? 'Wallet recharged successfully' : 'Payment already verified',
      data: { pTx: credited?.claimed ?? pTx, walletSummary: credited?.summary ?? null },
    })
  }

  // Claim first so a replayed verify can never run the side effects below twice
  const captured = await claim()
  if (!captured) {
    return sendSuccess(res, { message: 'Payment already verified', data: { pTx } })
  }

  // Handle side-effects based on purpose
  if (pTx.purpose === 'BOOKING' && pTx.bookingId) {
    const booking = await Booking.findById(pTx.bookingId)
    if (booking) {
      const alreadyPaid = booking.paymentStatus === 'PAID'
      booking.paymentStatus = 'PAID'
      await booking.save()

      const jobRef = String(booking._id).slice(-6).toUpperCase()

      // Credit worker payout if booking is already COMPLETED (skipped if paid earlier so worker is never paid twice)
      if (booking.status === 'COMPLETED' && !alreadyPaid) {
         if (booking.assignments && booking.assignments.length > 0) {
           for (const a of booking.assignments) {
             if (a.status === 'COMPLETED' && a.labourId) {
               const lid = typeof a.labourId === 'object' ? a.labourId._id : a.labourId
               const workerShare = computeOnlineAssignmentShare(booking, a)
               if (workerShare > 0) {
                 // Credits recover any outstanding cash-job dues first (Rapido-style single wallet)
                 await creditEarnings({
                   userId: lid,
                   amount: workerShare,
                   context: 'PAYOUT',
                   referenceId: booking._id,
                   description: 'Online Payment Payout for Completed Assignment'
                 })
                 sendNotificationToUser(lid, {
                   title: 'Payment received 💰',
                   body: `₹${workerShare} credited to your wallet for job #${jobRef}.`,
                   data: { type: 'payout_credited', bookingId: String(booking._id), url: '/app/earnings' },
                 })
               }
             }
           }
         } else if (booking.laborId && booking.laborShare > 0) {
           const payoutAmt = Math.round(booking.laborShare)
           await creditEarnings({
             userId: booking.laborId,
             amount: payoutAmt,
             context: 'PAYOUT',
             referenceId: booking._id,
             description: 'Online Payment Payout for Booking'
           })
           sendNotificationToUser(booking.laborId, {
             title: 'Payment received 💰',
             body: `₹${payoutAmt} credited to your wallet for job #${jobRef}.`,
             data: { type: 'payout_credited', bookingId: String(booking._id), url: '/app/earnings' },
           })
         }
         emitToAdmins('ADMIN_WALLETS_UPDATED', { reason: 'online_booking_payout', bookingId: booking._id })
      }

      if (!alreadyPaid) {
        sendNotificationToUser(booking.userId, {
          title: 'Payment successful ✅',
          body: `Online payment of ₹${Math.round(pTx.amount || booking.totalAmount || 0)} confirmed for booking #${jobRef}.`,
          data: { type: 'booking_update', bookingId: String(booking._id), url: '/app/bookings' },
        })
      }

      // Notify customer, labour(s), and admins over socket regardless of whether completed before or after paying
      emitToUser(booking.userId, 'BOOKING_STATUS_UPDATE', { bookingId: booking._id, status: booking.status, bookingStatus: booking.status, paymentStatus: 'PAID' })
      if (booking.laborId) emitToUser(booking.laborId, 'BOOKING_STATUS_UPDATE', { bookingId: booking._id, status: booking.status, bookingStatus: booking.status, paymentStatus: 'PAID' })
      if (booking.assignments && booking.assignments.length > 0) {
        booking.assignments.forEach((a) => {
          const lid = typeof a.labourId === 'object' ? a.labourId._id : a.labourId
          if (lid) {
            emitToUser(lid, 'BOOKING_STATUS_UPDATE', {
              bookingId: booking._id,
              status: a.status,
              bookingStatus: booking.status,
              labourId: String(lid),
              paymentStatus: 'PAID',
            })
          }
        })
      }
      emitToAdmins('ADMIN_BOOKINGS_UPDATED', { bookingId: booking._id, action: 'online_paid', status: booking.status, paymentStatus: 'PAID' })
    }
  } else if (pTx.purpose === 'INVOICE' && pTx.invoiceId) {
    const Invoice = (await import('../models/Invoice.js')).Invoice
    const invoice = await Invoice.findById(pTx.invoiceId)
    if (invoice) {
      invoice.status = 'paid'
      invoice.paidAt = new Date()
      await invoice.save()
    }
  } else if (pTx.purpose === 'SUBSCRIPTION' && pTx.planId) {
    const VendorSubscription = (await import('../models/VendorSubscription.js')).VendorSubscription
    const SubscriptionPlan = (await import('../models/SubscriptionPlan.js')).SubscriptionPlan
    const plan = await SubscriptionPlan.findById(pTx.planId)
    if (plan) {
      const durationLower = plan.duration?.toLowerCase() || ''
      let days = 30
      if (durationLower.includes('year')) days = 365
      else if (durationLower.includes('quarter')) days = 90
      
      await VendorSubscription.create({
        vendor: req.user._id,
        plan: plan._id,
        status: 'active',
        startDate: new Date(),
        endDate: new Date(Date.now() + days * 24 * 60 * 60 * 1000)
      })
    }
  } else if (pTx.purpose === 'WORKFORCE_REQUEST' && pTx.requestId) {
    const WorkforceRequest = (await import('../models/WorkforceRequest.js')).WorkforceRequest
    const Invoice = (await import('../models/Invoice.js')).Invoice
    const Assignment = (await import('../models/Assignment.js')).Assignment
    
    const request = await WorkforceRequest.findById(pTx.requestId)
    if (request) {
      const baseAmount = (request.lines || []).reduce((sum, l) => sum + (l.adminPrice || 500) * (l.quantity || 1), 0)
      
      request.paymentStatus = 'PAID'
      request.status = 'completed'
      request.totalAmount = pTx.amount
      request.platformFee = pTx.amount - baseAmount - (request.taxAmount || 0)
      await request.save()
      
      const { generateInvoiceNumber } = await import('../models/Invoice.js')
      const existingInvoice = await Invoice.findOne({ requestId: request._id, contractorId: request.clientId })
      
      if (!existingInvoice) {
        await Invoice.create({
          invoiceNumber: generateInvoiceNumber(),
          contractorId: request.clientId,
          requestId: request._id,
          projectId: request.projectId,
          type: 'advance',
          status: 'paid',
          paidAt: new Date(),
          total: pTx.amount || 0,
          subtotal: baseAmount || 0,
          gstTotal: request.taxAmount || 0,
          lines: (request.lines || []).map(l => ({
            description: `Booking for ${l.quantity || 1}x Labour`,
            categoryId: l.categoryId,
            billableUnits: l.quantity || 1,
            amount: (l.adminPrice || 500) * (l.quantity || 1)
          }))
        })
      } else {
        await Invoice.updateMany({ requestId: request._id }, { status: 'paid', paidAt: new Date() })
      }
      
      await Assignment.updateMany({ requestId: request._id }, { status: 'COMPLETED' })

      const workerIds = await Assignment.distinct('labourId', { requestId: request._id })
      qualifyReferralsInBackground(request.clientId, ...workerIds)

      if (request.sourceType === 'contractor') {
        const UserSubscription = (await import('../models/UserSubscription.js')).UserSubscription
        const activeSub = await UserSubscription.findOne({ user: request.clientId, status: 'active' })
        if (activeSub) {
          activeSub.bookingsUsed += 1
          await activeSub.save()
        }
      }
    }
  }

  return sendSuccess(res, { message: 'Payment verified successfully', data: { pTx: captured } })
})
