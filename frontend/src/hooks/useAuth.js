import { useCallback, useMemo, useState } from 'react'
import { useDispatch, useSelector } from 'react-redux'
import { buildGuestUser, clearBootRole, readBootRole, writeBootRole } from '../lib/bootPersona.js'
import { clearSession, setCredentials } from '../store/slices/authSlice.js'
import { baseApi } from '../store/api/baseApi.js'
import { apiRequest } from '../api/http.js'
import { registerFCMToken } from '../services/pushNotificationService.js'

export function useAuth() {
  const dispatch = useDispatch()
  const { token, user: realUser, loading } = useSelector((s) => s.auth)
  const [bootRole, setBootRoleState] = useState(() => readBootRole())

  const effectiveUser = useMemo(() => {
    if (realUser) return realUser
    if (bootRole) return buildGuestUser(bootRole)
    return null
  }, [realUser, bootRole])

  const isGuest = Boolean(!token && !realUser && bootRole)

  const isAuthenticated = Boolean(
    (token && realUser) || (!token && bootRole && effectiveUser),
  )

  const setBootRole = useCallback((role) => {
    writeBootRole(role)
    setBootRoleState(role)
  }, [])

  const logout = useCallback(async () => {
    // Capture auth & FCM tokens before clearing local Redux session so cleanup endpoints still authenticate
    const activeAuthToken = token
    const fcmToken = localStorage.getItem('fcm_token_web')
    if (fcmToken) localStorage.removeItem('fcm_token_web')

    // 1. Fire the server sign-out first (it revokes the token), using the captured token
    const authHeaders = activeAuthToken ? { Authorization: `Bearer ${activeAuthToken}` } : {}
    const serverCleanup = Promise.allSettled([
      activeAuthToken ? apiRequest('/auth/logout', { method: 'POST', headers: authHeaders }) : null,
      fcmToken && activeAuthToken
        ? apiRequest('/fcm-tokens/remove', {
            method: 'DELETE',
            body: { token: fcmToken, platform: 'web' },
            headers: authHeaders,
          })
        : null,
    ])

    // 2. Clear local session state so routes update synchronously
    clearBootRole()
    setBootRoleState(null)
    dispatch(clearSession())
    try {
      dispatch(baseApi.util.resetApiState())
    } catch (err) {
      // Ignore if store is not ready
    }

    await serverCleanup
  }, [dispatch, token])

  const applySession = useCallback(
    (accessToken, nextUser) => {
      clearBootRole()
      setBootRoleState(null)
      dispatch(setCredentials({ accessToken, user: nextUser }))

      // Register / refresh FCM token after Redux auth state updates
      setTimeout(() => registerFCMToken(true).catch(() => {}), 500)
    },
    [dispatch],
  )

  return {
    token,
    user: effectiveUser,
    realUser,
    bootRole,
    loading,
    isGuest,
    isAuthenticated,
    setBootRole,
    applySession,
    logout,
  }
}
