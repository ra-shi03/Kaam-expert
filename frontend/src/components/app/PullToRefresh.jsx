import { useEffect, useRef, useState } from 'react'
import { useLocation } from 'react-router-dom'
import { Loader2, ArrowDown } from 'lucide-react'

const TRIGGER_PX = 70 // pull distance (after resistance) that triggers a refresh
const MAX_PULL_PX = 110

/** Screens where a reload would throw away what the user is typing. */
const DISABLED_PATHS = ['/app/booking/flow']

function getScroller() {
  const root = document.getElementById('root')
  if (document.documentElement.classList.contains('app-locked') && root) return root
  return null // window scroll
}

function scrollTopOf(scroller) {
  return scroller ? scroller.scrollTop : window.scrollY || document.documentElement.scrollTop || 0
}

/**
 * Pull down from the top of any app screen to refresh it (customer, contractor and labour apps).
 * The native browser gesture is switched off in the app, so this provides it.
 */
export function PullToRefresh() {
  const { pathname } = useLocation()
  const [pull, setPull] = useState(0)
  const [refreshing, setRefreshing] = useState(false)
  const startY = useRef(null)
  const pullRef = useRef(0)

  useEffect(() => {
    if (DISABLED_PATHS.some((p) => pathname.startsWith(p))) return undefined

    const blocked = (target) => {
      if (document.querySelector('[role="dialog"], [aria-modal="true"]')) return true
      const el = target instanceof Element ? target : null
      if (!el) return false
      if (el.closest('input, textarea, select, [contenteditable="true"]')) return true
      // Don't hijack horizontal carousels / inner scroll areas that are scrolled down
      let node = el
      while (node && node !== document.body) {
        const style = window.getComputedStyle(node)
        if (/(auto|scroll)/.test(style.overflowY) && node.scrollHeight > node.clientHeight && node.id !== 'root' && node.scrollTop > 0) return true
        node = node.parentElement
      }
      return false
    }

    const onStart = (e) => {
      if (refreshing || e.touches.length !== 1) return
      if (scrollTopOf(getScroller()) > 0 || blocked(e.target)) {
        startY.current = null
        return
      }
      startY.current = e.touches[0].clientY
    }

    const onMove = (e) => {
      if (startY.current == null || refreshing) return
      const dy = e.touches[0].clientY - startY.current
      if (dy <= 0 || scrollTopOf(getScroller()) > 0) {
        if (pullRef.current !== 0) { pullRef.current = 0; setPull(0) }
        return
      }
      const eased = Math.min(MAX_PULL_PX, dy * 0.5)
      pullRef.current = eased
      setPull(eased)
    }

    const onEnd = () => {
      if (startY.current == null) return
      startY.current = null
      // Without internet a reload would only lose what is on screen
      if (pullRef.current >= TRIGGER_PX && navigator.onLine) {
        setRefreshing(true)
        setPull(TRIGGER_PX)
        // Let other screens refresh themselves if they listen; then reload so every page shows fresh data
        window.dispatchEvent(new CustomEvent('app:refresh'))
        window.setTimeout(() => window.location.reload(), 350)
      } else {
        setPull(0)
      }
      pullRef.current = 0
    }

    document.addEventListener('touchstart', onStart, { passive: true })
    document.addEventListener('touchmove', onMove, { passive: true })
    document.addEventListener('touchend', onEnd, { passive: true })
    document.addEventListener('touchcancel', onEnd, { passive: true })
    return () => {
      document.removeEventListener('touchstart', onStart)
      document.removeEventListener('touchmove', onMove)
      document.removeEventListener('touchend', onEnd)
      document.removeEventListener('touchcancel', onEnd)
    }
  }, [pathname, refreshing])

  if (pull <= 0 && !refreshing) return null
  const ready = pull >= TRIGGER_PX

  return (
    <div
      className="pointer-events-none fixed left-1/2 top-0 z-[60] -translate-x-1/2"
      style={{ transform: `translate(-50%, ${Math.max(0, pull - 36) + 8}px)`, paddingTop: 'env(safe-area-inset-top, 0px)' }}
      aria-live="polite"
    >
      <div className="flex h-10 w-10 items-center justify-center rounded-full bg-white shadow-lg ring-1 ring-slate-200">
        {refreshing ? (
          <Loader2 className="h-5 w-5 animate-spin text-brand" aria-label="Refreshing" />
        ) : (
          <ArrowDown
            className={`h-5 w-5 text-brand transition-transform ${ready ? 'rotate-180' : ''}`}
            aria-label={ready ? 'Release to refresh' : 'Pull to refresh'}
          />
        )}
      </div>
    </div>
  )
}
