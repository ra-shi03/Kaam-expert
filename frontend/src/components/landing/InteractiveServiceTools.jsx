import { useEffect, useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion'
import {
  ArrowRight,
  CheckCircle2,
  Clock,
  Images,
  Layers,
  Loader2,
  ShieldCheck,
  Sparkles,
} from 'lucide-react'
import { Container } from '../ui/Container'
import { createEmptyDraft, writeBookingDraft } from '../../lib/individualBookingDraft.js'
import { getCategoryImageUrl } from '../../lib/labourCategoryDisplay.js'
import { buildWebsiteBookingDraft, usePublicCatalog } from '../../hooks/usePublicCatalog.js'
import { BookingTypeSheet } from '../app/booking/BookingTypeSheet.jsx'
import { WebsiteServiceModal } from './WebsiteServiceModal.jsx'
import { useAuth } from '../../hooks/useAuth.js'
import { USER_ROLES } from '../../constants/userRoles.js'

export function InteractiveServiceTools() {
  const reduce = useReducedMotion()
  const navigate = useNavigate()
  const { realUser } = useAuth()
  const { allSubcategories, allServices, loading } = usePublicCatalog()

  const [selectedSubId, setSelectedSubId] = useState('')
  const [bookingPending, setBookingPending] = useState(null)
  const [detailService, setDetailService] = useState(null)

  useEffect(() => {
    if (allSubcategories.length === 0) {
      setSelectedSubId('')
      return
    }
    const exists = allSubcategories.some((s) => s._id === selectedSubId)
    if (!exists) {
      setSelectedSubId(allSubcategories[0]._id)
    }
  }, [allSubcategories, selectedSubId])

  const activeSub = useMemo(
    () => allSubcategories.find((s) => s._id === selectedSubId) || allSubcategories[0] || null,
    [allSubcategories, selectedSubId],
  )

  const servicesInSub = useMemo(() => {
    if (!activeSub) return []
    return allServices.filter((s) => s.subcategoryId === activeSub._id)
  }, [allServices, activeSub])

  // Aggregate unique features/whatWeProvide & showcase photos from real active services in this subcategory
  const showcasePhotos = useMemo(() => {
    const urls = []
    if (activeSub?.coverImage) urls.push(activeSub.coverImage)
    for (const svc of servicesInSub) {
      if (svc.coverImage) urls.push(svc.coverImage)
      for (const img of svc.images || []) {
        if (img) urls.push(img)
      }
    }
    return [...new Set(urls)].slice(0, 6)
  }, [activeSub, servicesInSub])

  const highlightedFeatures = useMemo(() => {
    const items = []
    for (const svc of servicesInSub) {
      for (const f of svc.features || []) items.push(f)
      for (const p of svc.whatWeProvide || []) items.push(p)
    }
    const unique = [...new Set(items)]
    if (unique.length > 0) return unique.slice(0, 6)
    return [
      'Aadhaar KYC Verified Workers',
      'Transparent Upfront Slot Pricing',
      'Live Arrival & Job Tracking',
      'Free Replacement Guarantee',
    ]
  }, [servicesInSub])

  function proceedToBooking(service, slot, bookingType) {
    const draft = {
      ...createEmptyDraft(),
      ...buildWebsiteBookingDraft({
        service,
        slot: slot || service.slots?.[0],
        bookingType,
        roleMode: realUser?.role === USER_ROLES.CONTRACTOR ? 'contractor' : 'customer',
      }),
    }
    writeBookingDraft(draft)
    setBookingPending(null)
    setDetailService(null)
    navigate(
      `/app/booking/flow?step=details&categoryId=${encodeURIComponent(service.subcategoryId)}&groupId=${encodeURIComponent(service.categoryId)}`,
    )
  }

  function handleBook(service, slot) {
    if (realUser?.role === USER_ROLES.CONTRACTOR) {
      proceedToBooking(service, slot, 'scheduled')
      return
    }
    setBookingPending({ service, slot: slot || service.slots?.[0] })
  }

  if (!loading && allSubcategories.length === 0) {
    return null
  }

  return (
    <section id="tools" className="relative overflow-hidden border-b border-slate-200/80 bg-white py-20 md:py-28">
      <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(#2563eb07_1px,transparent_1px)] [background-size:28px_28px]" />

      <Container className="relative">
        {/* Section Header */}
        <div className="mx-auto max-w-3xl text-center">
          <motion.div
            initial={reduce ? false : { opacity: 0, y: 10 }}
            whileInView={{ opacity: 1, y: 0 }}
            viewport={{ once: true }}
            className="inline-flex items-center gap-1.5 rounded-full border border-brand/20 bg-brand/5 px-3.5 py-1 text-xs font-bold uppercase tracking-wider text-brand"
          >
            <Sparkles className="h-3.5 w-3.5" />
            <span>Interactive Category &amp; Photo Explorer</span>
          </motion.div>

          <motion.h2
            initial={reduce ? false : { opacity: 0, y: 14 }}
            whileInView={{ opacity: 1, y: 0 }}
            viewport={{ once: true }}
            transition={{ delay: 0.08 }}
            className="mt-3 text-[1.75rem] leading-tight font-black tracking-tight text-balance text-slate-900 sm:text-4xl md:text-5xl"
          >
            Explore Sub-Categories, Photos &amp; App Services
          </motion.h2>

          <motion.p
            initial={reduce ? false : { opacity: 0, y: 14 }}
            whileInView={{ opacity: 1, y: 0 }}
            viewport={{ once: true }}
            transition={{ delay: 0.16 }}
            className="mt-3 text-base text-slate-600 sm:text-lg"
          >
            Select any active category below to preview work photos, inclusions, and book verified
            professionals synced directly with the KaamExpert Customer App.
          </motion.p>
        </div>

        {/* Interactive Subcategory Selector Pills (with Photos) */}
        {loading && !activeSub ? (
          <div className="mt-12 flex items-center justify-center gap-2 py-12 text-sm text-slate-500">
            <Loader2 className="h-5 w-5 animate-spin text-brand" />
            <span>Loading explorer…</span>
          </div>
        ) : activeSub ? (
          <>
            <div className="mt-10 flex flex-wrap items-center justify-center gap-2 sm:mt-12 sm:gap-2.5">
              {allSubcategories.map((sub) => {
                const isSelected = sub._id === activeSub._id
                return (
                  <motion.button
                    key={sub._id}
                    type="button"
                    onClick={() => setSelectedSubId(sub._id)}
                    aria-pressed={isSelected}
                    whileTap={reduce ? undefined : { scale: 0.97 }}
                    className={`lp-hover-t group relative flex min-h-11 items-center gap-2.5 rounded-2xl border px-3 py-2 text-xs font-bold hover:-translate-y-0.5 sm:px-4 sm:py-2 sm:text-sm ${
                      isSelected
                        ? 'border-brand ring-2 ring-brand/20 bg-white shadow-md shadow-brand/10 text-slate-900'
                        : 'border-slate-200/90 bg-slate-50/70 text-slate-700 hover:border-slate-300 hover:bg-white'
                    }`}
                  >
                    <img
                      src={getCategoryImageUrl({ name: sub.name, imageUrl: sub.imageUrl || sub.groupImage })}
                      alt=""
                      className="h-7 w-7 rounded-xl object-cover ring-1 ring-black/5"
                    />
                    <span>{sub.name}</span>
                    {isSelected ? (
                      <motion.span
                        layoutId="toolSelectedDot"
                        className="h-1.5 w-1.5 rounded-full bg-brand"
                        transition={{ type: 'spring', stiffness: 500, damping: 32 }}
                      />
                    ) : null}
                  </motion.button>
                )
              })}
            </div>

            {/* Interactive Showcase Card */}
            <div className="mt-10">
              <AnimatePresence mode="wait">
                <motion.div
                  key={activeSub._id}
                  initial={reduce ? false : { opacity: 0, y: 16 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -10, transition: { duration: 0.18 } }}
                  transition={{ duration: 0.38, ease: [0.22, 1, 0.36, 1] }}
                  className="grid gap-6 rounded-3xl border border-slate-200/90 bg-gradient-to-br from-white via-slate-50/50 to-white p-4 shadow-xl shadow-slate-200/40 sm:gap-8 sm:p-6 lg:grid-cols-[1.08fr_0.92fr] lg:p-8"
                >
                  {/* Left Column: Photo Cover, Work Gallery & Highlights */}
                  <div className="space-y-5">
                    <div className="flex items-center gap-3.5">
                      <img
                        src={activeSub.coverImage}
                        alt={activeSub.name}
                        className="h-14 w-14 shrink-0 rounded-2xl object-cover ring-1 ring-slate-200 shadow-sm"
                      />
                      <div>
                        <div className="flex items-center gap-2">
                          <span className="rounded-full bg-brand/10 px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-brand">
                            {activeSub.groupName}
                          </span>
                          <span className="text-xs text-slate-500 font-semibold">
                            {servicesInSub.length} {servicesInSub.length === 1 ? 'Service' : 'Services'}
                          </span>
                        </div>
                        <h3 className="mt-0.5 text-xl font-extrabold text-slate-900 sm:text-2xl">
                          {activeSub.name}
                        </h3>
                      </div>
                    </div>

                    {activeSub.subtitle ? (
                      <p className="text-sm leading-relaxed text-slate-600 sm:text-base">
                        {activeSub.subtitle}
                      </p>
                    ) : null}

                    {/* Photo Strip */}
                    {showcasePhotos.length > 0 ? (
                      <div>
                        <h4 className="mb-2.5 flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-slate-500">
                          <Images className="h-3.5 w-3.5 text-brand" />
                          <span>Work &amp; Service Photos</span>
                        </h4>
                        <div className="grid grid-cols-3 gap-2.5">
                          {showcasePhotos.slice(0, 3).map((src, i) => (
                            <div
                              key={i}
                              onClick={() => servicesInSub[0] && setDetailService(servicesInSub[0])}
                              className="group relative aspect-4/3 cursor-pointer overflow-hidden rounded-2xl border border-slate-200 bg-slate-100"
                            >
                              <img
                                src={src}
                                alt={`${activeSub.name} preview ${i + 1}`}
                                loading="lazy"
                                className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-105"
                              />
                            </div>
                          ))}
                        </div>
                      </div>
                    ) : null}

                    {/* Features / Inclusions */}
                    <div>
                      <h4 className="text-xs font-bold uppercase tracking-wider text-slate-500">
                        Highlights &amp; Inclusions
                      </h4>
                      <div className="mt-2.5 grid gap-2 sm:grid-cols-2">
                        {highlightedFeatures.map((task) => (
                          <div
                            key={task}
                            className="lp-hover-t flex items-center gap-2 rounded-xl border border-slate-200/80 bg-white p-2.5 text-xs font-semibold text-slate-800 shadow-2xs hover:border-emerald-200 hover:shadow-sm"
                          >
                            <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
                            <span>{task}</span>
                          </div>
                        ))}
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-4 pt-1 text-xs text-slate-500">
                      <span className="flex items-center gap-1 font-semibold text-slate-700">
                        <ShieldCheck className="h-4 w-4 text-emerald-600" /> Aadhaar KYC Verified
                      </span>
                      <span className="flex items-center gap-1 font-semibold text-slate-700">
                        <Clock className="h-4 w-4 text-brand" /> Instant &amp; Scheduled Booking
                      </span>
                    </div>
                  </div>

                  {/* Right Column: Live Services inside this Subcategory */}
                  <div className="flex flex-col justify-between rounded-2xl border border-slate-200/80 bg-white p-5 shadow-xs">
                    <div>
                      <div className="flex items-center justify-between border-b border-slate-100 pb-3">
                        <h4 className="text-sm font-bold text-slate-900">
                          Available Services in App
                        </h4>
                        <span className="rounded-full bg-emerald-50 px-2.5 py-0.5 text-[10px] font-bold text-emerald-700 ring-1 ring-emerald-200/80">
                          Live App Rates
                        </span>
                      </div>

                      {servicesInSub.length === 0 ? (
                        <div className="py-10 text-center text-xs text-slate-500">
                          <Layers className="mx-auto mb-2 h-7 w-7 text-slate-300" />
                          No active services under this sub-category right now.
                        </div>
                      ) : (
                        <div className="mt-4 space-y-3">
                          {servicesInSub.map((svc, i) => {
                            const firstSlot = svc.slots?.[0]
                            const displayPrice = firstSlot ? firstSlot.finalPrice : svc.hourlyPrice
                            const displayUnit = firstSlot ? firstSlot.label : '/hr'
                            return (
                              <motion.div
                                key={svc._id}
                                initial={reduce ? false : { opacity: 0, y: 8 }}
                                animate={{ opacity: 1, y: 0 }}
                                transition={{ duration: 0.3, delay: 0.08 + i * 0.05 }}
                                className="lp-hover-t flex items-center justify-between gap-3 rounded-xl border border-slate-100 bg-slate-50/70 p-2.5 hover:-translate-y-0.5 hover:border-brand/25 hover:bg-white hover:shadow-md hover:shadow-brand/5"
                              >
                                <div
                                  onClick={() => setDetailService(svc)}
                                  className="flex min-w-0 flex-1 cursor-pointer items-center gap-3"
                                >
                                  <img
                                    src={svc.coverImage}
                                    alt={svc.name}
                                    className="h-12 w-12 shrink-0 rounded-xl object-cover border border-slate-200/80"
                                  />
                                  <div className="min-w-0">
                                    <p className="truncate font-extrabold text-sm text-slate-900">
                                      {svc.name}
                                    </p>
                                    <p className="truncate text-[11px] text-slate-500">
                                      {firstSlot ? `${firstSlot.label} slot` : 'Hourly service'}
                                      {svc.images?.length > 0 ? ` • ${svc.images.length} photos` : ''}
                                    </p>
                                  </div>
                                </div>
                                <div className="flex items-center gap-2.5 shrink-0">
                                  <div className="text-right">
                                    <span className="font-mono text-base font-black text-emerald-700">
                                      ₹{displayPrice}
                                    </span>
                                    <span className="block text-[10px] text-slate-400">
                                      {displayUnit}
                                    </span>
                                  </div>
                                  <button
                                    type="button"
                                    onClick={() => handleBook(svc, firstSlot)}
                                    className="lp-shine group/btn inline-flex min-h-10 items-center gap-1 rounded-xl bg-brand px-3 py-1.5 text-xs font-bold text-white shadow-xs transition-all duration-200 hover:shadow-md hover:shadow-brand/25 active:scale-95"
                                  >
                                    <span>Book</span>
                                    <ArrowRight className="h-3 w-3 transition-transform duration-200 group-hover/btn:translate-x-0.5" />
                                  </button>
                                </div>
                              </motion.div>
                            )
                          })}
                        </div>
                      )}
                    </div>

                    <div className="mt-5 rounded-xl border border-blue-100 bg-blue-50/60 p-3 text-xs text-blue-900">
                      <p className="font-semibold">Instant &amp; Scheduled Booking Ready</p>
                      <p className="mt-0.5 text-[11px] text-blue-800/80">
                        Click any service photo to inspect full work details and inclusions, or tap Book to reserve your slot online.
                      </p>
                    </div>
                  </div>
                </motion.div>
              </AnimatePresence>
            </div>
          </>
        ) : null}
      </Container>

      <AnimatePresence>
        {detailService ? (
          <WebsiteServiceModal
            service={detailService}
            selectedSlotMinutes={detailService.slots?.[0]?.minutes}
            onSelectSlot={() => {}}
            onClose={() => setDetailService(null)}
            onBook={(svc, slot) => handleBook(svc, slot)}
          />
        ) : null}
      </AnimatePresence>

      <BookingTypeSheet
        open={Boolean(bookingPending)}
        onClose={() => setBookingPending(null)}
        value={null}
        categoryLabel={bookingPending?.service?.name}
        onSelect={(type) => {
          if (bookingPending?.service) {
            proceedToBooking(bookingPending.service, bookingPending.slot, type)
          }
        }}
      />
    </section>
  )
}
