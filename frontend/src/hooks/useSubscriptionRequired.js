import { useEffect, useState } from 'react'
import { useSelector } from 'react-redux'
import { userSubscriptionApi } from '../api/userSubscriptionApi.js'

const KEY = 'ke_labour_sub_enabled'
let cached = null
let lastFetch = 0
let inflight = null

function readStored() {
  try {
    const v = localStorage.getItem(KEY)
    return v === null ? null : v === '1'
  } catch {
    return null
  }
}

function refresh() {
  if (inflight) return inflight
  inflight = userSubscriptionApi
    .getStatus()
    .then((res) => {
      cached = Boolean(res?.data?.enabled)
      lastFetch = Date.now()
      try {
        localStorage.setItem(KEY, cached ? '1' : '0')
      } catch {
        /* storage unavailable */
      }
      return cached
    })
    .catch(() => cached)
    .finally(() => {
      inflight = null
    })
  return inflight
}

/**
 * Whether the labour app should show/ask for subscriptions. Follows the admin's
 * "Enable Daily Subscriptions" switch. The last known answer is used while the check runs
 * (defaults to "on" the very first time, which keeps today's behaviour).
 */
export function useSubscriptionRequired() {
  const isLabour = useSelector((s) => s.auth.user?.role === 'labour')
  const [enabled, setEnabled] = useState(() => cached ?? readStored() ?? true)

  useEffect(() => {
    if (!isLabour) return undefined
    let alive = true
    const run = () => {
      if (Date.now() - lastFetch < 20000) return
      refresh().then((v) => {
        if (alive && typeof v === 'boolean') setEnabled(v)
      })
    }
    run()
    const onVis = () => document.visibilityState === 'visible' && run()
    document.addEventListener('visibilitychange', onVis)
    return () => {
      alive = false
      document.removeEventListener('visibilitychange', onVis)
    }
  }, [isLabour])

  return enabled
}
