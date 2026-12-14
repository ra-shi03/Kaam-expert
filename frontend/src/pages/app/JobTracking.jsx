import { useCallback, useEffect, useMemo, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { useDispatch } from 'react-redux'
import { motion, useReducedMotion } from 'framer-motion'
import {
  AlertCircle,
  Calendar,
  Check,
  Clock,
  CreditCard,
  Loader2,
  MapPin,
  Phone,
  ShieldCheck,
  User,
  Users,
  XCircle,
  Zap,
} from 'lucide-react'
import { bookingsApi } from '../../api/bookingsApi.js'
import { ApiError } from '../../api/http.js'
import { useSocket } from '../../context/SocketContext.jsx'
import { setActiveBooking, updateBookingStatus as updateBookingStatusAction, clearActiveBooking } from '../../store/slices/activeBookingSlice.js'
import { AppStackScreenHeader } from '../../components/app/AppStackScreenHeader.jsx'
import { AppPrimaryButton } from '../../components/app/AppPrimaryButton.jsx'
import { AppSecondaryButton } from '../../components/app/AppSecondaryButton.jsx'
import { GlassPanel } from '../../components/ui/GlassPanel.jsx'
import { BookingReviewModal } from '../../components/app/booking/BookingReviewModal.jsx'
import { calculateEndTime, formatTime12 } from '../../lib/bookingTimeUtils.js'
import { markReviewed, readReviewed, syncReviewed } from '../../lib/reviewTracker.js'
import { GenderBadge, genderText } from '../../components/app/GenderBadge.jsx'
import { CancelBookingSheet } from '../../components/app/CancelBookingSheet.jsx'
import { canCancelBooking, cancellationReasonText, isCancelLocked } from '../../lib/cancellation.js'

const BOOKING_STEPS = [
  { id: 'CREATED', label: 'Booking Created' },
  { id: 'BROADCASTING', label: 'Searching for Workers' },
  { id: 'ACCEPTED', label: 'Labour Accepted' },
  { id: 'EN_ROUTE', label: 'On the Way' },
  { id: 'STARTED', label: 'Work Started' },
  { id: 'COMPLETED', label: 'Completed' },
]

export function JobTracking() {
  const { bookingId } = useParams()
  const navigate = useNavigate()
  const dispatch = useDispatch()
  const socket = useSocket()
  const reduce = useReducedMotion()

  const [booking, setBooking] = useState(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [showReview, setShowReview] = useState(false)
  const [labourLocation, setLabourLocation] = useState(null)
  const [cancelOpen, setCancelOpen] = useState(false)

  // Fetch booking on mount
  useEffect(() => {
    if (!bookingId) return
    let cancelled = false
    bookingsApi.getBookingStatus(bookingId)
      .then((res) => {
        if (cancelled) return
        const b = res.data?.booking
        if (b) {
          setBooking(b)
          dispatch(setActiveBooking({ bookingId: b._id, status: b.status }))
        }
      })
      .catch((err) => {
        if (!cancelled) setError(err instanceof ApiError ? err.message : 'Failed to load booking')
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    return () => { cancelled = true }
  }, [bookingId, dispatch])

  // Socket event listeners
  useEffect(() => {
    if (!socket || !bookingId) return

    const handleAccepted = (data) => {
      if (String(data.bookingId) === String(bookingId)) {
        setBooking((prev) => prev ? { ...prev, status: 'ACCEPTED', laborId: data.laborId } : prev)
        dispatch(updateBookingStatusAction('ACCEPTED'))
        // Refetch to get labor details
        bookingsApi.getBookingStatus(bookingId)
          .then((res) => {
            const b = res.data?.booking
            if (b) setBooking(b)
          })
          .catch(() => {})
      }
    }

    const handleStatusUpdate = (data) => {
      if (String(data.bookingId) === String(bookingId)) {
        setBooking((prev) => prev ? { ...prev, status: data.status } : prev)
        dispatch(updateBookingStatusAction(data.status))
        if (data.status === 'COMPLETED') {
          // Ask for a rating once — not again if the customer already rated this booking
          if (readReviewed(bookingId).length === 0) {
            syncReviewed(bookingId).then((ids) => {
              if (ids.length === 0) setShowReview(true)
            })
          }
        }
      }
    }

    const handleFailed = (data) => {
      if (String(data.bookingId) === String(bookingId)) {
        setBooking((prev) => (prev ? { ...prev, status: 'FAILED' } : prev))
        dispatch(updateBookingStatusAction('FAILED'))
      }
    }

    const handleLocationUpdate = (data) => {
      if (String(data.bookingId) === String(bookingId) && data.lat && data.lng) {
        setLabourLocation({ lat: data.lat, lng: data.lng })
      }
    }

    socket.on('BOOKING_ACCEPTED', handleAccepted)
    socket.on('BOOKING_STATUS_UPDATE', handleStatusUpdate)
    socket.on('BOOKING_FAILED', handleFailed)
    socket.on('LABOUR_LOCATION_UPDATE', handleLocationUpdate)

    return () => {
      socket.off('BOOKING_ACCEPTED', handleAccepted)
      socket.off('BOOKING_STATUS_UPDATE', handleStatusUpdate)
      socket.off('BOOKING_FAILED', handleFailed)
      socket.off('LABOUR_LOCATION_UPDATE', handleLocationUpdate)
    }
  }, [socket, bookingId, dispatch])

  // Gentle fallback polling while booking is active in case a socket event was missed
  useEffect(() => {
    const activeStatuses = ['CREATED', 'BROADCASTING', 'ACCEPTED', 'EN_ROUTE', 'STARTED']
    if (!bookingId || !booking || !activeStatuses.includes(booking.status)) return undefined

    const timer = window.setInterval(() => {
      if (document.visibilityState !== 'visible') return
      bookingsApi
        .getBookingStatus(bookingId)
        .then((res) => {
          const b = res.data?.booking
          if (b) setBooking(b)
        })
        .catch(() => {})
    }, 10000)

    return () => window.clearInterval(timer)
  }, [bookingId, booking?.status])

  const currentStepIndex = useMemo(() => {
    if (!booking) return 0
    const idx = BOOKING_STEPS.findIndex((s) => s.id === booking.status)
    return idx >= 0 ? idx : 0
  }, [booking])

  const handleReviewClose = useCallback(() => {
    setShowReview(false)
    dispatch(clearActiveBooking())
    navigate('/app/my-bookings', { replace: true })
  }, [dispatch, navigate])

  if (loading) {
    return (
      <div className="space-y-4">
        <AppStackScreenHeader title="Tracking" backTo="/app" />
        <div className="flex items-center justify-center py-16">
          <Loader2 className="h-8 w-8 animate-spin text-brand" />
        </div>
      </div>
    )
  }

  if (error || !booking) {
    return (
      <div className="space-y-4">
        <AppStackScreenHeader title="Tracking" backTo="/app" />
        <GlassPanel className="p-6 text-center">
          <p className="text-sm font-semibold text-rose-700">{error || 'Booking not found'}</p>
        </GlassPanel>
      </div>
    )
  }

  if (booking.status === 'FAILED' || booking.status === 'CANCELLED') {
    return (
      <div className="space-y-4 pb-8">
        <AppStackScreenHeader title="Job Tracking" backTo="/app" />
        <GlassPanel className="p-6 text-center">
          <div className="mx-auto mb-4 flex h-16 w-16 items-center justify-center rounded-full bg-rose-100 text-rose-600">
            <AlertCircle className="h-8 w-8" aria-hidden />
          </div>
          <h3 className="text-lg font-extrabold text-slate-900">
            Booking {booking.status === 'FAILED' ? 'Unavailable' : 'Cancelled'}
          </h3>
          <p className="mt-2 text-sm leading-relaxed text-slate-500">
            {booking.status === 'FAILED'
              ? 'No nearby workers were able to accept this request in time. You can retry booking right away.'
              : 'This booking has been cancelled.'}
          </p>
          {booking.status === 'CANCELLED' && booking.cancellation ? (
            <p className="mt-3 rounded-xl bg-rose-50 px-3 py-2 text-xs font-semibold text-rose-700 ring-1 ring-rose-100">
              Reason: {cancellationReasonText(booking)}
            </p>
          ) : null}
          <div className="mt-5 flex gap-3">
            <AppSecondaryButton as={Link} to="/app/my-bookings" className="flex-1 py-3 text-xs">
              My Bookings
            </AppSecondaryButton>
            <AppPrimaryButton as={Link} to="/app" className="flex-1 py-3 text-xs">
              Book Again
            </AppPrimaryButton>
          </div>
        </GlassPanel>
      </div>
    )
  }

  const labor = booking.laborId || (booking.assignments && booking.assignments[0]?.labourId)
  const displayStartOtp = booking.assignments?.length > 0 ? booking.assignments[0].startOtp : booking.startOtp
  const displayCompletionOtp = booking.assignments?.length > 0 ? booking.assignments[0].completionOtp : booking.completionOtp

  const serviceTitle =
    booking.serviceId?.name ||
    booking.subcategoryId?.name ||
    (booking.contractorInfo?.services?.length
      ? `${booking.contractorInfo.services.length} Services`
      : 'Service Booking')

  const isBroadcasting = booking.status === 'BROADCASTING'
  const statusSubtitle = (() => {
    if (booking.type === 'SCHEDULED' && booking.status === 'CREATED') {
      return 'Confirmed — we will alert nearby workers 1 hour before your slot.'
    }
    if (booking.status === 'BROADCASTING') {
      return booking.eligibleLabourCount > 0
        ? `Sent to ${booking.eligibleLabourCount} verified worker${booking.eligibleLabourCount === 1 ? '' : 's'} nearby`
        : 'Matching with verified workers near your location...'
    }
    if (booking.status === 'ACCEPTED') return 'Your worker is getting ready to head your way.'
    if (booking.status === 'EN_ROUTE') return 'Worker is on the way. Share Start OTP upon arrival.'
    if (booking.status === 'STARTED') return 'Work is currently in progress.'
    if (booking.status === 'COMPLETED') return 'Job completed. Thank you for choosing KaamExpert!'
    return 'Tracking live booking updates'
  })()

  const scheduleDateLabel =
    booking.type === 'SCHEDULED'
      ? booking.scheduledAt
        ? new Date(booking.scheduledAt).toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short' })
        : 'Scheduled'
      : 'Today (Instant)'

  const timeRangeLabel =
    booking.type === 'SCHEDULED'
      ? `${formatTime12(booking.timeSlot) || '10:00 AM'} – ${
          formatTime12(
            booking.endTime ||
              calculateEndTime(booking.timeSlot, booking.durationMinutes || (booking.hours ? booking.hours * 60 : 60)),
          ) || 'N/A'
        }`
      : booking.timeSlot
        ? `${formatTime12(booking.timeSlot)} onwards`
        : 'Earliest available'

  const durationLabel =
    booking.selectedSlotLabel ||
    (booking.durationMinutes
      ? booking.durationMinutes < 60
        ? `${booking.durationMinutes} Minutes`
        : `${+(booking.durationMinutes / 60).toFixed(1)} Hours`
      : booking.hours
        ? `${booking.hours} ${booking.hours === 1 ? 'Hour' : 'Hours'}`
        : null)

  return (
    <div className="space-y-4 pb-8 font-sans">
      <AppStackScreenHeader title="Job Tracking" backTo="/app" />

      {/* 1. Live Status Hero Card */}
      <GlassPanel
        className={`relative overflow-hidden border p-4 shadow-sm ${
          isBroadcasting
            ? 'border-brand/25 bg-gradient-to-br from-brand/10 via-white to-blue-50/70'
            : 'border-slate-200/80 bg-white'
        }`}
      >
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2">
              {isBroadcasting ? (
                <span className="relative flex h-2.5 w-2.5">
                  <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-brand opacity-75" />
                  <span className="relative inline-flex h-2.5 w-2.5 rounded-full bg-brand" />
                </span>
              ) : (
                <ShieldCheck className="h-4 w-4 shrink-0 text-brand" aria-hidden />
              )}
              <p className="text-[11px] font-bold uppercase tracking-wider text-brand">Current Status</p>
            </div>
            <h2 className="mt-1.5 text-xl font-black tracking-tight text-slate-900">
              {booking.type === 'SCHEDULED' && booking.status === 'CREATED'
                ? 'Scheduled (Awaiting Worker)'
                : BOOKING_STEPS[currentStepIndex]?.label || booking.status}
            </h2>
            <p className="mt-1 text-xs font-medium leading-relaxed text-slate-600">{statusSubtitle}</p>
          </div>
          <span
            className={`inline-flex shrink-0 items-center gap-1 rounded-full px-2.5 py-1 text-[10px] font-extrabold uppercase tracking-wide ${
              booking.type === 'INSTANT'
                ? 'bg-amber-100 text-amber-800'
                : 'bg-blue-100 text-blue-800'
            }`}
          >
            {booking.type === 'INSTANT' ? <Zap className="h-3 w-3" aria-hidden /> : <Calendar className="h-3 w-3" aria-hidden />}
            {booking.type || 'INSTANT'}
          </span>
        </div>
      </GlassPanel>

      {/* Cancel — only possible until a worker accepts */}
      {canCancelBooking(booking) ? (
        <GlassPanel className="flex items-center justify-between gap-3 border border-rose-100 bg-rose-50/40 p-3.5">
          <p className="min-w-0 text-xs font-medium leading-snug text-slate-600">
            Changed your plans? You can cancel for free until a worker accepts.
          </p>
          <button
            type="button"
            onClick={() => setCancelOpen(true)}
            className="inline-flex shrink-0 items-center gap-1.5 rounded-xl bg-white px-3.5 py-2 text-xs font-extrabold text-rose-600 ring-1 ring-rose-200 transition hover:bg-rose-50 active:scale-[0.97]"
          >
            <XCircle className="h-4 w-4" aria-hidden />
            Cancel booking
          </button>
        </GlassPanel>
      ) : isCancelLocked(booking) ? (
        <p className="px-1 text-center text-[11px] font-medium text-slate-400">
          A worker has accepted this booking, so it can no longer be cancelled.
        </p>
      ) : null}
      <CancelBookingSheet
        booking={booking}
        open={cancelOpen}
        onClose={() => setCancelOpen(false)}
        onCancelled={(updated, opts) => {
          if (opts?.refresh) {
            bookingsApi.getBookingStatus(bookingId).then((res) => res.data?.booking && setBooking(res.data.booking)).catch(() => {})
          } else if (updated) {
            setBooking((prev) => (prev ? { ...prev, ...updated, status: 'CANCELLED' } : prev))
            dispatch(updateBookingStatusAction('CANCELLED'))
          }
        }}
      />

      {/* 2. Prominent OTP Card (when worker is En Route or Started) */}
      {(booking.status === 'EN_ROUTE' && displayStartOtp) ? (
        booking.assignments?.length > 1 ? (
          <GlassPanel className="border-brand/25 bg-brand/5 p-4">
            <p className="mb-3 text-center text-xs font-bold uppercase tracking-wider text-brand">Start OTPs</p>
            <div className="grid grid-cols-2 gap-3">
              {booking.assignments.map((a) => (
                <div key={a.labourId?._id || Math.random()} className="rounded-xl border border-brand/15 bg-white p-3 text-center shadow-sm">
                  <p className="mb-1 truncate text-[10px] font-bold text-slate-500">{a.labourId?.fullName || 'Labour'}{a.labourId?.gender ? ` · ${genderText(a.labourId.gender)}` : ''}</p>
                  <p className="text-xl font-black tracking-widest text-slate-900">{a.startOtp}</p>
                </div>
              ))}
            </div>
            <p className="mt-3 text-center text-xs font-semibold text-slate-600">Share these with the workers to start the job.</p>
          </GlassPanel>
        ) : (
          <GlassPanel className="border-brand/25 bg-brand/5 p-4 text-center">
            <p className="text-xs font-bold uppercase tracking-wider text-brand">Start OTP</p>
            <p className="mt-1.5 text-3xl font-black tracking-[0.22em] text-slate-900">{displayStartOtp}</p>
            <p className="mt-1 text-xs font-semibold text-slate-600">Share this code with your worker when they arrive.</p>
          </GlassPanel>
        )
      ) : (booking.status === 'STARTED' && displayCompletionOtp) ? (
        booking.assignments?.length > 1 ? (
          <GlassPanel className="border-blue-600/25 bg-blue-50/90 p-4">
            <p className="mb-3 text-center text-xs font-bold uppercase tracking-wider text-blue-700">Completion OTPs</p>
            <div className="grid grid-cols-2 gap-3">
              {booking.assignments.map((a) => (
                <div key={a.labourId?._id || Math.random()} className="rounded-xl border border-blue-600/15 bg-white p-3 text-center shadow-sm">
                  <p className="mb-1 truncate text-[10px] font-bold text-slate-500">{a.labourId?.fullName || 'Labour'}{a.labourId?.gender ? ` · ${genderText(a.labourId.gender)}` : ''}</p>
                  <p className="text-xl font-black tracking-widest text-slate-900">{a.completionOtp}</p>
                </div>
              ))}
            </div>
            <p className="mt-3 text-center text-xs font-semibold text-slate-600">Share these with the workers once the job is completed.</p>
          </GlassPanel>
        ) : (
          <GlassPanel className="border-blue-600/25 bg-blue-50/90 p-4 text-center">
            <p className="text-xs font-bold uppercase tracking-wider text-blue-700">Completion OTP</p>
            <p className="mt-1.5 text-3xl font-black tracking-[0.22em] text-slate-900">{displayCompletionOtp}</p>
            <p className="mt-1 text-xs font-semibold text-slate-600">Share this code with your worker after work finishes.</p>
          </GlassPanel>
        )
      ) : null}

      {/* 3. Live Map Tracking */}
      {booking.status === 'EN_ROUTE' && labourLocation && (
        <GlassPanel className="overflow-hidden p-0">
          <div className="border-b border-slate-100 bg-slate-50/80 px-4 py-2.5">
            <p className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-slate-500">
              <MapPin className="h-3.5 w-3.5 text-brand" aria-hidden /> Live Worker Location
            </p>
          </div>
          <div className="relative h-48 w-full bg-slate-100">
            <iframe
              width="100%"
              height="100%"
              style={{ border: 0 }}
              loading="lazy"
              allowFullScreen
              referrerPolicy="no-referrer-when-downgrade"
              src={`https://maps.google.com/maps?q=${labourLocation.lat},${labourLocation.lng}&z=15&output=embed`}
            />
          </div>
        </GlassPanel>
      )}

      {/* 4. Assigned Worker Card */}
      {labor && (
        <GlassPanel className="overflow-hidden p-0">
          <div className="border-b border-slate-100 bg-slate-50/80 px-4 py-2.5">
            <p className="text-xs font-bold uppercase tracking-wider text-slate-500">Assigned Worker</p>
          </div>
          <div className="flex items-center gap-3.5 p-4">
            {(labor.profileImageUrl || labor.profilePic) ? (
              <img
                src={labor.profileImageUrl || labor.profilePic}
                alt=""
                className="h-14 w-14 rounded-2xl object-cover ring-2 ring-slate-100"
              />
            ) : (
              <span className="flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl bg-brand/10 text-brand">
                <User className="h-7 w-7" />
              </span>
            )}
            <div className="min-w-0 flex-1">
              <p className="truncate text-base font-extrabold text-slate-900">{labor.fullName || 'Worker'}</p>
              <p className="mt-0.5 flex flex-wrap items-center gap-1.5 text-xs font-medium text-slate-500">
                Verified service professional
                <GenderBadge gender={labor.gender} />
              </p>
            </div>
            {labor.phone && (
              <a
                href={`tel:${labor.phone}`}
                className="inline-flex shrink-0 items-center gap-1.5 rounded-xl bg-brand px-3.5 py-2 text-xs font-bold text-white shadow-sm transition hover:bg-brand/90"
              >
                <Phone className="h-3.5 w-3.5" aria-hidden />
                Call
              </a>
            )}
          </div>
        </GlassPanel>
      )}

      {/* 5. Progress Stepper */}
      <GlassPanel className="p-4 sm:p-5">
        <p className="mb-4 text-xs font-bold uppercase tracking-wider text-slate-500">Booking Progress</p>
        <ol className="relative space-y-4">
          {BOOKING_STEPS.map((step, i) => {
            const done = i <= currentStepIndex
            const isCurrent = i === currentStepIndex
            const isLast = i === BOOKING_STEPS.length - 1
            return (
              <motion.li
                key={step.id}
                initial={reduce ? false : { opacity: 0, x: -8 }}
                animate={{ opacity: 1, x: 0 }}
                transition={{ delay: i * 0.06 }}
                className="relative flex items-center gap-3.5"
              >
                {!isLast && (
                  <span
                    className={`absolute left-[17px] top-9 h-4 w-0.5 ${
                      i < currentStepIndex ? 'bg-brand' : 'bg-slate-200'
                    }`}
                    aria-hidden
                  />
                )}
                <span
                  className={`relative z-10 flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-xs font-black shadow-sm transition ${
                    done
                      ? 'bg-brand text-white shadow-brand/25'
                      : 'bg-slate-100 text-slate-400'
                  } ${isCurrent ? 'ring-4 ring-brand/20' : ''}`}
                >
                  {done ? <Check className="h-4 w-4" /> : i + 1}
                </span>
                <span className={`text-sm font-semibold ${done ? 'text-slate-900' : 'text-slate-400'}`}>
                  {step.label}
                </span>
                {isCurrent && (
                  <span className="ml-auto rounded-full bg-brand/10 px-2.5 py-0.5 text-[10px] font-extrabold uppercase tracking-wide text-brand">
                    Active
                  </span>
                )}
              </motion.li>
            )
          })}
        </ol>
      </GlassPanel>

      {/* 6. Booking Details */}
      <GlassPanel className="p-4 sm:p-5">
        <div className="mb-3.5 flex items-center justify-between gap-2">
          <p className="text-xs font-bold uppercase tracking-wider text-slate-500">Booking Details</p>
          <span className="rounded-lg bg-slate-100 px-2 py-0.5 font-mono text-[11px] font-bold text-slate-600">
            #{String(booking._id || bookingId).slice(-8).toUpperCase()}
          </span>
        </div>
        <div className="space-y-3 text-sm">
          <div className="flex items-start justify-between gap-3">
            <span className="font-semibold text-slate-500">Service</span>
            <span className="text-right font-bold text-slate-900">{serviceTitle}</span>
          </div>
          <div className="flex items-center justify-between gap-3">
            <span className="flex items-center gap-1.5 font-semibold text-slate-500">
              <Calendar className="h-3.5 w-3.5 text-slate-400" aria-hidden />
              Date
            </span>
            <span className="font-semibold text-slate-900">{scheduleDateLabel}</span>
          </div>
          <div className="flex items-center justify-between gap-3">
            <span className="flex items-center gap-1.5 font-semibold text-slate-500">
              <Clock className="h-3.5 w-3.5 text-slate-400" aria-hidden />
              Time
            </span>
            <span className={`font-semibold ${booking.type === 'SCHEDULED' ? 'text-brand' : 'text-slate-900'}`}>
              {timeRangeLabel}
            </span>
          </div>
          {durationLabel && (
            <div className="flex items-center justify-between gap-3">
              <span className="font-semibold text-slate-500">Duration</span>
              <span className="font-semibold text-slate-900">{durationLabel}</span>
            </div>
          )}
          {Number(booking.quantity) > 1 && (
            <div className="flex items-center justify-between gap-3">
              <span className="flex items-center gap-1.5 font-semibold text-slate-500">
                <Users className="h-3.5 w-3.5 text-slate-400" aria-hidden />
                Workers
              </span>
              <span className="font-semibold text-slate-900">{booking.quantity}</span>
            </div>
          )}
          <div className="rounded-xl border border-slate-100 bg-slate-50/80 p-3">
            <p className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wide text-slate-500">
              <MapPin className="h-3.5 w-3.5 text-brand" aria-hidden />
              Service Location
            </p>
            <p className="mt-1 text-xs font-medium leading-relaxed text-slate-700">
              {booking.address?.locationText || 'Address unavailable'}
            </p>
          </div>
        </div>
      </GlassPanel>

      {/* 7. Payment Summary */}
      <GlassPanel className="p-4 sm:p-5 text-sm">
        <p className="mb-3 text-xs font-bold uppercase tracking-wider text-slate-500">Payment Summary</p>
        <div className="space-y-2.5">
          <div className="flex items-center justify-between">
            <span className="font-semibold text-slate-500">Total Bill</span>
            <span className="text-base font-black text-slate-900">
              ₹{Math.round(booking.totalAmount || 0).toLocaleString('en-IN')}
            </span>
          </div>
          {Number(booking.walletAmountUsed) > 0 && (
            <div className="flex items-center justify-between text-emerald-700">
              <span className="font-semibold">Wallet Applied</span>
              <span className="font-bold">−₹{Math.round(booking.walletAmountUsed).toLocaleString('en-IN')}</span>
            </div>
          )}
          {booking.paymentMethod && (
            <div className="flex items-center justify-between border-t border-slate-100 pt-2.5">
              <span className="flex items-center gap-1.5 font-semibold text-slate-500">
                <CreditCard className="h-3.5 w-3.5 text-slate-400" aria-hidden />
                Payment Method
              </span>
              <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-extrabold text-slate-800">
                {booking.paymentMethod}
              </span>
            </div>
          )}
        </div>
      </GlassPanel>

      {/* Review Modal */}
      <BookingReviewModal
        open={showReview}
        bookingId={bookingId}
        workerName={booking?.laborId?.fullName || booking?.laborId?.name || booking?.assignments?.[0]?.labourId?.fullName || ''}
        revieweeId={booking?.laborId?._id || booking?.assignments?.[0]?.labourId?._id}
        onClose={handleReviewClose}
        onSubmitted={() => {
          markReviewed(bookingId, booking?.laborId?._id || booking?.assignments?.[0]?.labourId?._id)
          setShowReview(false)
        }}
      />
    </div>
  )
}
