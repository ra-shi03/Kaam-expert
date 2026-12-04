import { useCallback, useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useSelector } from 'react-redux'
import { Bell, X } from 'lucide-react'
import { useSocket } from '../../context/SocketContext.jsx'
import { notificationsApi } from '../../api/notificationsApi.js'
import { USER_ROLES } from '../../constants/userRoles.js'
import { installNotificationSoundUnlock, playNotificationSound } from '../../lib/notificationSound.js'

/** Socket events that should make a sound. New job offers are handled (with repeat) in BroadcastPopup. */
const SOUND_EVENTS = [
  'BOOKING_ACCEPTED',
  'BOOKING_FAILED',
  'BOOKING_STATUS_UPDATE',
  'BOOKING_UPDATED',
  'KYC_STATUS_UPDATE',
  'CASH_WALLET_RECHARGE_REQUIRED',
  // every notification the server saves to the inbox (job offers ring from BroadcastPopup instead)
  'NOTIFICATION_NEW',
]

const TOAST_TTL_MS = 6000

export function NotificationSoundListener() {
  const socket = useSocket()
  const navigate = useNavigate()
  const user = useSelector((s) => s.auth.user)
  const [toast, setToast] = useState(null)
  const seenKeysRef = useRef(new Map())
  const timerRef = useRef(null)

  const pushToast = useCallback((payload) => {
    if (!payload?.title) return
    const payloadType = payload?.type || payload?.data?.type
    const bookingId = payload?.data?.bookingId || payload?.bookingId || null
    const idKey = payload._id
      ? `id:${payload._id}`
      : payloadType === 'booking_received' && bookingId
        ? `bcast:${bookingId}`
        : `txt:${payload.title}|${payload.body || ''}`
    const now = Date.now()
    const prevTs = seenKeysRef.current.get(idKey)
    if (prevTs && now - prevTs < 5000) return
    seenKeysRef.current.set(idKey, now)
    if (seenKeysRef.current.size > 40) {
      for (const [k, ts] of seenKeysRef.current.entries()) {
        if (now - ts > 10000) seenKeysRef.current.delete(k)
      }
    }

    const fallbackUrl =
      user?.role === USER_ROLES.ADMIN
        ? '/admin'
        : user?.role === USER_ROLES.LABOUR
          ? '/app/notifications'
          : '/app/inbox'

    setToast({
      id: payload._id || null,
      type: payloadType || 'general',
      bookingId: bookingId ? String(bookingId) : null,
      title: payload.title,
      body: payload.body || '',
      url: payload.url || fallbackUrl,
    })

    if (timerRef.current) clearTimeout(timerRef.current)
    timerRef.current = setTimeout(() => setToast(null), TOAST_TTL_MS)
  }, [user?.role])

  useEffect(() => {
    installNotificationSoundUnlock()
    return () => {
      if (timerRef.current) clearTimeout(timerRef.current)
    }
  }, [])

  useEffect(() => {
    const onLive = (e) => {
      pushToast(e.detail)
    }
    window.addEventListener('kaam-live-notification', onLive)
    return () => window.removeEventListener('kaam-live-notification', onLive)
  }, [pushToast])

  useEffect(() => {
    if (!socket) return undefined
    const handlers = SOUND_EVENTS.map((eventName) => {
      const fn = (payload) => {
        const isBroadcast =
          payload?.type === 'booking_received' || payload?.data?.type === 'booking_received'
        playNotificationSound({ urgent: isBroadcast })
        if (eventName === 'NOTIFICATION_NEW' && payload) {
          pushToast(payload)
        }
      }
      socket.on(eventName, fn)
      return [eventName, fn]
    })
    return () => handlers.forEach(([eventName, fn]) => socket.off(eventName, fn))
  }, [socket, pushToast])

  if (!toast) return null

  return (
    <div className="pointer-events-none fixed inset-x-0 top-3 z-[320] mx-auto flex max-w-md justify-center px-3">
      <div
        role="status"
        className="pointer-events-auto flex w-full items-start gap-3 rounded-2xl border border-slate-200/90 bg-white/95 p-3.5 text-slate-900 shadow-2xl shadow-slate-900/15 backdrop-blur-md"
      >
        <button
          type="button"
          onClick={() => {
            const target = toast.url
            const id = toast.id
            const bookingId = toast.bookingId
            const toastType = toast.type
            setToast(null)
            if (id) notificationsApi.markRead(id).catch(() => {})
            if (toastType === 'booking_received' && bookingId) {
              window.dispatchEvent(new CustomEvent('kaam-open-broadcast', { detail: { bookingId } }))
            }
            if (target) navigate(target)
          }}
          className="flex min-w-0 flex-1 items-start gap-3 text-left"
        >
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-brand/10 text-brand">
            <Bell className="h-4 w-4" aria-hidden />
          </span>
          <span className="min-w-0 flex-1">
            <span className="block truncate text-sm font-extrabold text-slate-900">{toast.title}</span>
            {toast.body ? (
              <span className="mt-0.5 line-clamp-2 block text-xs font-medium text-slate-600">{toast.body}</span>
            ) : null}
          </span>
        </button>
        <button
          type="button"
          onClick={() => setToast(null)}
          className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-slate-400 transition hover:bg-slate-100 hover:text-slate-700"
          aria-label="Dismiss notification"
        >
          <X className="h-4 w-4" aria-hidden />
        </button>
      </div>
    </div>
  )
}
