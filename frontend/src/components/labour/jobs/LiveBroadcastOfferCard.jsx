import { motion, useReducedMotion } from 'framer-motion'
import { Clock, Flame, MapPin, Zap } from 'lucide-react'
import { GlassPanel } from '../../ui/GlassPanel.jsx'
import { AppPrimaryButton } from '../../app/AppPrimaryButton.jsx'
import { AppSecondaryButton } from '../../app/AppSecondaryButton.jsx'

/**
 * Actionable card for a live B2C job broadcast offer (instant or scheduled).
 * Reused across Labour Home, My Jobs (Offers tab), and Notifications (Job requests tab).
 */
export function LiveBroadcastOfferCard({ offer, onAccept, onReject, disabled = false }) {
  const reduce = useReducedMotion()
  const payout = Number(offer?.estimatedEarnings ?? offer?.laborShare ?? offer?.basePrice ?? 0)
  const isInstant = (offer?.type || 'INSTANT') === 'INSTANT'
  const distLabel =
    offer?.approximateDistance != null
      ? offer.approximateDistance < 1
        ? `${Math.round(offer.approximateDistance * 1000)} m away`
        : `${Number(offer.approximateDistance).toFixed(1)} km away`
      : ''
  const timingLabel = offer?.selectedSlotLabel || offer?.duration || offer?.timeRange || ''
  const addressText = offer?.customerLocation || offer?.address?.locationText || 'Service Location'

  return (
    <GlassPanel className="relative overflow-hidden border-2 border-amber-300/80 bg-amber-50/60 p-4">
      <motion.div
        className="pointer-events-none absolute inset-0 rounded-[inherit] ring-2 ring-amber-400/50"
        animate={reduce ? undefined : { opacity: [0.4, 0.9, 0.4] }}
        transition={{ duration: 2, repeat: Infinity }}
        aria-hidden
      />
      <div className="relative flex items-start gap-3">
        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-amber-100 text-amber-800">
          {isInstant ? <Zap className="h-5 w-5" aria-hidden /> : <Flame className="h-5 w-5" aria-hidden />}
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="rounded-full bg-amber-200/80 px-2.5 py-0.5 text-[10px] font-extrabold uppercase tracking-wide text-amber-900">
              {offer?.type || 'INSTANT'}
            </span>
            <span className="text-sm font-black text-blue-700">
              ₹{Math.round(payout).toLocaleString('en-IN')} earn
            </span>
          </div>
          <p className="mt-1 truncate text-sm font-extrabold text-slate-900">
            {offer?.serviceName || offer?.services?.[0]?.name || 'Job Request'}
          </p>
          {(offer?.customerName || distLabel || timingLabel) ? (
            <p className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs font-medium text-slate-600">
              {offer?.customerName ? <span>{offer.customerName}</span> : null}
              {distLabel ? <span>· {distLabel}</span> : null}
              {timingLabel ? (
                <span className="inline-flex items-center gap-1">
                  <Clock className="h-3 w-3 text-amber-700" aria-hidden />
                  {timingLabel}
                </span>
              ) : null}
            </p>
          ) : null}
          <p className="mt-1 flex items-start gap-1.5 text-xs text-slate-500">
            <MapPin className="mt-0.5 h-3.5 w-3.5 shrink-0 text-brand" aria-hidden />
            <span className="line-clamp-2">{addressText}</span>
          </p>
        </div>
      </div>
      <div className="relative mt-3 flex gap-2">
        {onReject ? (
          <AppSecondaryButton
            type="button"
            disabled={disabled}
            onClick={() => onReject(offer.bookingId)}
            className="px-4 py-2.5 text-xs"
          >
            Decline
          </AppSecondaryButton>
        ) : null}
        <AppPrimaryButton
          type="button"
          disabled={disabled}
          onClick={() => onAccept(offer)}
          className="flex-1 py-2.5 text-xs"
        >
          {offer?.requiresServiceSelection ? 'Select & Accept' : 'Accept job'}
        </AppPrimaryButton>
      </div>
    </GlassPanel>
  )
}
