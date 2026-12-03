import { useEffect, useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { motion } from 'framer-motion'
import {
  ArrowRight,
  CalendarClock,
  CheckCircle2,
  Clock,
  Loader2,
  MapPin,
  Sparkles,
  UserCheck,
  Wrench,
  Zap,
} from 'lucide-react'
import { createEmptyDraft, writeBookingDraft } from '../../lib/individualBookingDraft.js'
import { getGroupImageUrl } from '../../lib/labourCategoryDisplay.js'
import { buildWebsiteBookingDraft, usePublicCatalog } from '../../hooks/usePublicCatalog.js'

export function QuickBookingWidget({ onBook }) {
  const navigate = useNavigate()
  const [roleMode, setRoleMode] = useState('customer') // 'customer' | 'contractor'
  const [bookingType, setBookingType] = useState('instant') // 'instant' | 'scheduled'
  const [city, setCity] = useState('')
  const { tradeGroups, allServices, zones, loading } = usePublicCatalog(city)

  const [selectedCatId, setSelectedCatId] = useState('')
  const [selectedServiceId, setSelectedServiceId] = useState('')
  const [selectedSlotMinutes, setSelectedSlotMinutes] = useState(null)

  // Keep selected category synced to real active categories
  useEffect(() => {
    if (tradeGroups.length === 0) {
      setSelectedCatId('')
      return
    }
    const stillValid = tradeGroups.some((g) => String(g._id) === String(selectedCatId))
    if (!stillValid) {
      setSelectedCatId(String(tradeGroups[0]._id))
    }
  }, [tradeGroups, selectedCatId])

  const servicesInSelectedCat = useMemo(() => {
    if (!selectedCatId) return allServices
    return allServices.filter((s) => s.categoryId === String(selectedCatId))
  }, [allServices, selectedCatId])

  // Keep selected service synced to real services in selected category
  useEffect(() => {
    if (servicesInSelectedCat.length === 0) {
      setSelectedServiceId('')
      return
    }
    const stillValid = servicesInSelectedCat.some((s) => s._id === String(selectedServiceId))
    if (!stillValid) {
      setSelectedServiceId(servicesInSelectedCat[0]._id)
    }
  }, [servicesInSelectedCat, selectedServiceId])

  const selectedGroup = useMemo(
    () => tradeGroups.find((g) => String(g._id) === String(selectedCatId)) || tradeGroups[0] || null,
    [tradeGroups, selectedCatId],
  )

  const selectedService = useMemo(
    () => servicesInSelectedCat.find((s) => s._id === String(selectedServiceId)) || servicesInSelectedCat[0] || null,
    [servicesInSelectedCat, selectedServiceId],
  )

  const availableSlots = useMemo(() => selectedService?.slots || [], [selectedService])

  // Keep selected duration slot synced
  useEffect(() => {
    if (availableSlots.length === 0) {
      setSelectedSlotMinutes(null)
      return
    }
    const stillValid = availableSlots.some((s) => s.minutes === selectedSlotMinutes)
    if (!stillValid) {
      setSelectedSlotMinutes(availableSlots[0].minutes)
    }
  }, [availableSlots, selectedSlotMinutes])

  const activeSlot = useMemo(
    () => availableSlots.find((s) => s.minutes === selectedSlotMinutes) || availableSlots[0] || null,
    [availableSlots, selectedSlotMinutes],
  )

  function handleQuickBook(e) {
    e.preventDefault()
    if (!selectedService) {
      navigate('/app/search')
      return
    }

    const draft = {
      ...createEmptyDraft(),
      ...buildWebsiteBookingDraft({
        service: selectedService,
        slot: activeSlot,
        bookingType: roleMode === 'contractor' ? 'scheduled' : bookingType,
        address: city,
        roleMode,
      }),
    }
    writeBookingDraft(draft)

    if (onBook) {
      onBook(draft)
    } else {
      navigate(
        `/app/booking/flow?step=details&categoryId=${encodeURIComponent(selectedService.subcategoryId)}&groupId=${encodeURIComponent(selectedService.categoryId)}`,
      )
    }
  }

  return (
    <motion.div
      initial={{ opacity: 0, y: 20 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.6, delay: 0.1 }}
      className="relative overflow-hidden rounded-3xl border border-slate-200/90 bg-white/95 p-5 sm:p-6 shadow-2xl backdrop-blur-xl ring-1 ring-slate-900/5"
    >
      {/* Role Selection Tabs */}
      <div className="flex rounded-2xl border border-slate-200 bg-slate-100/80 p-1 mb-4">
        <button
          type="button"
          onClick={() => setRoleMode('customer')}
          className={`flex-1 rounded-xl py-2 text-xs font-bold transition-all ${
            roleMode === 'customer'
              ? 'bg-white text-slate-900 shadow-sm'
              : 'text-slate-600 hover:text-slate-900'
          }`}
        >
          Customer (Individual)
        </button>
        <button
          type="button"
          onClick={() => setRoleMode('contractor')}
          className={`flex-1 rounded-xl py-2 text-xs font-bold transition-all ${
            roleMode === 'contractor'
              ? 'bg-white text-brand shadow-sm'
              : 'text-slate-600 hover:text-slate-900'
          }`}
        >
          Contractor (Workforce)
        </button>
      </div>

      {/* Top Banner */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
        <div className="flex items-center gap-2">
          <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-brand/10 text-brand">
            <Wrench className="h-4 w-4" />
          </span>
          <div>
            <h3 className="text-sm font-extrabold text-slate-900 sm:text-base">
              {roleMode === 'contractor' ? 'Contractor Workforce Booking' : 'Book Real App Services'}
            </h3>
            <p className="text-[11px] text-slate-500">Live catalogue synced with KaamExpert app</p>
          </div>
        </div>
        <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-1 text-[11px] font-bold text-emerald-700 ring-1 ring-emerald-200/80">
          <span className="h-1.5 w-1.5 rounded-full bg-emerald-500 animate-pulse" />
          Live Rates
        </span>
      </div>

      {loading && tradeGroups.length === 0 ? (
        <div className="flex flex-col items-center justify-center gap-2 py-16 text-xs font-semibold text-slate-500">
          <Loader2 className="h-6 w-6 animate-spin text-brand" />
          <span>Loading live categories &amp; services…</span>
        </div>
      ) : tradeGroups.length === 0 ? (
        <div className="py-12 text-center">
          <Wrench className="mx-auto h-8 w-8 text-slate-300" />
          <p className="mt-2 text-sm font-bold text-slate-700">No active services available yet</p>
          <p className="mt-1 text-xs text-slate-500">
            {city ? `No services active in ${city}. Try selecting All Cities.` : 'Check back soon.'}
          </p>
          {city ? (
            <button
              type="button"
              onClick={() => setCity('')}
              className="mt-3 rounded-xl bg-brand px-4 py-2 text-xs font-bold text-white"
            >
              Show All Cities
            </button>
          ) : null}
        </div>
      ) : (
        <form onSubmit={handleQuickBook} className="mt-4 space-y-4">
          {/* Step 1: Real Category Selection (with Photos) */}
          <div>
            <label className="mb-1.5 flex items-center justify-between text-[11px] font-bold uppercase tracking-wider text-slate-500">
              <span>1. Service Category</span>
              <span className="text-[10px] text-brand lowercase">
                ({tradeGroups.length} {tradeGroups.length === 1 ? 'category' : 'categories'} in app)
              </span>
            </label>
            <div
              className={`grid gap-2 ${
                tradeGroups.length === 1
                  ? 'grid-cols-1'
                  : tradeGroups.length === 2
                    ? 'grid-cols-2'
                    : 'grid-cols-2 sm:grid-cols-3'
              }`}
            >
              {tradeGroups.map((cat) => {
                const active = String(cat._id) === String(selectedGroup?._id)
                const catSvcCount = (cat.categories || []).reduce(
                  (acc, sub) => acc + (sub.services?.length || 0),
                  0,
                )
                return (
                  <button
                    type="button"
                    key={cat._id}
                    onClick={() => setSelectedCatId(String(cat._id))}
                    className={`flex items-center gap-2.5 rounded-xl border p-2 text-left transition-all ${
                      active
                        ? 'border-brand bg-brand/5 ring-2 ring-brand/20 shadow-xs'
                        : 'border-slate-200 bg-white hover:border-slate-300 hover:bg-slate-50'
                    }`}
                  >
                    <img
                      src={getGroupImageUrl(cat)}
                      alt={cat.name}
                      className="h-10 w-10 shrink-0 rounded-lg object-cover border border-slate-100"
                    />
                    <div className="min-w-0 flex-1">
                      <span
                        className={`block truncate text-xs font-bold leading-tight ${
                          active ? 'text-brand' : 'text-slate-800'
                        }`}
                      >
                        {cat.name}
                      </span>
                      <span className="mt-0.5 block text-[10px] font-semibold text-slate-500">
                        {catSvcCount} {catSvcCount === 1 ? 'service' : 'services'}
                      </span>
                    </div>
                  </button>
                )
              })}
            </div>
          </div>

          {/* Step 2: Related Service Selection (with Photo & Rate) */}
          {servicesInSelectedCat.length > 0 ? (
            <div>
              <label className="mb-1.5 flex items-center justify-between text-[11px] font-bold uppercase tracking-wider text-slate-500">
                <span>2. Select Service</span>
                <span className="text-[10px] text-slate-400">
                  {selectedService?.subcategoryName}
                </span>
              </label>
              <div className="max-h-44 space-y-1.5 overflow-y-auto pr-0.5">
                {servicesInSelectedCat.map((svc) => {
                  const active = svc._id === selectedService?._id
                  const firstSlot = svc.slots?.[0]
                  const displayRate = firstSlot
                    ? `₹${firstSlot.finalPrice} / ${firstSlot.label}`
                    : `₹${svc.hourlyPrice}/hr`
                  return (
                    <button
                      type="button"
                      key={svc._id}
                      onClick={() => setSelectedServiceId(svc._id)}
                      className={`flex w-full items-center gap-3 rounded-xl border p-2 text-left transition-all ${
                        active
                          ? 'border-brand bg-brand/5 ring-1 ring-brand/25'
                          : 'border-slate-200 bg-white hover:border-slate-300'
                      }`}
                    >
                      <img
                        src={svc.coverImage}
                        alt={svc.name}
                        className="h-11 w-11 shrink-0 rounded-lg object-cover border border-slate-100"
                      />
                      <div className="min-w-0 flex-1">
                        <p className={`truncate text-xs font-bold ${active ? 'text-brand' : 'text-slate-900'}`}>
                          {svc.name}
                        </p>
                        <p className="truncate text-[10px] text-slate-500">{svc.subcategoryName}</p>
                      </div>
                      <span className="shrink-0 font-mono text-[11px] font-bold text-emerald-700">
                        {displayRate}
                      </span>
                    </button>
                  )
                })}
              </div>
            </div>
          ) : null}

          {/* Step 3: Duration Slots from Real Service */}
          {availableSlots.length > 0 ? (
            <div>
              <label className="mb-1.5 flex items-center justify-between text-[11px] font-bold uppercase tracking-wider text-slate-500">
                <span>3. Select Duration</span>
                <span className="flex items-center gap-1 text-[10px] text-slate-500">
                  <Clock className="h-3 w-3" /> Transparent slot pricing
                </span>
              </label>
              <div className={`grid gap-1.5 ${availableSlots.length <= 3 ? 'grid-cols-3' : 'grid-cols-2 sm:grid-cols-4'}`}>
                {availableSlots.slice(0, 4).map((slot) => {
                  const active = activeSlot?.minutes === slot.minutes
                  return (
                    <button
                      type="button"
                      key={slot.minutes}
                      onClick={() => setSelectedSlotMinutes(slot.minutes)}
                      className={`relative flex flex-col items-center justify-center rounded-xl border py-2 px-1.5 text-center transition-all ${
                        active
                          ? 'border-brand bg-brand text-white shadow-md shadow-brand/25 ring-2 ring-brand/20'
                          : 'border-slate-200 bg-white text-slate-700 hover:border-slate-300 hover:bg-slate-50'
                      }`}
                    >
                      <span className="text-[11px] font-bold leading-tight">{slot.label}</span>
                      <span
                        className={`mt-0.5 font-mono text-[10px] font-bold ${
                          active ? 'text-white/95' : 'text-emerald-700'
                        }`}
                      >
                        ₹{slot.finalPrice}
                      </span>
                    </button>
                  )
                })}
              </div>
            </div>
          ) : null}

          {/* Step 4: Zone + Booking Mode + Price */}
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-2">
              {zones.length > 0 ? (
                <div>
                  <label className="mb-1 flex items-center gap-1 text-[10px] font-bold uppercase tracking-wider text-slate-500">
                    <MapPin className="h-3 w-3 text-slate-400" /> City / Zone
                  </label>
                  <select
                    value={city}
                    onChange={(e) => setCity(e.target.value)}
                    className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-800 outline-none transition focus:border-brand focus:ring-2 focus:ring-brand/20 cursor-pointer"
                  >
                    <option value="">All Service Areas</option>
                    {zones.map((z) => (
                      <option key={z._id} value={z.city}>
                        {z.city} {z.name && z.name !== z.city ? `(${z.name})` : ''}
                      </option>
                    ))}
                  </select>
                </div>
              ) : null}

              {roleMode === 'customer' ? (
                <div className="grid grid-cols-2 gap-1.5 rounded-xl border border-slate-200 bg-slate-50 p-1">
                  <button
                    type="button"
                    onClick={() => setBookingType('instant')}
                    className={`flex items-center justify-center gap-1 rounded-lg py-1.5 text-[11px] font-bold transition ${
                      bookingType === 'instant'
                        ? 'bg-white text-brand shadow-xs'
                        : 'text-slate-600'
                    }`}
                  >
                    <Zap className="h-3 w-3" /> Instant
                  </button>
                  <button
                    type="button"
                    onClick={() => setBookingType('scheduled')}
                    className={`flex items-center justify-center gap-1 rounded-lg py-1.5 text-[11px] font-bold transition ${
                      bookingType === 'scheduled'
                        ? 'bg-white text-brand shadow-xs'
                        : 'text-slate-600'
                    }`}
                  >
                    <CalendarClock className="h-3 w-3" /> Schedule
                  </button>
                </div>
              ) : null}
            </div>

            <div className="flex flex-col justify-between rounded-xl border border-emerald-100 bg-emerald-50/70 p-2.5">
              <div className="flex items-center justify-between gap-1">
                <span className="text-[10px] font-bold uppercase tracking-wide text-emerald-800">
                  Selected Rate
                </span>
                {activeSlot?.discountBadge ? (
                  <span className="rounded-full bg-emerald-600 px-1.5 py-0.5 text-[9px] font-extrabold text-white">
                    {activeSlot.discountBadge}
                  </span>
                ) : null}
              </div>
              <div className="flex items-baseline gap-1.5">
                <span className="text-2xl font-black text-emerald-700">
                  ₹{activeSlot ? activeSlot.finalPrice : selectedService?.hourlyPrice || 0}
                </span>
                {activeSlot?.hasDiscount ? (
                  <span className="text-xs font-semibold text-slate-400 line-through">
                    ₹{activeSlot.price}
                  </span>
                ) : null}
                <span className="text-[11px] font-semibold text-emerald-800/80">
                  / {activeSlot ? activeSlot.label : '1 hr'}
                </span>
              </div>
              <span className="text-[10px] text-emerald-700/80">Pay After Work • Zero Advance Fee</span>
            </div>
          </div>

          {/* Action Button */}
          <button
            type="submit"
            disabled={!selectedService}
            className="group flex w-full items-center justify-center gap-2 rounded-2xl bg-gradient-to-r from-brand-bright to-brand py-3.5 px-6 text-sm font-bold text-white shadow-lg shadow-brand/25 transition-all hover:brightness-105 active:scale-[0.99] disabled:opacity-50"
          >
            <span>Book {selectedService ? selectedService.name : 'Service'} Now</span>
            <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-1" />
          </button>
        </form>
      )}

      {/* Trust Micro-Badges */}
      <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-3 text-[11px] text-slate-500">
        <span className="flex items-center gap-1">
          <UserCheck className="h-3.5 w-3.5 text-brand" /> Aadhaar KYC Verified
        </span>
        <span className="flex items-center gap-1">
          <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" /> Free Replacement
        </span>
        <span className="flex items-center gap-1">
          <Sparkles className="h-3.5 w-3.5 text-amber-500" /> Verified Partners
        </span>
      </div>
    </motion.div>
  )
}
