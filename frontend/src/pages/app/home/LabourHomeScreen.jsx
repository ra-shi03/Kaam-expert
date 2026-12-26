import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { LanguageSwitcher } from '../../../components/shared/LanguageSwitcher.jsx'
import { Link, useNavigate } from 'react-router-dom'
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion'
import {
  AlertCircle,
  AlertTriangle,
  Bell,
  Building2,
  CalendarClock,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Clock,
  Crown,
  Droplets,
  Flame,
  GraduationCap,
  HardHat,
  Headphones,
  IndianRupee,
  LifeBuoy,
  LogIn,
  LogOut,
  MapPin,
  Menu,
  MessageCircle,
  Navigation,
  Phone,
  Shield,
  ShieldCheck,
  Sparkles,
  Timer,
  Wallet,
  Wrench,
} from 'lucide-react'
import { KYC_STATUS } from '../../../constants/userRoles.js'
import { AppPrimaryButton } from '../../../components/app/AppPrimaryButton.jsx'
import { AppSecondaryButton } from '../../../components/app/AppSecondaryButton.jsx'
import { AppSectionHeader } from '../../../components/app-ui/layout/AppSectionHeader.jsx'
import { GlassPanel } from '../../../components/ui/GlassPanel.jsx'
import { useNow } from '../../../hooks/useNow.js'
import { formatSecondsAsClock } from '../../../lib/formatDurationClock.js'
import {
  formatAppUserLocationLabel,
  hasAppUserLocation,
  readAppUserLocation,
} from '../../../lib/appUserLocationStorage.js'
import { AppUserLocationModal } from '../../../components/app/AppUserLocationModal.jsx'
import { LabourAssignmentDetailModal } from '../../../components/labour/LabourAssignmentDetailModal.jsx'
import { LiveBroadcastOfferCard } from '../../../components/labour/jobs/LiveBroadcastOfferCard.jsx'
import { useLabourPresence } from '../../../hooks/useLabourPresence.js'

import { useLabourSocket } from '../../../hooks/useLabourSocket.js'
import { useSocket } from '../../../context/SocketContext.jsx'
import { bookingsApi } from '../../../api/bookingsApi.js'
import { broadcastsApi } from '../../../api/broadcastsApi.js'
import { withdrawalsApi } from '../../../api/withdrawalsApi.js'
import { getPublicSettings } from '../../../api/adminSettingsApi.js'
import { updateLabourSchedule } from '../../../api/userLabourApi.js'
import { useSubscriptionRequired } from '../../../hooks/useSubscriptionRequired.js'
import { readWalletState, subscribeWallet } from '../../../lib/labourWalletStorage.js'
import {
  buildEarningsGlance,
  buildMapQuery,
  bookingDayKey,
  bookingWhenLabel,
  isBookingForToday,
  istDateKey,
  buildUpcomingSchedule,
  formatInrFromPaise,
  LABOUR_EMERGENCY_PHONE,
  LABOUR_SUPPORT_PHONE,
  offerDistanceKm,
  pickTodayAssignment,
  SAFETY_BANNERS,
  whatsAppSupportUrl,
} from '../../../lib/labourHomeHelpers.js'
import {
  buildLabourNotifications,
  markNotificationRead,
  subscribeLabourNotifications,
} from '../../../lib/labourNotifications.js'
import { getLabourBookingShare, getWorkerBookingStatus } from '../../../lib/bookingLabourShare.js'
import { useNotifications } from '../../../hooks/useNotifications.js'
import { useBranding } from '../../../context/BrandingContext.jsx'
import { friendlyMessage } from '../../../lib/friendlyError.js'

function getTimeGreeting() {
  const h = new Date().getHours()
  if (h < 12) return 'Good morning'
  if (h < 17) return 'Good afternoon'
  return 'Good evening'
}

function initialsFromName(name) {
  if (!name?.trim()) return '?'
  const parts = name.trim().split(/\s+/)
  const a = parts[0]?.[0]
  const b = parts.length > 1 ? parts[parts.length - 1]?.[0] : ''
  return `${a || ''}${b || ''}`.toUpperCase() || '?'
}

function formatPunchTime(iso) {
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return '—'
  return d.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' })
}

const QUICK_ACTIONS = [
  { to: '/app/subscription', label: 'Subscription', icon: Crown, bg: 'from-amber-500/15 to-amber-50', iconTone: 'text-amber-700' },
  { to: '/app/earnings', label: 'Earnings', icon: IndianRupee, bg: 'from-blue-600/15 to-blue-50', iconTone: 'text-blue-700' },
  { to: '/app/wallet', label: 'Wallet', icon: Wallet, bg: 'from-sky-500/15 to-sky-50', iconTone: 'text-sky-700' },
  { to: '/app/jobs', label: 'My jobs', icon: HardHat, bg: 'from-emerald-500/15 to-emerald-50', iconTone: 'text-emerald-800' },
  { to: '/app/jobs', label: 'Site details', icon: MapPin, bg: 'from-violet-500/15 to-violet-50', iconTone: 'text-violet-700' },
  { to: '/app/work-categories', label: 'Skills', icon: Wrench, bg: 'from-orange-500/15 to-orange-50', iconTone: 'text-orange-800' },
  { to: '/app/support', label: 'Support', icon: LifeBuoy, bg: 'from-rose-500/15 to-rose-50', iconTone: 'text-rose-700' },
]

const STATUS_TONE = {
  emerald: 'bg-blue-600',
  amber: 'bg-amber-500',
  rose: 'bg-rose-500',
  sky: 'bg-sky-500',
  brand: 'bg-brand',
}

function SafetyBannerIcon({ icon }) {
  if (icon === 'helmet') return <HardHat className="h-6 w-6" aria-hidden />
  if (icon === 'shield') return <Shield className="h-6 w-6" aria-hidden />
  if (icon === 'droplet') return <Droplets className="h-6 w-6" aria-hidden />
  return <GraduationCap className="h-6 w-6" aria-hidden />
}

/**
 * Worker home — attendance-first dashboard with jobs, earnings, site info, and safety.
 */
