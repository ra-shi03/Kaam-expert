import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import { useNavigate } from 'react-router-dom'
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion'
import { Check, LogOut } from 'lucide-react'
import { useAuth } from '../../hooks/useAuth.js'
import { USER_ROLES } from '../../constants/userRoles.js'

/**
 * Animated "Sign out?" confirmation shared by the customer, contractor and labour apps.
 * Confirming plays a short "Signed out" success state, then ends the session and goes to the right login page.
 */
export function SignOutConfirmModal({ open, onClose }) {
  const reduce = useReducedMotion()
  const navigate = useNavigate()
  const { user, logout } = useAuth()
  const [phase, setPhase] = useState('ask') // ask | working | done

  useEffect(() => {
    if (open) setPhase('ask')
  }, [open])

  useEffect(() => {
    if (!open) return undefined
    const onKey = (e) => {
      if (e.key === 'Escape' && phase === 'ask') onClose?.()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open, phase, onClose])

  const confirm = async () => {
    if (phase !== 'ask') return
    const authGroup = user?.role === USER_ROLES.LABOUR ? 'labours' : 'users'
    try {
      localStorage.setItem('lc_last_auth_group', authGroup)
    } catch {
      /* storage unavailable */
    }
    // Animate first, end the session last: clearing the session makes the route guards redirect immediately,
    // which would unmount this dialog before the "Signed out" state could be seen.
    const wait = (ms) => new Promise((r) => window.setTimeout(r, ms))
    setPhase('working')
    await wait(550)
    setPhase('done')
    await wait(800)
    logout().catch(() => {})
    navigate(authGroup === 'labours' ? '/labours/auth' : '/users/auth', { replace: true })
  }

  if (typeof document === 'undefined') return null

  const busy = phase !== 'ask'

  return createPortal(
    <AnimatePresence>
      {open ? (
        <motion.div
          key="signout"
          className="fixed inset-0 z-[500] flex items-center justify-center bg-slate-900/60 p-5 backdrop-blur-sm"
          initial={reduce ? false : { opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          onClick={() => {
            if (!busy) onClose?.()
          }}
        >
          <motion.div
            role="alertdialog"
            aria-modal="true"
            aria-labelledby="signout-title"
            className="w-full max-w-xs overflow-hidden rounded-3xl bg-white px-6 pb-5 pt-7 text-center shadow-2xl"
            initial={reduce ? false : { scale: 0.8, y: 24, opacity: 0 }}
            animate={{ scale: 1, y: 0, opacity: 1 }}
            exit={reduce ? { opacity: 0 } : { scale: 0.9, y: 12, opacity: 0 }}
            transition={{ type: 'spring', stiffness: 420, damping: 28 }}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="relative mx-auto flex h-20 w-20 items-center justify-center">
              {phase === 'ask' && !reduce ? (
                <motion.span
                  className="absolute inset-0 rounded-full bg-rose-100"
                  animate={{ scale: [1, 1.25, 1], opacity: [0.7, 0.2, 0.7] }}
                  transition={{ duration: 2.2, repeat: Infinity, ease: 'easeInOut' }}
                />
              ) : null}
              <AnimatePresence mode="wait" initial={false}>
                {phase === 'done' ? (
                  <motion.span
                    key="done"
                    className="relative flex h-16 w-16 items-center justify-center rounded-full bg-emerald-500 text-white shadow-lg shadow-emerald-500/30"
                    initial={{ scale: 0.4, rotate: -30, opacity: 0 }}
                    animate={{ scale: 1, rotate: 0, opacity: 1 }}
                    transition={{ type: 'spring', stiffness: 400, damping: 18 }}
                  >
                    <Check className="h-8 w-8" strokeWidth={3} aria-hidden />
                  </motion.span>
                ) : (
                  <motion.span
                    key="ask"
                    className="relative flex h-16 w-16 items-center justify-center rounded-full bg-rose-50 text-rose-600 ring-1 ring-rose-100"
                    initial={false}
                    animate={busy && !reduce ? { x: [0, 6, 0] } : { x: 0 }}
                    transition={busy ? { duration: 0.7, repeat: Infinity } : undefined}
                  >
                    <LogOut className="h-8 w-8" aria-hidden />
                  </motion.span>
                )}
              </AnimatePresence>
            </div>

            <h3 id="signout-title" className="mt-5 text-lg font-extrabold text-slate-900">
              {phase === 'done' ? 'Signed out' : phase === 'working' ? 'Signing you out…' : 'Sign out?'}
            </h3>
            <p className="mt-1.5 text-sm leading-relaxed text-slate-500">
              {phase === 'done'
                ? 'See you soon!'
                : phase === 'working'
                  ? 'Just a moment.'
                  : "You'll need to log in again to book services or receive jobs."}
            </p>

            {phase === 'ask' ? (
              <div className="mt-6 flex gap-3">
                <button
                  type="button"
                  onClick={onClose}
                  className="flex-1 rounded-2xl bg-slate-100 py-3 text-sm font-extrabold text-slate-700 transition active:scale-[0.97]"
                  autoFocus
                >
                  Stay
                </button>
                <button
                  type="button"
                  onClick={confirm}
                  className="flex-1 rounded-2xl bg-rose-600 py-3 text-sm font-extrabold text-white shadow-sm shadow-rose-600/25 transition active:scale-[0.97]"
                >
                  Sign out
                </button>
              </div>
            ) : (
              <div className="mx-auto mt-6 h-1 w-24 overflow-hidden rounded-full bg-slate-100">
                <motion.div
                  className="h-full rounded-full bg-brand"
                  initial={{ width: '0%' }}
                  animate={{ width: phase === 'done' ? '100%' : '70%' }}
                  transition={{ duration: phase === 'done' ? 0.3 : 0.7, ease: 'easeOut' }}
                />
              </div>
            )}
          </motion.div>
        </motion.div>
      ) : null}
    </AnimatePresence>,
    document.body,
  )
}
