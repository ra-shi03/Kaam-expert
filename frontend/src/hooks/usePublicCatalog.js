import { useCallback, useEffect, useMemo, useState } from 'react'
import { fetchLabourCategoriesGrouped } from '../api/labourCategoriesApi.js'
import { getCategoryImageUrl, getGroupImageUrl } from '../lib/labourCategoryDisplay.js'
import { friendlyMessage } from '../lib/friendlyError.js'

/**
 * Computes real duration slots for a service using admin-configured `durationPricing`,
 * matching AppSubCategoryServicePage & IndividualBookingFlowPage logic.
 */
export function getServiceDurationSlots(service) {
  if (!service) return []

  const configured = (Array.isArray(service.durationPricing) ? service.durationPricing : [])
    .filter((dp) => dp && Number(dp.minutes) > 0 && dp.isActive !== false)
    .sort((a, b) => Number(a.minutes) - Number(b.minutes))

  if (configured.length > 0) {
    return configured.map((slot) => {
      const minutes = Number(slot.minutes)
      const price = Number(slot.price) || 0
      const discVal = Number(slot.discountValue) || 0
      const discType = slot.discountType || 'PERCENTAGE'
      const discAmt =
        discVal > 0
          ? discType === 'FIXED'
            ? discVal
            : Math.round((price * discVal) / 100)
          : 0
      const finalPrice =
        slot.discountedPrice != null
          ? Number(slot.discountedPrice)
          : Math.max(0, price - discAmt)
      const hasDiscount = finalPrice < price
      const hours = +(minutes / 60).toFixed(2)
      const defaultLabel =
        minutes < 60
          ? `${minutes} min`
          : hours === 1
            ? '1 Hr'
            : `${hours} Hrs`

      return {
        minutes,
        hours,
        label: slot.label || defaultLabel,
        tag: slot.tag || (minutes >= 720 ? 'full_day' : minutes >= 360 ? 'half_day' : 'few_hours'),
        price,
        finalPrice,
        discountType: discType,
        discountValue: discVal,
        hasDiscount,
        discountBadge: hasDiscount
          ? discType === 'FIXED'
            ? `₹${discVal} OFF`
            : `${discVal}% OFF`
          : null,
      }
    })
  }

  // Fallback only when admin didn't set custom durationPricing — derive from live hourlyPrice
  const baseHourly = Number(service.hourlyPrice || service.basePrice) || 0
  if (baseHourly <= 0) return []

  const svcDiscVal = Number(service.discountValue) || 0
  const svcDiscType = service.discountType || 'PERCENTAGE'

  const rawSlots =
    service.minHours === 0.5
      ? [
          { minutes: 30, label: '30 Min', tag: 'few_hours' },
          { minutes: 60, label: '1 Hr', tag: 'few_hours' },
          { minutes: 240, label: '4 Hrs', tag: 'half_day' },
          { minutes: 480, label: '8 Hrs', tag: 'full_day' },
        ]
      : [
          { minutes: 60, label: '1 Hr', tag: 'few_hours' },
          { minutes: 120, label: '2 Hrs', tag: 'few_hours' },
          { minutes: 240, label: '4 Hrs', tag: 'half_day' },
          { minutes: 480, label: '8 Hrs', tag: 'full_day' },
        ]

  return rawSlots.map((slot) => {
    const hours = +(slot.minutes / 60).toFixed(2)
    const price = Math.round(baseHourly * hours)
    const discAmt =
      svcDiscVal > 0
        ? svcDiscType === 'FIXED'
          ? svcDiscVal
          : Math.round((price * svcDiscVal) / 100)
        : 0
    const finalPrice = Math.max(0, price - discAmt)
    const hasDiscount = finalPrice < price

    return {
      ...slot,
      hours,
      price,
      finalPrice,
      discountType: svcDiscType,
      discountValue: svcDiscVal,
      hasDiscount,
      discountBadge: hasDiscount
        ? svcDiscType === 'FIXED'
          ? `₹${svcDiscVal} OFF`
          : `${svcDiscVal}% OFF`
        : null,
    }
  })
}

/**
 * Fetches live categories, subcategories, services, and active zones
 * matching the exact customer app catalogue (`GET /labour-categories/grouped`).
 */
