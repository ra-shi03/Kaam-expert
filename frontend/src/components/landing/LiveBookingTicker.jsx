import { useMemo } from 'react'
import { motion, useReducedMotion } from 'framer-motion'
import { CheckCircle2, Clock, ShieldCheck, Sparkles, Zap } from 'lucide-react'
import { usePublicCatalog } from '../../hooks/usePublicCatalog.js'

const TRUST_TICKERS = [
  {
    icon: ShieldCheck,
    text: '100% Aadhaar Verified & Background Checked',
    time: 'Guaranteed',
    badge: 'Trust',
    badgeClass: 'bg-blue-50 text-blue-700 ring-blue-200/80',
  },
  {
    icon: CheckCircle2,
    text: 'Instant UPI / Cash Settlement & Transparent Slabs',
    time: 'Verified Pay',
    badge: 'Safe Pay',
    badgeClass: 'bg-sky-50 text-sky-700 ring-sky-200/80',
  },
]

export function LiveBookingTicker() {
  const reduce = useReducedMotion()
  const { allServices, tradeGroups, zones } = usePublicCatalog()

  const tickerItems = useMemo(() => {
    const dynamic = []
    const zoneNames = zones.map((z) => z.city).filter(Boolean)

    allServices.slice(0, 8).forEach((svc, idx) => {
      const firstSlot = svc.slots?.[0]
      const rateText = firstSlot
        ? `₹${firstSlot.finalPrice} (${firstSlot.label})`
        : `₹${svc.hourlyPrice}/hr`
      const zoneSuffix =
        zoneNames.length > 0 ? ` in ${zoneNames[idx % zoneNames.length]} Zone` : ''

      dynamic.push({
        icon: idx % 2 === 0 ? Zap : Sparkles,
        text: `${svc.name} · ${svc.subcategoryName}${zoneSuffix}`,
        time: rateText,
        badge: svc.categoryName,
        badgeClass:
          idx % 2 === 0
            ? 'bg-emerald-50 text-emerald-700 ring-emerald-200/80'
            : 'bg-indigo-50 text-indigo-700 ring-indigo-200/80',
      })
    })

    if (dynamic.length === 0) {
      tradeGroups.forEach((g, idx) => {
        dynamic.push({
          icon: Clock,
          text: `${g.name} — verified professionals available`,
          time: 'Book Online',
          badge: 'Live Category',
          badgeClass:
            idx % 2 === 0
              ? 'bg-emerald-50 text-emerald-700 ring-emerald-200/80'
              : 'bg-amber-50 text-amber-800 ring-amber-200/80',
        })
      })
    }

    const combined = [...dynamic, ...TRUST_TICKERS]
    // Ensure enough width for seamless marquee loop
    while (combined.length > 0 && combined.length < 6) {
      combined.push(...combined)
    }
    return combined.slice(0, 12)
  }, [allServices, tradeGroups, zones])

  return (
    <div className="relative border-y border-slate-200/80 bg-white/80 py-3 backdrop-blur-md overflow-hidden">
      {/* Soft gradient masks for edge fades */}
      <div className="pointer-events-none absolute inset-y-0 left-0 z-10 w-24 bg-gradient-to-r from-white to-transparent" />
      <div className="pointer-events-none absolute inset-y-0 right-0 z-10 w-24 bg-gradient-to-l from-white to-transparent" />

      <div className="flex w-max">
        <motion.div
          className="flex items-center gap-6 pr-6"
          animate={
            reduce
              ? undefined
              : {
                  x: ['0%', '-50%'],
                }
          }
          transition={{
            duration: 32,
            repeat: Infinity,
            ease: 'linear',
          }}
        >
          {[...tickerItems, ...tickerItems].map((item, index) => {
            const Icon = item.icon
            return (
              <div
                key={index}
                className="flex items-center gap-3 rounded-full border border-slate-200/90 bg-white px-3.5 py-1.5 text-xs font-medium text-slate-700 shadow-xs transition hover:border-slate-300"
              >
                <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-brand/10 text-brand">
                  <Icon className="h-3 w-3" />
                </span>
                <span className="font-semibold text-slate-800">{item.text}</span>
                <span className="text-slate-400">·</span>
                <span className="font-mono text-[11px] text-slate-500">{item.time}</span>
                <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider ring-1 ${item.badgeClass}`}>
                  {item.badge}
                </span>
              </div>
            )
          })}
        </motion.div>
      </div>
    </div>
  )
}