export function LabourHomeScreen({ user }) {
  const subscriptionRequired = useSubscriptionRequired()
  const reduce = useReducedMotion()
  const navigate = useNavigate()
  const { companyInfo } = useBranding()
  const supportDial = companyInfo?.supportPhone || companyInfo?.phone || LABOUR_SUPPORT_PHONE
  const emergencyDial = companyInfo?.supportPhone || companyInfo?.phone || LABOUR_EMERGENCY_PHONE
  const now = useNow(1000)
  const [wallet, setWallet] = useState(readWalletState)
  const [jobs, setJobs] = useState({ offers: [], active: [], history: [] }) // legacy fallback if needed
  const { liveOffers, removeOfferLocal } = useLabourSocket()
  const socket = useSocket()
  const [activeBookings, setActiveBookings] = useState([])
  const [earnings, setEarnings] = useState({
    earnedPaise: 0,
    todayPaise: 0,
    weekPaise: 0,
    monthPaise: 0,
    availablePaise: 0,
    pendingPaise: 0
  })
  const [freeTrialMessage, setFreeTrialMessage] = useState('')

  const loadBookings = useCallback(() => {
    if (!user || user.id === 'guest') return
    bookingsApi.getMyBookings().then(res => {
      setActiveBookings(res.data?.bookings || [])
    }).catch(err => {
      if (err?.message !== 'Authentication required' && err?.status !== 401) {
        console.error('Failed to load bookings:', err)
      }
    })
    
    withdrawalsApi.getEarningsSummary().then(res => {
      if (res.data?.earnings) {
        setEarnings(res.data.earnings)
      }
    }).catch(console.error)
  }, [user])

  useEffect(() => {
    loadBookings()
  }, [loadBookings])

  useEffect(() => {
    if (!socket) return
    const handleWalletOrWithdrawalUpdate = () => {
      loadBookings()
    }
    socket.on('WALLET_UPDATED', handleWalletOrWithdrawalUpdate)
    socket.on('WITHDRAWAL_STATUS_UPDATE', handleWalletOrWithdrawalUpdate)
    socket.on('BOOKING_STATUS_UPDATE', handleWalletOrWithdrawalUpdate)
    socket.on('BOOKING_ACCEPTED', handleWalletOrWithdrawalUpdate)
    return () => {
      socket.off('WALLET_UPDATED', handleWalletOrWithdrawalUpdate)
      socket.off('WITHDRAWAL_STATUS_UPDATE', handleWalletOrWithdrawalUpdate)
      socket.off('BOOKING_STATUS_UPDATE', handleWalletOrWithdrawalUpdate)
      socket.off('BOOKING_ACCEPTED', handleWalletOrWithdrawalUpdate)
    }
  }, [socket, loadBookings])

  useEffect(() => {
    let cancelled = false
    getPublicSettings().then(res => {
      if (!cancelled && res.data?.freeTrialMessage) {
        setFreeTrialMessage(res.data.freeTrialMessage)
      }
    }).catch(console.error)
    return () => { cancelled = true }
  }, [])
  const [toast, setToast] = useState('')
  const [safetyIdx, setSafetyIdx] = useState(0)
  const safetyScrollRef = useRef(null)
  const safetyIdxRef = useRef(0)
  const safetyPausedUntil = useRef(0)
  const [appLocation, setAppLocation] = useState(() => readAppUserLocation())
  const [workAreaModalOpen, setWorkAreaModalOpen] = useState(false)
  const [timeManagementOpen, setTimeManagementOpen] = useState(false)
  const [notifTick, setNotifTick] = useState(0)
  const [assignmentDetailOpen, setAssignmentDetailOpen] = useState(false)
  const { online, setOnline } = useLabourPresence()
  const [schedule, setSchedule] = useState(() => {
    return user?.labourProfile?.schedule && user.labourProfile.schedule.length === 7 
      ? user.labourProfile.schedule 
      : [
          { day: 'Monday', startTime: '09:00', endTime: '17:00', isAvailable: true },
          { day: 'Tuesday', startTime: '09:00', endTime: '17:00', isAvailable: true },
          { day: 'Wednesday', startTime: '09:00', endTime: '17:00', isAvailable: true },
          { day: 'Thursday', startTime: '09:00', endTime: '17:00', isAvailable: true },
          { day: 'Friday', startTime: '09:00', endTime: '17:00', isAvailable: true },
          { day: 'Saturday', startTime: '09:00', endTime: '17:00', isAvailable: true },
          { day: 'Sunday', startTime: '09:00', endTime: '17:00', isAvailable: false },
        ]
  })

  const isScheduleOffline = useMemo(() => {
    if (!online) return false
    const days = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']
    const currentDay = days[new Date().getDay()]
    const todaySchedule = schedule.find(s => s.day === currentDay)
    
    if (!todaySchedule || !todaySchedule.isAvailable) return true
    
    const now = new Date()
    const hh = String(now.getHours()).padStart(2, '0')
    const mm = String(now.getMinutes()).padStart(2, '0')
    const currentIstStr = `${hh}:${mm}`
    
    if (currentIstStr < todaySchedule.startTime || currentIstStr > todaySchedule.endTime) {
      return true
    }
    return false
  }, [online, schedule])

  const firstName = user?.fullName?.split(/\s/)?.[0]
  const greeting = getTimeGreeting()
  const initials = initialsFromName(user?.fullName)
  const profileImageUrl = user?.profileImageUrl?.trim()
  const kyc = user?.labourProfile?.kycStatus
  const kycOk = kyc === KYC_STATUS.VERIFIED
  const categories = user?.labourProfile?.categoryIds
  const primaryTrade =
    Array.isArray(categories) && categories.length > 0
      ? typeof categories[0] === 'object' && categories[0]?.name
        ? categories[0].name
        : 'Skilled worker'
      : 'Worker'

  const isOnFreeTrial = useMemo(() => {
    if (!user?.labourProfile?.trialEndsAt) return false
    return new Date(user.labourProfile.trialEndsAt).getTime() > Date.now()
  }, [user])


  useEffect(() => subscribeWallet(setWallet), [])
  // Removed dummy subscribeJobDemo
  useEffect(() => subscribeLabourNotifications(() => setNotifTick((t) => t + 1)), [])

  useEffect(() => {
    const syncCurrentLocationAndStatus = (loc) => {
      if (loc?.lat && loc?.lng) {
        import('../../../api/locationApi.js').then(({ updateLabourLocation, updateLabourStatus }) => {
          updateLabourLocation(loc.lat, loc.lng).catch((err) => console.error('Failed to sync location to backend:', err))
          updateLabourStatus('available').catch((err) => console.error('Failed to sync status to backend:', err))
        })
      }
    }

    const loc = readAppUserLocation()
    syncCurrentLocationAndStatus(loc)

    const onLoc = () => {
      const next = readAppUserLocation()
      setAppLocation(next)
      syncCurrentLocationAndStatus(next)
    }
    window.addEventListener('lc-app-user-location-changed', onLoc)
    return () => window.removeEventListener('lc-app-user-location-changed', onLoc)
  }, [])

  useEffect(() => {
    if (reduce) return undefined
    const id = window.setInterval(() => {
      if (Date.now() < safetyPausedUntil.current) return // user is swiping — don't fight them
      const el = safetyScrollRef.current
      if (!el) return
      const next = (safetyIdxRef.current + 1) % SAFETY_BANNERS.length
      const card = el.children[next]
      if (card) el.scrollTo({ left: card.offsetLeft - (el.clientWidth - card.clientWidth) / 2, behavior: 'smooth' })
    }, 5200)
    return () => window.clearInterval(id)
  }, [reduce])

  useEffect(() => {
    safetyIdxRef.current = safetyIdx
  }, [safetyIdx])

  const scrollSafetyTo = (i) => {
    const el = safetyScrollRef.current
    const card = el?.children[i]
    if (!el || !card) return
    safetyPausedUntil.current = Date.now() + 12000
    el.scrollTo({ left: card.offsetLeft - (el.clientWidth - card.clientWidth) / 2, behavior: 'smooth' })
  }

  // Keep the dots in step with whichever card is nearest the centre
  const handleSafetyScroll = (e) => {
    const el = e.currentTarget
    const centre = el.scrollLeft + el.clientWidth / 2
    let best = 0
    let bestDist = Infinity
    Array.from(el.children).forEach((child, i) => {
      const d = Math.abs(child.offsetLeft + child.clientWidth / 2 - centre)
      if (d < bestDist) { bestDist = d; best = i }
    })
    if (best !== safetyIdxRef.current) setSafetyIdx(best)
  }



  const todayBooking = useMemo(() => {
    // Only a job that is due today (or already in progress). Future jobs sit in the schedule below;
    // accepted jobs whose day has passed without being started are expired and not shown.
    return activeBookings.find((b) => {
      const st = getWorkerBookingStatus(b, user?._id)
      return ['ACCEPTED', 'ASSIGNED', 'EN_ROUTE', 'STARTED'].includes(st) && isBookingForToday(b, st)
    })
  }, [activeBookings, user?._id])

  const todayAssignment = useMemo(() => {
    if (!todayBooking) return { job: null, kind: null, raw: null }
    return {
      kind: 'active',
      raw: todayBooking,
      job: {
        _id: todayBooking._id,
        siteName: todayBooking.address?.locationText || 'Assigned Site',
        title: todayBooking.address?.locationText || 'Assigned Site',
        role: todayBooking.subcategoryId?.name || 'Worker',
        location: todayBooking.address?.locationText || '',
        shiftLabel: todayBooking.durationKind === 'full_day' ? 'Full day shift' : 'Job',
        whenLabel: bookingWhenLabel(todayBooking),
        rateLabel: `${formatInrFromPaise(Math.round(getLabourBookingShare(todayBooking, user?._id) * 100))} payout`,
        contractor: todayBooking.userId?.name || 'Customer',
        mapQuery: buildMapQuery(todayBooking),
        facilities: ['Water', 'Rest area'],
        supervisor: todayBooking.userId?.name || 'Customer',
        supervisorPhone: todayBooking.userId?.phone || '',
      }
    }
  }, [todayBooking])

  const todayJob = todayAssignment.job

  const upcomingSchedule = useMemo(() => {
    const todayKey = istDateKey(new Date())
    const scheduled = activeBookings.filter(b => b.type === 'SCHEDULED' && ['ACCEPTED'].includes(getWorkerBookingStatus(b, user?._id)) && b._id !== todayBooking?._id && bookingDayKey(b) >= todayKey)
    return scheduled.map(b => ({
      id: b._id,
      when: new Date(b.scheduledAt).toLocaleDateString(),
      siteName: b.address?.locationText,
      role: b.subcategoryId?.name || 'Worker',
      shiftLabel: b.timeSlot,
      tone: 'brand'
    }))
  }, [activeBookings, todayBooking])



  const earningsObj = earnings

  const notifications = useMemo(
    () => buildLabourNotifications(user, jobs, earnings),
    [user, jobs, earnings, notifTick],
  )

  const { unreadCount: inboxUnread } = useNotifications({ limit: 1 })
  const bellUnread = notifications.unreadCount + inboxUnread

  const hasWorkLocation = useMemo(() => hasAppUserLocation(appLocation), [appLocation])
  const locationLabel = formatAppUserLocationLabel(appLocation) || 'Set your work area'
  const siteLabel = hasWorkLocation ? locationLabel : (todayJob?.siteName || todayJob?.title || 'No site assigned')

  const showToast = useCallback((msg) => {
    setToast(msg)
    window.setTimeout(() => setToast(''), 2600)
  }, [])

  const handleWorkAreaSaved = useCallback(() => {
    const next = readAppUserLocation()
    setAppLocation(next)

    // Sync location to backend so the broadcasting engine knows where they are
    if (next && next.lat && next.lng) {
      import('../../../api/locationApi.js').then(({ updateLabourLocation }) => {
        updateLabourLocation(next.lat, next.lng).catch(err => console.error('Failed to sync location to backend:', err))
      })
    }
  }, [])

  const handleAcceptOffer = async (offer) => {
    const offerId = typeof offer === 'object' ? offer.bookingId : offer
    if (!kycOk) {
      showToast('Complete Aadhaar KYC before accepting jobs.')
      navigate('/app/kyc')
      return
    }
    if (typeof offer === 'object' && offer.requiresServiceSelection) {
      window.dispatchEvent(new CustomEvent('kaam-open-broadcast', { detail: { bookingId: offerId } }))
      return
    }
    try {
      await broadcastsApi.acceptBroadcast(offerId)
      removeOfferLocal(offerId)
      window.dispatchEvent(new CustomEvent('kaam-broadcast-responded', { detail: { bookingId: offerId } }))
      loadBookings() // Refresh active jobs
      showToast('Job accepted — opening active job.')
      navigate(`/app/active-job/${offerId}`)
    } catch (err) {
      // Wallet can't cover the cash-job fee (or dues are too high): keep the offer and go recharge
      if (['LOW_WALLET_BALANCE', 'DUES_LIMIT_REACHED'].includes(err?.code)) {
        showToast(friendlyMessage(err))
        navigate(`/app/wallet?recharge=${Math.max(1, Math.ceil(err.data?.shortfall || 0))}`)
        return
      }
      removeOfferLocal(offerId)
      showToast(friendlyMessage(err, { fallback: 'Failed to accept job. It might have expired.' }))
    }
  }

  const handleRejectOffer = async (offerId) => {
    try {
      await broadcastsApi.rejectBroadcast(offerId)
    } catch {
      /* ignore */
    }
    removeOfferLocal(offerId)
    window.dispatchEvent(new CustomEvent('kaam-broadcast-responded', { detail: { bookingId: offerId } }))
    showToast('Job offer declined.')
  }

  const openDrawer = () => window.dispatchEvent(new CustomEvent('lc-open-app-drawer'))

  // Legacy alertOffers removed, we use liveOffers from socket


  return (
    <motion.div
      initial={reduce ? false : { opacity: 0 }}
      animate={{ opacity: 1 }}
      className="-mx-4 space-y-5 overflow-x-clip pb-4"
      aria-label={user?.fullName ? `Worker home for ${user.fullName}` : 'Worker home'}
    >
      {toast ? (
        <p
          className="mx-4 rounded-xl border border-brand/25 bg-brand/10 px-4 py-2 text-center text-sm font-semibold text-brand"
          role="status"
        >
          {toast}
        </p>
      ) : null}

      {/* 1. Header */}
      <section className="relative px-4 pb-2 pt-2">
        <motion.div
          initial={reduce ? false : { opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.4 }}
          className="relative overflow-hidden rounded-[1.75rem] border border-white/20 bg-linear-to-br from-slate-900 via-slate-800 to-slate-950 text-white shadow-[0_20px_50px_-24px_rgba(0,0,0,0.55)]"
        >
          <div className="pointer-events-none absolute inset-0 bg-linear-to-br from-slate-950/85 via-slate-900/75 to-brand/30" aria-hidden />
          <motion.div
            className="pointer-events-none absolute -right-10 top-0 h-40 w-40 rounded-full bg-brand/30 blur-3xl"
            animate={reduce ? undefined : { scale: [1, 1.12, 1], opacity: [0.35, 0.55, 0.35] }}
            transition={{ duration: 4, repeat: Infinity, ease: 'easeInOut' }}
            aria-hidden
          />

          <motion.div className="relative p-4 sm:p-5">
            {/* Top bar: menu · title · language · bell */}
            <div className="flex items-center justify-between">
              <button
                type="button"
                onClick={openDrawer}
                className="flex h-10 w-10 items-center justify-center rounded-full bg-white/10 text-white transition hover:bg-white/20"
                aria-label="Open menu"
              >
                <Menu className="h-5 w-5" />
              </button>
              <p className="text-[11px] font-bold uppercase tracking-[0.18em] text-white/60">Worker home</p>
              <LanguageSwitcher variant="dark" />
              <button
                type="button"
                onClick={() => navigate('/app/notifications')}
                className="relative flex h-10 w-10 items-center justify-center rounded-full bg-white/10 text-white transition hover:bg-white/20"
                aria-label={
                  bellUnread > 0
                    ? `Notifications, ${bellUnread} unread`
                    : 'Notifications'
                }
              >
                <Bell className="h-5 w-5" />
                {bellUnread > 0 ? (
                  <span className="absolute -right-1 -top-1 flex h-5 min-w-5 items-center justify-center rounded-full bg-rose-500 px-1 text-[10px] font-black text-white shadow-md ring-2 ring-slate-900/80">
                    {bellUnread > 9 ? '9+' : bellUnread}
                  </span>
                ) : null}
              </button>
            </div>

            {/* Profile block, centred */}
            <div className="mt-4 flex flex-col items-center text-center">
              <Link
                to="/app/profile"
                className="relative rounded-full p-0.5 ring-2 ring-white/40 transition hover:ring-white/70"
                aria-label="Open profile"
              >
                {profileImageUrl ? (
                  <img
                    src={profileImageUrl}
                    alt=""
                    className="h-20 w-20 rounded-full object-cover"
                    referrerPolicy="no-referrer"
                  />
                ) : (
                  <span className="flex h-20 w-20 items-center justify-center rounded-full bg-white/15 text-2xl font-black">
                    {initials}
                  </span>
                )}
                {kycOk ? (
                  <span className="absolute bottom-0 right-0 flex h-6 w-6 items-center justify-center rounded-full bg-brand text-white ring-2 ring-slate-900">
                    <Check className="h-3.5 w-3.5" strokeWidth={3} aria-hidden />
                  </span>
                ) : null}
              </Link>
              <p className="mt-3 text-xs font-semibold text-white/75">
                {greeting}
                {firstName ? `, ${firstName}` : ''} 👋
              </p>
              <h1 className="mt-0.5 max-w-full truncate text-xl font-extrabold tracking-tight">
                {user?.fullName?.trim() || firstName || 'Worker'}
              </h1>
              <div className="mt-1.5 flex max-w-full flex-wrap items-center justify-center gap-2">
                <span className="truncate text-xs font-medium text-white/70">{primaryTrade}</span>
                {kycOk ? (
                  <span className="inline-flex items-center gap-1 rounded-full border border-blue-400/40 bg-blue-600/20 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-blue-100">
                    <ShieldCheck className="h-3 w-3" aria-hidden />
                    Verified
                  </span>
                ) : (
                  <Link
                    to="/app/kyc"
                    className="inline-flex items-center gap-0.5 rounded-full border border-amber-300/50 bg-amber-500/25 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-amber-50"
                  >
                    KYC
                    <ChevronRight className="h-3 w-3" aria-hidden />
                  </Link>
                )}
              </div>
            </div>

            {/* Earnings + location panel */}
            <div className="mt-5 overflow-hidden rounded-2xl border border-white/15 bg-white/10 backdrop-blur-md">
              <div className="flex items-center justify-between gap-3 p-3.5">
                <div className="min-w-0">
                  <p className="text-[10px] font-bold uppercase tracking-wider text-blue-100/90">This month</p>
                  <p className="mt-0.5 font-mono text-2xl font-black leading-tight tabular-nums text-white">
                    {formatInrFromPaise(earnings.monthPaise)}
                  </p>
                  {(earnings.availablePaise ?? 0) > 0 ? (
                    <p className="mt-0.5 truncate text-[11px] font-semibold text-blue-100/85">
                      {formatInrFromPaise(earnings.availablePaise)} withdraw
                    </p>
                  ) : earnings.pendingPaise > 0 ? (
                    <p className="mt-0.5 truncate text-[11px] font-semibold text-amber-100/85">
                      {formatInrFromPaise(earnings.pendingPaise)} clearing
                    </p>
                  ) : (
                    <p className="mt-0.5 text-[11px] text-white/55">From attendance</p>
                  )}
                </div>
                <Link
                  to="/app/earnings"
                  className="flex shrink-0 items-center justify-center gap-1.5 rounded-xl bg-linear-to-r from-brand-bright to-brand px-4 py-2.5 text-xs font-black text-white shadow-md shadow-brand/30 transition hover:brightness-110 active:scale-[0.98]"
                >
                  <Wallet className="h-4 w-4 shrink-0" aria-hidden />
                  Withdraw
                </Link>
              </div>
              <button
                type="button"
                onClick={() => setWorkAreaModalOpen(true)}
                className={`flex w-full items-center gap-2 border-t px-3.5 py-3 text-left text-sm transition hover:bg-white/10 ${hasWorkLocation
                  ? 'border-white/15'
                  : 'border-amber-300/50 bg-amber-500/20'
                  }`}
              >
                <MapPin className="h-4 w-4 shrink-0 text-brand-bright" aria-hidden />
                <span className="min-w-0 flex-1 truncate font-medium text-white/90">{locationLabel}</span>
                <ChevronRight className="h-4 w-4 shrink-0 text-white/50" aria-hidden />
              </button>
            </div>
          </motion.div>
        </motion.div>
      </section>

      <div className="space-y-5 px-4">
        {kycOk && isOnFreeTrial && freeTrialMessage && (
          <motion.div
            initial={{ opacity: 0, y: -10 }}
            animate={{ opacity: 1, y: 0 }}
            className="flex items-center justify-between gap-3 rounded-xl bg-emerald-50 px-4 py-3 border border-emerald-200 shadow-sm"
          >
            <div className="flex items-start gap-3 w-full">
              <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-emerald-100 text-emerald-600 mt-0.5">
                <Sparkles className="h-4 w-4" aria-hidden />
              </span>
              <div className="flex flex-col gap-0.5 w-full">
                <p className="text-[13px] font-bold text-emerald-900">{freeTrialMessage}</p>
                <p className="text-[11px] font-medium text-emerald-700">
                  Valid until {new Date(user.labourProfile.trialEndsAt).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })}
                </p>
              </div>
            </div>
          </motion.div>
        )}

        {isScheduleOffline && (
          <motion.div
            initial={{ opacity: 0, y: -10 }}
            animate={{ opacity: 1, y: 0 }}
            className="flex items-start gap-3 rounded-2xl bg-white/90 backdrop-blur-md border border-amber-200 p-4 shadow-xl shadow-amber-900/5 relative overflow-hidden"
          >
            <div className="pointer-events-none absolute -right-6 -top-6 text-amber-500/10" aria-hidden>
              <AlertCircle className="h-24 w-24" />
            </div>
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-amber-100 text-amber-600 relative z-10">
              <AlertCircle className="h-5 w-5" aria-hidden />
            </div>
            <div className="relative z-10 flex-1">
              <h3 className="text-sm font-extrabold text-slate-900">Currently Offline (Schedule)</h3>
              <p className="mt-1 text-[13px] font-medium text-slate-600 leading-relaxed">
                Your global toggle is on, but your current schedule shows you are offline or outside working hours. You will not receive any instant or scheduled bookings right now.
              </p>
            </div>
          </motion.div>
        )}

        {/* Live Job Broadcasts (shown immediately at top of worker home) */}
        {liveOffers.length > 0 ? (
          <section aria-label="New job alerts">
            <AppSectionHeader
              title="New job offers"
              action={
                <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2.5 py-0.5 text-[10px] font-extrabold uppercase tracking-wide text-amber-800">
                  {liveOffers.length} Live
                </span>
              }
              className="mb-2 px-0.5"
            />
            <ul className="space-y-3">
              {liveOffers.map((offer) => (
                <li key={offer.bookingId}>
                  <LiveBroadcastOfferCard
                    offer={offer}
                    onAccept={handleAcceptOffer}
                    onReject={handleRejectOffer}
                  />
                </li>
              ))}
            </ul>
          </section>
        ) : null}

        {/* Time Management Section */}
        <motion.section
          initial={reduce ? false : { opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0.04 }}
          aria-labelledby="time-management-heading"
        >
          <GlassPanel className="border-slate-200/90 p-4">
            <button
              type="button"
              onClick={() => setTimeManagementOpen(!timeManagementOpen)}
              className="flex w-full items-center justify-between text-left focus:outline-none"
            >
              <div className="flex flex-col items-start">
                <h2 id="time-management-heading" className="text-base font-extrabold text-slate-900">
                  Time Management
                </h2>
                <span className="text-[11px] font-semibold text-slate-500 mt-0.5 uppercase tracking-wide">
                  {new Date().toLocaleDateString('en-US', { weekday: 'short', year: 'numeric', month: 'short', day: 'numeric' })}
                </span>
              </div>
              <ChevronDown
                className={`h-5 w-5 text-slate-400 transition-transform ${timeManagementOpen ? 'rotate-180' : ''}`}
                aria-hidden
              />
            </button>
            <AnimatePresence initial={false}>
              {timeManagementOpen && (
                <motion.div
                  initial={{ height: 0, opacity: 0, marginTop: 0 }}
                  animate={{ height: 'auto', opacity: 1, marginTop: 16 }}
                  exit={{ height: 0, opacity: 0, marginTop: 0 }}
                  className="overflow-hidden"
                >
                  <div className="space-y-4">
                    {schedule.map((daySchedule, idx) => (
                      <div key={daySchedule.day} className="flex flex-wrap items-center justify-between gap-y-3 gap-x-2 border-b border-slate-100 pb-3 last:border-0 last:pb-0">
                        <div className="w-24 shrink-0 font-medium text-slate-700 text-sm order-1">
                          {daySchedule.day}
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            const newSchedule = [...schedule];
                            newSchedule[idx] = { ...newSchedule[idx], isAvailable: !newSchedule[idx].isAvailable };
                            setSchedule(newSchedule);
                          }}
                          className={`relative ml-2 inline-flex h-6 w-11 shrink-0 cursor-pointer items-center justify-center rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out focus:outline-none focus:ring-2 focus:ring-brand focus:ring-offset-2 order-2 sm:order-3 ${
                            daySchedule.isAvailable ? 'bg-brand' : 'bg-slate-300'
                          }`}
                          role="switch"
                          aria-checked={daySchedule.isAvailable}
                        >
                          <span className="sr-only">Toggle {daySchedule.day} availability</span>
                          <span
                            aria-hidden="true"
                            className={`pointer-events-none inline-block h-4 w-4 transform rounded-full bg-white shadow ring-0 transition duration-200 ease-in-out ${
                              daySchedule.isAvailable ? 'translate-x-2.5' : '-translate-x-2.5'
                            }`}
                          />
                        </button>
                        <div className="w-full sm:w-auto sm:flex-1 flex items-center gap-2 order-3 sm:order-2">
                          <input 
                            type="time" 
                            value={daySchedule.startTime}
                            onChange={(e) => {
                              const newSchedule = [...schedule];
                              newSchedule[idx] = { ...newSchedule[idx], startTime: e.target.value };
                              setSchedule(newSchedule);
                            }}
                            disabled={!daySchedule.isAvailable}
                            className="w-full rounded-md border border-slate-300 px-2 py-1.5 text-xs text-slate-900 bg-slate-50 focus:border-brand focus:ring-1 focus:ring-brand disabled:opacity-50"
                          />
                          <span className="text-xs text-slate-500">to</span>
                          <input 
                            type="time" 
                            value={daySchedule.endTime}
                            onChange={(e) => {
                              const newSchedule = [...schedule];
                              newSchedule[idx] = { ...newSchedule[idx], endTime: e.target.value };
                              setSchedule(newSchedule);
                            }}
                            disabled={!daySchedule.isAvailable}
                            className="w-full rounded-md border border-slate-300 px-2 py-1.5 text-xs text-slate-900 bg-slate-50 focus:border-brand focus:ring-1 focus:ring-brand disabled:opacity-50"
                          />
                        </div>
                      </div>
                    ))}
                  </div>
            
            
                  <AppPrimaryButton
                    type="button"
                    onClick={async () => {
                      try {
                        await updateLabourSchedule(schedule)
                        showToast('Time schedule saved successfully')
                        setTimeManagementOpen(false)
                      } catch (err) {
                        showToast(friendlyMessage(err, { fallback: 'Failed to save schedule' }))
                      }
                    }}
                    className="mt-5 w-full py-3.5 text-sm shadow-lg shadow-brand/25"
                  >
                    <CalendarClock className="mr-2 h-4 w-4" aria-hidden />
                    Save Schedule
                  </AppPrimaryButton>
                </motion.div>
              )}
            </AnimatePresence>
          </GlassPanel>
        </motion.section>

        {/* 4. Today's job */}
        <motion.section
          initial={reduce ? false : { opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0.06 }}
        >
          {todayJob ? (
            <motion.div
              role="button"
              tabIndex={0}
              onClick={() => setAssignmentDetailOpen(true)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault()
                  setAssignmentDetailOpen(true)
                }
              }}
              className="cursor-pointer overflow-hidden rounded-[1.5rem] border border-slate-200/90 bg-white shadow-[0_16px_40px_-24px_rgba(15,23,42,0.2)] transition hover:border-brand/30 hover:shadow-lg active:scale-[0.99]"
            >
              <div className="relative h-28 bg-linear-to-br from-slate-700 to-slate-900">
                <div
                  className="absolute inset-0 bg-[url('https://images.unsplash.com/photo-1504307651254-35680f356dfd?w=600&q=60')] bg-cover bg-center opacity-40"
                  aria-hidden
                />
                <motion.div className="absolute inset-0 bg-linear-to-t from-slate-950/90 to-transparent" aria-hidden />
                <span className="absolute left-3 top-3 rounded-full bg-white/90 px-2.5 py-1 text-[10px] font-bold uppercase tracking-wide text-slate-800">
                  {todayAssignment.kind === 'active' ? 'On assignment' : 'Scheduled'}
                </span>
              </div>
              <div className="space-y-2 p-4">
                <h2 className="text-base font-extrabold text-slate-900 mb-2">Today's assignment</h2>
                <p className="flex items-start gap-2 text-sm font-extrabold text-slate-900">
                  <Building2 className="mt-0.5 h-4 w-4 shrink-0 text-brand" aria-hidden />
                  {todayJob.siteName || todayJob.title}
                </p>
                <p className="flex items-center gap-2 text-xs font-medium text-slate-600">
                  <HardHat className="h-3.5 w-3.5 text-slate-400" aria-hidden />
                  {todayJob.role} · {todayJob.contractor}
                </p>
                <p className="flex items-center gap-2 text-xs text-slate-600">
                  <MapPin className="h-3.5 w-3.5 text-slate-400" aria-hidden />
                  {todayJob.location}
                </p>
                <p className="flex items-center gap-2 text-xs font-semibold text-slate-800">
                  <Clock className="h-3.5 w-3.5 text-brand" aria-hidden />
                  {[todayJob.whenLabel, todayJob.shiftLabel].filter(Boolean).join(' · ')}
                </p>
                {todayJob.rateLabel ? (
                  <p className="text-xs font-bold text-brand">{todayJob.rateLabel}</p>
                ) : null}
                <div className="flex gap-2 pt-1" onClick={(e) => e.stopPropagation()}>
                  <AppSecondaryButton
                    as="a"
                    href={`https://www.google.com/maps/search/?api=1&query=${todayJob.mapQuery}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="flex-1 py-2.5 text-xs"
                  >
                    <Navigation className="h-3.5 w-3.5" aria-hidden />
                    Map
                  </AppSecondaryButton>
                  <AppSecondaryButton
                    type="button"
                    onClick={() => setAssignmentDetailOpen(true)}
                    className="flex-1 py-2.5 text-xs"
                  >
                    Details
                  </AppSecondaryButton>
                </div>
              </div>
            </motion.div>
          ) : (
            <GlassPanel className="border-dashed border-slate-300/90 p-5 text-center relative">
              <div className="absolute top-4 left-5">
                <h2 className="text-base font-extrabold text-slate-900">Today's assignment</h2>
              </div>
              <HardHat className="mx-auto mt-6 h-8 w-8 text-slate-300" aria-hidden />
              <p className="mt-2 text-sm font-bold text-slate-800">No assignment for today</p>
              <p className="mt-1 text-xs text-slate-500">Check new job alerts below or open My Jobs.</p>
              <AppPrimaryButton as={Link} to="/app/jobs" className="mx-auto mt-4 w-full max-w-xs py-3 text-sm">
                Browse jobs
              </AppPrimaryButton>
            </GlassPanel>
          )}
        </motion.section>

        {/* 4. Quick actions */}
        <section aria-label="Quick actions">
          <AppSectionHeader title="Quick actions" className="mb-2 px-0.5" />
          <div className="grid grid-cols-3 gap-x-2 gap-y-3 rounded-2xl border border-slate-200/80 bg-white px-2 py-3 shadow-sm">
            {QUICK_ACTIONS.filter((a) => subscriptionRequired || a.to !== '/app/subscription').map((a) => (
              <Link
                key={a.label}
                to={a.to}
                className={`flex flex-col items-center gap-2 py-1 transition active:scale-[0.97]`}
              >
                <span className={`flex h-14 w-14 items-center justify-center rounded-full border border-slate-200 bg-slate-50 shadow-sm ${a.iconTone}`}>
                  <a.icon className="h-6 w-6" strokeWidth={1.75} aria-hidden />
                </span>
                <span className="text-center text-[10px] font-bold leading-tight text-slate-800">{a.label}</span>
              </Link>
            ))}
          </div>
        </section>

        {/* Subscription Banner (Below Quick Actions with Home Theme) — hidden when admin turns subscriptions off */}
        {subscriptionRequired && (
        <motion.section
          initial={reduce ? false : { opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0.05 }}
          aria-label="Subscription plans"
        >
          <Link
            to="/app/subscription"
            className="group relative flex items-center justify-between overflow-hidden rounded-2xl border border-blue-400/30 bg-gradient-to-r from-[#001a38] via-[#002b5c] to-brand p-3.5 text-white shadow-lg shadow-blue-950/25 transition hover:brightness-110 active:scale-[0.99]"
          >
            <div className="flex items-center gap-3">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-white/20 bg-white/10 backdrop-blur-md shadow-inner text-white">
                <Crown className="h-5 w-5 text-amber-300" aria-hidden />
              </div>
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-1.5">
                  <p className="text-xs font-black tracking-tight text-white">Labour Subscription</p>
                  <span className="rounded-full bg-white/20 px-1.5 py-0.5 text-[8px] font-extrabold uppercase tracking-wide text-blue-100">
                    Plans
                  </span>
                </div>
                <p className="text-[11px] text-blue-100/90 font-medium line-clamp-1">
                  View plans, buy another plan & unlock jobs
                </p>
              </div>
            </div>
            <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-white/15 text-white transition group-hover:translate-x-0.5 group-hover:bg-white/25">
              <ChevronRight className="h-3.5 w-3.5" />
            </div>
          </Link>
        </motion.section>
        )}

        {/* 5. Earnings breakdown */}
        <motion.section
          initial={reduce ? false : { opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0.1 }}
          aria-label="Earnings breakdown"
        >
          <AppSectionHeader title="Earnings breakdown" className="mb-2 px-0.5" />
          <GlassPanel className="border-slate-200/90 p-3">
            <div className="mb-3 rounded-xl bg-slate-50 px-3 py-3 text-center ring-1 ring-slate-200/80">
              <p className="text-[10px] font-bold uppercase tracking-wide text-slate-400">All-time earned</p>
              <p className="mt-1 font-mono text-2xl font-black tabular-nums text-slate-900">
                {formatInrFromPaise(earnings.earnedPaise ?? 0)}
              </p>
            </div>
            <ul className="divide-y divide-slate-100">
              {[
                { label: 'Today', value: earnings.todayPaise },
                { label: 'This week', value: earnings.weekPaise },
                { label: 'Available', value: earnings.availablePaise ?? 0 },
              ].map((cell) => (
                <li key={cell.label}>
                  <Link
                    to="/app/earnings"
                    className="flex items-center justify-between px-1 py-2.5 transition hover:bg-slate-50"
                  >
                    <span className="text-xs font-bold text-slate-600">{cell.label}</span>
                    <span className="flex items-center gap-1 text-sm font-black tabular-nums text-slate-900">
                      {formatInrFromPaise(cell.value)}
                      <ChevronRight className="h-3.5 w-3.5 text-slate-300" aria-hidden />
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          </GlassPanel>
        </motion.section>

        {/* 6. Upcoming schedule */}
        {upcomingSchedule.length > 0 ? (
          <section aria-label="Upcoming schedule">
            <AppSectionHeader title="Upcoming schedule" className="mb-2 px-0.5" />
            <ol className="relative space-y-0 border-l-2 border-slate-200/90 pl-4 ml-1.5">
              {upcomingSchedule.map((row, i) => (
                <li key={`${row.id}-${i}`} className="relative pb-4 last:pb-0">
                  <span
                    className={`absolute -left-[1.3rem] top-1 flex h-3 w-3 rounded-full ring-4 ring-white ${row.tone === 'brand' ? 'bg-brand' : row.tone === 'amber' ? 'bg-amber-500' : 'bg-slate-300'
                      }`}
                    aria-hidden
                  />
                  <p className="text-[10px] font-bold uppercase tracking-wide text-slate-400">{row.when}</p>
                  <p className="mt-0.5 text-sm font-extrabold text-slate-900">{row.siteName || row.title}</p>
                  <p className="text-xs text-slate-600">
                    {row.role} · {row.shiftLabel}
                  </p>
                </li>
              ))}
            </ol>
          </section>
        ) : null}

        {/* 8. Site details */}
        {todayJob ? (
          <section aria-label="Site details">
            <AppSectionHeader title="Current site" className="mb-2 px-0.5" />
            <GlassPanel className="border-slate-200/90 p-4">
              <p className="text-sm font-extrabold text-slate-900">{todayJob.siteName || todayJob.title}</p>
              <p className="mt-1 text-xs text-slate-600">{todayJob.location}</p>
              <div className="mt-3 rounded-xl border border-slate-100 bg-slate-50/80 p-3">
                <p className="text-[10px] font-bold uppercase text-slate-400">Supervisor</p>
                <p className="mt-0.5 text-sm font-bold text-slate-900">{todayJob.supervisor || '—'}</p>
                {todayJob.supervisorPhone ? (
                  <a
                    href={`tel:${todayJob.supervisorPhone}`}
                    className="mt-1 inline-flex items-center gap-1 text-xs font-bold text-brand"
                  >
                    <Phone className="h-3 w-3" aria-hidden />
                    {todayJob.supervisorPhone}
                  </a>
                ) : null}
              </div>
              <p className="mt-3 text-[10px] font-bold uppercase text-slate-400">Facilities on site</p>
              <ul className="mt-2 flex flex-wrap gap-2">
                {(todayJob.facilities || []).map((f) => (
                  <li
                    key={f}
                    className="inline-flex items-center gap-1 rounded-full border border-blue-200/80 bg-blue-50 px-2.5 py-1 text-[11px] font-semibold text-blue-900"
                  >
                    <Check className="h-3 w-3" aria-hidden />
                    {f}
                  </li>
                ))}
              </ul>
              <AppSecondaryButton
                as="a"
                href={`https://www.google.com/maps/search/?api=1&query=${todayJob.mapQuery}`}
                target="_blank"
                rel="noopener noreferrer"
                className="mt-4 w-full py-3 text-sm"
              >
                <MapPin className="h-4 w-4" aria-hidden />
                Open map
              </AppSecondaryButton>
            </GlassPanel>
          </section>
        ) : null}

        {/* 9. Skills & KYC */}
        <section aria-label="Skills and verification">
          <AppSectionHeader title="Skills & verification" className="mb-2 px-0.5" />
          <GlassPanel className="border-slate-200/90 p-4">
            <ul className="space-y-2">
              <li className="flex items-center gap-2 text-sm font-semibold text-slate-800">
                {kycOk ? (
                  <CheckCircle2 className="h-4 w-4 text-blue-600" aria-hidden />
                ) : (
                  <AlertTriangle className="h-4 w-4 text-amber-600" aria-hidden />
                )}
                {kycOk ? 'Aadhaar verified' : 'Aadhaar verification pending'}
              </li>
            </ul>
            <div className="mt-3 flex flex-wrap gap-2">
              {Array.isArray(categories) && categories.length > 0 ? (
                categories.map((c) => (
                  <span
                    key={typeof c === 'object' && c?._id ? c._id : String(c)}
                    className="inline-flex items-center gap-1 rounded-full border border-slate-200 bg-white px-3 py-1.5 text-xs font-bold text-slate-800 shadow-sm"
                  >
                    <Wrench className="h-3 w-3 text-brand" aria-hidden />
                    {typeof c === 'object' && c?.name ? c.name : 'Skill'}
                  </span>
                ))
              ) : (
                <span className="text-xs text-slate-500">Add your work types for better job matching.</span>
              )}
            </div>
            <Link
              to="/app/work-categories"
              className="mt-3 inline-flex items-center gap-1 text-xs font-bold text-brand underline-offset-4 hover:underline"
            >
              Update skills
              <ChevronRight className="h-3.5 w-3.5" aria-hidden />
            </Link>
          </GlassPanel>
        </section>




        {/* 11. Support & emergency */}
        <section aria-label="Support and emergency">
          <AppSectionHeader title="Support & emergency" className="mb-2 px-0.5" />
          <div className="grid gap-2">
            <a
              href={`tel:${supportDial}`}
              className="flex items-center gap-3 rounded-2xl border border-sky-200/80 bg-sky-50 px-4 py-3 text-left transition hover:bg-sky-100/80 active:scale-[0.98]"
            >
              <Phone className="h-6 w-6 text-sky-700" aria-hidden />
              <span className="flex-1 text-sm font-extrabold text-sky-950">Call support</span>
            </a>
            <a
              href={`tel:${emergencyDial}`}
              className="flex items-center gap-3 rounded-2xl border border-rose-300/80 bg-rose-50 px-4 py-3 text-left transition hover:bg-rose-100/80 active:scale-[0.98]"
            >
              <AlertTriangle className="h-6 w-6 text-rose-700" aria-hidden />
              <span className="flex-1 text-sm font-extrabold text-rose-950">Emergency</span>
            </a>
            <a
              href={whatsAppSupportUrl(undefined, supportDial)}
              target="_blank"
              rel="noopener noreferrer"
              className="flex items-center gap-3 rounded-2xl border border-blue-300/80 bg-blue-50 px-4 py-3 text-left transition hover:bg-blue-100/80 active:scale-[0.98]"
            >
              <MessageCircle className="h-6 w-6 text-blue-700" aria-hidden />
              <span className="flex-1 text-sm font-extrabold text-slate-950">WhatsApp</span>
            </a>
          </div>
          <AppSecondaryButton as={Link} to="/app/support" className="mt-3 w-full py-3">
            <Headphones className="h-4 w-4 text-brand" aria-hidden />
            Open support centre
          </AppSecondaryButton>
        </section>

        {/* 12. Safety / training carousel */}
        <section aria-label="Safety tips">
          <AppSectionHeader title="Safety & training" className="mb-2 px-0.5" />
          <div
            ref={safetyScrollRef}
            onScroll={handleSafetyScroll}
            onTouchStart={() => { safetyPausedUntil.current = Date.now() + 12000 }}
            onPointerDown={() => { safetyPausedUntil.current = Date.now() + 12000 }}
            className="-mx-4 flex snap-x snap-mandatory gap-3 overflow-x-auto scroll-smooth px-4 pb-1 scrollbar-none [&::-webkit-scrollbar]:hidden"
          >
            {SAFETY_BANNERS.map((b) => (
              <div
                key={b.id}
                className={`w-[86%] max-w-sm shrink-0 snap-center overflow-hidden rounded-[1.35rem] bg-linear-to-br ${b.tone} p-4 text-white shadow-lg`}
              >
                <div className="flex gap-3">
                  <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-white/20 backdrop-blur-sm">
                    <SafetyBannerIcon icon={b.icon} />
                  </span>
                  <div>
                    <p className="text-sm font-extrabold">{b.title}</p>
                    <p className="mt-1 text-xs leading-relaxed text-white/90">{b.subtitle}</p>
                  </div>
                </div>
              </div>
            ))}
          </div>
          <div className="mt-3 flex justify-center gap-1.5">
            {SAFETY_BANNERS.map((b, i) => (
              <button
                key={b.id}
                type="button"
                onClick={() => scrollSafetyTo(i)}
                className={`h-1.5 rounded-full transition-all ${i === safetyIdx ? 'w-5 bg-brand' : 'w-1.5 bg-slate-300'}`}
                aria-label={`Show tip: ${b.title}`}
              />
            ))}
          </div>
        </section>


      </div>

      <AppUserLocationModal
        open={workAreaModalOpen}
        onClose={() => {
          setWorkAreaModalOpen(false)
        }}
        onSaved={handleWorkAreaSaved}
        title="Work area"
        subtitle="Enter manually or fetch GPS"
        saveLabel="Save work area"
        requireLocation
      />



      <LabourAssignmentDetailModal
        open={assignmentDetailOpen}
        onClose={() => setAssignmentDetailOpen(false)}
        job={todayJob}
        rawJob={todayAssignment.raw}
        assignmentKind={todayAssignment.kind}
        onRefresh={loadBookings}
      />
    </motion.div>
  )
}
