import { useCallback, useEffect, useState } from 'react'
import { motion, AnimatePresence, useReducedMotion } from 'framer-motion'
import { ArrowLeft, ArrowRight, Wallet, CheckCircle2, XCircle, UploadCloud, Landmark, FileText, UserCircle, QrCode, Clock, ShieldCheck, ChevronDown, Sparkles, Home } from 'lucide-react'
import { Link } from 'react-router-dom'
import { bookingsApi } from '../../api/bookingsApi.js'
import { uploadDocument, assetUrlFromUpload } from '../../api/uploadApi.js'
import { withdrawalsApi } from '../../api/withdrawalsApi.js'
import { walletsApi } from '../../api/walletsApi.js'
import { useSelector } from 'react-redux'
import { useSocket } from '../../context/SocketContext.jsx'
import { AppPrimaryButton } from '../../components/app/AppPrimaryButton.jsx'
import { GlassPanel } from '../../components/ui/GlassPanel.jsx'
import { formatInrFromPaise } from '../../lib/labourEarningsFlow.js'
import { formatRupees } from '../../lib/walletLabels.js'
import { isBookingCompletedForWorker } from '../../lib/bookingLabourShare.js'
import { friendlyMessage } from '../../lib/friendlyError.js'

const ACCOUNT_NUMBER_REGEX = /^\d{9,18}$/
const IFSC_REGEX = /^[A-Z]{4}0[A-Z0-9]{6}$/

