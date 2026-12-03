import { createContext, useContext, useEffect, useState } from 'react'
import { useSelector } from 'react-redux'
import { io } from 'socket.io-client'

const SocketContext = createContext(null)

const SOCKET_URL = (import.meta.env.VITE_API_URL || 'http://localhost:5005/api/v1').replace('/api/v1', '')

let currentSocket = null
let currentToken = null

export function getSharedSocket(token) {
  if (!token) {
    if (currentSocket) {
      currentSocket.disconnect()
      currentSocket = null
      currentToken = null
    }
    return null
  }

  if (currentSocket && currentToken === token) {
    return currentSocket
  }

  if (currentSocket) {
    currentSocket.disconnect()
  }

  const newSocket = io(SOCKET_URL, {
    auth: { token },
    transports: ['websocket', 'polling'],
    reconnectionAttempts: Infinity,
    reconnectionDelay: 1500,
    reconnectionDelayMax: 8000,
  })

  newSocket.on('connect', () => {
    console.log('[Socket] Connected:', newSocket.id)
  })

  newSocket.on('connect_error', (err) => {
    console.warn('[Socket] Connection error:', err.message)
  })

  currentSocket = newSocket
  currentToken = token
  return newSocket
}

export function SocketProvider({ children }) {
  const token = useSelector((s) => s.auth.token)
  const [socket, setSocket] = useState(null)

  useEffect(() => {
    const shared = getSharedSocket(token)
    setSocket(shared)

    return () => {
      // In React Strict Mode, we intentionally do not disconnect here.
      // Disconnection will happen when the token becomes null or changes.
    }
  }, [token])

  return (
    <SocketContext.Provider value={socket}>
      {children}
    </SocketContext.Provider>
  )
}

export function useSocket() {
  return useContext(SocketContext)
}
