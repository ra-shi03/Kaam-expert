import { useCallback, useEffect, useMemo, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { motion, useReducedMotion } from 'framer-motion'
import {
  ArrowLeft,
  Bell,
  BellRing,
  Building2,
  CheckCircle2,
  ChevronRight,
  Clock,
  Flame,
  HardHat,
  IdCard,
  MapPin,
  Sparkles,
  Timer,
  Wallet,
  X,
} from 'lucide-react'
import { useAuth } from '../../../hooks/useAuth.js'
import { KYC_STATUS } from '../../../constants/userRoles.js'
import { AppPrimaryButton } from '../../../components/app/AppPrimaryButton.jsx'
import { AppButton } from '../../../components/app-ui/buttons/AppButton.jsx'
import { AppBadge } from '../../../components/app-ui/data-display/AppBadge.jsx'
import { AppEmptyState } from '../../../components/app/AppEmptyState.jsx'
import { GlassPanel } from '../../../components/ui/GlassPanel.jsx'
import { AppPillTabs } from '../../../components/app-ui/navigation/AppPillTabs.jsx'
import {
  buildLabourNotifications,
  dismissNotification,
  markNotificationRead,
  markNotificationsRead,
  subscribeLabourNotifications,
} from '../../../lib/labourNotifications.js'
import {
  loadJobDemoState,
  nowIso,
  saveJobDemoState,
  subscribeJobDemo,
} from '../../../lib/labourJobDemoStorage.js'

import { readWalletState, subscribeWallet } from '../../../lib/labourWalletStorage.js'
import { useNotifications } from '../../../hooks/useNotifications.js'
import { useLabourSocket } from '../../../hooks/useLabourSocket.js'
import { broadcastsApi } from '../../../api/broadcastsApi.js'
import { NotificationList } from '../../../components/app/NotificationList.jsx'
import { LiveBroadcastOfferCard } from '../../../components/labour/jobs/LiveBroadcastOfferCard.jsx'
import { buildEarningsGlance } from '../../../lib/labourHomeHelpers.js'
import { friendlyMessage } from '../../../lib/friendlyError.js'

const TABS = [
  { id: 'all', label: 'All' },
  { id: 'jobs', label: 'Job requests' },
  { id: 'updates', label: 'Updates' },
]

const KIND_ICON = {
  job_request: Flame,
  kyc: IdCard,
  earnings: Wallet,
  assignment: HardHat,
  profile: MapPin,
  system: Bell,
}

const KIND_TONE = {
  job_request: 'from-amber-500/15 to-orange-50 text-amber-800 ring-amber-200/80',
  kyc: 'from-violet-500/15 to-violet-50 text-violet-800 ring-violet-200/80',
  earnings: 'from-blue-600/15 to-blue-50 text-blue-800 ring-blue-200/80',
  assignment: 'from-brand/15 to-blue-50 text-brand ring-brand/25',
  profile: 'from-slate-500/15 to-slate-50 text-slate-800 ring-slate-200/80',
  system: 'from-slate-500/15 to-slate-50 text-slate-700 ring-slate-200/80',
}

export function LabourNotificationsPage() {
  const reduce = useReducedMotion()
  const navigate = useNavigate()
  const { user } = useAuth()
  const [tab, setTab] = useState('all')
  const [jobs, setJobs] = useState(loadJobDemoState)
  const [wallet, setWallet] = useState(readWalletState)
  const [tick, setTick] = useState(0)
  const [confirmOfferId, setConfirmOfferId] = useState(null)
  const [toast, setToast] = useState('')
  const inbox = useNotifications({ limit: 30 })
  const { liveOffers, removeOfferLocal } = useLabourSocket()

  const kycOk = user?.labourProfile?.kycStatus === KYC_STATUS.VERIFIED

  useEffect(() => subscribeJobDemo(setJobs), [])
  useEffect(() => subscribeWallet(setWallet), [])
  useEffect(() => subscribeLabourNotifications(() => setTick((t) => t + 1)), [])

  const earnings = useMemo(() => {
    const withdrawn = wallet.withdrawals.reduce((a, w) => a + w.amountPaise, 0)
    return buildEarningsGlance([], wallet.ratePaisePerMin, withdrawn)
  }, [wallet])

  const feed = useMemo(
    () => buildLabourNotifications(user, jobs, earnings),
    [user, jobs, earnings, tick],
  )

  const inboxJobItems = useMemo(
    () => inbox.items.filter((n) => n.type === 'booking_received' || n.type === 'booking_assigned'),
    [inbox.items],
  )
  const inboxUpdateItems = useMemo(
    () => inbox.items.filter((n) => n.type !== 'booking_received' && n.type !== 'booking_assigned'),
    [inbox.items],
  )
  const filteredInbox = useMemo(() => {
    if (tab === 'jobs') return inboxJobItems
    if (tab === 'updates') return inboxUpdateItems
    return inbox.items
  }, [inbox.items, inboxJobItems, inboxUpdateItems, tab])

  const filtered = useMemo(() => {
    if (tab === 'jobs') return feed.items.filter((n) => n.category === 'jobs')
    if (tab === 'updates') return feed.items.filter((n) => n.category === 'updates')
    return feed.items
  }, [feed.items, tab])

  const totalUnreadCount = feed.unreadCount + inbox.unreadCount
  const totalJobCount = liveOffers.length + inboxJobItems.length + feed.jobCount
  const totalItemsCount = liveOffers.length + inbox.items.length + feed.items.length

  const showToast = useCallback((msg) => {
    setToast(msg)
    window.setTimeout(() => setToast(''), 2800)
  }, [])

  const handleMarkAllRead = () => {
    markNotificationsRead(feed.items.map((n) => n.id))
    inbox.markAllRead()
    setTick((t) => t + 1)
    showToast('All caught up — notifications marked read.')
  }

  const handleAcceptLiveOffer = async (offer) => {
    const offerId = offer?.bookingId || offer
    if (!kycOk) {
      showToast('Complete KYC before accepting jobs.')
      navigate('/app/kyc')
      return
    }
    if (offer?.requiresServiceSelection) {
      window.dispatchEvent(new CustomEvent('kaam-open-broadcast', { detail: { bookingId: offerId } }))
      return
    }
    try {
      await broadcastsApi.acceptBroadcast(offerId)
      removeOfferLocal(offerId)
      window.dispatchEvent(new CustomEvent('kaam-broadcast-responded', { detail: { bookingId: offerId } }))
      showToast('Job accepted — opening active job.')
      navigate(`/app/active-job/${offerId}`)
    } catch (err) {
      if (['LOW_WALLET_BALANCE', 'DUES_LIMIT_REACHED'].includes(err?.code)) {
        showToast(friendlyMessage(err))
        navigate(`/app/wallet?recharge=${Math.max(1, Math.ceil(err.data?.shortfall || 0))}`)
        return
      }
      removeOfferLocal(offerId)
      showToast(friendlyMessage(err, { fallback: 'Failed to accept job. It might have expired.' }))
    }
  }

  const handleRejectLiveOffer = async (offerId) => {
    try {
      await broadcastsApi.rejectBroadcast(offerId)
    } catch {
      /* ignore */
    }
    removeOfferLocal(offerId)
    window.dispatchEvent(new CustomEvent('kaam-broadcast-responded', { detail: { bookingId: offerId } }))
    showToast('Job offer declined.')
  }

  const handleOpen = (n) => {
    markNotificationRead(n.id)
    setTick((t) => t + 1)
    if (n.href && n.kind !== 'job_request') {
      navigate(n.href)
    }
  }

  const handleDismiss = (id, e) => {
    e?.stopPropagation()
    dismissNotification(id)
    setTick((t) => t + 1)
  }

  const handleAccept = (offerId) => {
    if (!kycOk) {
      showToast('Complete KYC before accepting jobs.')
      navigate('/app/kyc')
      return
    }
    setConfirmOfferId(offerId)
  }

  const confirmAccept = (offerId) => {
    const offer = jobs.offers.find((o) => o.id === offerId)
    if (!offer) return
    saveJobDemoState({
      ...jobs,
      offers: jobs.offers.filter((o) => o.id !== offerId),
      active: [...jobs.active, { ...offer, acceptedAt: nowIso() }],
    })
    markNotificationRead(`job:${offerId}`)
    setConfirmOfferId(null)
    setJobs(loadJobDemoState())
    setTick((t) => t + 1)
    showToast('Job accepted — see Active in My Jobs.')
  }

  const handleDecline = (offerId) => {
    saveJobDemoState({
      ...jobs,
      offers: jobs.offers.filter((o) => o.id !== offerId),
    })
    markNotificationRead(`job:${offerId}`)
    dismissNotification(`job:${offerId}`)
    setJobs(loadJobDemoState())
    setTick((t) => t + 1)
    showToast('Request removed from your list.')
  }

  return (
    <div className="-mx-4 min-h-[70vh] pb-6">
      <section className="relative overflow-hidden rounded-b-[2rem] bg-linear-to-br from-slate-900 via-slate-800 to-slate-950 px-4 pb-6 pt-2 text-white">
        <motion.div
          className="pointer-events-none absolute -right-8 top-0 h-40 w-40 rounded-full bg-brand/30 blur-3xl"
          animate={reduce ? undefined : { opacity: [0.3, 0.55, 0.3] }}
          transition={{ duration: 4, repeat: Infinity }}
          aria-hidden
        />
        <div className="relative flex items-start gap-3">
          <button
            type="button"
            onClick={() => navigate('/app')}
            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-white/25 bg-white/10 backdrop-blur-sm transition hover:bg-white/20"
            aria-label="Back to home"
          >
            <ArrowLeft className="h-5 w-5" />
          </button>
          <div className="min-w-0 flex-1 pt-1">
            <div className="flex items-center gap-2">
              <BellRing className="h-5 w-5 text-brand-bright" aria-hidden />
              <h1 className="text-xl font-extrabold tracking-tight">Notifications</h1>
            </div>
            <p className="mt-1 text-sm text-white/75">Job requests, KYC & pay alerts</p>
          </div>
          {totalUnreadCount > 0 ? (
            <span className="flex h-8 min-w-8 items-center justify-center rounded-full bg-amber-400 px-2 text-xs font-black text-amber-950">
              {totalUnreadCount > 99 ? '99+' : totalUnreadCount}
            </span>
          ) : null}
        </div>

        <div className="relative mt-4 grid grid-cols-3 gap-2">
          {[
            { label: 'Unread', value: String(totalUnreadCount) },
            { label: 'Job requests', value: String(totalJobCount) },
            { label: 'Total', value: String(totalItemsCount) },
          ].map((s) => (
            <div
              key={s.label}
              className="rounded-xl border border-white/15 bg-white/10 px-2 py-2.5 text-center backdrop-blur-sm"
            >
              <p className="text-lg font-black tabular-nums">{s.value}</p>
              <p className="text-[10px] font-bold uppercase tracking-wide text-white/70">{s.label}</p>
            </div>
          ))}
        </div>

        {totalUnreadCount > 0 ? (
          <button
            type="button"
            onClick={handleMarkAllRead}
            className="relative mt-3 w-full rounded-xl border border-white/20 bg-white/10 py-2.5 text-xs font-bold text-white transition hover:bg-white/15"
          >
            Mark all as read
          </button>
        ) : null}
      </section>

      <motion.div className="space-y-4 px-4 pt-4">
        {toast ? (
          <p className="rounded-xl border border-brand/25 bg-brand/10 px-4 py-2 text-center text-sm font-semibold text-brand">
            {toast}
          </p>
        ) : null}

        <AppPillTabs items={TABS} value={tab} onChange={setTab} />

        {(tab === 'all' || tab === 'jobs') && liveOffers.length > 0 ? (
          <section aria-label="Live job offers" className="space-y-2.5">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-extrabold text-slate-900">Live job offers</h2>
              <span className="rounded-full bg-amber-100 px-2.5 py-0.5 text-[10px] font-extrabold uppercase tracking-wide text-amber-800">
                {liveOffers.length} Live
              </span>
            </div>
            <ul className="space-y-3">
              {liveOffers.map((offer) => (
                <li key={offer.bookingId}>
                  <LiveBroadcastOfferCard
                    offer={offer}
                    onAccept={handleAcceptLiveOffer}
                    onReject={handleRejectLiveOffer}
                  />
                </li>
              ))}
            </ul>
          </section>
        ) : null}

        {filteredInbox.length > 0 ? (
          <section aria-label="Recent activity" className="space-y-2.5">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-extrabold text-slate-900">
                Recent activity{inbox.unreadCount > 0 ? ` · ${inbox.unreadCount} new` : ''}
              </h2>
              {inbox.unreadCount > 0 ? (
                <button type="button" onClick={inbox.markAllRead} className="text-xs font-bold text-brand">
                  Mark all read
                </button>
              ) : null}
            </div>
            <NotificationList items={filteredInbox} onRead={inbox.markRead} />
          </section>
        ) : null}

        {filtered.length === 0 && filteredInbox.length === 0 && (tab === 'updates' || liveOffers.length === 0) ? (
          <AppEmptyState
            icon={Bell}
            title="No notifications here"
            subtitle={
              tab === 'jobs'
                ? 'New broadcast requests will appear here when customers book services near you.'
                : 'KYC and pay updates show up in this tab.'
            }
          />
        ) : filtered.length === 0 ? null : (
          <ul className="space-y-3">
            {filtered.map((n, i) => {
              const Icon = KIND_ICON[n.kind] || Bell
              const tone = KIND_TONE[n.kind] || KIND_TONE.system
              const offer = n.offerId ? jobs.offers.find((o) => o.id === n.offerId) : null

              return (
                <motion.li
                  key={n.id}
                  initial={reduce ? false : { opacity: 0, y: 8 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ delay: i * 0.04 }}
                >
                  <GlassPanel
                    className={`relative overflow-hidden border-2 p-4 transition ${
                      n.unread ? 'border-brand/30 bg-white shadow-md shadow-brand/5' : 'border-slate-200/90'
                    } ${n.priority === 'high' ? 'ring-1 ring-amber-200/60' : ''}`}
                  >
                    {n.unread ? (
                      <span className="absolute right-3 top-3 h-2.5 w-2.5 rounded-full bg-brand shadow-[0_0_0_3px_rgba(0,43,92,0.25)]" />
                    ) : null}

                    <button
                      type="button"
                      onClick={() => handleDismiss(n.id)}
                      className="absolute right-2 top-2 flex h-8 w-8 items-center justify-center rounded-lg text-slate-400 transition hover:bg-slate-100 hover:text-slate-700"
                      aria-label="Dismiss"
                    >
                      <X className="h-4 w-4" />
                    </button>

                    <div className="flex gap-3 pr-8">
                      <span
                        className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-linear-to-br ring-1 ${tone}`}
                      >
                        <Icon className="h-5 w-5" aria-hidden />
                      </span>
                      <div className="min-w-0 flex-1 text-left">
                        <div className="flex flex-wrap items-center gap-2">
                          {n.priority === 'high' ? <AppBadge variant="amber">Important</AppBadge> : null}
                          {n.kind === 'job_request' ? <AppBadge variant="brand">Job</AppBadge> : null}
                          {!n.unread ? (
                            <span className="text-[10px] font-bold uppercase text-slate-400">Read</span>
                          ) : null}
                        </div>
                        <p className="mt-1 text-sm font-extrabold text-slate-900">{n.title}</p>
                        <p className="mt-1 text-xs leading-relaxed text-slate-600">{n.body}</p>

                        {offer && n.meta?.shift ? (
                          <p className="mt-2 flex items-center gap-1.5 text-xs font-medium text-slate-700">
                            <Clock className="h-3.5 w-3.5 text-brand" aria-hidden />
                            {n.meta.shift}
                          </p>
                        ) : null}
                        {offer ? (
                          <p className="mt-1 flex items-center gap-1.5 text-xs text-slate-600">
                            <Building2 className="h-3.5 w-3.5 shrink-0" aria-hidden />
                            {offer.site}
                          </p>
                        ) : null}

                        {n.kind === 'job_request' && offer ? (
                          <div className="mt-4 space-y-2">
                            {confirmOfferId === offer.id ? (
                              <div className="rounded-xl border border-brand/20 bg-brand/5 p-3">
                                <p className="text-xs font-bold text-slate-900">Accept this assignment?</p>
                                <p className="mt-1 text-[11px] text-slate-600">
                                  You agree to report for {offer.trade} at {offer.site}.
                                </p>
                                <div className="mt-3 flex gap-2">
                                  <AppButton type="button" variant="secondary" onClick={() => setConfirmOfferId(null)}>
                                    Cancel
                                  </AppButton>
                                  <AppPrimaryButton
                                    type="button"
                                    className="flex-1 py-2.5 text-xs"
                                    onClick={() => confirmAccept(offer.id)}
                                  >
                                    <CheckCircle2 className="h-4 w-4" aria-hidden />
                                    Confirm
                                  </AppPrimaryButton>
                                </div>
                              </div>
                            ) : (
                              <div className="flex gap-2">
                                <AppButton type="button" variant="secondary" onClick={() => handleDecline(offer.id)}>
                                  Decline
                                </AppButton>
                                <AppPrimaryButton
                                  type="button"
                                  className={`flex-1 py-2.5 text-xs ${!kycOk ? 'opacity-55' : ''}`}
                                  onClick={() => handleAccept(offer.id)}
                                >
                                  Accept job
                                </AppPrimaryButton>
                              </div>
                            )}
                          </div>
                        ) : n.href ? (
                          <button
                            type="button"
                            onClick={() => handleOpen(n)}
                            className="mt-3 inline-flex items-center gap-1 text-xs font-bold text-brand underline-offset-4 hover:underline"
                          >
                            {n.ctaLabel || 'Open'}
                            <ChevronRight className="h-3.5 w-3.5" aria-hidden />
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={() => markNotificationRead(n.id)}
                            className="mt-3 text-xs font-bold text-slate-500 hover:text-slate-800"
                          >
                            Mark as read
                          </button>
                        )}
                      </div>
                    </div>
                  </GlassPanel>
                </motion.li>
              )
            })}
          </ul>
        )}

        <GlassPanel className="border-dashed border-slate-300/90 p-4 text-center">
          <Sparkles className="mx-auto h-5 w-5 text-brand" aria-hidden />
          <p className="mt-2 text-xs leading-relaxed text-slate-600">
            Real-time job offers and system alerts appear automatically as bookings arrive nearby.
          </p>
          <Link
            to="/app/jobs"
            className="mt-3 inline-flex items-center gap-1 text-xs font-bold text-brand underline-offset-4 hover:underline"
          >
            Open full jobs list
            <ChevronRight className="h-3.5 w-3.5" aria-hidden />
          </Link>
        </GlassPanel>
      </motion.div>
    </div>
  )
}
