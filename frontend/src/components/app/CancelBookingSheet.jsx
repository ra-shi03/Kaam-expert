import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion'
import { AlertTriangle, Check, Loader2, X } from 'lucide-react'
import { bookingsApi } from '../../api/bookingsApi.js'
import { CANCEL_REASONS } from '../../lib/cancellation.js'
import { friendlyMessage } from '../../lib/friendlyError.js'

const MAX_TEXT = 300

/**
 * Bottom sheet that asks WHY a booking is being cancelled (required) and cancels it.
 * "Other" reveals a blank text box. Resolves through onCancelled(updatedBooking).
 */
export function CancelBookingSheet({ booking, open, onClose, onCancelled }) {
  const reduce = useReducedMotion()
  const [reasonCode, setReasonCode] = useState('')
  const [reasonText, setReasonText] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState('')
  const [done, setDone] = useState(null)
  const [reasons, setReasons] = useState(CANCEL_REASONS)
  const textRef = useRef(null)

  // Reasons are managed by admins — load the current list each time the sheet opens
  useEffect(() => {
    if (!open) return undefined
    let alive = true
    bookingsApi
      .getCancellationReasons()
      .then((res) => {
        const list = res?.data?.reasons
        if (alive && Array.isArray(list) && list.length > 0) setReasons(list)
      })
      .catch(() => {})
    return () => { alive = false }
  }, [open])

  useEffect(() => {
    if (open) {
      setReasonCode('')
      setReasonText('')
      setError('')
      setDone(null)
      setSubmitting(false)
    }
  }, [open, booking?._id])

  useEffect(() => {
    if (reasonCode === 'OTHER') window.setTimeout(() => textRef.current?.focus(), 120)
  }, [reasonCode])

  useEffect(() => {
    if (!open) return undefined
    const onKey = (e) => {
      if (e.key === 'Escape') close()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, submitting, done, onClose])

  // The screen behind is only updated once the confirmation is dismissed, so it can't unmount the sheet early
  const close = () => {
    if (submitting) return
    if (done) onCancelled?.(done.booking)
    onClose?.()
  }

  const needsText = reasonCode === 'OTHER'
  const textOk = !needsText || reasonText.trim().length >= 3
  const canSubmit = Boolean(reasonCode) && textOk && !submitting

  const submit = async () => {
    if (!canSubmit) return
    setSubmitting(true)
    setError('')
    try {
      const res = await bookingsApi.cancelBooking(booking._id, {
        reasonCode,
        reasonText: needsText ? reasonText.trim() : undefined,
      })
      setDone({ message: res?.message || 'Booking cancelled.', booking: res?.data?.booking || { ...booking, status: 'CANCELLED' } })
    } catch (err) {
      setError(friendlyMessage(err, { fallback: 'Could not cancel the booking. Please try again.' }))
      // The worker may have accepted a moment ago — let the screen refresh its state
      if (err?.status === 409 || err?.code === 'CANCEL_NOT_ALLOWED') onCancelled?.(null, { refresh: true })
    } finally {
      setSubmitting(false)
    }
  }

  if (typeof document === 'undefined') return null

  return createPortal(
    <AnimatePresence>
      {open ? (
        <motion.div
          key="cancel-sheet"
          className="fixed inset-0 z-[400] flex items-end justify-center bg-slate-900/55 backdrop-blur-sm sm:items-center sm:p-4"
          initial={reduce ? false : { opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          onClick={(e) => {
            e.stopPropagation()
            close()
          }}
        >
          <motion.div
            role="dialog"
            aria-modal="true"
            aria-label="Cancel booking"
            className="flex max-h-[92dvh] w-full max-w-md flex-col overflow-hidden rounded-t-3xl bg-white shadow-2xl sm:rounded-3xl"
            initial={reduce ? false : { y: 48, opacity: 0.6 }}
            animate={{ y: 0, opacity: 1 }}
            exit={reduce ? { opacity: 0 } : { y: 48, opacity: 0 }}
            transition={{ type: 'spring', stiffness: 380, damping: 36 }}
            onClick={(e) => e.stopPropagation()}
          >
            {done ? (
              <div className="flex flex-col items-center px-6 pb-6 pt-8 text-center" style={{ paddingBottom: 'calc(1.5rem + env(safe-area-inset-bottom))' }}>
                <span className="flex h-14 w-14 items-center justify-center rounded-full bg-emerald-100 text-emerald-600">
                  <Check className="h-7 w-7" aria-hidden />
                </span>
                <h3 className="mt-4 text-lg font-extrabold text-slate-900">Booking cancelled</h3>
                <p className="mt-1.5 text-sm leading-relaxed text-slate-500">{done.message}</p>
                <button
                  type="button"
                  onClick={close}
                  className="mt-6 w-full rounded-2xl bg-slate-900 py-3.5 text-sm font-extrabold text-white active:scale-[0.98]"
                >
                  Done
                </button>
              </div>
            ) : (
              <>
                <div className="flex items-start gap-3 border-b border-slate-100 px-5 pb-4 pt-5">
                  <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-rose-50 text-rose-600">
                    <AlertTriangle className="h-5 w-5" aria-hidden />
                  </span>
                  <div className="min-w-0 flex-1">
                    <h3 className="text-base font-extrabold text-slate-900">Cancel this booking?</h3>
                    <p className="mt-0.5 text-xs leading-relaxed text-slate-500">
                      Tell us why — it helps us improve. You can only cancel until a worker accepts.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={close}
                    disabled={submitting}
                    aria-label="Close"
                    className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-slate-400 hover:bg-slate-100"
                  >
                    <X className="h-4 w-4" aria-hidden />
                  </button>
                </div>

                <div className="flex-1 overflow-y-auto px-5 py-4">
                  <div role="radiogroup" aria-label="Reason for cancelling" className="space-y-2">
                    {reasons.map((r) => {
                      const selected = reasonCode === r.code
                      return (
                        <button
                          key={r.code}
                          type="button"
                          role="radio"
                          aria-checked={selected}
                          onClick={() => {
                            setReasonCode(r.code)
                            setError('')
                          }}
                          className={`flex w-full items-center gap-3 rounded-2xl border px-3.5 py-3 text-left transition ${
                            selected
                              ? 'border-brand bg-brand/5 ring-2 ring-brand/20'
                              : 'border-slate-200 bg-white hover:border-slate-300'
                          }`}
                        >
                          <span
                            className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full border-2 transition ${
                              selected ? 'border-brand bg-brand' : 'border-slate-300'
                            }`}
                          >
                            {selected ? <span className="h-1.5 w-1.5 rounded-full bg-white" /> : null}
                          </span>
                          <span className={`text-sm font-semibold ${selected ? 'text-slate-900' : 'text-slate-700'}`}>{r.label}</span>
                        </button>
                      )
                    })}
                  </div>

                  <AnimatePresence initial={false}>
                    {needsText ? (
                      <motion.div
                        key="other"
                        initial={reduce ? false : { height: 0, opacity: 0 }}
                        animate={{ height: 'auto', opacity: 1 }}
                        exit={{ height: 0, opacity: 0 }}
                        className="overflow-hidden"
                      >
                        <div className="pt-3">
                          <label htmlFor="cancel-other" className="text-xs font-bold text-slate-600">
                            Your reason
                          </label>
                          <textarea
                            id="cancel-other"
                            ref={textRef}
                            value={reasonText}
                            onChange={(e) => setReasonText(e.target.value.slice(0, MAX_TEXT))}
                            rows={3}
                            placeholder="Type your reason here…"
                            className="mt-1.5 w-full resize-none rounded-2xl border border-slate-200 bg-slate-50 px-3.5 py-3 text-sm text-slate-900 outline-none transition placeholder:text-slate-400 focus:border-brand focus:bg-white focus:ring-2 focus:ring-brand/20"
                          />
                          <p className="mt-1 text-right text-[10px] font-semibold text-slate-400">
                            {reasonText.length}/{MAX_TEXT}
                          </p>
                        </div>
                      </motion.div>
                    ) : null}
                  </AnimatePresence>

                  {error ? (
                    <p role="alert" className="mt-3 rounded-xl bg-rose-50 px-3 py-2.5 text-xs font-semibold text-rose-700 ring-1 ring-rose-200">
                      {error}
                    </p>
                  ) : null}
                </div>

                <div
                  className="flex gap-3 border-t border-slate-100 bg-white px-5 pt-3"
                  style={{ paddingBottom: 'calc(1rem + env(safe-area-inset-bottom))' }}
                >
                  <button
                    type="button"
                    onClick={onClose}
                    disabled={submitting}
                    className="flex-1 rounded-2xl bg-slate-100 py-3.5 text-sm font-extrabold text-slate-700 active:scale-[0.98] disabled:opacity-60"
                  >
                    Keep booking
                  </button>
                  <button
                    type="button"
                    onClick={submit}
                    disabled={!canSubmit}
                    className="flex flex-1 items-center justify-center gap-2 rounded-2xl bg-rose-600 py-3.5 text-sm font-extrabold text-white shadow-sm active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-45"
                  >
                    {submitting ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : null}
                    {submitting ? 'Cancelling…' : 'Cancel booking'}
                  </button>
                </div>
              </>
            )}
          </motion.div>
        </motion.div>
      ) : null}
    </AnimatePresence>,
    document.body,
  )
}
