import { LabourCategoryGroup, LABOUR_GROUP_KIND } from '../models/LabourCategoryGroup.js'
import { LabourCategory } from '../models/LabourCategory.js'
import { asyncHandler } from '../utils/asyncHandler.js'
import { sendSuccess } from '../utils/apiResponse.js'

/** GET /labour-categories/grouped — active catalogue for worker UI & admin */
export const listGrouped = asyncHandler(async (req, res) => {
  const { lat, lng, city, address } = req.query
  let userZoneId = null
  console.log('listGrouped hit! query:', req.query);

  const Zone = (await import('../models/Zone.js')).Zone
  const activeZones = await Zone.find({ isActive: true })
    .select('_id name city state country')
    .sort({ city: 1, name: 1 })
    .lean()

  if (city) {
    const zone = activeZones.find((z) => z.city && new RegExp(`^${city}$`, 'i').test(z.city))
    if (zone) {
      userZoneId = String(zone._id)
    }
  }
  
  if (!userZoneId && address) {
    // Fallback: Check if address contains the zone's city name
    const matchedZone = activeZones.find(z => z.city && address.toLowerCase().includes(z.city.toLowerCase()))
    if (matchedZone) {
      userZoneId = String(matchedZone._id)
    }
  }

  const categories = await LabourCategory.find({ isActive: true })
    .sort({ sortOrder: 1, name: 1 })
    .lean()

  const subcats = await import('../models/LabourSubcategory.js').then(m => m.LabourSubcategory.find({ isActive: true }).sort({ name: 1 }).lean())
  
  const serviceFilter = { isActive: true }
  if (userZoneId) {
    serviceFilter.$or = [
      { isAllZones: true },
      { "zones.zone": userZoneId }
    ]
  } else if (lat && lng) {
    // If lat/lng provided but no zone found, they are outside serviceable areas
    // Only show globally available services
    serviceFilter.isAllZones = true
  }
  
  const services = await import('../models/LabourService.js').then(m => m.LabourService.find(serviceFilter).sort({ name: 1 }).lean())

  const servicesBySubcat = new Map()
  for (const s of services) {
    if (userZoneId && s.zones && s.zones.length > 0) {
      const zonePricing = s.zones.find(z => String(z.zone) === userZoneId)
      if (zonePricing) {
        if (typeof zonePricing.price === 'number' && zonePricing.price > 0) {
          s.hourlyPrice = zonePricing.price
        }
        if (zonePricing.discountValue != null) {
          s.discountType = zonePricing.discountType || 'PERCENTAGE'
          s.discountValue = Number(zonePricing.discountValue) || 0
        }
        if (Array.isArray(zonePricing.durationPricing) && zonePricing.durationPricing.length > 0) {
          const zoneSlotMap = new Map(zonePricing.durationPricing.map(z => [Number(z.minutes), z]))
          s.durationPricing = (s.durationPricing || []).map(dp => {
            const zSlot = zoneSlotMap.get(Number(dp.minutes))
            if (zSlot && Number(zSlot.price) > 0) {
              const effectiveDiscType = Number(zSlot.discountValue) > 0
                ? (zSlot.discountType || 'PERCENTAGE')
                : (Number(dp.discountValue) > 0 ? (dp.discountType || 'PERCENTAGE') : (zonePricing.discountType || 'PERCENTAGE'))
              const effectiveDiscVal = Number(zSlot.discountValue) > 0
                ? Number(zSlot.discountValue)
                : (Number(dp.discountValue) > 0 ? Number(dp.discountValue) : (Number(zonePricing.discountValue) || 0))

              return {
                ...dp,
                price: Number(zSlot.price),
                discountType: effectiveDiscType,
                discountValue: effectiveDiscVal,
                isActive: zSlot.isActive !== false,
              }
            }
            return dp
          })
        }
      } else {
        s.discountValue = 0
      }
    }
    if (Array.isArray(s.durationPricing)) {
      s.durationPricing = s.durationPricing
        .filter(dp => dp && Number(dp.minutes) > 0 && dp.isActive !== false)
        .map(dp => {
          const slotPrice = Number(dp.price) || 0
          const discVal = Number(dp.discountValue) || 0
          const discType = dp.discountType || 'PERCENTAGE'
          let discountedPrice = slotPrice
          if (discVal > 0) {
            const discAmt = discType === 'FIXED'
              ? discVal
              : Math.round((slotPrice * discVal) / 100)
            discountedPrice = Math.max(0, slotPrice - discAmt)
          }
          return {
            ...dp,
            price: slotPrice,
            discountType: discType,
            discountValue: discVal,
            discountedPrice,
          }
        })
    }
    delete s.basePrice
    const k = String(s.subcategoryId)
    if (!servicesBySubcat.has(k)) servicesBySubcat.set(k, [])
    servicesBySubcat.get(k).push(s)
  }
  
  const subcatsByCat = new Map()
  for (const sc of subcats) {
    sc.services = servicesBySubcat.get(String(sc._id)) ?? []
    const k = String(sc.categoryId)
    if (!subcatsByCat.has(k)) subcatsByCat.set(k, [])
    subcatsByCat.get(k).push({
      _id: sc._id,
      name: sc.name,
      slug: sc.slug || sc.name.toLowerCase().replace(/[^a-z0-9]+/g, '-'),
      subtitle: sc.description || '',
      imageUrl: sc.iconUrl || '',
      sortOrder: sc.sortOrder || 0,
      services: sc.services
    })
  }

  const data = {
    groups: categories.map((c) => ({
      _id: c._id,
      name: c.name,
      slug: c.slug,
      description: c.subtitle || '',
      helperText: '',
      kind: LABOUR_GROUP_KIND.TRADE, // Mock as trade so frontend picks it up
      sortOrder: c.sortOrder,
      imageUrl: c.imageUrl || '',
      gstPercentage: c.gstPercentage || 0,
      isGstActive: c.isGstActive !== false,
      categories: subcatsByCat.get(String(c._id)) ?? [],
    })),
    meta: {
      profileKind: LABOUR_GROUP_KIND.PROFILE,
      tradeKind: LABOUR_GROUP_KIND.TRADE,
      zones: activeZones,
    },
    zones: activeZones,
  }

  return sendSuccess(res, { data })
})
