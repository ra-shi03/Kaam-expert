import { useEffect, useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion'
import {
  ArrowRight,
  Award,
  CheckCircle2,
  Clock,
  Images,
  Layers,
  Loader2,
  MapPin,
  ShieldCheck,
  Sparkles,
  Wrench,
} from 'lucide-react'
import { createEmptyDraft, writeBookingDraft } from '../../lib/individualBookingDraft.js'
import { getCategoryImageUrl, getGroupImageUrl } from '../../lib/labourCategoryDisplay.js'
import { Container } from '../ui/Container'
import { Reveal } from '../ui/Reveal'
import { BookingTypeSheet } from '../app/booking/BookingTypeSheet.jsx'
import { WebsiteServiceModal } from './WebsiteServiceModal.jsx'
import { buildWebsiteBookingDraft, usePublicCatalog } from '../../hooks/usePublicCatalog.js'
import { useAuth } from '../../hooks/useAuth.js'
import { USER_ROLES } from '../../constants/userRoles.js'

export function ServicesGrid() {
  const reduce = useReducedMotion()
  const navigate = useNavigate()
  const { realUser } = useAuth()

  const [selectedCity, setSelectedCity] = useState('')
  const { tradeGroups, allSubcategories, allServices, zones, loading } =
    usePublicCatalog(selectedCity)

  const [activeCategoryId, setActiveCategoryId] = useState('all')
  const [activeSubcategoryId, setActiveSubcategoryId] = useState('all')
  const [selectedSlotByService, setSelectedSlotByService] = useState({})
  const [detailService, setDetailService] = useState(null)
  const [bookingPending, setBookingPending] = useState(null)

  // If there is only 1 active category in the customer app, default straight to it (never show nonexistent categories)
  useEffect(() => {
    if (tradeGroups.length === 1) {
      setActiveCategoryId(String(tradeGroups[0]._id))
    } else if (tradeGroups.length > 1) {
      if (
        activeCategoryId !== 'all' &&
        !tradeGroups.some((g) => String(g._id) === activeCategoryId)
      ) {
        setActiveCategoryId('all')
      }
    }
  }, [tradeGroups, activeCategoryId])

  // Visible subcategories for the selected category
  const visibleSubcategories = useMemo(() => {
    if (activeCategoryId === 'all') return allSubcategories
    return allSubcategories.filter((sub) => sub.groupId === activeCategoryId)
  }, [allSubcategories, activeCategoryId])

  useEffect(() => {
    if (visibleSubcategories.length === 1) {
      setActiveSubcategoryId(visibleSubcategories[0]._id)
    } else if (
      activeSubcategoryId !== 'all' &&
      !visibleSubcategories.some((sub) => sub._id === activeSubcategoryId)
    ) {
      setActiveSubcategoryId('all')
    }
  }, [visibleSubcategories, activeSubcategoryId])

  // Real active services matching selected category & subcategory
  const filteredServices = useMemo(() => {
    return allServices.filter((svc) => {
      if (activeCategoryId !== 'all' && svc.categoryId !== activeCategoryId) return false
      if (activeSubcategoryId !== 'all' && svc.subcategoryId !== activeSubcategoryId) return false
      return true
    })
  }, [allServices, activeCategoryId, activeSubcategoryId])

  function handleSelectSlot(serviceId, minutes) {
    setSelectedSlotByService((prev) => ({
      ...prev,
      [serviceId]: minutes,
    }))
  }

  function getActiveSlot(service) {
    const slots = service.slots || []
    if (slots.length === 0) return null
    const chosenMins = selectedSlotByService[service._id]
    return slots.find((s) => s.minutes === chosenMins) || slots[0]
  }

  function proceedToBookingFlow(service, slot, bookingType) {
    const draft = {
      ...createEmptyDraft(),
      ...buildWebsiteBookingDraft({
        service,
        slot: slot || getActiveSlot(service),
        bookingType,
        address: selectedCity,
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

  function handleBookService(service, explicitSlot) {
    const slot = explicitSlot || getActiveSlot(service)
    if (realUser?.role === USER_ROLES.CONTRACTOR) {
      proceedToBookingFlow(service, slot, 'scheduled')
      return
    }
    setBookingPending({ service, slot })
  }

  return (
    <section
      id="services-pricing"
      className="relative overflow-hidden border-b border-slate-200/80 bg-slate-50/60 py-20 md:py-28 text-slate-900"
      aria-labelledby="services-pricing-heading"
    >
      <span id="services" className="sr-only" />
      <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(#2563eb07_1px,transparent_1px)] [background-size:24px_24px]" />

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
            <span>Live Customer App Services &amp; Rates</span>
          </motion.div>

          <motion.h2
            id="services-pricing-heading"
            initial={reduce ? false : { opacity: 0, y: 14 }}
            whileInView={{ opacity: 1, y: 0 }}
            viewport={{ once: true }}
            transition={{ delay: 0.08 }}
            className="mt-3 text-[1.75rem] leading-tight font-black tracking-tight text-balance text-slate-900 sm:text-4xl md:text-5xl"
          >
            Explore Active Categories &amp; Book Online
          </motion.h2>

          <motion.p
            initial={reduce ? false : { opacity: 0, y: 14 }}
            whileInView={{ opacity: 1, y: 0 }}
            viewport={{ once: true }}
            transition={{ delay: 0.16 }}
            className="mt-3 text-base text-slate-600 sm:text-lg"
          >
            Browse the exact categories, photos, and transparent duration rates available in the
            KaamExpert Customer App and book your slot directly from the website.
          </motion.p>
        </div>

        {/* Category Tabs + Optional Zone Filter */}
        <div className="mt-10 flex flex-col items-center gap-4">
          <div className="flex max-w-full flex-wrap items-center justify-center gap-3">
            {tradeGroups.length > 0 ? (
              <div className="max-w-full overflow-hidden rounded-2xl border border-slate-200/90 bg-white p-1.5 shadow-sm">
                <div className="lp-fade-end no-scrollbar flex snap-x gap-1.5 overflow-x-auto overscroll-x-contain">
                  {tradeGroups.length > 1 ? (
                    <button
                      type="button"
                      onClick={() => {
                        setActiveCategoryId('all')
                        setActiveSubcategoryId('all')
                      }}
                      aria-pressed={activeCategoryId === 'all'}
                      className={`relative flex min-h-11 shrink-0 snap-start items-center gap-2 rounded-xl px-4 py-2 text-xs font-bold whitespace-nowrap transition-colors duration-200 sm:text-sm ${
                        activeCategoryId === 'all'
                          ? 'text-white'
                          : 'text-slate-600 hover:text-slate-900 hover:bg-slate-50'
                      }`}
                    >
                      {activeCategoryId === 'all' ? (
                        <motion.div
                          layoutId="activeAppCategoryPill"
                          className="absolute inset-0 rounded-xl bg-brand shadow-md shadow-brand/30"
                          transition={{ type: 'spring', stiffness: 400, damping: 30 }}
                        />
                      ) : null}
                      <Layers className="relative z-10 h-4 w-4" />
                      <span className="relative z-10">All Categories</span>
                    </button>
                  ) : null}

                  {tradeGroups.map((cat) => {
                    const idStr = String(cat._id)
                    const active = activeCategoryId === idStr
                    return (
                      <button
                        key={idStr}
                        type="button"
                        onClick={() => {
                          setActiveCategoryId(idStr)
                          setActiveSubcategoryId('all')
                        }}
                        aria-pressed={active}
                        className={`relative flex min-h-11 shrink-0 snap-start items-center gap-2 rounded-xl px-3.5 py-2 text-xs font-bold whitespace-nowrap transition-colors duration-200 sm:text-sm ${
                          active
                            ? 'text-white'
                            : 'text-slate-600 hover:text-slate-900 hover:bg-slate-50'
                        }`}
                      >
                        {active ? (
                          <motion.div
                            layoutId="activeAppCategoryPill"
                            className="absolute inset-0 rounded-xl bg-brand shadow-md shadow-brand/30"
                            transition={{ type: 'spring', stiffness: 400, damping: 30 }}
                          />
                        ) : null}
                        <img
                          src={getGroupImageUrl(cat)}
                          alt=""
                          className="relative z-10 h-6 w-6 rounded-lg object-cover ring-1 ring-black/10"
                        />
                        <span className="relative z-10">{cat.name}</span>
                      </button>
                    )
                  })}
                </div>
              </div>
            ) : null}

            {zones.length > 0 ? (
              <div className="inline-flex items-center gap-2 rounded-2xl border border-slate-200/90 bg-white px-3 py-2 shadow-sm">
                <MapPin className="h-4 w-4 text-brand shrink-0" />
                <select
                  aria-label="Filter pricing by zone"
                  value={selectedCity}
                  onChange={(e) => setSelectedCity(e.target.value)}
                  className="bg-transparent text-xs font-bold text-slate-700 outline-none cursor-pointer sm:text-sm"
                >
                  <option value="">All Service Cities</option>
                  {zones.map((z) => (
                    <option key={z._id} value={z.city}>
                      {z.city} {z.name && z.name !== z.city ? `(${z.name})` : ''}
                    </option>
                  ))}
                </select>
              </div>
            ) : null}
          </div>

          {/* Subcategory Photo Filter Strip */}
          {visibleSubcategories.length > 1 ? (
            <div className="flex max-w-full flex-wrap items-center justify-center gap-2">
              <button
                type="button"
                onClick={() => setActiveSubcategoryId('all')}
                className={`rounded-full border px-3.5 py-1.5 text-xs font-bold transition ${
                  activeSubcategoryId === 'all'
                    ? 'border-slate-900 bg-slate-900 text-white'
                    : 'border-slate-200 bg-white text-slate-600 hover:border-slate-300'
                }`}
              >
                All Subcategories ({visibleSubcategories.length})
              </button>
              {visibleSubcategories.map((sub) => {
                const active = activeSubcategoryId === sub._id
                return (
                  <button
                    key={sub._id}
                    type="button"
                    onClick={() => setActiveSubcategoryId(sub._id)}
                    className={`inline-flex items-center gap-2 rounded-full border pl-1.5 pr-3.5 py-1 text-xs font-bold transition ${
                      active
                        ? 'border-brand bg-brand/10 text-brand ring-1 ring-brand/30'
                        : 'border-slate-200 bg-white text-slate-700 hover:border-slate-300'
                    }`}
                  >
                    <img
                      src={getCategoryImageUrl({ name: sub.name, imageUrl: sub.imageUrl || sub.groupImage })}
                      alt=""
                      className="h-6 w-6 rounded-full object-cover"
                    />
                    <span>{sub.name}</span>
                  </button>
                )
              })}
            </div>
          ) : null}
        </div>

        {/* Loading / Empty / Live Services Grid */}
        {loading && allServices.length === 0 ? (
          <div className="mt-12 flex flex-col items-center justify-center gap-3 rounded-3xl border border-slate-200/80 bg-white py-20 text-sm font-semibold text-slate-500">
            <Loader2 className="h-7 w-7 animate-spin text-brand" />
            <span>Loading real categories and services…</span>
          </div>
        ) : filteredServices.length === 0 ? (
          <div className="mt-12 rounded-3xl border border-dashed border-slate-300 bg-white px-6 py-16 text-center">
            <Wrench className="mx-auto h-10 w-10 text-slate-300" />
            <h3 className="mt-3 text-base font-extrabold text-slate-800">
              No active services found
            </h3>
            <p className="mt-1 text-sm text-slate-500">
              {selectedCity
                ? `No services are currently active in ${selectedCity}. Switch to All Service Cities to view available services.`
                : 'Active services added in the admin catalogue will automatically appear here.'}
            </p>
            {selectedCity ? (
              <button
                type="button"
                onClick={() => setSelectedCity('')}
                className="mt-4 rounded-xl bg-brand px-5 py-2.5 text-xs font-bold text-white"
              >
                Show All Service Cities
              </button>
            ) : null}
          </div>
        ) : (
          <motion.div
            layout
            className={`mt-10 grid gap-5 sm:mt-12 ${
              filteredServices.length === 1
                ? 'mx-auto max-w-md grid-cols-1'
                : filteredServices.length === 2
                  ? 'mx-auto max-w-4xl sm:grid-cols-2'
                  : 'sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4'
            }`}
          >
            <AnimatePresence mode="popLayout">
              {filteredServices.map((service, index) => {
                const slots = service.slots || []
                const activeSlot = getActiveSlot(service)
                const galleryCount = service.images?.length || 0
                const topDiscount =
                  activeSlot?.discountBadge ||
                  (service.discountValue > 0
                    ? service.discountType === 'FIXED'
                      ? `₹${service.discountValue} OFF`
                      : `${service.discountValue}% OFF`
                    : null)

                return (
                  <motion.article
                    layout
                    key={service._id}
                    initial={reduce ? false : { opacity: 0, y: 16, scale: 0.97 }}
                    animate={{ opacity: 1, y: 0, scale: 1 }}
                    exit={{ opacity: 0, scale: 0.96, transition: { duration: 0.2 } }}
                    transition={{
                      duration: 0.4,
                      ease: [0.22, 1, 0.36, 1],
                      delay: reduce ? 0 : (index % 8) * 0.045,
                    }}
                    className="lp-hover-t group flex flex-col justify-between overflow-hidden rounded-3xl border border-slate-200/90 bg-white shadow-xs hover:-translate-y-1.5 hover:border-brand/40 hover:shadow-[0_24px_50px_-12px_rgba(37,99,235,0.18)]"
                  >
                    <div>
                      {/* Real Cover Photo Header */}
                      <div className="relative aspect-16/10 w-full overflow-hidden bg-slate-100">
                        <img
                          src={service.coverImage}
                          alt={service.name}
                          loading="lazy"
                          onClick={() => setDetailService(service)}
                          className="h-full w-full cursor-pointer object-cover transition-transform duration-500 group-hover:scale-105"
                        />
                        <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-slate-950/60 via-transparent to-black/15" />

                        {/* Category & Subcategory Badge */}
                        <span className="absolute top-3 left-3 max-w-[65%] truncate rounded-full bg-white/95 px-2.5 py-1 text-[10px] font-extrabold text-slate-800 shadow-xs backdrop-blur-sm">
                          {service.categoryName}
                        </span>

                        {/* Discount Badge */}
                        {topDiscount ? (
                          <span className="absolute top-3 right-3 rounded-full bg-emerald-600 px-2.5 py-1 text-[10px] font-black text-white shadow-sm">
                            {topDiscount}
                          </span>
                        ) : null}

                        {/* Photos Showcase Button */}
                        <button
                          type="button"
                          onClick={() => setDetailService(service)}
                          className="absolute bottom-2.5 right-3 inline-flex items-center gap-1 rounded-full bg-black/60 px-2.5 py-1 text-[10px] font-bold text-white backdrop-blur-md transition hover:bg-black/80"
                        >
                          <Images className="h-3 w-3" />
                          <span>{galleryCount > 0 ? `${galleryCount} Photos` : 'Details'}</span>
                        </button>
                      </div>

                      {/* Title & Description */}
                      <div className="p-5 pb-0">
                        <span className="text-[10px] font-bold uppercase tracking-wider text-brand">
                          {service.subcategoryName}
                        </span>
                        <h3 className="mt-0.5 text-lg font-extrabold text-slate-900 transition-colors duration-300 group-hover:text-brand">
                          {service.name}
                        </h3>
                        {service.description ? (
                          <p className="mt-1.5 text-xs leading-relaxed text-slate-600 line-clamp-2">
                            {service.description}
                          </p>
                        ) : null}

                        {/* Features Quick Preview */}
                        {service.features?.length > 0 ? (
                          <div className="mt-3 flex flex-wrap gap-1.5">
                            {service.features.slice(0, 2).map((feat, i) => (
                              <span
                                key={i}
                                className="inline-flex items-center gap-1 rounded-lg bg-slate-100 px-2 py-0.5 text-[10px] font-semibold text-slate-700"
                              >
                                <CheckCircle2 className="h-3 w-3 text-emerald-600" />
                                <span className="truncate max-w-[140px]">{feat}</span>
                              </span>
                            ))}
                          </div>
                        ) : null}

                        {/* Shift & Duration Selector */}
                        {slots.length > 0 ? (
                          <div className="mt-4 border-t border-slate-100 pt-3.5">
                            <div className="flex items-center justify-between text-[11px] font-bold uppercase tracking-wider text-slate-500">
                              <span>Select Duration</span>
                              {activeSlot?.discountBadge ? (
                                <span className="rounded-md bg-emerald-50 px-1.5 py-0.5 text-[9px] font-bold text-emerald-700 ring-1 ring-emerald-200/80">
                                  {activeSlot.discountBadge}
                                </span>
                              ) : null}
                            </div>

                            <div
                              className={`mt-2 grid gap-1.5 ${
                                slots.length === 1
                                  ? 'grid-cols-1'
                                  : slots.length === 2
                                    ? 'grid-cols-2'
                                    : slots.length === 3
                                      ? 'grid-cols-3'
                                      : 'grid-cols-2 sm:grid-cols-4'
                              }`}
                            >
                              {slots.slice(0, 4).map((s) => {
                                const isSlotActive = activeSlot?.minutes === s.minutes
                                return (
                                  <button
                                    key={s.minutes}
                                    type="button"
                                    onClick={() => handleSelectSlot(service._id, s.minutes)}
                                    aria-pressed={isSlotActive}
                                    className={`min-h-9 rounded-xl px-1.5 py-1.5 text-center text-[11px] font-bold transition-all duration-200 active:scale-95 ${
                                      isSlotActive
                                        ? 'bg-slate-900 text-white shadow-xs'
                                        : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                                    }`}
                                  >
                                    {s.label}
                                  </button>
                                )
                              })}
                            </div>
                          </div>
                        ) : null}
                      </div>
                    </div>

                    {/* Card Bottom: Live Price & Direct Book CTA */}
                    <div className="mt-4 border-t border-slate-100 px-5 py-4">
                      <div className="flex items-end justify-between gap-2">
                        <div>
                          <div className="flex items-center gap-1.5">
                            <AnimatePresence mode="popLayout" initial={false}>
                              <motion.span
                                key={activeSlot ? activeSlot.finalPrice : service.hourlyPrice}
                                initial={reduce ? false : { opacity: 0, y: 8 }}
                                animate={{ opacity: 1, y: 0 }}
                                exit={{ opacity: 0, y: -8, transition: { duration: 0.12 } }}
                                transition={{ duration: 0.22 }}
                                className="text-2xl font-black tabular-nums text-slate-900"
                              >
                                ₹{activeSlot ? activeSlot.finalPrice : service.hourlyPrice}
                              </motion.span>
                            </AnimatePresence>
                            {activeSlot?.hasDiscount ? (
                              <span className="text-xs text-slate-400 line-through">
                                ₹{activeSlot.price}
                              </span>
                            ) : null}
                          </div>
                          <p className="text-[10px] font-semibold text-slate-500">
                            {activeSlot ? `${activeSlot.label} slot` : 'Per hour rate'}
                          </p>
                        </div>

                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => setDetailService(service)}
                            className="rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-xs font-bold text-slate-700 transition hover:bg-slate-50"
                          >
                            Photos
                          </button>
                          <button
                            type="button"
                            onClick={() => handleBookService(service)}
                            className="lp-shine group/btn inline-flex min-h-10 items-center gap-1.5 rounded-xl bg-brand px-4 py-2.5 text-xs font-bold text-white shadow-sm transition-all duration-200 hover:shadow-md hover:shadow-brand/25 active:scale-[0.97]"
                          >
                            <span>Book Now</span>
                            <ArrowRight className="h-3.5 w-3.5 transition-transform duration-200 group-hover/btn:translate-x-0.5" />
                          </button>
                        </div>
                      </div>
                    </div>
                  </motion.article>
                )
              })}
            </AnimatePresence>
          </motion.div>
        )}

        {/* Standardized Trade Rate Card Table (Synced Live with Displayed Services) */}
        {filteredServices.length > 0 ? (
          <Reveal className="mt-14 overflow-hidden rounded-3xl border border-slate-200/90 bg-white shadow-sm sm:mt-16">
            <div className="border-b border-slate-100 bg-slate-50/70 p-5 sm:flex sm:items-center sm:justify-between">
              <div>
                <h3 className="text-base font-extrabold text-slate-900 sm:text-lg">
                  KaamExpert Live Service Rate Card
                </h3>
                <p className="text-xs text-slate-500">
                  Transparent rates directly from active services in the Customer App.
                </p>
              </div>
              <div className="mt-3 sm:mt-0">
                <span className="inline-flex items-center gap-1.5 rounded-full bg-blue-50 px-3 py-1 text-xs font-bold text-blue-700 ring-1 ring-blue-200/80">
                  <ShieldCheck className="h-3.5 w-3.5" /> Direct Digital Invoicing
                </span>
              </div>
            </div>

            {/* Mobile: stacked rate rows */}
            <ul className="divide-y divide-slate-100 md:hidden">
              {filteredServices.map((item) => {
                const slots = item.slots || []
                return (
                  <li key={item._id} className="p-4">
                    <div className="flex items-center gap-3">
                      <img
                        src={item.coverImage}
                        alt={item.name}
                        className="h-11 w-11 shrink-0 rounded-xl object-cover border border-slate-100"
                      />
                      <div className="min-w-0 flex-1">
                        <p className="truncate font-bold text-slate-900">{item.name}</p>
                        <p className="truncate text-[11px] text-slate-500">
                          {item.categoryName} • {item.subcategoryName}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => handleBookService(item)}
                        className="min-h-10 shrink-0 rounded-xl border border-brand bg-white px-3.5 text-xs font-bold text-brand transition-colors active:bg-brand active:text-white"
                      >
                        Book
                      </button>
                    </div>
                    {slots.length > 0 ? (
                      <dl className="mt-3 grid grid-cols-3 gap-2 text-center">
                        {slots.slice(0, 3).map((s) => (
                          <div key={s.minutes} className="rounded-xl bg-slate-50 px-2 py-2">
                            <dt className="truncate text-[10px] font-semibold uppercase tracking-wide text-slate-500">
                              {s.label}
                            </dt>
                            <dd className="font-mono text-sm font-bold text-slate-800">
                              ₹{s.finalPrice}
                            </dd>
                          </div>
                        ))}
                      </dl>
                    ) : null}
                  </li>
                )
              })}
            </ul>

            <div className="hidden overflow-x-auto md:block">
              <table className="w-full min-w-[680px] text-left text-sm">
                <thead>
                  <tr className="border-b border-slate-200/80 bg-slate-100/50 text-[11px] font-bold uppercase tracking-wider text-slate-500">
                    <th className="px-5 py-3">Category &amp; Service</th>
                    <th className="px-5 py-3">Available Durations &amp; Rates</th>
                    <th className="px-5 py-3">Starting Rate</th>
                    <th className="px-5 py-3 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredServices.map((item) => {
                    const slots = item.slots || []
                    const firstSlot = slots[0]
                    return (
                      <tr
                        key={item._id}
                        className="group/row transition-colors duration-200 hover:bg-brand/[0.03]"
                      >
                        <td className="px-5 py-3.5 whitespace-nowrap">
                          <div className="flex items-center gap-3">
                            <img
                              src={item.coverImage}
                              alt={item.name}
                              className="h-10 w-10 rounded-xl object-cover border border-slate-100 transition-transform duration-300 group-hover/row:scale-105"
                            />
                            <div>
                              <p className="font-bold text-slate-900">{item.name}</p>
                              <p className="text-[11px] text-slate-500">
                                {item.categoryName} • {item.subcategoryName}
                              </p>
                            </div>
                          </div>
                        </td>
                        <td className="px-5 py-3.5">
                          <div className="flex flex-wrap gap-1.5">
                            {slots.slice(0, 4).map((s) => (
                              <span
                                key={s.minutes}
                                className="inline-flex items-center gap-1 rounded-lg bg-slate-100 px-2 py-1 text-xs font-semibold text-slate-700"
                              >
                                <span>{s.label}:</span>
                                <span className="font-mono font-bold text-slate-900">
                                  ₹{s.finalPrice}
                                </span>
                              </span>
                            ))}
                          </div>
                        </td>
                        <td className="px-5 py-3.5 font-mono font-bold text-emerald-700 whitespace-nowrap">
                          ₹{firstSlot ? firstSlot.finalPrice : item.hourlyPrice}
                        </td>
                        <td className="px-5 py-3.5 text-right whitespace-nowrap">
                          <button
                            type="button"
                            onClick={() => handleBookService(item)}
                            className="rounded-xl border border-brand bg-white px-3.5 py-1.5 text-xs font-bold text-brand transition-all duration-200 hover:bg-brand hover:text-white hover:shadow-md hover:shadow-brand/20 active:scale-[0.97]"
                          >
                            Book Now
                          </button>
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          </Reveal>
        ) : null}

        {/* Bottom Booking Guarantee Footer */}
        <Reveal
          y={12}
          className="mt-8 flex flex-col items-center justify-center gap-3 text-center text-xs text-slate-500 sm:flex-row sm:flex-wrap sm:gap-6"
        >
          <span className="flex items-center gap-1.5 font-medium">
            <CheckCircle2 className="h-4 w-4 text-emerald-600" /> Free replacement if unsatisfied
          </span>
          <span className="flex items-center gap-1.5 font-medium">
            <Clock className="h-4 w-4 text-brand" /> Direct UPI / Cash settlement
          </span>
          <span className="flex items-center gap-1.5 font-medium">
            <Award className="h-4 w-4 text-amber-500" /> GST-compliant digital invoicing for Contractors
          </span>
        </Reveal>
      </Container>

      {/* Service Detail & Real Work Photos Modal */}
      <AnimatePresence>
        {detailService ? (
          <WebsiteServiceModal
            service={detailService}
            selectedSlotMinutes={selectedSlotByService[detailService._id]}
            onSelectSlot={handleSelectSlot}
            onClose={() => setDetailService(null)}
            onBook={(svc, slot) => handleBookService(svc, slot)}
          />
        ) : null}
      </AnimatePresence>

      {/* Instant vs Scheduled Booking Picker (matching Customer App) */}
      <BookingTypeSheet
        open={Boolean(bookingPending)}
        onClose={() => setBookingPending(null)}
        value={null}
        categoryLabel={bookingPending?.service?.name}
        onSelect={(type) => {
          if (bookingPending?.service) {
            proceedToBookingFlow(bookingPending.service, bookingPending.slot, type)
          }
        }}
      />
    </section>
  )
}
