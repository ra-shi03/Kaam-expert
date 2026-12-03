import { useEffect, useRef, useState } from 'react'
import { useSelector } from 'react-redux'
import { broadcastsApi } from '../api/broadcastsApi.js'
import { getSharedSocket } from '../context/SocketContext.jsx'

export function getLabourSocket(token) {
  return getSharedSocket(token)
}

export function useLabourSocket() {
  const { token, user } = useSelector((state) => state.auth)
  const userId = String(user?._id || user?.id || '')
  const [socketStatus, setSocketStatus] = useState('disconnected')
  const [liveOffers, setLiveOffers] = useState([])
  const socketRef = useRef(null)

  useEffect(() => {
    setLiveOffers([])
    if (!token) {
      socketRef.current = null
      setSocketStatus('disconnected')
      return undefined
    }

    const socket = getSharedSocket(token)
    if (!socket) return undefined
    socketRef.current = socket
    setSocketStatus(socket.connected ? 'connected' : 'disconnected')

    const onConnect = () => setSocketStatus('connected')
    const onDisconnect = () => setSocketStatus('disconnected')
    const onConnectError = (err) => console.warn('Socket error:', err?.message || err)

    // Flash Broadcast Received
    const onBookingReceived = (data) => {
      if (!data?.bookingId) return
      setLiveOffers((prev) => {
        if (prev.some((o) => String(o.bookingId) === String(data.bookingId))) return prev
        return [{ ...data, receivedAt: Date.now() }, ...prev]
      })
    }

    // Broadcast expired or accepted by someone else
    const onBookingExpired = (data) => {
      if (!data?.bookingId) return
      setLiveOffers((prev) => prev.filter((o) => String(o.bookingId) !== String(data.bookingId)))
    }

    const onResponded = (event) => {
      const id = event?.detail?.bookingId
      if (!id) return
      setLiveOffers((prev) => prev.filter((o) => String(o.bookingId) !== String(id)))
    }

    let lastLoadTime = 0
    const loadPending = (force = false) => {
      if (!force && Date.now() - lastLoadTime < 15000) return
      lastLoadTime = Date.now()
      broadcastsApi
        .getPendingBroadcasts()
        .then((res) => {
          const offers = res.data?.offers || []
          const liveIds = new Set(offers.map((o) => String(o.bookingId)))
          setLiveOffers((prev) => {
            const byId = new Map(prev.map((o) => [String(o.bookingId), o]))
            return offers
              .filter((o) => liveIds.has(String(o.bookingId)))
              .map((offer) => {
                const existing = byId.get(String(offer.bookingId))
                return existing ? { ...existing, ...offer } : { ...offer, receivedAt: Date.now() }
              })
          })
        })
        .catch((err) => console.warn('Failed to load pending broadcasts', err))
    }

    const onSocketConnect = () => loadPending(true)
    socket.on('connect', onConnect)
    socket.on('connect', onSocketConnect)
    socket.on('disconnect', onDisconnect)
    socket.on('connect_error', onConnectError)
    socket.on('BOOKING_RECEIVED', onBookingReceived)
    socket.on('BOOKING_EXPIRED', onBookingExpired)

    loadPending(true)

    const handleVisibility = () => {
      if (document.visibilityState === 'visible') {
        loadPending(false)
      }
    }

    const handleRefresh = () => loadPending(true)

    // Real-time offers arrive via socket; poll every 30s only when socket is disconnected
    const pollTimer = window.setInterval(() => {
      if (document.visibilityState === 'visible' && !socketRef.current?.connected) {
        loadPending(true)
      }
    }, 30000)

    window.addEventListener('kaam-refresh-broadcasts', handleRefresh)
    window.addEventListener('kaam-broadcast-responded', onResponded)
    document.addEventListener('visibilitychange', handleVisibility)

    return () => {
      socket.off('connect', onConnect)
      socket.off('connect', onSocketConnect)
      socket.off('disconnect', onDisconnect)
      socket.off('connect_error', onConnectError)
      socket.off('BOOKING_RECEIVED', onBookingReceived)
      socket.off('BOOKING_EXPIRED', onBookingExpired)
      window.clearInterval(pollTimer)
      window.removeEventListener('kaam-refresh-broadcasts', handleRefresh)
      window.removeEventListener('kaam-broadcast-responded', onResponded)
      document.removeEventListener('visibilitychange', handleVisibility)
    }
  }, [token, userId])

  const removeOfferLocal = (bookingId) => {
    setLiveOffers((prev) => prev.filter((o) => String(o.bookingId) !== String(bookingId)))
  }

  return { socketStatus, liveOffers, removeOfferLocal }
}
