import { Router } from 'express'
import { body } from 'express-validator'
import { protect, restrictTo } from '../middleware/auth.js'
import { validateRequest } from '../middleware/validateRequest.js'
import { USER_ROLES } from '../constants/roles.js'
import * as wallet from '../controllers/walletController.js'

const router = Router()

router.use(protect)

// Customers, Contractors, and Labourers can view their own wallet & transaction ledger
router.get('/me', restrictTo(USER_ROLES.LABOUR, USER_ROLES.CONTRACTOR, USER_ROLES.CUSTOMER), wallet.getMyWallet)

router.get(
  '/earnings-summary',
  restrictTo(USER_ROLES.LABOUR, USER_ROLES.CONTRACTOR),
  wallet.getEarningsSummary,
)

router.post(
  '/clear',
  restrictTo(USER_ROLES.LABOUR, USER_ROLES.CONTRACTOR),
  [
    body('amount').isNumeric().withMessage('Amount is required'),
  ],
  validateRequest,
  wallet.clearAdminDues,
)

router.post(
  '/withdraw',
  restrictTo(USER_ROLES.LABOUR, USER_ROLES.CONTRACTOR),
  [body('amount').isInt({ min: 1 }).withMessage('Withdrawal amount must be a whole number of rupees')],
  validateRequest,
  wallet.requestWithdrawal,
)

router.get(
  '/withdrawals',
  restrictTo(USER_ROLES.LABOUR, USER_ROLES.CONTRACTOR),
  wallet.getMyWithdrawals,
)

router.get(
  '/transactions',
  restrictTo(USER_ROLES.LABOUR, USER_ROLES.CONTRACTOR, USER_ROLES.CUSTOMER),
  wallet.getMyTransactions,
)

router.get('/bonuses', restrictTo(USER_ROLES.LABOUR), wallet.getMyBonuses)

export default router
