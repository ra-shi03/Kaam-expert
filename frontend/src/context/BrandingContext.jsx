import { createContext, useCallback, useContext, useEffect, useState } from 'react'
import { getPublicSettings } from '../api/adminSettingsApi.js'
import { useSocket } from './SocketContext.jsx'
import { DEFAULT_COMPANY } from '../lib/legalContent.js'

const BrandingContext = createContext({
  logoUrl: '/logo-transparent.png',
  faviconUrl: '/favicon.ico',
  hasCustomLogo: false,
  companyInfo: DEFAULT_COMPANY,
  refreshBranding: async () => {},
})

export function BrandingProvider({ children }) {
  const socket = useSocket()
  const [state, setState] = useState({
    logoUrl: '/logo-transparent.png',
    faviconUrl: '/favicon.ico',
    hasCustomLogo: false,
    companyInfo: DEFAULT_COMPANY,
  })

  const applyPublicSettings = useCallback((data) => {
    if (!data) return
    const b = data.branding || {}
    const nextCompany = data.companyInfo ? { ...DEFAULT_COMPANY, ...data.companyInfo } : DEFAULT_COMPANY

    setState({
      logoUrl: b.logoUrl || '/logo-transparent.png',
      faviconUrl: b.faviconUrl || '/favicon.ico',
      hasCustomLogo: Boolean(b.logoUrl),
      companyInfo: nextCompany,
    })

    if (b.faviconUrl && typeof document !== 'undefined') {
      let link = document.querySelector("link[rel~='icon']")
      if (!link) {
        link = document.createElement('link')
        link.rel = 'icon'
        document.head.appendChild(link)
      }
      link.removeAttribute('type')
      link.href = b.faviconUrl
    }
  }, [])

  const refreshBranding = useCallback(async () => {
    try {
      const res = await getPublicSettings()
      if (res.data) applyPublicSettings(res.data)
    } catch (err) {
      console.error(err)
    }
  }, [applyPublicSettings])

  useEffect(() => {
    let mounted = true
    getPublicSettings()
      .then((res) => {
        if (mounted && res.data) applyPublicSettings(res.data)
      })
      .catch(console.error)
    return () => {
      mounted = false
    }
  }, [applyPublicSettings])

  useEffect(() => {
    if (!socket) return
    const onBusinessUpdated = (payload) => {
      if (payload?.companyInfo || payload?.branding) {
        applyPublicSettings(payload)
      } else {
        refreshBranding()
      }
    }
    socket.on('BUSINESS_SETUP_UPDATED', onBusinessUpdated)
    return () => {
      socket.off('BUSINESS_SETUP_UPDATED', onBusinessUpdated)
    }
  }, [socket, applyPublicSettings, refreshBranding])

  useEffect(() => {
    const onVisibility = () => {
      if (document.visibilityState === 'visible') {
        refreshBranding()
      }
    }
    document.addEventListener('visibilitychange', onVisibility)
    return () => document.removeEventListener('visibilitychange', onVisibility)
  }, [refreshBranding])

  return (
    <BrandingContext.Provider value={{ ...state, refreshBranding }}>
      {children}
    </BrandingContext.Provider>
  )
}

export const useBranding = () => useContext(BrandingContext)
