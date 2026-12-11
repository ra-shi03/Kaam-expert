import React, { useCallback, useEffect, useState } from 'react'
import { AlertCircle, ChevronDown, CloudOff, Home, Loader2, RefreshCw, WifiOff } from 'lucide-react'

/** A page file or data could not be downloaded (weak network, or a new version was deployed). */
const DOWNLOAD_ERROR =
  /dynamically imported module|importing a module script failed|unable to preload css|loading (css )?chunk|failed to fetch|networkerror|load failed/i

const CONTENT = {
  offline: {
    Icon: WifiOff,
    tone: 'bg-amber-100 text-amber-600',
    title: 'No internet connection',
    why: 'Your phone or computer is not connected to the internet, so this page could not open.',
    steps: [
      'Turn on mobile data or Wi-Fi.',
      'Check that flight mode is off.',
      'Stay on this screen. It reloads by itself when the internet is back.',
    ],
  },
  download: {
    Icon: CloudOff,
    tone: 'bg-blue-100 text-blue-600',
    title: 'This page did not load',
    why: 'Your internet is weak or was interrupted while the page was downloading. It can also happen just after the app is updated.',
    steps: [
      'Move to a place with a better signal, or switch between Wi-Fi and mobile data.',
      'Tap "Try again".',
    ],
  },
  unknown: {
    Icon: AlertCircle,
    tone: 'bg-rose-100 text-rose-600',
    title: 'Something went wrong',
    why: 'The app ran into a problem while showing this page. This is not caused by anything you did.',
    steps: ['Tap "Try again".', 'If it happens again, send the technical details below to support.'],
  },
}

function useOnline() {
  const [online, setOnline] = useState(() => navigator.onLine)
  useEffect(() => {
    const update = () => setOnline(navigator.onLine)
    window.addEventListener('online', update)
    window.addEventListener('offline', update)
    return () => {
      window.removeEventListener('online', update)
      window.removeEventListener('offline', update)
    }
  }, [])
  return online
}

/** True if our server answers. Avoids reloading into the browser's own "no internet" page. */
async function canReachServer() {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), 8000)
  try {
    await fetch(`/favicon.png?ping=${Date.now()}`, { method: 'HEAD', cache: 'no-store', signal: controller.signal })
    return true
  } catch {
    return false
  } finally {
    clearTimeout(timer)
  }
}

function ErrorScreen({ error }) {
  const online = useOnline()
  const [checking, setChecking] = useState(false)
  const [stillFailing, setStillFailing] = useState(false)

  const message = String(error?.message || '')
  const isDownload = error?.name === 'ChunkLoadError' || DOWNLOAD_ERROR.test(message)
  const kind = !online ? 'offline' : isDownload ? 'download' : 'unknown'
  const { Icon, tone, title, why, steps } = CONTENT[kind]

  // A failed page download is remembered by the browser, so only a reload can fetch it again.
  // Pass a path to open that page instead of reloading this one.
  const reconnect = useCallback(async (path) => {
    setChecking(true)
    setStillFailing(false)
    if (await canReachServer()) {
      if (path) window.location.assign(path)
      else window.location.reload()
      return
    }
    setChecking(false)
    setStillFailing(true)
  }, [])

  useEffect(() => {
    const onOnline = () => reconnect()
    window.addEventListener('online', onOnline)
    return () => window.removeEventListener('online', onOnline)
  }, [reconnect])

  return (
    <div role="alert" className="flex min-h-[70dvh] w-full items-center justify-center p-4">
      <div className="w-full max-w-sm rounded-3xl border border-slate-200 bg-white p-6 text-center shadow-lg">
        <div className={`mx-auto mb-4 flex h-20 w-20 items-center justify-center rounded-full ${tone}`}>
          <Icon className="h-10 w-10 animate-pulse" aria-hidden />
        </div>

        <h2 className="text-lg font-extrabold text-slate-900">{title}</h2>

        <p
          className={`mt-2 inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-[11px] font-bold ${
            online ? 'bg-emerald-50 text-emerald-700' : 'bg-rose-50 text-rose-700'
          }`}
        >
          <span className={`h-2 w-2 rounded-full ${online ? 'bg-emerald-500' : 'bg-rose-500'}`} aria-hidden />
          <span>{online ? 'Internet connected' : 'Internet not connected'}</span>
        </p>

        <div className="mt-4 rounded-2xl bg-slate-50 p-4 text-left">
          <p className="text-xs font-extrabold uppercase tracking-wide text-slate-500">Why did this happen?</p>
          <p className="mt-1 text-sm leading-relaxed text-slate-700">{why}</p>

          <p className="mt-3 text-xs font-extrabold uppercase tracking-wide text-slate-500">What you can do</p>
          <ol className="mt-1 space-y-1.5">
            {steps.map((step, i) => (
              <li key={step} className="flex gap-2 text-sm leading-relaxed text-slate-700">
                <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-white text-[11px] font-black text-brand ring-1 ring-slate-200">
                  {i + 1}
                </span>
                <span>{step}</span>
              </li>
            ))}
          </ol>
        </div>

        {stillFailing ? (
          <p className="mt-3 text-xs font-bold text-rose-600">Still no connection. Check your signal and try again.</p>
        ) : null}

        <button
          type="button"
          onClick={() => reconnect()}
          disabled={checking}
          className="mt-4 flex w-full items-center justify-center gap-2 rounded-xl bg-brand py-3 text-sm font-bold text-white shadow-sm active:scale-95 disabled:opacity-70"
        >
          {checking ? (
            <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
          ) : (
            <RefreshCw className="h-4 w-4" aria-hidden />
          )}
          <span>{checking ? 'Checking connection…' : 'Try again'}</span>
        </button>

        {online ? (
          <button
            type="button"
            onClick={() => reconnect(window.location.pathname.startsWith('/admin') ? '/admin' : '/app')}
            className="mt-2 flex w-full items-center justify-center gap-2 rounded-xl border border-slate-200 py-3 text-sm font-bold text-slate-700 active:scale-95"
          >
            <Home className="h-4 w-4" aria-hidden />
            <span>Go to home</span>
          </button>
        ) : null}

        {message ? (
          <details className="group mt-3 text-left">
            <summary className="flex cursor-pointer list-none items-center justify-center gap-1 text-xs font-semibold text-slate-400">
              <span>Technical details</span>
              <ChevronDown className="h-3.5 w-3.5 transition group-open:rotate-180" aria-hidden />
            </summary>
            <p translate="no" className="mt-2 break-words rounded-xl bg-slate-100 p-3 font-mono text-[11px] text-slate-600">
              {message}
            </p>
          </details>
        ) : null}
      </div>
    </div>
  )
}

export class ErrorBoundary extends React.Component {
  constructor(props) {
    super(props)
    this.state = { error: null }
  }

  static getDerivedStateFromError(error) {
    return { error }
  }

  componentDidCatch(error, errorInfo) {
    console.error('ErrorBoundary caught an error:', error, errorInfo)
  }

  render() {
    return this.state.error ? <ErrorScreen error={this.state.error} /> : this.props.children
  }
}
