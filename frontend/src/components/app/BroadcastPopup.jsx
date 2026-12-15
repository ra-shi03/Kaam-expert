import { useCallback, useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion'
import { AlertCircle, Banknote, Calendar, Check, Clock, IndianRupee, Loader2, MapPin, Wallet, X, Zap } from 'lucide-react'
import { useSelector } from 'react-redux'
import { broadcastsApi } from '../../api/broadcastsApi.js'
import { ApiError } from '../../api/http.js'
import { useSocket } from '../../context/SocketContext.jsx'
import { USER_ROLES } from '../../constants/userRoles.js'
import { playBroadcastSoundOnce, startBroadcastSound, stopBroadcastSound } from '../../lib/notificationSound.js'
import { showBroadcastNotification, clearBroadcastNotification } from '../../lib/broadcastNotification.js'
import { registerFCMToken } from '../../services/pushNotificationService.js'

/** 240 -> "4 Hours", 90 -> "1.5 Hours", 45 -> "45 Minutes" */
function formatTotalHours(minutes) {
  const mins = Number(minutes)
  if (mins < 60) return `${mins} Minutes`
  const hours = +(mins / 60).toFixed(1)
  return `${hours} ${hours === 1 ? 'Hour' : 'Hours'}`
}

export function BroadcastPopup() {
  const socket = useSocket()
  const navigate = useNavigate()
  const reduce = useReducedMotion()
  const user = useSelector((s) => s.auth.user)
  const userId = String(user?._id || user?.id || '')
  const dismissedKey = userId ? `kaam_dismissed_broadcasts_${userId}` : 'kaam_dismissed_broadcasts'
  const timerRef = useRef(null)
  const lastFetchRef = useRef(0)
  const socketRef = useRef(socket)
  useEffect(() => {
    socketRef.current = socket
  }, [socket])
  const initialTimeoutRef = useRef(30)
  // Offers this worker already rejected / let expire / accepted: never show them again (scoped per signed-in user)
  const dismissedRef = useRef(new Set())
  useEffect(() => {
    try {
      dismissedRef.current = new Set(JSON.parse(sessionStorage.getItem(dismissedKey) || '[]'))
    } catch {
      dismissedRef.current = new Set()
    }
    setIncoming(null)
    setError('')
    setRechargePrompt(null)
    setResponding(false)
    setSelectedServiceId(null)
  }, [dismissedKey])

  const markDismissed = useCallback((bookingId) => {
    if (!bookingId) return
    dismissedRef.current.add(String(bookingId))
    try { sessionStorage.setItem(dismissedKey, JSON.stringify([...dismissedRef.current].slice(-100))) } catch { /* storage unavailable */ }
  }, [dismissedKey])

  const unmarkDismissed = useCallback((bookingId) => {
    if (!bookingId) return
    dismissedRef.current.delete(String(bookingId))
    try { sessionStorage.setItem(dismissedKey, JSON.stringify([...dismissedRef.current].slice(-100))) } catch { /* storage unavailable */ }
  }, [dismissedKey])

  const [incoming, setIncoming] = useState(null)
  const [timeLeft, setTimeLeft] = useState(30)
  const [responding, setResponding] = useState(false)
  const [error, setError] = useState('')
  const [selectedServiceId, setSelectedServiceId] = useState(null)
  /** { bookingId, amount } when the server refused the accept because the wallet can't cover the fee / dues */
  const [rechargePrompt, setRechargePrompt] = useState(null)

  // Only render for labour and contractor users
  const isWorkerOrContractor = user?.role === USER_ROLES.LABOUR || user?.role === 'labour' || user?.role === USER_ROLES.CONTRACTOR || user?.role === 'contractor'

  // Push setup for workers: browsers (iOS especially) only show the permission prompt from a user gesture,
  // so ask on the first tap/key press. Also re-sync the token if permission was already granted.
  useEffect(() => {
    if (!isWorkerOrContractor || typeof Notification === 'undefined') return undefined
    const register = (force) => registerFCMToken(force).catch((e) => console.warn('Push registration failed', e))

    if (Notification.permission === 'granted') {
      const syncKey = userId ? `kaam_broadcast_push_synced_${userId}` : null
      let syncedForUser = false
      try {
        syncedForUser = Boolean(syncKey && sessionStorage.getItem(syncKey) === '1')
      } catch {
        /* storage unavailable */
      }
      if (!localStorage.getItem('fcm_token_web') || !syncedForUser) {
        register(true).then((tok) => {
          if (tok && syncKey) {
            try {
              sessionStorage.setItem(syncKey, '1')
            } catch {
              /* storage unavailable */
            }
          }
        })
      }
      return undefined
    }
    if (Notification.permission === 'denied') return undefined

    const events = ['pointerdown', 'touchend', 'click', 'keydown']
    const onGesture = () => {
      events.forEach((e) => window.removeEventListener(e, onGesture))
      register(true)
    }
    events.forEach((e) => window.addEventListener(e, onGesture, { passive: true }))
    return () => events.forEach((e) => window.removeEventListener(e, onGesture))
  }, [isWorkerOrContractor, userId])

  // A push arrived while this tab was open but hidden: the service worker can't play audio, so ring here
  useEffect(() => {
    if (!isWorkerOrContractor || !('serviceWorker' in navigator)) return undefined
    const onMessage = (event) => {
      if (event.data?.type === 'PLAY_BROADCAST_SOUND') playBroadcastSoundOnce()
    }
    navigator.serviceWorker.addEventListener('message', onMessage)
    return () => navigator.serviceWorker.removeEventListener('message', onMessage)
  }, [isWorkerOrContractor])

  // Listen for broadcast events
  useEffect(() => {
    if (!socket || !isWorkerOrContractor) return

    const handleBroadcast = (data) => {
      if (!data?.bookingId || dismissedRef.current.has(String(data.bookingId))) return
      const isSched = data.type === 'SCHEDULED' && (data.scheduledAt || data.date)
      const timeout = isSched
        ? Math.max(30, Math.floor((new Date(data.scheduledAt || data.date).getTime() - Date.now()) / 1000))
        : Math.max(5, Math.floor((data.timeoutMs || 300000) / 1000))
      initialTimeoutRef.current = timeout
      setIncoming(data)
      setTimeLeft(timeout)
      setError('')
      setResponding(false)
      setSelectedServiceId(null)
    }

    socket.on('BOOKING_RECEIVED', handleBroadcast)
    const handleExpired = (data) => {
      markDismissed(data.bookingId)
      setIncoming((prev) => (String(prev?.bookingId) === String(data.bookingId) ? null : prev))
    }
    socket.on('BOOKING_EXPIRED', handleExpired)

    return () => {
      socket.off('BOOKING_RECEIVED', handleBroadcast)
      socket.off('BOOKING_EXPIRED', handleExpired)
    }
  }, [socket, isWorkerOrContractor, markDismissed])

  // Play /broadcast.mp3 on loop while a job offer is showing; stops when answered, expired or dismissed
  const incomingBookingId = incoming?.bookingId
  const incomingRef = useRef(null)
  useEffect(() => {
    incomingRef.current = incoming
  }, [incoming])
  useEffect(() => {
    if (!incomingBookingId) return undefined
    startBroadcastSound()
    // Also raise a system notification (shows when the tab is hidden / the phone is locked)
    showBroadcastNotification(incomingRef.current)
    return () => {
      stopBroadcastSound()
      clearBroadcastNotification(incomingBookingId)
    }
  }, [incomingBookingId])

  // Fetch pending broadcasts on mount, socket connect, tab focus/visibility, custom triggers, and fast reliable 5s polling
  useEffect(() => {
    if (!isWorkerOrContractor) return undefined

    const applyOffers = (offers, targetBookingId = null) => {
      const visibleOffers = offers.filter((o) => !dismissedRef.current.has(String(o.bookingId)))
      if (visibleOffers.length > 0) {
        const offer = (targetBookingId && visibleOffers.find((o) => String(o.bookingId) === String(targetBookingId))) || visibleOffers[0]
        const isSched = offer.type === 'SCHEDULED' && (offer.scheduledAt || offer.date)
        const timeout = isSched
          ? Math.max(30, Math.floor((new Date(offer.scheduledAt || offer.date).getTime() - Date.now()) / 1000))
          : Math.max(5, Math.floor((offer.timeoutMs || 300000) / 1000))
        setIncoming((prev) => {
          if (String(prev?.bookingId) === String(offer.bookingId) && !targetBookingId) return prev
          initialTimeoutRef.current = timeout
          setTimeLeft(timeout)
          setError('')
          setResponding(false)
          setSelectedServiceId(null)
          return offer
        })
      } else {
        setIncoming((prev) => (prev && !offers.some((o) => String(o.bookingId) === String(prev.bookingId)) ? null : prev))
      }
    }

    const fetchPending = (force = false, targetBookingId = null) => {
      if (!force && Date.now() - lastFetchRef.current < 15000) return
      lastFetchRef.current = Date.now()
      broadcastsApi
        .getPendingBroadcasts()
        .then((res) => {
          applyOffers(res.data?.offers || [], targetBookingId)
        })
        .catch((err) => console.error('Failed to fetch pending broadcasts', err))
    }

    fetchPending(true)

    const handleVisibility = () => {
      if (document.visibilityState === 'visible') {
        fetchPending(false)
      }
    }

    const handleRefreshEvent = (event) => {
      fetchPending(true, event?.detail?.bookingId || null)
    }

    const handleOpenEvent = (event) => {
      const targetId = event?.detail?.bookingId
      if (targetId) unmarkDismissed(targetId)
      fetchPending(true, targetId || null)
    }

    window.addEventListener('kaam-refresh-broadcasts', handleRefreshEvent)
    window.addEventListener('kaam-open-broadcast', handleOpenEvent)
    document.addEventListener('visibilitychange', handleVisibility)

    // Offers arrive in real time via Socket.io, but a socket can look connected while events are lost
    // (mobile WebView, flaky network, proxy). A light 10s poll guarantees the offer still shows up.
    const timer = setInterval(() => {
      if (document.visibilityState === 'visible') fetchPending(true)
    }, 10000)
    const onSocketConnect = () => fetchPending(true)
    socket?.on('connect', onSocketConnect)

    return () => {
      window.removeEventListener('kaam-refresh-broadcasts', handleRefreshEvent)
      window.removeEventListener('kaam-open-broadcast', handleOpenEvent)
      document.removeEventListener('visibilitychange', handleVisibility)
      clearInterval(timer)
      socket?.off('connect', onSocketConnect)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isWorkerOrContractor, socket, userId])

  // Countdown timer
  useEffect(() => {
    if (!incoming) return

    timerRef.current = setInterval(() => {
      setTimeLeft((prev) => {
        if (prev <= 1) {
          clearInterval(timerRef.current)
          // For INSTANT bookings: auto-reject so subsequent workers in queue can receive it.
          // For SCHEDULED bookings: DO NOT reject on backend; dismiss popup while leaving offer alive in liveOffers.
          if (incoming?.bookingId) markDismissed(incoming.bookingId)
          if (incoming?.type !== 'SCHEDULED' && incoming?.bookingId) {
            broadcastsApi.rejectBroadcast(incoming.bookingId).catch(() => {})
            window.dispatchEvent(new CustomEvent('kaam-broadcast-responded', { detail: { bookingId: incoming.bookingId } }))
          }
          setIncoming(null)
          return 0
        }
        return prev - 1
      })
    }, 1000)

    return () => {
      if (timerRef.current) clearInterval(timerRef.current)
    }
  }, [incoming, markDismissed])

  const handleAccept = useCallback(async () => {
    if (!incoming) return

    // If multi-service and no selection yet, prompt
    if (incoming.requiresServiceSelection && !selectedServiceId) {
      setError('Please choose which service you want to accept.')
      return
    }

    setResponding(true)
    setError('')
    setRechargePrompt(null)
    try {
      const payload = selectedServiceId ? { serviceId: selectedServiceId } : {}
      await broadcastsApi.acceptBroadcast(incoming.bookingId, payload)
      if (timerRef.current) clearInterval(timerRef.current)
      const bookingId = incoming.bookingId
      markDismissed(bookingId)
      window.dispatchEvent(new CustomEvent('kaam-broadcast-responded', { detail: { bookingId } }))
      setIncoming(null)
      navigate(`/app/active-job/${bookingId}`)
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to accept')
      if (err instanceof ApiError && ['LOW_WALLET_BALANCE', 'DUES_LIMIT_REACHED'].includes(err.code)) {
        setRechargePrompt({ bookingId: incoming.bookingId, amount: Math.max(1, Math.ceil(err.data?.shortfall || 0)) })
      }
      setResponding(false)
    }
  }, [incoming, navigate, selectedServiceId, markDismissed])

  // Hide the offer (without rejecting it) and go recharge — scheduled offers stay in the pending list
  const handleGoRecharge = useCallback(() => {
    if (timerRef.current) clearInterval(timerRef.current)
    const amount = rechargePrompt?.amount || 0
    setIncoming(null)
    setRechargePrompt(null)
    setError('')
    navigate(`/app/wallet?recharge=${amount}`)
  }, [navigate, rechargePrompt])

  const handleReject = useCallback(async () => {
    if (!incoming) return
    setResponding(true)
    // Remember it before the network call so an in-flight poll can't pop the same offer back up
    const rejectedId = incoming.bookingId
    markDismissed(rejectedId)
    try {
      await broadcastsApi.rejectBroadcast(rejectedId)
    } catch {
      /* ignore */
    } finally {
      if (timerRef.current) clearInterval(timerRef.current)
      window.dispatchEvent(new CustomEvent('kaam-broadcast-responded', { detail: { bookingId: rejectedId } }))
      setIncoming(null)
      setResponding(false)
    }
  }, [incoming, markDismissed])

  if (!isWorkerOrContractor) return null

  const services = incoming?.services || []
  const requiresSelection = incoming?.requiresServiceSelection && services.length > 1
  const selectedService = services.find(s => s.serviceId === selectedServiceId)

  return (
    <AnimatePresence>
      {incoming && (
        <>
          {/* Backdrop */}
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-[300] bg-black/60 backdrop-blur-sm"
          />

          {/* Popup */}
          <motion.div
            initial={reduce ? false : { opacity: 0, y: 60, scale: 0.9 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={reduce ? undefined : { opacity: 0, y: 40, scale: 0.9 }}
            transition={{ type: 'spring', stiffness: 300, damping: 25 }}
            className="fixed inset-x-4 bottom-6 z-[301] mx-auto max-w-md rounded-3xl bg-white shadow-2xl overflow-hidden"
          >
            {/* Timer Bar */}
            <div className="relative h-1.5 overflow-hidden rounded-t-3xl bg-slate-100">
              <div
                className="h-full bg-gradient-to-r from-brand to-blue-400 transition-[width] duration-1000 ease-linear"
                style={{
                  width: `${Math.max(0, Math.min(100, (timeLeft / (initialTimeoutRef.current || 30)) * 100))}%`,
                }}
              />
            </div>

            <div className="p-5 max-h-[82vh] overflow-y-auto">
              {/* Header */}
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-brand/10 text-brand">
                    <Zap className="h-5 w-5" aria-hidden />
                  </span>
                  <div>
                    <p className="text-base font-extrabold text-slate-900">New Job!</p>
                    <p className="text-xs text-slate-500">{incoming.type || 'INSTANT'} booking</p>
                  </div>
                </div>
                <div className="flex items-center gap-1.5 rounded-full bg-amber-50 px-3 py-1.5 ring-1 ring-amber-200/80">
                  <Clock className="h-3.5 w-3.5 text-amber-600" aria-hidden />
                  <span className="text-sm font-extrabold text-amber-700">
                    {timeLeft > 3600
                      ? `${Math.floor(timeLeft / 3600)}h ${Math.floor((timeLeft % 3600) / 60)}m`
                      : timeLeft > 60
                      ? `${Math.floor(timeLeft / 60)}m ${timeLeft % 60}s`
                      : `${timeLeft}s`}
                  </span>
                </div>
              </div>

              {/* Customer Details */}
              {(incoming.customerName || incoming.customer) && (
                <div className="mt-4 rounded-2xl bg-brand/5 p-3 flex items-center justify-between">
                  <div>
                    <p className="text-xs font-semibold text-brand/80">Customer</p>
                    <p className="text-sm font-bold text-slate-900">{incoming.customerName || incoming.customer?.fullName || incoming.customer?.name}</p>
                  </div>
                  {!requiresSelection && incoming.serviceName && (
                    <div className="text-right">
                      <p className="text-xs font-semibold text-brand/80">Service</p>
                      <p className="text-sm font-bold text-slate-900 line-clamp-1">{incoming.serviceName}</p>
                    </div>
                  )}
                </div>
              )}

              {/* Service Selection for multi-service contractor bookings */}
              {requiresSelection && (
                <div className="mt-4">
                  <p className="text-xs font-bold text-slate-600 mb-2 uppercase tracking-wide">
                    Choose your service:
                  </p>
                  <div className="space-y-2">
                    {services.map((svc) => {
                      const isSelected = selectedServiceId === svc.serviceId
                      return (
                        <button
                          key={svc.serviceId}
                          type="button"
                          onClick={() => setSelectedServiceId(svc.serviceId)}
                          className={`w-full flex items-center justify-between rounded-2xl border-2 px-4 py-3 text-left transition ${
                            isSelected
                              ? 'border-brand bg-brand/5 shadow-sm'
                              : 'border-slate-200 bg-white hover:border-brand/40'
                          }`}
                        >
                          <div>
                            <p className="font-bold text-sm text-slate-900">{svc.name}</p>
                            <p className="text-xs text-slate-500 mt-0.5">
                              ₹{svc.pricePerHour}/hr · {incoming.selectedSlotLabel || (typeof incoming.duration === 'string' ? incoming.duration : `${incoming.duration || 1} hr`)}
                            </p>
                          </div>
                          <div className="flex items-center gap-2">
                            <div className="text-right">
                              <p className="text-[10px] text-slate-400">You earn</p>
                              <p className="font-extrabold text-blue-700 text-base">₹{svc.estimatedEarnings}</p>
                            </div>
                            <div className={`h-5 w-5 rounded-full border-2 flex items-center justify-center flex-shrink-0 transition ${
                              isSelected ? 'border-brand bg-brand' : 'border-slate-300'
                            }`}>
                              {isSelected && <Check className="h-3 w-3 text-white" />}
                            </div>
                          </div>
                        </button>
                      )
                    })}
                  </div>
                </div>
              )}

              {/* Single-service or selected-service earnings */}
              <div className="mt-4 space-y-2 rounded-2xl bg-slate-50 p-3">
                <div className="flex items-center justify-between text-sm">
                  <span className="flex items-center gap-1.5 text-slate-500">
                    <IndianRupee className="h-3.5 w-3.5" aria-hidden />
                    {requiresSelection ? 'Selected Earnings' : 'Estimated Earnings'}
                  </span>
                  <span className="text-lg font-extrabold text-blue-700">
                    {requiresSelection
                      ? selectedService ? `₹${selectedService.estimatedEarnings}` : '—'
                      : `₹${incoming.estimatedEarnings || incoming.laborShare || incoming.basePrice}`
                    }
                  </span>
                </div>
                {incoming.paymentMethod ? (
                  <div className="flex items-center justify-between text-sm">
                    <span className="text-slate-500">Payment</span>
                    {incoming.paymentMethod === 'CASH' ? (
                      <span className="flex items-center gap-1 font-bold text-amber-800">
                        <Banknote className="h-3.5 w-3.5" aria-hidden />
                        Cash{incoming.cashPlatformFee > 0 ? ` · ₹${incoming.cashPlatformFee} fee from wallet` : ''}
                      </span>
                    ) : (
                      <span className="font-bold text-slate-800">Online</span>
                    )}
                  </div>
                ) : null}
                {incoming.type === 'SCHEDULED' && incoming.date && (
                  <div className="flex items-center justify-between text-sm">
                    <span className="text-slate-500">Date</span>
                    <span className="font-bold text-slate-800">
                      {new Date(incoming.date).toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short' })}
                    </span>
                  </div>
                )}
                {(incoming.timeRange || incoming.startTime || incoming.time) && (
                  <div className="flex items-center justify-between text-sm">
                    <span className="text-slate-500">Timing</span>
                    <span className="font-bold text-slate-800 text-right">
                      {incoming.durationMinutes > 0
                        ? formatTotalHours(incoming.durationMinutes)
                        : incoming.timeRange
                        ? incoming.timeRange
                        : (incoming.startTime && incoming.endTime ? `${incoming.startTime} – ${incoming.endTime}` : incoming.time)}
                    </span>
                  </div>
                )}
                {(incoming.selectedSlotLabel || incoming.duration) && (
                  <div className="flex items-center justify-between text-sm">
                    <span className="text-slate-500">Duration</span>
                    <span className="font-bold text-slate-800">
                      {incoming.selectedSlotLabel
                        ? incoming.selectedSlotLabel
                        : (typeof incoming.duration === 'string' && isNaN(Number(incoming.duration)))
                        ? incoming.duration
                        : (() => {
                            const num = Number(incoming.duration || 1)
                            if (num < 1) {
                              const mins = incoming.durationMinutes || Math.round(num * 60)
                              return `${mins} Minutes`
                            }
                            return `${+num.toFixed(1)} ${num === 1 ? 'Hour' : 'Hours'}`
                          })()
                      }
                    </span>
                  </div>
                )}
                {(incoming.customerLocation || incoming.address) && (
                  <div className="flex items-start gap-1.5 text-sm mt-2 border-t border-slate-200 pt-2">
                    <MapPin className="mt-0.5 h-3.5 w-3.5 shrink-0 text-brand" aria-hidden />
                    <span className="text-slate-700">
                      {incoming.customerLocation || (typeof incoming.address === 'object' ? incoming.address.locationText : incoming.address)}
                    </span>
                  </div>
                )}
                {incoming.approximateDistance !== undefined && (
                  <div className="flex items-center justify-between text-sm mt-1">
                    <span className="text-slate-500">Distance</span>
                    <span className="font-bold text-slate-800">
                      {incoming.approximateDistance < 1
                        ? `${(incoming.approximateDistance * 1000).toFixed(0)} m`
                        : `${incoming.approximateDistance.toFixed(1)} km`
                      }
                    </span>
                  </div>
                )}
              </div>

              {error && (
                <p className="mt-2 flex items-center gap-1 rounded-lg bg-rose-50 px-3 py-2 text-xs font-semibold text-rose-700">
                  <AlertCircle className="h-3.5 w-3.5 shrink-0" /> {error}
                </p>
              )}
              {rechargePrompt && rechargePrompt.bookingId === incoming.bookingId && (
                <button
                  type="button"
                  onClick={handleGoRecharge}
                  className="mt-2 flex w-full items-center justify-center gap-2 rounded-2xl bg-amber-500 px-4 py-3 text-sm font-extrabold text-white shadow-lg shadow-amber-500/25 transition hover:bg-amber-600 active:scale-[0.97]"
                >
                  <Wallet className="h-4 w-4" aria-hidden />
                  Recharge ₹{rechargePrompt.amount} to accept
                </button>
              )}

              {/* Actions */}
              <div className="mt-4 grid grid-cols-2 gap-3">
                <button
                  type="button"
                  disabled={responding}
                  onClick={handleReject}
                  className="flex items-center justify-center gap-2 rounded-2xl border-2 border-slate-200 bg-white px-4 py-3.5 text-sm font-extrabold text-slate-600 transition hover:border-rose-300 hover:bg-rose-50 hover:text-rose-700 active:scale-[0.97] disabled:opacity-50"
                >
                  <X className="h-4 w-4" aria-hidden />
                  Reject
                </button>
                <button
                  type="button"
                  disabled={responding || (requiresSelection && !selectedServiceId)}
                  onClick={handleAccept}
                  className="flex items-center justify-center gap-2 rounded-2xl bg-brand px-4 py-3.5 text-sm font-extrabold text-white shadow-lg shadow-brand/25 transition hover:bg-brand/90 active:scale-[0.97] disabled:opacity-50"
                >
                  {responding ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <>
                      <Check className="h-4 w-4" aria-hidden />
                      {requiresSelection && !selectedServiceId ? 'Pick Service' : 'Accept'}
                    </>
                  )}
                </button>
              </div>
            </div>
          </motion.div>
        </>
      )}
    </AnimatePresence>
  )
}
