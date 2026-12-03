import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Link, Navigate, useLocation, useNavigate } from 'react-router-dom'
import { AppRouteLoader } from '../../components/app/AppRouteLoader.jsx'
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion'
import {
  ArrowLeft,
  Building2,
  ClipboardList,
  Gift,
  HardHat,
  Home,
  Phone,
  ShieldCheck,
  Sparkles,
  User,
} from 'lucide-react'
import { MobileShell } from '../../layouts/MobileShell.jsx'
import { AppPrimaryButton } from '../../components/app/AppPrimaryButton.jsx'
import { GlassPanel } from '../../components/ui/GlassPanel.jsx'
import { LabourCategorySetup } from '../../components/auth/LabourCategorySetup.jsx'
import { ROLE_LABELS, USER_ROLES } from '../../constants/userRoles.js'
import { getRoleHomePath } from '../../lib/roleHomePath.js'
import { requestLoginOtp, requestRegisterOtp, verifyLogin, verifyRegister } from '../../api/authApi.js'
import { useAuth } from '../../hooks/useAuth.js'
import { useReferralProgram } from '../../hooks/useReferralProgram.js'
import { useBranding } from '../../context/BrandingContext.jsx'
import { ApiError } from '../../api/http.js'
import {
  clearPendingReferralCode,
  normalizeReferralCode,
  readPendingReferralCode,
  savePendingReferralCode,
} from '../../lib/referralStorage.js'

const ROLE_OPTIONS = [
  {
    role: USER_ROLES.CUSTOMER,
    icon: Home,
    desc: 'Hire verified labour for your home or renovation',
  },
  {
    role: USER_ROLES.CONTRACTOR,
    icon: Building2,
    desc: 'Bulk workforce for sites and projects',
  },
  {
    role: USER_ROLES.LABOUR,
    icon: HardHat,
    desc: 'Get matched to jobs near you',
  },
]

function isValidIndianMobile(digits) {
  return digits.length === 10 && /^[6-9]\d{9}$/.test(digits)
}

function FeedbackBanner({ variant, children }) {
  if (!children) return null
  const styles =
    variant === 'error'
      ? 'border-amber-200/90 bg-amber-50 text-amber-950 ring-amber-100'
      : 'border-blue-200/90 bg-blue-50 text-slate-950 ring-blue-100'
  return (
    <p role="alert" className={`rounded-2xl border px-4 py-3 text-sm font-medium leading-relaxed ring-1 ${styles}`}>
      {children}
    </p>
  )
}

function AuthField({ label, hint, children, className = '', scrollBlock, ...props }) {
  return (
    <div
      data-auth-field
      data-scroll-block={scrollBlock}
      className={`scroll-mt-4 ${className}`}
      {...props}
    >
      <div className="mb-1.5 flex items-baseline justify-between gap-2">
        <label className="text-[11px] font-bold uppercase tracking-wide text-slate-500">{label}</label>
        {hint}
      </div>
      {children}
    </div>
  )
}

const inputClass =
  'w-full rounded-full border border-slate-100 bg-slate-50 px-5 py-3 text-[15px] font-medium text-slate-900 outline-none transition focus:border-brand/30 focus:ring-2 focus:ring-brand/20 placeholder:text-slate-400'

/** Already-logged-in users never see the login form; they go straight to their home. */
export function AuthEntryPage({ authGroup = 'users' }) {
  const { token, realUser, loading } = useAuth()
  if (loading) return <AppRouteLoader />
  if (token && realUser?.role) {
    return <Navigate to={getRoleHomePath(realUser.role)} replace />
  }
  return <AuthEntryForm authGroup={authGroup} />
}

