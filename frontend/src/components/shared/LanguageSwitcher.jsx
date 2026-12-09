import { useState, useSyncExternalStore } from 'react'
import { createPortal } from 'react-dom'
import { Check, Languages, Loader2, X } from 'lucide-react'
import { LANGUAGES, languageStore, setLanguage } from '../../lib/translator.js'

/**
 * Language button + picker. English is the default.
 * @param {'light'|'dark'|'glass'} variant  light = white header, dark/glass = dark header
 */
export function LanguageSwitcher({ variant = 'light', className = '' }) {
  const [open, setOpen] = useState(false)
  const { lang, loading, error } = useSyncExternalStore(languageStore.subscribe, languageStore.getSnapshot)

  const btn =
    variant === 'light'
      ? 'rounded-xl border border-slate-200/70 bg-white text-slate-600 shadow-sm hover:border-brand/25 hover:text-brand'
      : 'rounded-full bg-white/10 text-white hover:bg-white/20'

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className={`notranslate relative flex h-10 w-10 shrink-0 items-center justify-center transition active:scale-95 ${btn} ${className}`}
        aria-label="Change language"
        aria-haspopup="dialog"
        translate="no"
      >
        {loading ? <Loader2 className="h-5 w-5 animate-spin" aria-hidden /> : <Languages className="h-5 w-5" aria-hidden />}
        {lang !== 'en' ? (
          <span className="absolute -bottom-1 -right-1 rounded-full bg-brand px-1 text-[9px] font-black uppercase text-white ring-2 ring-white">
            {lang}
          </span>
        ) : null}
      </button>

      {open
        ? createPortal(
            <div
              className="notranslate fixed inset-0 z-[1000] flex items-end justify-center bg-slate-900/50 p-0 sm:items-center sm:p-4"
              translate="no"
              onClick={() => setOpen(false)}
              role="dialog"
              aria-modal="true"
              aria-label="Select language"
            >
              <div
                className="max-h-[80vh] w-full max-w-sm overflow-y-auto rounded-t-3xl bg-white p-4 shadow-2xl sm:rounded-3xl"
                onClick={(e) => e.stopPropagation()}
              >
                <div className="mb-3 flex items-center justify-between">
                  <h2 className="text-base font-extrabold text-slate-900">Select language</h2>
                  <button
                    type="button"
                    onClick={() => setOpen(false)}
                    className="flex h-9 w-9 items-center justify-center rounded-full bg-slate-100 text-slate-600"
                    aria-label="Close"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>
                {error ? (
                  <p className="mb-3 rounded-xl bg-rose-50 px-3 py-2 text-xs font-semibold text-rose-700">{error}</p>
                ) : null}
                <ul className="space-y-1.5">
                  {LANGUAGES.map((l) => {
                    const active = l.code === lang
                    return (
                      <li key={l.code}>
                        <button
                          type="button"
                          onClick={() => {
                            setLanguage(l.code)
                            setOpen(false)
                          }}
                          className={`flex w-full items-center justify-between rounded-xl border px-4 py-3 text-left transition ${
                            active
                              ? 'border-brand bg-brand/5 text-brand'
                              : 'border-slate-200 text-slate-800 hover:bg-slate-50'
                          }`}
                        >
                          <span className="flex flex-col">
                            <span className="text-sm font-bold">{l.native}</span>
                            <span className="text-[11px] font-medium text-slate-500">{l.label}</span>
                          </span>
                          {active ? <Check className="h-4 w-4" aria-hidden /> : null}
                        </button>
                      </li>
                    )
                  })}
                </ul>
              </div>
            </div>,
            document.body,
          )
        : null}
    </>
  )
}