export function AppEarningsPage() {
  const user = useSelector((state) => state.auth.user)
  const [totalEarnings, setTotalEarnings] = useState(0)
  const [totalCashEarnings, setTotalCashEarnings] = useState(0)
  const [totalRefunds, setTotalRefunds] = useState(0)
  const [totalPaid, setTotalPaid] = useState(0)
  const [rewardsPaise, setRewardsPaise] = useState(0)
  const [maxWithdrawable, setMaxWithdrawable] = useState(0)
  const [withdrawals, setWithdrawals] = useState([])
  const [wallet, setWallet] = useState(null)
  const [loading, setLoading] = useState(true)

  // Form State
  const [withdrawAmount, setWithdrawAmount] = useState('')
  const [accountName, setAccountName] = useState('')
  const [accountNumber, setAccountNumber] = useState('')
  const [confirmAccountNumber, setConfirmAccountNumber] = useState('')
  const [ifscCode, setIfscCode] = useState('')
  const [bankName, setBankName] = useState('')
  const [qrFile, setQrFile] = useState(null)
  const [qrPreview, setQrPreview] = useState('')

  const reduce = useReducedMotion()
  const [submitting, setSubmitting] = useState(false)
  const [success, setSuccess] = useState(false)
  const [submittedRequest, setSubmittedRequest] = useState(null)
  const [detailsExpanded, setDetailsExpanded] = useState(false)
  const [errorMsg, setErrorMsg] = useState('')
  const [liveNotice, setLiveNotice] = useState(null)
  const socket = useSocket()

  const fetchEarnings = useCallback(async (silent = false) => {
    if (!silent) setLoading(true)
    try {
      // Fetch bookings for earnings display
      const bookingsRes = await bookingsApi.getMyBookings().catch(() => null)
      
      const allBookings = bookingsRes?.data?.bookings || bookingsRes?.bookings || bookingsRes || []
      let onlineSum = 0
      let cashSum = 0
      allBookings.forEach(b => {
        if (isBookingCompletedForWorker(b, user?._id)) {
          let share = b.laborShare || b.basePrice || 0
          
          // Bulk booking share split logic
          if (b.assignments && b.assignments.length > 0) {
            if (b.contractorInfo?.services?.length > 0) {
              let subTotal = 0
              b.contractorInfo.services.forEach(s => {
                subTotal += (s.price || 0) * (b.hours || 1) * (s.quantity || 1)
              })
              const ratio = subTotal > 0 ? (b.laborShare || 0) / subTotal : 0
              
              let availableServices = []
              b.contractorInfo.services.forEach(s => {
                const sShare = (s.price || 0) * (b.hours || 1) * ratio
                for (let i = 0; i < (s.quantity || 1); i++) {
                  availableServices.push({ serviceId: String(s.serviceId?._id || s.serviceId), share: sShare, assigned: false })
                }
              })

              b.assignments.forEach(a => {
                const labour = a.labourId;
                if (!labour) return;
                const labServiceIds = [
                  ...(labour.serviceIds || []),
                  ...(labour.labourProfile?.serviceIds || [])
                ].map(id => String(id));
                let matchedService = availableServices.find(as => !as.assigned && labServiceIds.includes(as.serviceId));
                if (!matchedService) matchedService = availableServices.find(as => !as.assigned);
                if (matchedService) {
                  matchedService.assigned = true;
                  matchedService.labourIdStr = String(labour._id || labour);
                }
              })
              
              const myService = availableServices.find(as => as.labourIdStr === String(user?._id));
              if (myService) {
                share = myService.share;
              } else {
                share = b.laborShare / b.assignments.length;
              }
            } else {
              const mainLabId = typeof b.laborId === 'object' ? b.laborId?._id : b.laborId
              if (String(mainLabId) !== String(user?._id) && !b.acceptedLabourIds?.includes(user?._id)) {
                share = 0
              }
            }
          }

          if (b.paymentMethod === 'CASH') {
            cashSum += share * 100
          } else {
            onlineSum += share * 100 
          }
        }
      })

      // Refunds, bonuses, referral rewards and the withdrawable amount come from the wallet ledger
      const summaryRes = await walletsApi.getEarningsSummary().catch(() => null)
      const summary = summaryRes?.data?.earnings || {}
      const refundAmountPaise = summary.refundsPaise || 0
      onlineSum += refundAmountPaise

      setTotalRefunds(refundAmountPaise)
      setTotalEarnings(onlineSum)
      setTotalCashEarnings(cashSum)
      setRewardsPaise((summary.bonusPaise || 0) + (summary.referralPaise || 0))

      // Fetch withdrawal history
      const withdrawalsRes = await withdrawalsApi.getWithdrawals().catch(() => null)
      const wList = withdrawalsRes?.data?.requests || withdrawalsRes?.requests || []
      setWithdrawals(wList)
      
      const paid = wList
        .filter(w => w.status === 'APPROVED')
        .reduce((acc, curr) => acc + (curr.amount || 0), 0)

      setTotalPaid(paid)

      // Server-side limit: earnings + bonuses − cash-job dues, with pending requests already held back
      setMaxWithdrawable(Math.max(0, Math.round((summary.availablePaise || 0) / 100)))

      const walletRes = await walletsApi.getMyWallet().catch(() => null)
      setWallet(walletRes?.data || null)

    } catch (err) {
      console.error('Failed to load wallet data:', err)
    } finally {
      if (!silent) setLoading(false)
    }
  }, [])

  useEffect(() => {
    fetchEarnings()
  }, [fetchEarnings])

  useEffect(() => {
    if (!socket) return
    const handleWithdrawalUpdate = (payload) => {
      fetchEarnings(true)
      if (!payload?.deleted && (payload?.status === 'APPROVED' || payload?.status === 'REJECTED')) {
        setLiveNotice({
          status: payload.status,
          amount: payload.amount,
          adminRemarks: payload.adminRemarks || '',
        })
      }
    }
    const handleWalletUpdate = () => {
      fetchEarnings(true)
    }
    const handleNotification = (notification) => {
      const notifType = notification?.type || notification?.data?.type
      if (notifType === 'withdrawal_status') {
        fetchEarnings(true)
      }
    }
    socket.on('WITHDRAWAL_STATUS_UPDATE', handleWithdrawalUpdate)
    socket.on('WALLET_UPDATED', handleWalletUpdate)
    socket.on('NOTIFICATION_NEW', handleNotification)
    return () => {
      socket.off('WITHDRAWAL_STATUS_UPDATE', handleWithdrawalUpdate)
      socket.off('WALLET_UPDATED', handleWalletUpdate)
      socket.off('NOTIFICATION_NEW', handleNotification)
    }
  }, [socket, fetchEarnings])

  useEffect(() => {
    const handleVisibility = () => {
      if (document.visibilityState === 'visible') {
        fetchEarnings(true)
      }
    }
    document.addEventListener('visibilitychange', handleVisibility)
    return () => document.removeEventListener('visibilitychange', handleVisibility)
  }, [fetchEarnings])

  const handleQrUpload = (e) => {
    const file = e.target.files?.[0]
    if (file) {
      setQrFile(file)
      setQrPreview(URL.createObjectURL(file))
    }
  }

  const handleSubmit = async (e) => {
    e.preventDefault()
    setErrorMsg('')
    setSubmitting(true)

    try {
      const cleanName = accountName.trim()
      const cleanBankName = bankName.trim()
      const cleanAcc = accountNumber.replace(/\D/g, '')
      const cleanConfirmAcc = confirmAccountNumber.replace(/\D/g, '')
      const cleanIfsc = ifscCode.replace(/[^a-zA-Z0-9]/g, '').toUpperCase()

      if (!cleanName || !cleanAcc || !cleanConfirmAcc || !cleanIfsc || !cleanBankName) {
        throw new Error('Please fill in all bank details.')
      }
      if (!ACCOUNT_NUMBER_REGEX.test(cleanAcc)) {
        throw new Error('Enter a valid bank account number (9 to 18 digits, numbers only).')
      }
      if (cleanAcc !== cleanConfirmAcc) {
        throw new Error('The entered account numbers do not match. Please verify and try again.')
      }
      if (!IFSC_REGEX.test(cleanIfsc)) {
        throw new Error('Enter a valid 11-character IFSC code (e.g. SBIN0001234).')
      }

      const numAmount = Number(withdrawAmount)
      if (!numAmount || numAmount <= 0) {
        throw new Error('Please enter a valid withdrawal amount.')
      }
      if (numAmount > maxWithdrawable) {
        throw new Error(`You can only withdraw up to ₹${maxWithdrawable}. (Any pending requests are deducted from your max withdrawable limit)`)
      }

      let qrCodeUrl = qrPreview
      if (qrFile) {
        const uploadRes = await uploadDocument(qrFile, 'kyc-documents')
        qrCodeUrl = assetUrlFromUpload(uploadRes)
      }

      const payload = {
        amount: numAmount, 
        bankDetails: {
          accountNumber: cleanAcc,
          ifscCode: cleanIfsc,
          accountHolderName: cleanName,
          bankName: cleanBankName,
          qrCodeUrl: qrCodeUrl
        }
      }

      const res = await withdrawalsApi.createWithdrawal(payload)
      const createdReq = res?.data?.request || null
      setSubmittedRequest({
        id: createdReq?._id || '',
        amount: numAmount,
        bankName: cleanBankName,
        accountHolderName: cleanName,
        accountNumber: cleanAcc,
        ifscCode: cleanIfsc,
        createdAt: createdReq?.createdAt || new Date().toISOString(),
      })
      setDetailsExpanded(false)
      setWithdrawAmount('')
      setSuccess(true)
    } catch (err) {
      setErrorMsg(friendlyMessage(err, { fallback: 'Failed to submit request' }))
    } finally {
      setSubmitting(false)
    }
  }

  if (success) {
    const maskedAcc = submittedRequest?.accountNumber
      ? `••••${submittedRequest.accountNumber.slice(-4)}`
      : ''
    const reqAmount = Number(submittedRequest?.amount || 0)
    const refShort = submittedRequest?.id ? `#${String(submittedRequest.id).slice(-6).toUpperCase()}` : null

    return (
      <div className="flex min-h-[72vh] flex-col items-center justify-center px-2 py-6 pb-16">
        <motion.div
          initial={reduce ? false : { opacity: 0, y: 20, scale: 0.96 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          transition={{ type: 'spring', stiffness: 260, damping: 24 }}
          className="relative w-full max-w-md overflow-hidden rounded-[2rem] border border-slate-200/90 bg-white p-6 shadow-[0_24px_60px_-20px_rgba(15,23,42,0.18)]"
        >
          {/* Ambient glow */}
          <div className="pointer-events-none absolute -top-20 left-1/2 h-44 w-72 -translate-x-1/2 rounded-full bg-emerald-400/20 blur-3xl" aria-hidden />

          {/* Animated SVG Check + Burst Particles */}
          <div className="relative mx-auto flex h-28 w-28 items-center justify-center">
            {!reduce && (
              <>
                <motion.span
                  className="absolute inset-2 rounded-full bg-emerald-400/25"
                  initial={{ scale: 0.6, opacity: 0.8 }}
                  animate={{ scale: [1, 1.45, 1.55], opacity: [0.6, 0.15, 0] }}
                  transition={{ duration: 1.8, repeat: Infinity, ease: 'easeOut' }}
                  aria-hidden
                />
                {[0, 60, 120, 180, 240, 300].map((deg, idx) => (
                  <motion.span
                    key={deg}
                    className={`absolute h-2 w-2 rounded-full ${idx % 2 === 0 ? 'bg-emerald-400' : 'bg-brand'}`}
                    initial={{ scale: 0, x: 0, y: 0, opacity: 1 }}
                    animate={{
                      scale: [0, 1.2, 0],
                      x: Math.cos((deg * Math.PI) / 180) * 52,
                      y: Math.sin((deg * Math.PI) / 180) * 52,
                      opacity: [0, 1, 0],
                    }}
                    transition={{ duration: 0.9, delay: 0.15 + idx * 0.04, ease: 'easeOut' }}
                    aria-hidden
                  />
                ))}
              </>
            )}

            <motion.div
              initial={reduce ? false : { scale: 0.4, rotate: -15 }}
              animate={{ scale: 1, rotate: 0 }}
              transition={{ type: 'spring', stiffness: 320, damping: 18, delay: 0.05 }}
              className="relative flex h-20 w-20 items-center justify-center rounded-full bg-linear-to-br from-emerald-500 to-teal-600 shadow-xl shadow-emerald-500/30 ring-4 ring-emerald-100"
            >
              <svg className="h-10 w-10 text-white" viewBox="0 0 24 24" fill="none" aria-hidden>
                <motion.path
                  d="M5 13l4 4L19 7"
                  stroke="currentColor"
                  strokeWidth="3"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  initial={reduce ? { pathLength: 1 } : { pathLength: 0 }}
                  animate={{ pathLength: 1 }}
                  transition={{ duration: 0.45, delay: 0.2, ease: 'easeOut' }}
                />
              </svg>
            </motion.div>
          </div>

          {/* Title + Requested Amount */}
          <motion.div
            initial={reduce ? false : { opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: 0.2 }}
            className="text-center"
          >
            <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-3 py-1 text-[11px] font-extrabold uppercase tracking-wider text-emerald-700 ring-1 ring-emerald-200/80">
              <Sparkles className="h-3 w-3" aria-hidden />
              Payout Requested {refShort ? `· ${refShort}` : ''}
            </span>
            <h2 className="mt-3 text-2xl font-black tracking-tight text-slate-900">Request Sent!</h2>
            <motion.p
              initial={reduce ? false : { scale: 0.9, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              transition={{ delay: 0.28, type: 'spring', stiffness: 260, damping: 20 }}
              className="mt-2 font-mono text-3xl font-black tabular-nums text-brand"
            >
              ₹{reqAmount.toLocaleString('en-IN')}
            </motion.p>
            <p className="mt-1.5 text-xs font-medium leading-relaxed text-slate-500">
              Your payout request has been queued for verification and transfer to{' '}
              <span className="font-bold text-slate-700">
                {submittedRequest?.bankName || 'your bank'} {maskedAcc ? `(${maskedAcc})` : ''}
              </span>
              .
            </p>
          </motion.div>

          {/* Animated 3-step Live Payout Progress */}
          <motion.div
            initial={reduce ? false : { opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: 0.32 }}
            className="mt-5 rounded-2xl border border-slate-100 bg-slate-50/80 p-4"
          >
            <ol className="space-y-3">
              {[
                {
                  title: 'Request Submitted',
                  sub: 'Locked & recorded safely',
                  state: 'done',
                },
                {
                  title: 'Admin Verification',
                  sub: 'Usually approved quickly',
                  state: 'active',
                },
                {
                  title: 'Bank Account Credit',
                  sub: submittedRequest?.ifscCode ? `IFSC ${submittedRequest.ifscCode}` : 'Transferred via IMPS/NEFT',
                  state: 'pending',
                },
              ].map((step, i) => (
                <motion.li
                  key={step.title}
                  initial={reduce ? false : { opacity: 0, x: -10 }}
                  animate={{ opacity: 1, x: 0 }}
                  transition={{ delay: 0.36 + i * 0.08 }}
                  className="flex items-center gap-3"
                >
                  {step.state === 'done' ? (
                    <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-emerald-500 text-white shadow-sm">
                      <CheckCircle2 className="h-4 w-4" aria-hidden />
                    </span>
                  ) : step.state === 'active' ? (
                    <span className="relative flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-amber-100 text-amber-700 ring-2 ring-amber-300/70">
                      {!reduce && (
                        <span className="absolute inset-0 animate-ping rounded-full bg-amber-400/35" aria-hidden />
                      )}
                      <Clock className="relative h-3.5 w-3.5" aria-hidden />
                    </span>
                  ) : (
                    <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-slate-200/80 text-slate-500">
                      <Landmark className="h-3.5 w-3.5" aria-hidden />
                    </span>
                  )}
                  <div className="min-w-0 flex-1">
                    <p className={`text-xs font-extrabold ${step.state === 'pending' ? 'text-slate-400' : 'text-slate-800'}`}>
                      {step.title}
                    </p>
                    <p className="text-[11px] font-medium text-slate-500">{step.sub}</p>
                  </div>
                  <span
                    className={`rounded-full px-2 py-0.5 text-[10px] font-extrabold uppercase ${
                      step.state === 'done'
                        ? 'bg-emerald-100 text-emerald-700'
                        : step.state === 'active'
                          ? 'bg-amber-100 text-amber-800'
                          : 'bg-slate-200/70 text-slate-500'
                    }`}
                  >
                    {step.state === 'done' ? 'Done' : step.state === 'active' ? 'In Review' : 'Next'}
                  </span>
                </motion.li>
              ))}
            </ol>
          </motion.div>

          {/* Interactive Collapsible Transfer Details */}
          <div className="mt-3">
            <button
              type="button"
              onClick={() => setDetailsExpanded((v) => !v)}
              className="flex w-full items-center justify-between rounded-xl border border-slate-200/80 bg-white px-3.5 py-2.5 text-xs font-bold text-slate-700 transition hover:bg-slate-50"
            >
              <span className="flex items-center gap-1.5">
                <ShieldCheck className="h-4 w-4 text-brand" aria-hidden />
                Transfer Details
              </span>
              <ChevronDown
                className={`h-4 w-4 text-slate-400 transition-transform duration-200 ${detailsExpanded ? 'rotate-180' : ''}`}
                aria-hidden
              />
            </button>
            <AnimatePresence initial={false}>
              {detailsExpanded && (
                <motion.div
                  initial={{ height: 0, opacity: 0 }}
                  animate={{ height: 'auto', opacity: 1 }}
                  exit={{ height: 0, opacity: 0 }}
                  transition={{ duration: 0.22 }}
                  className="overflow-hidden"
                >
                  <div className="mt-2 space-y-2 rounded-xl border border-slate-100 bg-slate-50 px-3.5 py-3 text-xs">
                    <div className="flex justify-between gap-2">
                      <span className="text-slate-500">Account Holder</span>
                      <span className="font-bold text-slate-900">{submittedRequest?.accountHolderName || '—'}</span>
                    </div>
                    <div className="flex justify-between gap-2">
                      <span className="text-slate-500">Bank Name</span>
                      <span className="font-bold text-slate-900">{submittedRequest?.bankName || '—'}</span>
                    </div>
                    <div className="flex justify-between gap-2">
                      <span className="text-slate-500">Account Number</span>
                      <span className="font-mono font-bold text-slate-900">{maskedAcc || '—'}</span>
                    </div>
                    <div className="flex justify-between gap-2">
                      <span className="text-slate-500">IFSC Code</span>
                      <span className="font-mono font-bold text-slate-900">{submittedRequest?.ifscCode || '—'}</span>
                    </div>
                  </div>
                </motion.div>
              )}
            </AnimatePresence>
          </div>

          {/* Interactive Actions */}
          <div className="mt-5 flex gap-2.5">
            <Link
              to="/app"
              className="flex items-center justify-center gap-1.5 rounded-2xl border border-slate-200 bg-white px-4 py-3 text-xs font-extrabold text-slate-700 transition hover:bg-slate-50 active:scale-[0.98]"
            >
              <Home className="h-4 w-4" aria-hidden />
              Home
            </Link>
            <button
              type="button"
              onClick={() => {
                setSuccess(false)
                fetchEarnings()
              }}
              className="flex flex-1 items-center justify-center gap-2 rounded-2xl bg-brand py-3 text-xs font-extrabold text-white shadow-lg shadow-brand/25 transition hover:bg-brand/90 active:scale-[0.98]"
            >
              <Wallet className="h-4 w-4" aria-hidden />
              Back to Wallet
            </button>
          </div>
        </motion.div>
      </div>
    )
  }

  return (
    <div className="space-y-6 pb-8">
      <section className="relative -mx-4 px-4 pb-1">
        <motion.div
          initial={{ opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.4 }}
          className="relative overflow-hidden rounded-[1.65rem] border border-white/15 bg-linear-to-br from-blue-900 via-slate-900 to-slate-950 text-white shadow-[0_22px_48px_-20px_rgba(0,0,0,0.55)]"
        >
          <div
            className="pointer-events-none absolute inset-0 bg-[url('https://images.unsplash.com/photo-1579621970563-ebec7560ff3e?w=800&q=60')] bg-cover bg-center opacity-20"
            aria-hidden
          />
          <div className="pointer-events-none absolute inset-0 bg-linear-to-br from-slate-950/85 via-slate-900/80 to-brand/20" aria-hidden />

          <div className="relative p-5 sm:p-6">
            <div className="flex items-start gap-3">
              <Link
                to="/app"
                className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-white/25 bg-white/10 backdrop-blur-sm transition hover:bg-white/20"
                aria-label="Back to home"
              >
                <ArrowLeft className="h-5 w-5" aria-hidden />
              </Link>
              <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-blue-600/20 ring-1 ring-blue-400/30">
                <Wallet className="h-5 w-5 text-blue-200" aria-hidden />
              </span>
              <div className="min-w-0 flex-1 pt-0.5">
                <p className="text-[10px] font-bold uppercase tracking-[0.14em] text-white/55">Account</p>
                <h1 className="text-xl font-extrabold tracking-tight">Earnings & Withdraw</h1>
              </div>
            </div>

            <div className="mt-6 grid grid-cols-4 gap-2 divide-x divide-white/20 rounded-2xl bg-black/20 p-3 backdrop-blur-md border border-white/10">
              <div className="flex flex-col items-center">
                <p className="text-[10px] font-bold uppercase tracking-wider text-blue-200 text-center">Online<br/>Earning</p>
                {loading ? (
                  <div className="mt-1 h-6 w-12 animate-pulse rounded bg-white/10"></div>
                ) : (
                  <p className="mt-1 font-mono text-base font-black tracking-tight text-white">
                    {formatInrFromPaise(totalEarnings)}
                  </p>
                )}
                {!loading && totalRefunds > 0 ? (
                  <p className="mt-0.5 text-[9px] font-medium text-blue-200/70">incl. {formatInrFromPaise(totalRefunds)} refunds</p>
                ) : null}
              </div>
              
              <div className="flex flex-col items-center px-1">
                <p className="text-[10px] font-bold uppercase tracking-wider text-blue-200 text-center">Total<br/>Paid</p>
                {loading ? (
                  <div className="mt-1 h-6 w-12 animate-pulse rounded bg-white/10"></div>
                ) : (
                  <p className="mt-1 font-mono text-base font-black tracking-tight text-blue-400">
                    {formatRupees(totalPaid)}
                  </p>
                )}
              </div>
              
              <div className="flex flex-col items-center px-1">
                <p className="text-[10px] font-bold uppercase tracking-wider text-blue-200 text-center">Bonus &amp;<br/>Rewards</p>
                {loading ? (
                  <div className="mt-1 h-6 w-12 animate-pulse rounded bg-white/10"></div>
                ) : (
                  <p className="mt-1 font-mono text-base font-black tracking-tight text-purple-300">
                    {formatRupees(rewardsPaise / 100)}
                  </p>
                )}
              </div>

              <div className="flex flex-col items-center">
                <p className="text-[10px] font-bold uppercase tracking-wider text-blue-200 text-center">With-<br/>drawable</p>
                {loading ? (
                  <div className="mt-1 h-6 w-12 animate-pulse rounded bg-white/10"></div>
                ) : (
                  <p className="mt-1 font-mono text-base font-black tracking-tight text-amber-400">
                    {formatRupees(maxWithdrawable)}
                  </p>
                )}
              </div>
            </div>
            
            {/* Cash Earnings Section */}
            <div className="mt-3 rounded-2xl bg-black/20 p-3 border border-white/10 backdrop-blur-md">
              <div className="flex items-center justify-between mb-2">
                <div>
                  <p className="text-[10px] font-bold uppercase tracking-wider text-amber-200">Total Cash Booking Earning</p>
                  {loading ? (
                    <div className="mt-1 h-6 w-16 animate-pulse rounded bg-white/10"></div>
                  ) : (
                    <p className="mt-1 font-mono text-xl font-black tracking-tight text-amber-400">
                      {formatInrFromPaise(totalCashEarnings)}
                    </p>
                  )}
                </div>
              </div>

              {/* Stats Row */}
              <div className="mt-3 grid grid-cols-2 gap-4 border-t border-white/10 pt-3">
                <div>
                  <p className="text-[10px] font-bold uppercase tracking-wider text-blue-200">Total Earned</p>
                  {loading ? (
                    <div className="mt-1 h-6 w-20 animate-pulse rounded bg-white/10"></div>
                  ) : (
                    <p className="mt-1 font-mono text-lg font-black tracking-tight text-white">
                      {formatRupees(totalEarnings / 100)}
                    </p>
                  )}
                </div>
                <div>
                  <p className="text-[10px] font-bold uppercase tracking-wider text-emerald-200">Withdrawn</p>
                  {loading ? (
                    <div className="mt-1 h-6 w-16 animate-pulse rounded bg-white/10"></div>
                  ) : (
                    <p className="mt-1 font-mono text-lg font-black tracking-tight text-emerald-400">
                      {formatRupees(totalPaid)}
                    </p>
                  )}
                </div>
              </div>
            </div>
              
              {!loading && wallet?.summary ? (
                <Link
                  to={wallet.summary.outstandingDues > 0 ? `/app/wallet?recharge=${Math.ceil(wallet.summary.outstandingDues)}` : '/app/wallet'}
                  className={`mt-2 flex items-center justify-between gap-3 rounded-xl p-3 border shadow-inner transition hover:bg-white/5 ${
                    wallet.summary.outstandingDues > 0
                      ? 'bg-linear-to-br from-rose-500/10 to-rose-900/20 border-rose-500/20'
                      : 'bg-black/20 border-white/10'
                  }`}
                >
                  <div className="min-w-0 flex-1">
                    <p className="text-[11px] font-extrabold uppercase tracking-widest text-blue-200 truncate">Cash wallet</p>
                    <p className={`mt-1 font-mono text-xl font-black tracking-tight ${wallet.summary.balance < 0 ? 'text-rose-400' : 'text-white'}`}>
                      {formatRupees(wallet.summary.balance)}
                    </p>
                    <p className="mt-0.5 text-[10px] font-medium text-white/60 truncate">
                      {wallet.summary.outstandingDues > 0
                        ? `You owe ${formatRupees(wallet.summary.outstandingDues)} in cash-job fees`
                        : wallet.cashWallet?.canTakeCashJobs
                          ? 'Cash jobs on · platform fee is deducted from here'
                          : 'Recharge to clear dues and continue'}
                    </p>
                  </div>
                  <span className="inline-flex shrink-0 items-center gap-1 rounded-xl bg-linear-to-b from-blue-500 to-blue-600 px-4 py-2 text-sm font-extrabold text-white shadow-lg shadow-blue-500/20 ring-1 ring-white/10">
                    {wallet.summary.outstandingDues > 0 ? 'Recharge' : 'Wallet'}
                    <ArrowRight className="h-4 w-4" aria-hidden />
                  </span>
                </Link>
              ) : null}
            </div>
          </motion.div>
        </section>

      <motion.div
        initial={{ opacity: 0, y: 10 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ delay: 0.1 }}
        className="px-1"
      >
        {liveNotice && (
          <div
            className={`mb-4 flex items-start justify-between gap-3 rounded-2xl border p-3.5 text-sm shadow-sm ${
              liveNotice.status === 'APPROVED'
                ? 'border-emerald-200 bg-emerald-50 text-emerald-900'
                : 'border-rose-200 bg-rose-50 text-rose-900'
            }`}
          >
            <div className="flex items-start gap-2.5">
              {liveNotice.status === 'APPROVED' ? (
                <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" aria-hidden />
              ) : (
                <XCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-600" aria-hidden />
              )}
              <div>
                <p className="font-bold">
                  {liveNotice.status === 'APPROVED'
                    ? `Withdrawal of ${formatRupees(liveNotice.amount)} approved`
                    : `Withdrawal of ${formatRupees(liveNotice.amount)} rejected — balance restored`}
                </p>
                {liveNotice.adminRemarks ? (
                  <p className="mt-0.5 text-xs opacity-90">Reason: {liveNotice.adminRemarks}</p>
                ) : null}
              </div>
            </div>
            <button
              type="button"
              onClick={() => setLiveNotice(null)}
              className="rounded-lg px-2 py-0.5 text-xs font-bold opacity-70 hover:opacity-100"
            >
              Dismiss
            </button>
          </div>
        )}

        <div className="flex items-center justify-between">
          <div>
            <h2 className="text-lg font-bold text-slate-900">Request Withdrawal</h2>
            <p className="mt-1 text-sm text-slate-500">Provide your bank or UPI details to receive your earnings.</p>
          </div>
        </div>

        {errorMsg && (
          <div className="mt-4 rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm font-semibold text-rose-700">
            {errorMsg}
          </div>
        )}

        <form onSubmit={handleSubmit} className="mt-6 space-y-5">
          <GlassPanel className="space-y-4 border-slate-200/80 p-5 shadow-sm">
            
            <div>
              <label className="mb-1.5 flex items-center gap-2 text-sm font-bold text-slate-700">
                <Wallet className="h-4 w-4 text-brand" /> Amount to Withdraw (Max ₹{maxWithdrawable})
              </label>
              <div className="relative">
                <span className="absolute left-4 top-1/2 -translate-y-1/2 font-bold text-slate-500">₹</span>
                <input
                  required
                  type="number"
                  min="1"
                  max={maxWithdrawable}
                  value={withdrawAmount}
                  onChange={(e) => setWithdrawAmount(e.target.value)}
                  placeholder={`Enter up to ${maxWithdrawable}`}
                  className="w-full rounded-xl border border-slate-200 bg-slate-50/50 py-3 pl-8 pr-4 text-sm font-medium outline-none transition focus:border-brand focus:bg-white focus:ring-4 focus:ring-brand/10"
                />
              </div>
            </div>

            <div>
              <label className="mb-1.5 flex items-center gap-2 text-sm font-bold text-slate-700">
                <UserCircle className="h-4 w-4 text-brand" /> Account Name
              </label>
              <input
                required
                type="text"
                value={accountName}
                onChange={(e) => setAccountName(e.target.value)}
                placeholder="Name on bank account"
                className="w-full rounded-xl border border-slate-200 bg-slate-50/50 px-4 py-3 text-sm font-medium outline-none transition focus:border-brand focus:bg-white focus:ring-4 focus:ring-brand/10"
              />
            </div>

            <div>
              <label className="mb-1.5 flex items-center gap-2 text-sm font-bold text-slate-700">
                <Landmark className="h-4 w-4 text-brand" /> Bank Name
              </label>
              <input
                required
                type="text"
                value={bankName}
                onChange={(e) => setBankName(e.target.value)}
                placeholder="e.g. State Bank of India"
                className="w-full rounded-xl border border-slate-200 bg-slate-50/50 px-4 py-3 text-sm font-medium outline-none transition focus:border-brand focus:bg-white focus:ring-4 focus:ring-brand/10"
              />
            </div>

            <div>
              <label className="mb-1.5 flex items-center gap-2 text-sm font-bold text-slate-700">
                <FileText className="h-4 w-4 text-brand" /> Account Number
              </label>
              <input
                required
                type="text"
                inputMode="numeric"
                maxLength={18}
                pattern="\d{9,18}"
                value={accountNumber}
                onChange={(e) => setAccountNumber(e.target.value.replace(/\D/g, '').slice(0, 18))}
                placeholder="Enter 9–18 digit account number"
                className="w-full rounded-xl border border-slate-200 bg-slate-50/50 px-4 py-3 font-mono text-sm font-medium outline-none transition focus:border-brand focus:bg-white focus:ring-4 focus:ring-brand/10"
              />
              {accountNumber && !ACCOUNT_NUMBER_REGEX.test(accountNumber) ? (
                <p className="mt-1 text-[11px] font-semibold text-rose-600">Must be 9 to 18 digits (numbers only)</p>
              ) : (
                <p className="mt-1 text-[11px] font-medium text-slate-400">9–18 digits, numbers only</p>
              )}
            </div>

            <div>
              <label className="mb-1.5 flex items-center gap-2 text-sm font-bold text-slate-700">
                <FileText className="h-4 w-4 text-brand" /> Confirm Account Number
              </label>
              <input
                required
                type="text"
                inputMode="numeric"
                maxLength={18}
                pattern="\d{9,18}"
                value={confirmAccountNumber}
                onChange={(e) => setConfirmAccountNumber(e.target.value.replace(/\D/g, '').slice(0, 18))}
                placeholder="Re-enter account number"
                className="w-full rounded-xl border border-slate-200 bg-slate-50/50 px-4 py-3 font-mono text-sm font-medium outline-none transition focus:border-brand focus:bg-white focus:ring-4 focus:ring-brand/10"
              />
              {confirmAccountNumber && accountNumber !== confirmAccountNumber ? (
                <p className="mt-1 text-[11px] font-semibold text-rose-600">Account numbers do not match</p>
              ) : null}
            </div>

            <div>
              <label className="mb-1.5 flex items-center gap-2 text-sm font-bold text-slate-700">
                <FileText className="h-4 w-4 text-brand" /> IFSC Code
              </label>
              <input
                required
                type="text"
                maxLength={11}
                autoCapitalize="characters"
                pattern="[A-Z]{4}0[A-Z0-9]{6}"
                value={ifscCode}
                onChange={(e) => setIfscCode(e.target.value.replace(/[^a-zA-Z0-9]/g, '').toUpperCase().slice(0, 11))}
                placeholder="e.g. SBIN0001234"
                className="w-full rounded-xl border border-slate-200 bg-slate-50/50 px-4 py-3 font-mono text-sm font-medium uppercase outline-none transition focus:border-brand focus:bg-white focus:ring-4 focus:ring-brand/10"
              />
              {ifscCode && !IFSC_REGEX.test(ifscCode) ? (
                <p className="mt-1 text-[11px] font-semibold text-rose-600">Format: 4 letters + 0 + 6 alphanumeric characters (e.g. SBIN0001234)</p>
              ) : (
                <p className="mt-1 text-[11px] font-medium text-slate-400">11 characters · e.g. SBIN0001234</p>
              )}
            </div>

            <div className="pt-2">
              <label className="mb-2 flex items-center gap-2 text-sm font-bold text-slate-700">
                <QrCode className="h-4 w-4 text-brand" /> QR Code (Optional)
              </label>
              <div className="relative overflow-hidden rounded-xl border-2 border-dashed border-slate-200 bg-slate-50 transition-colors hover:border-brand/40 hover:bg-slate-100">
                <input
                  type="file"
                  accept="image/*"
                  onChange={handleQrUpload}
                  className="absolute inset-0 z-10 h-full w-full cursor-pointer opacity-0"
                />
                <div className="flex flex-col items-center justify-center p-6 text-center">
                  {qrPreview ? (
                    <div className="flex flex-col items-center gap-3">
                      <img src={qrPreview} alt="QR Code Preview" className="h-24 w-24 rounded-lg object-contain shadow-sm" />
                      <p className="text-xs font-semibold text-brand">Tap to change QR code</p>
                    </div>
                  ) : (
                    <div className="flex flex-col items-center gap-2">
                      <div className="flex h-10 w-10 items-center justify-center rounded-full bg-brand/10">
                        <UploadCloud className="h-5 w-5 text-brand" />
                      </div>
                      <p className="text-sm font-semibold text-slate-600">Upload UPI QR Code Image</p>
                      <p className="text-[10px] text-slate-400">JPG, PNG up to 5MB</p>
                    </div>
                  )}
                </div>
              </div>
            </div>

          </GlassPanel>

          <AppPrimaryButton
            type="submit"
            className="w-full py-3.5 text-base shadow-lg shadow-brand/20"
            disabled={submitting || loading || maxWithdrawable <= 0 || !withdrawAmount || Number(withdrawAmount) > maxWithdrawable}
          >
            {submitting ? 'Processing...' : 'Send Request'}
          </AppPrimaryButton>
        </form>

        {withdrawals.length > 0 && (
          <div className="mt-8 space-y-4">
            <h2 className="text-lg font-bold text-slate-900">Recent Withdrawals</h2>
            {withdrawals.map((w) => (
              <GlassPanel key={w._id} className="p-4 border-slate-200/80 shadow-sm space-y-3">
                <div className="flex justify-between items-start">
                  <div>
                    <p className="font-bold text-slate-900 text-lg">{formatRupees(w.amount)}</p>
                    <p className="text-xs text-slate-500 mt-1">{new Date(w.createdAt).toLocaleDateString()}</p>
                  </div>
                  <span className={`px-3 py-1 rounded-full text-xs font-bold ${
                    w.status === 'APPROVED' ? 'bg-blue-100 text-blue-700' :
                    w.status === 'REJECTED' ? 'bg-rose-100 text-rose-700' :
                    'bg-amber-100 text-amber-700'
                  }`}>
                    {w.status}
                  </span>
                </div>
                {w.status === 'REJECTED' && w.adminRemarks && (
                  <div className="bg-rose-50 border border-rose-200 rounded-lg p-3">
                    <p className="text-xs font-bold text-rose-800 mb-1">Reason for Rejection:</p>
                    <p className="text-sm text-rose-700">{w.adminRemarks}</p>
                  </div>
                )}
              </GlassPanel>
            ))}
          </div>
        )}
      </motion.div>
    </div>
  )
}
