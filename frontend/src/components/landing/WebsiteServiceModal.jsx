import { useState } from 'react'
import { AnimatePresence, motion } from 'framer-motion'
import {
  ArrowRight,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  Sparkles,
  X,
  XCircle,
} from 'lucide-react'

export function WebsiteServiceModal({
  service,
  selectedSlotMinutes,
  onSelectSlot,
  onClose,
  onBook,
}) {
  const [lightboxIdx, setLightboxIdx] = useState(null)

  if (!service) return null

  const slots = service.slots || []
  const activeSlot =
    slots.find((s) => s.minutes === selectedSlotMinutes) || slots[0] || null
  const gallery =
    service.images && service.images.length > 0
      ? service.images
      : service.coverImage
        ? [service.coverImage]
        : []

  const hasFeatures = service.features?.length > 0
  const hasProvide = service.whatWeProvide?.length > 0
  const hasDontProvide = service.whatWeDontProvide?.length > 0

  return (
    <div className="fixed inset-0 z-[150] flex items-end justify-center sm:items-center sm:p-4">
      <motion.div
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        onClick={onClose}
        className="fixed inset-0 bg-slate-900/60 backdrop-blur-xs"
      />
      <motion.div
        initial={{ opacity: 0, y: 24, scale: 0.98 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        exit={{ opacity: 0, y: 20, scale: 0.98 }}
        transition={{ duration: 0.25 }}
        className="relative z-10 flex max-h-[90dvh] w-full max-w-2xl flex-col overflow-hidden rounded-t-3xl bg-white shadow-2xl sm:rounded-3xl"
      >
        {/* Top Cover Photo */}
        <div className="relative h-52 sm:h-64 w-full shrink-0 overflow-hidden bg-slate-100">
          <img
            src={service.coverImage}
            alt={service.name}
            className="h-full w-full object-cover"
          />
          <div className="absolute inset-0 bg-gradient-to-t from-slate-950/75 via-slate-950/20 to-transparent" />
          <button
            type="button"
            onClick={onClose}
            aria-label="Close service details"
            className="absolute top-3 right-3 flex h-9 w-9 items-center justify-center rounded-full bg-black/50 text-white backdrop-blur-md transition hover:bg-black/70"
          >
            <X className="h-4 w-4" />
          </button>
          <div className="absolute bottom-4 left-5 right-5 text-white">
            <span className="inline-block rounded-full bg-white/20 px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider backdrop-blur-md">
              {service.categoryName} • {service.subcategoryName}
            </span>
            <h3 className="mt-1 text-xl font-black tracking-tight sm:text-2xl">
              {service.name}
            </h3>
          </div>
        </div>

        {/* Scrollable Details */}
        <div className="flex-1 overflow-y-auto p-5 sm:p-6 space-y-5">
          {service.description ? (
            <p className="text-sm leading-relaxed text-slate-600">
              {service.description}
            </p>
          ) : null}

          {/* Duration Slots */}
          {slots.length > 0 ? (
            <div className="rounded-2xl border border-slate-200/80 bg-slate-50/70 p-4 space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-extrabold uppercase tracking-wider text-slate-500">
                  Select Shift / Duration
                </span>
                {activeSlot?.discountBadge ? (
                  <span className="rounded-full bg-emerald-600 px-2 py-0.5 text-[10px] font-extrabold text-white">
                    {activeSlot.discountBadge}
                  </span>
                ) : null}
              </div>
              <div className="grid gap-2 sm:grid-cols-2">
                {slots.map((slot) => {
                  const isSelected = activeSlot?.minutes === slot.minutes
                  return (
                    <button
                      key={slot.minutes}
                      type="button"
                      onClick={() => onSelectSlot(service._id, slot.minutes)}
                      className={`flex items-center justify-between rounded-xl border p-3 text-left transition ${
                        isSelected
                          ? 'border-brand bg-brand/5 ring-1 ring-brand/30'
                          : 'border-slate-200 bg-white hover:border-slate-300'
                      }`}
                    >
                      <div className="flex items-center gap-2">
                        <Clock className={`h-4 w-4 ${isSelected ? 'text-brand' : 'text-slate-400'}`} />
                        <span className="text-xs font-bold text-slate-800">{slot.label}</span>
                      </div>
                      <div className="flex items-center gap-1.5">
                        {slot.hasDiscount ? (
                          <span className="text-[11px] text-slate-400 line-through">
                            ₹{slot.price}
                          </span>
                        ) : null}
                        <span className="font-mono text-sm font-black text-brand">
                          ₹{slot.finalPrice}
                        </span>
                      </div>
                    </button>
                  )
                })}
              </div>
            </div>
          ) : null}

          {/* Real Work Showcase Gallery */}
          {gallery.length > 0 ? (
            <div className="space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="inline-flex items-center gap-1.5 text-xs font-extrabold uppercase tracking-wider text-slate-600">
                  <Sparkles className="h-3.5 w-3.5 text-brand" />
                  Service Photos ({gallery.length})
                </span>
              </div>
              <div className="grid grid-cols-3 gap-2.5 sm:grid-cols-4">
                {gallery.map((imgUrl, idx) => (
                  <button
                    key={idx}
                    type="button"
                    onClick={() => setLightboxIdx(idx)}
                    className="group relative aspect-4/3 overflow-hidden rounded-xl border border-slate-200 bg-slate-100"
                  >
                    <img
                      src={imgUrl}
                      alt={`${service.name} photo ${idx + 1}`}
                      className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-105"
                      loading="lazy"
                    />
                  </button>
                ))}
              </div>
            </div>
          ) : null}

          {/* Features */}
          {hasFeatures ? (
            <div className="space-y-2">
              <h4 className="text-xs font-extrabold uppercase tracking-wider text-slate-500">
                Key Features
              </h4>
              <div className="grid gap-2 sm:grid-cols-2">
                {service.features.map((item, idx) => (
                  <div
                    key={idx}
                    className="flex items-center gap-2 rounded-xl border border-blue-100 bg-blue-50/40 px-3 py-2 text-xs font-semibold text-slate-800"
                  >
                    <Sparkles className="h-3.5 w-3.5 shrink-0 text-blue-600" />
                    <span>{item}</span>
                  </div>
                ))}
              </div>
            </div>
          ) : null}

          {/* What We Provide / Don't Provide */}
          {(hasProvide || hasDontProvide) ? (
            <div className="grid gap-4 sm:grid-cols-2">
              {hasProvide ? (
                <div className="space-y-2">
                  <h4 className="text-xs font-extrabold uppercase tracking-wider text-emerald-700">
                    What We Provide
                  </h4>
                  <ul className="space-y-1.5">
                    {service.whatWeProvide.map((item, idx) => (
                      <li
                        key={idx}
                        className="flex items-start gap-2 rounded-xl border border-emerald-100 bg-emerald-50/40 px-3 py-2 text-xs font-semibold text-slate-800"
                      >
                        <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-600" />
                        <span>{item}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              ) : null}

              {hasDontProvide ? (
                <div className="space-y-2">
                  <h4 className="text-xs font-extrabold uppercase tracking-wider text-rose-700">
                    What We Don&apos;t Provide
                  </h4>
                  <ul className="space-y-1.5">
                    {service.whatWeDontProvide.map((item, idx) => (
                      <li
                        key={idx}
                        className="flex items-start gap-2 rounded-xl border border-rose-100 bg-rose-50/40 px-3 py-2 text-xs font-semibold text-slate-800"
                      >
                        <XCircle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-rose-600" />
                        <span>{item}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              ) : null}
            </div>
          ) : null}
        </div>

        {/* Sticky Bottom CTA */}
        <div className="flex items-center justify-between gap-4 border-t border-slate-200 bg-slate-50 px-5 py-4">
          <div>
            <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
              {activeSlot ? activeSlot.label : 'Standard Rate'}
            </span>
            <div className="flex items-baseline gap-1.5">
              <span className="text-2xl font-black text-slate-900">
                ₹{activeSlot ? activeSlot.finalPrice : service.hourlyPrice}
              </span>
              {activeSlot?.hasDiscount ? (
                <span className="text-xs text-slate-400 line-through">₹{activeSlot.price}</span>
              ) : null}
            </div>
          </div>

          <button
            type="button"
            onClick={() => onBook(service, activeSlot)}
            className="inline-flex items-center gap-2 rounded-2xl bg-brand px-6 py-3 text-sm font-bold text-white shadow-lg shadow-brand/25 transition hover:brightness-105 active:scale-95"
          >
            <span>Book Now</span>
            <ArrowRight className="h-4 w-4" />
          </button>
        </div>

        {/* Inner Fullscreen Photo Lightbox */}
        <AnimatePresence>
          {lightboxIdx !== null && gallery[lightboxIdx] ? (
            <div className="fixed inset-0 z-[200] flex items-center justify-center bg-black/90 p-4">
              <button
                type="button"
                aria-label="Close image"
                onClick={() => setLightboxIdx(null)}
                className="absolute top-4 right-4 flex h-10 w-10 items-center justify-center rounded-full bg-white/15 text-white hover:bg-white/25"
              >
                <X className="h-5 w-5" />
              </button>
              {gallery.length > 1 ? (
                <button
                  type="button"
                  aria-label="Previous photo"
                  onClick={() => setLightboxIdx((prev) => (prev - 1 + gallery.length) % gallery.length)}
                  className="absolute left-3 flex h-10 w-10 items-center justify-center rounded-full bg-white/15 text-white hover:bg-white/25"
                >
                  <ChevronLeft className="h-5 w-5" />
                </button>
              ) : null}
              <img
                src={gallery[lightboxIdx]}
                alt={service.name}
                className="max-h-[80dvh] max-w-full rounded-2xl object-contain"
              />
              {gallery.length > 1 ? (
                <button
                  type="button"
                  aria-label="Next photo"
                  onClick={() => setLightboxIdx((prev) => (prev + 1) % gallery.length)}
                  className="absolute right-3 flex h-10 w-10 items-center justify-center rounded-full bg-white/15 text-white hover:bg-white/25"
                >
                  <ChevronRight className="h-5 w-5" />
                </button>
              ) : null}
            </div>
          ) : null}
        </AnimatePresence>
      </motion.div>
    </div>
  )
}