function AuthEntryForm({ authGroup = 'users' }) {
  const navigate = useNavigate()
  const location = useLocation()
  const { applySession } = useAuth()
  const { logoUrl } = useBranding()
  const reduce = useReducedMotion()
  const otpInputRefs = useRef([])

  // Referral code from an invite link (?ref=CODE) or one remembered from the /r/:code landing page
  const [invitedCode] = useState(() => {
    const fromQuery = normalizeReferralCode(new URLSearchParams(location.search).get('ref'))
    if (fromQuery) savePendingReferralCode(fromQuery, authGroup)
    return fromQuery || readPendingReferralCode(authGroup)
  })
  const [referralCode, setReferralCode] = useState(invitedCode)
  const referralProgram = useReferralProgram()
  const showReferralField = Boolean(invitedCode) || (referralProgram.showInApp && referralProgram.isEnabled)

  const [mode, setMode] = useState(invitedCode ? 'register' : 'login')
  const [step, setStep] = useState('form')

  const DRAFT_KEY = `lc_auth_draft_${authGroup}`
  const savedDraft = useMemo(() => {
    try {
      const raw = sessionStorage.getItem(DRAFT_KEY)
      return raw ? JSON.parse(raw) : {}
    } catch {
      return {}
    }
  }, [DRAFT_KEY])

  const allowedRoles = authGroup === 'labours' ? [USER_ROLES.LABOUR] : [USER_ROLES.CUSTOMER, USER_ROLES.CONTRACTOR]
  const queryRole = useMemo(() => new URLSearchParams(location.search).get('role'), [location.search])
  const [role, setRole] = useState(
    (queryRole && allowedRoles.includes(queryRole) && queryRole) ||
    (location.state?.defaultRole && allowedRoles.includes(location.state.defaultRole) && location.state.defaultRole) ||
    (savedDraft.role && allowedRoles.includes(savedDraft.role) ? savedDraft.role : allowedRoles[0])
  )

  useEffect(() => {
    if (queryRole && allowedRoles.includes(queryRole)) {
      setRole(queryRole)
    } else if (location.state?.defaultRole && allowedRoles.includes(location.state.defaultRole)) {
      setRole(location.state.defaultRole)
    }
  }, [queryRole, location.state?.defaultRole, authGroup])
  const [phone, setPhone] = useState(savedDraft.phone || '')
  const [fullName, setFullName] = useState(savedDraft.fullName || '')
  const [companyName, setCompanyName] = useState(savedDraft.companyName || '')
  const [businessName, setBusinessName] = useState(savedDraft.businessName || '')
  const [gstNumber, setGstNumber] = useState(savedDraft.gstNumber || '')
  const [otpCells, setOtpCells] = useState(() => Array(6).fill(''))
  const [challengeId, setChallengeId] = useState(null)
  const [busy, setBusy] = useState(false)
  const [banner, setBanner] = useState(null)
  const [termsAccepted, setTermsAccepted] = useState(Boolean(savedDraft.termsAccepted))
  const [resendTimer, setResendTimer] = useState(0)

  useEffect(() => {
    try {
      sessionStorage.setItem(
        DRAFT_KEY,
        JSON.stringify({ mode, role, phone, fullName, companyName, businessName, gstNumber, termsAccepted })
      )
    } catch {
      /* ignore */
    }
  }, [DRAFT_KEY, mode, role, phone, fullName, companyName, businessName, gstNumber, termsAccepted])

  const p = isValidIndianMobile(phone) ? phone : null
  const code = otpCells.join('')
  const phoneComplete = phone.length === 10

  const scrollToFieldTop = useCallback((el) => {
    if (!el) return
    const target = el.closest?.('[data-auth-field]') || el
    const scrollContainer = document.getElementById('root') || document.documentElement
    const currentScroll = scrollContainer === document.documentElement ? window.scrollY : scrollContainer.scrollTop
    const targetTop = Math.max(0, currentScroll + target.getBoundingClientRect().top - 16)
    if (scrollContainer.scrollTo) {
      scrollContainer.scrollTo({ top: targetTop, behavior: 'smooth' })
    } else {
      target.scrollIntoView({ block: 'start', behavior: 'smooth' })
    }
  }, [])

  function clearOtpError() {
    setBanner((b) => (b?.variant === 'error' ? null : b))
  }

  function digitsToOtpCells(raw) {
    const d = String(raw ?? '').replace(/\D/g, '').slice(0, 6)
    const out = Array(6).fill('')
    for (let k = 0; k < d.length; k++) out[k] = d[k]
    return out
  }

  function handleOtpPaste(e) {
    e.preventDefault()
    const cells = digitsToOtpCells(e.clipboardData.getData('text/plain'))
    setOtpCells(cells)
    clearOtpError()
    const nextEmpty = cells.findIndex((c) => c === '')
    queueMicrotask(() => {
      otpInputRefs.current[nextEmpty === -1 ? 5 : nextEmpty]?.focus({ preventScroll: true })
    })
  }

  useEffect(() => {
    if (step !== 'otp') return
    queueMicrotask(() => {
      otpInputRefs.current[0]?.focus({ preventScroll: true })
    })
  }, [step])

  function setPhoneDigits(value) {
    const digits = String(value).replace(/\D/g, '').slice(0, 10)
    setPhone(digits)
    if (banner?.variant === 'error') setBanner(null)
  }

  function resetFlowToForm() {
    setStep('form')
    setChallengeId(null)
    setBanner(null)
    setOtpCells(Array(6).fill(''))
    setResendTimer(0)
  }

  useEffect(() => {
    if (step !== 'otp' || resendTimer <= 0) return
    const id = setInterval(() => {
      setResendTimer((prev) => Math.max(0, prev - 1))
    }, 1000)
    return () => clearInterval(id)
  }, [step, resendTimer])

  function switchMode(next) {
    setMode(next)
    resetFlowToForm()
  }

  async function handleSendOtp() {
    setBanner(null)
    setChallengeId(null)
    if (!isValidIndianMobile(phone)) {
      setBanner({
        variant: 'error',
        message: 'Enter exactly 10 digits starting with 6, 7, 8, or 9.',
      })
      return
    }
    
    if (mode === 'register' && !termsAccepted) {
      setBanner({ variant: 'error', message: 'You must agree to the Terms of Service to register.' })
      return
    }

    setBusy(true)
    try {
      if (mode === 'login') {
        const res = await requestLoginOtp({ phone: p, authGroup })
        setChallengeId(res.data?.challengeId ?? null)
      } else {
        const res = await requestRegisterOtp({
          phone: p,
          role,
          fullName: fullName.trim() || undefined,
          referralCode: referralCode || undefined,
        })
        setChallengeId(res.data?.challengeId ?? null)
      }
      setOtpCells(Array(6).fill(''))
      setResendTimer(30)
      setStep('otp')
      setBanner(null)
    } catch (e) {
      setBanner({
        variant: 'error',
        message: e instanceof ApiError ? e.message : 'Could not send OTP. Try again.',
      })
    } finally {
      setBusy(false)
    }
  }

  async function handleResendOtp() {
    if (resendTimer > 0 || busy) return
    setBanner(null)
    setBusy(true)
    try {
      if (mode === 'login') {
        const res = await requestLoginOtp({ phone: p, authGroup })
        setChallengeId(res.data?.challengeId ?? null)
      } else {
        const res = await requestRegisterOtp({
          phone: p,
          role,
          fullName: fullName.trim() || undefined,
          referralCode: referralCode || undefined,
        })
        setChallengeId(res.data?.challengeId ?? null)
      }
      setOtpCells(Array(6).fill(''))
      setResendTimer(30)
      setBanner({ variant: 'info', message: 'A new OTP has been sent to your mobile number.' })
      otpInputRefs.current[0]?.focus({ preventScroll: true })
    } catch (e) {
      setBanner({
        variant: 'error',
        message: e instanceof ApiError ? e.message : 'Could not resend OTP. Try again.',
      })
    } finally {
      setBusy(false)
    }
  }

  async function handleVerifyOtp() {
    setBanner(null)
    if (code.length !== 6) {
      setBanner({ variant: 'error', message: 'Enter all 6 digits of the OTP.' })
      return
    }
    if (!challengeId) {
      setBanner({ variant: 'error', message: 'Session expired. Go back and tap Send OTP again.' })
      return
    }
    if (!p) {
      setBanner({ variant: 'error', message: 'Phone number is invalid. Go back and fix it.' })
      return
    }
    setBusy(true)
    try {
      let signedInUser
      if (mode === 'login') {
        const res = await verifyLogin({ phone: p, code, challengeId })
        const { token, user } = res.data
        clearPendingReferralCode()
        try { sessionStorage.removeItem(DRAFT_KEY) } catch {}
        applySession(token, user)
        signedInUser = user
      } else {
        if (!fullName.trim()) {
          setBanner({ variant: 'error', message: 'Full name is required to complete registration.' })
          setBusy(false)
          return
        }
        const body = {
          phone: p,
          role,
          code,
          challengeId,
          fullName: fullName.trim(),
          referralCode: referralCode || undefined,
        }
        const res = await verifyRegister(body)
        const { token, user } = res.data
        clearPendingReferralCode()
        try { sessionStorage.removeItem(DRAFT_KEY) } catch {}
        applySession(token, user)
        signedInUser = user
      }

      try {
        localStorage.setItem(
          'lc_last_auth_group',
          signedInUser.role === USER_ROLES.LABOUR ? 'labours' : 'users',
        )
      } catch {}

        let returnPath = location.state?.from || getRoleHomePath(signedInUser.role)
        const isBookingReturn = typeof location.state?.from === 'string' && location.state.from.startsWith('/app/booking')
        if (mode === 'register' && !isBookingReturn && (signedInUser.role === USER_ROLES.CUSTOMER || signedInUser.role === USER_ROLES.CONTRACTOR)) {
          returnPath = '/app/profile'
        }
        if (mode === 'register' && signedInUser.role === USER_ROLES.LABOUR) {
          returnPath = '/app/profile'
          navigate(returnPath, { replace: true })
          return
        }

        const needsWorkSetup =
          signedInUser.role === USER_ROLES.LABOUR && !(signedInUser.labourProfile?.categoryIds?.length > 0)
        if (needsWorkSetup) {
          setStep('work-setup')
          setBanner(null)
        } else {
          navigate(returnPath, { replace: true })
        }
    } catch (e) {
      setBanner({
        variant: 'error',
        message: e instanceof ApiError ? e.message : 'Verification failed. Check the code and try again.',
      })
    } finally {
      setBusy(false)
    }
  }

  if (step === 'work-setup') {
    return (
      <>
        <MobileShell transparent className="pb-0 pt-4">
          <LabourCategorySetup variant="auth" onComplete={() => {
            const returnPath = location.state?.from || getRoleHomePath(USER_ROLES.LABOUR)
            navigate(returnPath, { replace: true })
          }} />
        </MobileShell>
      </>
    )
  }

  return (
    <div className="relative min-h-full w-full overflow-x-hidden bg-white selection:bg-brand/20 [-webkit-overflow-scrolling:touch]">
      <div className="flex min-h-full flex-col">
      {/* Top Header Section with Wave */}
      <div className="relative flex flex-col pt-10 pb-10 text-white bg-linear-to-b from-brand to-brand-bright shrink-0">
        {/* Wave SVG */}
        <div className="absolute -bottom-1 left-0 right-0 w-full overflow-hidden leading-[0]">
          <svg viewBox="0 0 1440 320" className="relative block w-[120%] h-[50px] sm:h-[70px] left-[-10%]" preserveAspectRatio="none">
            <path fill="#ffffff" d="M0,160L48,138.7C96,117,192,75,288,69.3C384,64,480,96,576,128C672,160,768,192,864,186.7C960,181,1056,139,1152,122.7C1248,107,1344,117,1392,122.7L1440,128L1440,320L1392,320C1344,320,1248,320,1152,320C1056,320,960,320,864,320C768,320,672,320,576,320C480,320,384,320,288,320C192,320,96,320,48,320L0,320Z"></path>
          </svg>
        </div>

        <div className="mt-4 flex flex-col items-center relative z-10">
          <div className="flex justify-center mb-0">
             <img src={logoUrl} alt="KaamExpert" className="h-32 sm:h-36 w-auto drop-shadow-sm object-contain" />
          </div>
        </div>
      </div>

      <div className="px-6 pt-2 pb-6 text-center shrink-0">
        <h1 className="text-2xl font-extrabold tracking-tight text-slate-800">
          {step === 'otp' ? 'Verify OTP' : mode === 'login' ? 'Welcome back !' : 'Welcome !'}
        </h1>
        <p className="mt-1.5 text-sm font-medium text-slate-500">
          {step === 'otp'
            ? 'Secure verification'
            : typeof location.state?.from === 'string' && location.state.from.startsWith('/app/booking')
              ? mode === 'login'
                ? 'Sign in to complete your booking'
                : 'Create your account to complete booking'
              : mode === 'login'
                ? 'Sign in to continue'
                : 'Join KaamExpert today'}
        </p>
      </div>

      {/* Bottom Form Section */}
      <div className="flex-1 bg-white px-6 pb-8">
        <div className="mx-auto max-w-lg flex flex-col">


        {step === 'form' ? (
          <div className="mb-6 flex gap-1 rounded-full bg-slate-100 p-1 shrink-0">
            <button
              type="button"
              className={`flex-1 rounded-full py-3 text-[14px] font-bold transition ${mode === 'login' ? 'bg-white text-brand shadow-sm' : 'text-slate-500 hover:text-slate-800'
                }`}
              onClick={() => switchMode('login')}
            >
              Login
            </button>
            <button
              type="button"
              className={`flex-1 rounded-full py-3 text-[14px] font-bold transition ${mode === 'register'
                ? 'bg-white text-brand shadow-sm'
                : 'text-slate-500 hover:text-slate-800'
                }`}
              onClick={() => switchMode('register')}
            >
              Register
            </button>
          </div>
        ) : null}

        <AnimatePresence mode="wait">
          {step === 'form' ? (
              <motion.div
              key="form"
              initial={reduce ? false : { opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              exit={reduce ? false : { opacity: 0, y: -8 }}
              className="flex flex-col"
            >
              {mode === 'register' ? (
                <div className="shrink-0 mb-4">
                  <p className="mb-2 text-[11px] font-bold uppercase tracking-wide text-slate-500">I am a</p>
                  {authGroup === 'users' && (
                    <div className="space-y-3">
                      {ROLE_OPTIONS.filter(r => allowedRoles.includes(r.role)).map((r) => (
                        <label
                          key={r.role}
                          className={`flex cursor-pointer items-start gap-4 rounded-2xl border p-4 transition-all ${
                            role === r.role
                              ? 'border-brand bg-brand/5 shadow-[0_4px_12px_rgba(0,0,0,0.05)] ring-1 ring-brand'
                              : 'border-slate-200 bg-white hover:border-slate-300'
                          }`}
                        >
                          <div className="pt-1">
                            <div
                              className={`flex h-5 w-5 items-center justify-center rounded-full border ${
                                role === r.role ? 'border-brand bg-brand' : 'border-slate-300'
                              }`}
                            >
                              {role === r.role && <div className="h-2 w-2 rounded-full bg-white" />}
                            </div>
                          </div>
                          <input
                            type="radio"
                            className="hidden"
                            name="role"
                            value={r.role}
                            checked={role === r.role}
                            onChange={() => setRole(r.role)}
                          />
                          <div className="flex-1">
                            <div className="flex items-center gap-2 text-[15px] font-bold text-slate-900">
                              <r.icon className="h-4 w-4 text-brand" />
                              {ROLE_LABELS[r.role]}
                            </div>
                            <p className="mt-1 text-xs text-slate-500">{r.desc}</p>
                          </div>
                        </label>
                      ))}
                    </div>
                  )}
                </div>
              ) : null}

              <div className="space-y-4 shrink-0">
                <AuthField
                  label="Mobile number"
                  hint={
                    mode === 'register' ? (
                      <span className={`text-xs tabular-nums ${phoneComplete ? 'font-bold text-brand' : 'text-slate-400'}`}>
                        {phone.length}/10
                      </span>
                    ) : null
                  }
                >
                  <div
                    className={`flex overflow-hidden rounded-full border border-slate-100 bg-slate-50 transition focus-within:ring-2 ${banner?.variant === 'error' && phone.length > 0 && !phoneComplete
                      ? 'ring-amber-300'
                      : 'focus-within:ring-brand/20 focus-within:border-brand/30'
                      }`}
                  >
                    <span className="flex items-center border-r border-slate-200/60 bg-transparent px-5 text-[15px] font-bold text-slate-500">
                      +91
                    </span>
                    <input
                      id="auth-phone"
                      type="tel"
                      inputMode="numeric"
                      autoComplete="tel-national"
                      maxLength={10}
                      placeholder="9876543210"
                      className="min-w-0 flex-1 border-0 bg-transparent px-4 py-3 text-[15px] font-semibold tracking-wide text-slate-900 outline-none placeholder:text-slate-400"
                      value={phone}
                      onChange={(e) => setPhoneDigits(e.target.value)}
                      onKeyDown={(e) => {
                        const allowed = ['Backspace', 'Delete', 'Tab', 'ArrowLeft', 'ArrowRight', 'Home', 'End']
                        if (allowed.includes(e.key)) return
                        if (e.key === 'Enter') {
                          e.preventDefault()
                          if (mode === 'register') {
                            const nameEl = document.getElementById('auth-fullname')
                            if (nameEl) {
                              nameEl.focus()
                              scrollToFieldTop(nameEl)
                            }
                          } else {
                            void handleSendOtp()
                          }
                          return
                        }
                        if (e.ctrlKey || e.metaKey) return
                        if (!/^\d$/.test(e.key)) e.preventDefault()
                      }}
                    />
                  </div>
                </AuthField>

                {mode === 'register' ? (
                  <>
                    <AuthField label="Full name" scrollBlock="start">
                      <input
                        id="auth-fullname"
                        type="text"
                        data-scroll-block="start"
                        className={inputClass}
                        value={fullName}
                        onFocus={(e) => scrollToFieldTop(e.target)}
                        onChange={(e) => {
                          setFullName(e.target.value)
                          scrollToFieldTop(e.target)
                        }}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            e.preventDefault()
                            const refEl = document.getElementById('auth-referral-code')
                            if (refEl) {
                              refEl.focus()
                              scrollToFieldTop(refEl)
                            } else {
                              void handleSendOtp()
                            }
                          }
                        }}
                        placeholder="As on your ID"
                        autoComplete="name"
                      />
                    </AuthField>
                    {showReferralField ? (
                    <AuthField
                      label="Referral code (optional)"
                      scrollBlock="start"
                      hint={
                        invitedCode && referralCode === invitedCode ? (
                          <span className="inline-flex items-center gap-1 text-xs font-bold text-brand">
                            <Gift className="h-3.5 w-3.5" aria-hidden />
                            From your invite
                          </span>
                        ) : null
                      }
                    >
                      <input
                        id="auth-referral-code"
                        type="text"
                        data-scroll-block="start"
                        className={`${inputClass} font-mono uppercase tracking-widest`}
                        value={referralCode}
                        onFocus={(e) => scrollToFieldTop(e.target)}
                        onChange={(e) => {
                          setReferralCode(normalizeReferralCode(e.target.value))
                          if (banner?.variant === 'error') setBanner(null)
                          scrollToFieldTop(e.target)
                        }}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            e.preventDefault()
                            void handleSendOtp()
                          }
                        }}
                        placeholder="e.g. RAHU7K3MX"
                        autoComplete="off"
                        autoCapitalize="characters"
                        spellCheck={false}
                      />
                    </AuthField>
                    ) : null}
                  </>
                ) : null}
              </div>

              {mode === 'login' ? null : (
                <div
                  data-auth-field
                  data-scroll-block="start"
                  className="mt-4 mb-2 flex items-center px-1 scroll-mt-4"
                >
                  <label className="flex items-start gap-2.5 text-[13px] font-medium text-slate-500 cursor-pointer">
                    <input 
                      type="checkbox" 
                      className="mt-0.5 h-4 w-4 shrink-0 rounded border-slate-300 text-brand focus:ring-brand accent-brand" 
                      checked={termsAccepted}
                      onChange={(e) => {
                        setTermsAccepted(e.target.checked)
                        if (e.target.checked && banner?.variant === 'error') setBanner(null)
                      }}
                      onFocus={(e) => scrollToFieldTop(e.target)}
                    />
                    <span>
                      I agree to the <Link to={`/${authGroup}/terms-and-conditions`} className="font-bold text-brand hover:underline">Terms &amp; Conditions</Link> and <Link to={`/${authGroup}/privacy-policy`} className="font-bold text-brand hover:underline">Privacy Policy</Link>
                    </span>
                  </label>
                </div>
              )}

              <div className="mt-6 pt-2 pb-6">
                <FeedbackBanner variant={banner?.variant}>{banner?.message}</FeedbackBanner>
                <AppPrimaryButton type="button" disabled={busy} className="w-full !rounded-full py-3.5 text-[14px] font-bold shadow-lg shadow-brand/20 mt-3" onClick={() => void handleSendOtp()}>
                  {busy ? 'Please wait…' : 'Send OTP'}
                  <Phone className="h-4 w-4" aria-hidden />
                </AppPrimaryButton>
  
                {mode === 'login' ? (
                  <p className="mt-4 text-center text-[12px] font-medium text-slate-500">
                    New user? <button type="button" onClick={() => switchMode('register')} className="font-bold text-brand hover:underline">Sign Up</button>
                  </p>
                ) : (
                  <p className="mt-4 text-center text-[12px] font-medium text-slate-500">
                    Already have an account? <button type="button" onClick={() => switchMode('login')} className="font-bold text-brand hover:underline">Login</button>
                  </p>
                )}
              </div>
            </motion.div>
          ) : (
            <motion.div
              key="otp"
              initial={reduce ? false : { opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              exit={reduce ? false : { opacity: 0, y: -8 }}
              className="space-y-4"
            >
              <GlassPanel className="border-slate-200/90 p-4 ring-1 ring-slate-100/90">
                <p className="text-sm text-slate-600">
                  Code sent to{' '}
                  <span className="font-bold tabular-nums text-slate-900">+91 {phone}</span>
                </p>
                <p className="mt-4 mb-3 text-[11px] font-bold uppercase tracking-wide text-slate-500">Enter OTP</p>
                <div className="flex gap-2" onPaste={handleOtpPaste}>
                  {otpCells.map((digit, i) => (
                    <input
                      key={i}
                      ref={(el) => {
                        otpInputRefs.current[i] = el
                      }}
                      type="text"
                      inputMode="numeric"
                      autoComplete={i === 0 ? 'one-time-code' : 'off'}
                      maxLength={1}
                      aria-label={`OTP digit ${i + 1} of 6`}
                      className="min-w-0 flex-1 rounded-2xl border border-slate-100 bg-slate-50 py-4 text-center font-mono text-xl font-bold tabular-nums text-slate-900 outline-none focus:ring-2 focus:ring-brand/25 focus:border-brand/30"
                      value={digit}
                      onPaste={handleOtpPaste}
                      onChange={(e) => {
                        const d = e.target.value.replace(/\D/g, '').slice(-1)
                        const next = [...otpCells]
                        if (d) {
                          next[i] = d
                          setOtpCells(next)
                          clearOtpError()
                          if (i < 5) otpInputRefs.current[i + 1]?.focus({ preventScroll: true })
                        } else {
                          next[i] = ''
                          setOtpCells(next)
                          clearOtpError()
                        }
                      }}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault()
                          if (!busy) void handleVerifyOtp()
                          return
                        }
                        if (e.key === 'Backspace') {
                          e.preventDefault()
                          if (otpCells[i]) {
                            const next = [...otpCells]
                            next[i] = ''
                            setOtpCells(next)
                            clearOtpError()
                          } else if (i > 0) {
                            const next = [...otpCells]
                            next[i - 1] = ''
                            setOtpCells(next)
                            clearOtpError()
                            otpInputRefs.current[i - 1]?.focus({ preventScroll: true })
                          }
                          return
                        }
                        if (e.key === 'ArrowLeft' && i > 0) {
                          e.preventDefault()
                          otpInputRefs.current[i - 1]?.focus({ preventScroll: true })
                          return
                        }
                        if (e.key === 'ArrowRight' && i < 5) {
                          e.preventDefault()
                          otpInputRefs.current[i + 1]?.focus({ preventScroll: true })
                          return
                        }
                        if (e.ctrlKey || e.metaKey) return
                        if (!/^\d$/.test(e.key) && e.key.length === 1) e.preventDefault()
                      }}
                    />
                  ))}
                </div>

                <div className="mt-4 flex items-center justify-between border-t border-slate-100 pt-3 text-[13px]">
                  <span className="text-slate-500 font-medium">Didn't receive code?</span>
                  {resendTimer > 0 ? (
                    <span className="font-semibold text-slate-400 tabular-nums">
                      Resend in <span className="font-bold text-slate-700">{resendTimer}s</span>
                    </span>
                  ) : (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void handleResendOtp()}
                      className="font-bold text-brand hover:underline disabled:opacity-50"
                    >
                      Resend OTP
                    </button>
                  )}
                </div>
              </GlassPanel>

              <FeedbackBanner variant={banner?.variant}>{banner?.message}</FeedbackBanner>
              <AppPrimaryButton
                type="button"
                disabled={busy}
                className="w-full !rounded-full py-4 text-[15px] font-bold shadow-lg shadow-brand/20 mt-4"
                onClick={() => void handleVerifyOtp()}
              >
                {busy ? 'Verifying…' : mode === 'login' ? 'Verify & login' : 'Verify & continue'}
                <User className="h-4 w-4" aria-hidden />
              </AppPrimaryButton>
              <button
                type="button"
                className="w-full py-3 text-[13px] font-bold text-slate-500 hover:text-slate-800 transition mt-2"
                onClick={resetFlowToForm}
              >
                Edit mobile number
              </button>
            </motion.div>
          )}
        </AnimatePresence>


        </div>
      </div>
    </div>
    </div>
  )
}