export function usePublicCatalog(city = '') {
  const [tradeGroups, setTradeGroups] = useState([])
  const [zones, setZones] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [reloadTick, setReloadTick] = useState(0)

  const reload = useCallback(() => {
    setReloadTick((t) => t + 1)
  }, [])

  useEffect(() => {
    let cancelled = false
    setLoading(true)
    setError('')

    fetchLabourCategoriesGrouped(null, null, city || undefined)
      .then((res) => {
        if (cancelled) return
        const groups = res.data?.groups ?? []
        const meta = res.data?.meta ?? {}
        const tradeKind = meta.tradeKind ?? 'trade'
        const activeGroups = groups.filter(
          (g) => g.kind === tradeKind && (g.categories?.length ?? 0) > 0,
        )
        setTradeGroups(activeGroups)
        setZones(Array.isArray(meta.zones) ? meta.zones : [])
      })
      .catch((err) => {
        if (!cancelled) {
          setTradeGroups([])
          setError(friendlyMessage(err, { fallback: 'Could not load live services.' }))
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })

    return () => {
      cancelled = true
    }
  }, [city, reloadTick])

  const allSubcategories = useMemo(() => {
    const list = []
    for (const group of tradeGroups) {
      const groupImage = getGroupImageUrl(group)
      for (const sub of group.categories || []) {
        const subImage = getCategoryImageUrl({
          name: sub.name,
          slug: sub.slug,
          imageUrl: sub.imageUrl || group.imageUrl,
        })
        list.push({
          ...sub,
          _id: String(sub._id),
          groupId: String(group._id),
          groupName: group.name,
          groupSlug: group.slug,
          groupImage,
          coverImage: subImage,
          services: Array.isArray(sub.services) ? sub.services : [],
        })
      }
    }
    return list
  }, [tradeGroups])

  const allServices = useMemo(() => {
    const list = []
    for (const group of tradeGroups) {
      const groupImage = getGroupImageUrl(group)
      for (const sub of group.categories || []) {
        const subImage = getCategoryImageUrl({
          name: sub.name,
          slug: sub.slug,
          imageUrl: sub.imageUrl || group.imageUrl,
        })
        for (const svc of sub.services || []) {
          const coverImage = getCategoryImageUrl({
            name: svc.name,
            imageUrl: svc.iconUrl || sub.imageUrl || group.imageUrl,
          })
          const galleryImages = Array.isArray(svc.images)
            ? svc.images.map((u) => String(u || '').trim()).filter(Boolean)
            : []
          const slots = getServiceDurationSlots(svc)

          list.push({
            id: String(svc._id),
            _id: String(svc._id),
            name: svc.name,
            description: svc.description || sub.subtitle || '',
            coverImage,
            iconUrl: svc.iconUrl || '',
            images: galleryImages,
            categoryId: String(group._id),
            categoryName: group.name,
            categorySlug: group.slug,
            categoryImage: groupImage,
            subcategoryId: String(sub._id),
            subcategoryName: sub.name,
            subcategorySlug: sub.slug,
            subcategoryImage: subImage,
            hourlyPrice: Number(svc.hourlyPrice) || 0,
            minHours: svc.minHours ?? 1,
            maxHours: svc.maxHours ?? 24,
            discountType: svc.discountType || 'PERCENTAGE',
            discountValue: Number(svc.discountValue) || 0,
            durationPricing: Array.isArray(svc.durationPricing) ? svc.durationPricing : [],
            slots,
            features: Array.isArray(svc.features)
              ? svc.features.map((f) => String(f).trim()).filter(Boolean)
              : [],
            whatWeProvide: Array.isArray(svc.whatWeProvide)
              ? svc.whatWeProvide.map((f) => String(f).trim()).filter(Boolean)
              : [],
            whatWeDontProvide: Array.isArray(svc.whatWeDontProvide)
              ? svc.whatWeDontProvide.map((f) => String(f).trim()).filter(Boolean)
              : [],
            rawService: svc,
            rawSubcategory: sub,
            rawGroup: group,
          })
        }
      }
    }
    return list
  }, [tradeGroups])

  return {
    tradeGroups,
    allSubcategories,
    allServices,
    zones,
    loading,
    error,
    reload,
  }
}

/**
 * Builds a complete booking draft compatible with IndividualBookingFlowPage.
 */
export function buildWebsiteBookingDraft({
  service,
  slot,
  bookingType = 'instant',
  address = '',
  roleMode = 'customer',
}) {
  const chosenSlot = slot || service.slots?.[0]
  const durationMins = chosenSlot ? Number(chosenSlot.minutes) : (service.minHours || 1) * 60
  const durationHours = +(durationMins / 60).toFixed(2)
  const rawPrice = chosenSlot?.price != null ? Number(chosenSlot.price) : Math.round(durationHours * (service.hourlyPrice || 0))
  const effectivePrice = chosenSlot?.finalPrice != null ? Number(chosenSlot.finalPrice) : rawPrice
  const slotLabel = chosenSlot?.label || (durationHours === 1 ? '1 Hour' : `${durationHours} Hours`)
  const durationKind =
    chosenSlot?.tag === 'half_day'
      ? 'half_day'
      : chosenSlot?.tag === 'full_day'
        ? 'full_day'
        : durationMins >= 480
          ? 'full_day'
          : durationMins >= 240
            ? 'half_day'
            : 'few_hours'

  const serviceData = {
    _id: String(service._id),
    name: service.name,
    durationPricing: Array.isArray(service.durationPricing) ? service.durationPricing : [],
    zones: Array.isArray(service.rawService?.zones) ? service.rawService.zones : [],
    hourlyPrice: service.hourlyPrice,
    minHours: service.minHours,
    maxHours: service.maxHours,
  }

  return {
    entryPoint: 'category',
    groupId: String(service.categoryId || ''),
    groupName: service.categoryName || '',
    categoryId: String(service.subcategoryId || ''),
    categoryName: service.subcategoryName || '',
    serviceId: String(service._id),
    serviceName: service.name || '',
    service: serviceData,
    durationPricing: serviceData.durationPricing,
    bookingType: roleMode === 'contractor' ? 'scheduled' : bookingType,
    matchMode: 'smart',
    selectedWorkers: [],
    minHours: service.minHours || 1,
    maxHours: service.maxHours || 24,
    durationMinutes: durationMins,
    durationKind,
    selectedSlotLabel: slotLabel,
    slotPrice: effectivePrice,
    baseSlotPrice: rawPrice,
    slotDiscountValue: chosenSlot?.discountValue || 0,
    slotDiscountType: chosenSlot?.discountType || 'PERCENTAGE',
    hours: durationHours,
    address: address || '',
    notes: roleMode === 'contractor' ? 'Contractor commercial workforce booking' : '',
  }
}
