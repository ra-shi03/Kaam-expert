import { LabourCategoryGroup } from '../models/LabourCategoryGroup.js'
import { LabourCategory } from '../models/LabourCategory.js'
import { LabourSubcategory } from '../models/LabourSubcategory.js'
import { LabourService } from '../models/LabourService.js'
import { LABOUR_GROUP_KIND } from '../models/LabourCategoryGroup.js'
import { asyncHandler } from '../utils/asyncHandler.js'
import { HTTP_STATUS, sendError, sendSuccess } from '../utils/apiResponse.js'
import { slugify } from '../utils/slugify.js'
import { normalizeStoredMediaUrl } from '../utils/mediaUrl.js'

function normalizeImageUrl(value) {
  if (value == null) return undefined
  const normalized = normalizeStoredMediaUrl(value)
  if (normalized === null) return null
  return normalized
}

export const listAllCategories = asyncHandler(async (_req, res) => {
  const cats = await LabourCategory.find().sort({ sortOrder: 1, name: 1 }).lean()
  const subcats = await LabourSubcategory.find().sort({ name: 1 }).lean()
  const services = await LabourService.find().sort({ name: 1 }).lean()

  // A child of a hidden parent is shown as hidden. Its own isActive stays as saved,
  // so unhiding the parent restores it.
  const hiddenCatIds = new Set(cats.filter((c) => !c.isActive).map((c) => String(c._id)))
  const hiddenSubcatIds = new Set()
  for (const sc of subcats) {
    sc.parentHidden = hiddenCatIds.has(String(sc.categoryId))
    if (sc.parentHidden || !sc.isActive) hiddenSubcatIds.add(String(sc._id))
  }

  const servicesBySubcat = new Map()
  for (const s of services) {
    s.parentHidden = hiddenSubcatIds.has(String(s.subcategoryId))
    const k = String(s.subcategoryId)
    if (!servicesBySubcat.has(k)) servicesBySubcat.set(k, [])
    servicesBySubcat.get(k).push(s)
  }

  const subcatsByCat = new Map()
  for (const sc of subcats) {
    sc.services = servicesBySubcat.get(String(sc._id)) ?? []
    const k = String(sc.categoryId)
    if (!subcatsByCat.has(k)) subcatsByCat.set(k, [])
    subcatsByCat.get(k).push(sc)
  }

  return sendSuccess(res, {
    data: {
      categories: cats.map((c) => ({
        ...c,
        subcategories: subcatsByCat.get(String(c._id)) ?? [],
      })),
    },
  })
})

export const createGroup = asyncHandler(async (req, res) => {
  const {
    name,
    slug: rawSlug,
    description = '',
    helperText = '',
    kind = LABOUR_GROUP_KIND.TRADE,
    sortOrder = 99,
    imageUrl,
  } = req.body
  const slug = rawSlug ? slugify(rawSlug) : slugify(name)
  const exists = await LabourCategoryGroup.findOne({ slug })
  if (exists) {
    return sendError(res, { message: 'Group slug already exists', statusCode: HTTP_STATUS.CONFLICT, code: 'DUPLICATE' })
  }
  let image = ''
  if (imageUrl != null) {
    const normalized = normalizeImageUrl(imageUrl)
    if (normalized === null) {
      return sendError(res, {
        message: 'imageUrl must be empty or a valid https:// URL (upload via /uploads/media first)',
        statusCode: HTTP_STATUS.BAD_REQUEST,
        code: 'VALIDATION',
      })
    }
    image = normalized
  }
  const g = await LabourCategoryGroup.create({
    name: name.trim(),
    slug,
    description,
    helperText,
    kind,
    sortOrder,
    imageUrl: image,
    isActive: true,
  })
  return sendSuccess(res, { message: 'Group created', statusCode: HTTP_STATUS.CREATED, data: { group: g } })
})

export const patchGroup = asyncHandler(async (req, res) => {
  const g = await LabourCategoryGroup.findById(req.params.id)
  if (!g) {
    return sendError(res, { message: 'Group not found', statusCode: HTTP_STATUS.NOT_FOUND, code: 'NOT_FOUND' })
  }
  const { name, description, helperText, kind, sortOrder, isActive, imageUrl } = req.body
  if (name != null) g.name = String(name).trim()
  if (description != null) g.description = String(description)
  if (helperText != null) g.helperText = String(helperText)
  if (kind != null) g.kind = kind
  if (sortOrder != null) g.sortOrder = Number(sortOrder)
  if (isActive != null) g.isActive = Boolean(isActive)
  if (imageUrl !== undefined) {
    const normalized = normalizeImageUrl(imageUrl)
    if (normalized === null) {
      return sendError(res, {
        message: 'imageUrl must be empty or a valid https:// URL (upload via /uploads/media first)',
        statusCode: HTTP_STATUS.BAD_REQUEST,
        code: 'VALIDATION',
      })
    }
    g.imageUrl = normalized
  }
  await g.save()
  return sendSuccess(res, { message: 'Group updated', data: { group: g } })
})

export const createCategory = asyncHandler(async (req, res) => {
  const { name, subtitle = '', sortOrder = 0, imageUrl } = req.body
  const base = slugify(name)
  let slug = `${base}-${sortOrder}`
  let n = 0
  while (await LabourCategory.findOne({ slug })) {
    n += 1
    slug = `${base}-${sortOrder}-${n}`
  }
  let image = ''
  if (imageUrl != null) {
    const normalized = normalizeImageUrl(imageUrl)
    if (normalized === null) {
      return sendError(res, {
        message: 'imageUrl must be empty or a valid https:// URL (upload via /uploads/media first)',
        statusCode: HTTP_STATUS.BAD_REQUEST,
        code: 'VALIDATION',
      })
    }
    image = normalized
  }

  const c = await LabourCategory.create({
    name: name.trim(),
    slug,
    subtitle,
    imageUrl: image,
    sortOrder,
    isActive: true,
  })
  return sendSuccess(res, { message: 'Category created', statusCode: HTTP_STATUS.CREATED, data: { category: c } })
})

export const getCategory = asyncHandler(async (req, res) => {
  const c = await LabourCategory.findById(req.params.id)
  if (!c) {
    return sendError(res, { message: 'Category not found', statusCode: HTTP_STATUS.NOT_FOUND, code: 'NOT_FOUND' })
  }
  return sendSuccess(res, { data: { category: c } })
})

export const patchCategory = asyncHandler(async (req, res) => {
  const c = await LabourCategory.findById(req.params.id)
  if (!c) {
    return sendError(res, { message: 'Category not found', statusCode: HTTP_STATUS.NOT_FOUND, code: 'NOT_FOUND' })
  }
  const { name, subtitle, sortOrder, isActive, imageUrl } = req.body
  if (name != null) c.name = String(name).trim()
  if (subtitle != null) c.subtitle = String(subtitle)
  if (sortOrder != null) c.sortOrder = Number(sortOrder)
  if (isActive != null) c.isActive = Boolean(isActive)
  if (imageUrl !== undefined) {
    const normalized = normalizeImageUrl(imageUrl)
    if (normalized === null) {
      return sendError(res, {
        message: 'imageUrl must be empty or a valid https:// URL (upload via /uploads/media first)',
        statusCode: HTTP_STATUS.BAD_REQUEST,
        code: 'VALIDATION',
      })
    }
    c.imageUrl = normalized
  }
  await c.save()
  return sendSuccess(res, { message: 'Category updated', data: { category: c } })
})

export const putCategory = asyncHandler(async (req, res) => {
  const c = await LabourCategory.findById(req.params.id)
  if (!c) {
    return sendError(res, { message: 'Category not found', statusCode: HTTP_STATUS.NOT_FOUND, code: 'NOT_FOUND' })
  }
  const { name, subtitle, sortOrder, isActive, imageUrl } = req.body
  if (name != null) c.name = String(name).trim()
  if (subtitle != null) c.subtitle = String(subtitle)
  if (sortOrder != null) c.sortOrder = Number(sortOrder)
  if (isActive != null) c.isActive = Boolean(isActive)
  if (imageUrl !== undefined) {
    const normalized = normalizeImageUrl(imageUrl)
    if (normalized === null) {
      return sendError(res, {
        message: 'imageUrl must be empty or a valid https:// URL (upload via /uploads/media first)',
        statusCode: HTTP_STATUS.BAD_REQUEST,
        code: 'VALIDATION',
      })
    }
    c.imageUrl = normalized
  }
  await c.save()
  return sendSuccess(res, { message: 'Category replaced/updated', data: { category: c } })
})

export const createSubcategory = asyncHandler(async (req, res) => {
  const { categoryId, name, description = '', iconUrl } = req.body
  const cat = await LabourCategory.findById(categoryId)
  if (!cat) {
    return sendError(res, { message: 'Category not found', statusCode: HTTP_STATUS.NOT_FOUND, code: 'NOT_FOUND' })
  }
  const exists = await LabourSubcategory.findOne({ categoryId: cat._id, name: name.trim() })
  if (exists) {
    return sendError(res, { message: 'Subcategory name already exists in this category', statusCode: HTTP_STATUS.CONFLICT, code: 'DUPLICATE' })
  }
  let image = ''
  if (iconUrl != null) {
    const normalized = normalizeImageUrl(iconUrl)
    if (normalized === null) {
      return sendError(res, {
        message: 'iconUrl must be empty or a valid https:// URL (upload via /uploads/media first)',
        statusCode: HTTP_STATUS.BAD_REQUEST,
        code: 'VALIDATION',
      })
    }
    image = normalized
  }
  const sc = await LabourSubcategory.create({
    categoryId: cat._id,
    name: name.trim(),
    description,

    iconUrl: image,
    isActive: true,
  })
  return sendSuccess(res, { message: 'Subcategory created', statusCode: HTTP_STATUS.CREATED, data: { subcategory: sc } })
})

export const getSubcategory = asyncHandler(async (req, res) => {
  const sc = await LabourSubcategory.findById(req.params.id)
  if (!sc) {
    return sendError(res, { message: 'Subcategory not found', statusCode: HTTP_STATUS.NOT_FOUND, code: 'NOT_FOUND' })
  }
  const cat = await LabourCategory.findById(sc.categoryId)
  return sendSuccess(res, {
    data: {
      subcategory: {
        ...sc.toJSON(),
        categoryName: cat?.name || 'Unknown',
        parentHidden: cat?.isActive === false,
      },
    },
  })
})

export const patchSubcategory = asyncHandler(async (req, res) => {
  const sc = await LabourSubcategory.findById(req.params.id)
  if (!sc) {
    return sendError(res, { message: 'Subcategory not found', statusCode: HTTP_STATUS.NOT_FOUND, code: 'NOT_FOUND' })
  }
  const { name, description, isActive, iconUrl } = req.body
  if (name != null) sc.name = String(name).trim()
  if (description != null) sc.description = String(description)

  if (isActive != null) sc.isActive = Boolean(isActive)
  if (iconUrl !== undefined) {
    const normalized = normalizeImageUrl(iconUrl)
    if (normalized === null) {
      return sendError(res, {
        message: 'iconUrl must be empty or a valid https:// URL',
        statusCode: HTTP_STATUS.BAD_REQUEST,
        code: 'VALIDATION',
      })
    }
    sc.iconUrl = normalized
  }
  await sc.save()
  return sendSuccess(res, { message: 'Subcategory updated', data: { subcategory: sc } })
})

export const createService = asyncHandler(async (req, res) => {
  const {
    subcategoryId, name, description = '', basePrice = 0, estimatedDurationMins = 60,
    iconUrl, images = [], hourlyPrice = 0, minHours = 1, maxHours = 24,
    discountType = 'PERCENTAGE', discountValue = 0,
    isAllZones = true, zones = [], isActive,
    durationPricing = [],
    features = [], whatWeProvide = [], whatWeDontProvide = [],
  } = req.body
  const subcat = await LabourSubcategory.findById(subcategoryId)
  if (!subcat) {
    return sendError(res, { message: 'Subcategory not found', statusCode: HTTP_STATUS.NOT_FOUND, code: 'NOT_FOUND' })
  }
  const exists = await LabourService.findOne({ subcategoryId: subcat._id, name: name.trim() })
  if (exists) {
    return sendError(res, { message: 'Service name already exists in this subcategory', statusCode: HTTP_STATUS.CONFLICT, code: 'DUPLICATE' })
  }
  let image = ''
  if (iconUrl != null) {
    const normalized = normalizeImageUrl(iconUrl)
    if (normalized === null) {
      return sendError(res, {
        message: 'iconUrl must be empty or a valid https:// URL',
        statusCode: HTTP_STATUS.BAD_REQUEST,
        code: 'VALIDATION',
      })
    }
    image = normalized
  }

  // Enrich durationPricing with label + tag from SystemSetting
  let enrichedDurationPricing = []
  if (Array.isArray(durationPricing) && durationPricing.length > 0) {
    const { SystemSetting } = await import('../models/SystemSetting.js')
    const settings = await SystemSetting.findOne({ configKey: 'master_config' }).lean()
    const globalOptions = settings?.durationOptions || []
    enrichedDurationPricing = durationPricing
      .filter((d) => d.minutes > 0 && d.price >= 0)
      .map((d) => {
        const globalOpt = globalOptions.find((g) => g.minutes === d.minutes)
        return {
          minutes: Number(d.minutes),
          label: d.label || globalOpt?.label || `${d.minutes} min`,
          tag: d.tag || globalOpt?.tag || null,
          price: Number(d.price),
          discountType: d.discountType === 'FIXED' ? 'FIXED' : 'PERCENTAGE',
          discountValue: Math.max(0, Number(d.discountValue) || 0),
          isActive: d.isActive !== false,
        }
      })
      .sort((a, b) => a.minutes - b.minutes)
  }

  // Auto-derive minHours/maxHours from durationPricing if not explicitly provided
  const activeSlots = enrichedDurationPricing.filter((d) => d.isActive && d.price > 0)
  const derivedMinHours = activeSlots.length > 0
    ? activeSlots[0].minutes / 60
    : Number(minHours)
  const derivedMaxHours = activeSlots.length > 0
    ? activeSlots[activeSlots.length - 1].minutes / 60
    : Number(maxHours)

  const activeServiceSlotMinutes = new Set(
    enrichedDurationPricing.filter(d => d.isActive).map(d => d.minutes)
  )

  const cleanZones = Array.isArray(zones)
    ? zones.map((z) => ({
        zone: z.zone?._id || z.zone,
        price: Number(z.price) || 0,
        discountType: z.discountType === 'FIXED' ? 'FIXED' : 'PERCENTAGE',
        discountValue: Math.max(0, Number(z.discountValue) || 0),
        durationPricing: Array.isArray(z.durationPricing)
          ? z.durationPricing
              .filter((d) => d.minutes > 0 && d.price >= 0 && (activeServiceSlotMinutes.size === 0 || activeServiceSlotMinutes.has(Number(d.minutes))))
              .map((d) => ({
                minutes: Number(d.minutes),
                label: d.label || `${d.minutes} min`,
                tag: d.tag || null,
                price: Number(d.price) || 0,
                discountType: d.discountType === 'FIXED' ? 'FIXED' : 'PERCENTAGE',
                discountValue: Math.max(0, Number(d.discountValue) || 0),
                isActive: d.isActive !== false,
              }))
          : [],
      }))
    : []

  const cleanFeatures = Array.isArray(features) ? features.map(f => String(f).trim()).filter(Boolean) : []
  const cleanWhatWeProvide = Array.isArray(whatWeProvide) ? whatWeProvide.map(f => String(f).trim()).filter(Boolean) : []
  const cleanWhatWeDontProvide = Array.isArray(whatWeDontProvide) ? whatWeDontProvide.map(f => String(f).trim()).filter(Boolean) : []
  const cleanImages = Array.isArray(images) ? images.map(img => String(img).trim()).filter(Boolean) : []

  const s = await LabourService.create({
    subcategoryId: subcat._id,
    name: name.trim(),
    description,
    features: cleanFeatures,
    whatWeProvide: cleanWhatWeProvide,
    whatWeDontProvide: cleanWhatWeDontProvide,
    basePrice: Number(basePrice),
    estimatedDurationMins: Number(estimatedDurationMins),
    iconUrl: image,
    images: cleanImages,
    hourlyPrice: Number(hourlyPrice),
    minHours: derivedMinHours,
    maxHours: derivedMaxHours,
    discountType,
    discountValue: Number(discountValue),
    isAllZones: Boolean(isAllZones),
    zones: cleanZones,
    isActive: isActive !== undefined ? Boolean(isActive) : true,
    durationPricing: enrichedDurationPricing,
  })
  return sendSuccess(res, { message: 'Service created', statusCode: HTTP_STATUS.CREATED, data: { service: s } })
})


export const getService = asyncHandler(async (req, res) => {
  const s = await LabourService.findById(req.params.id)
  if (!s) {
    return sendError(res, { message: 'Service not found', statusCode: HTTP_STATUS.NOT_FOUND, code: 'NOT_FOUND' })
  }
  const subcat = await LabourSubcategory.findById(s.subcategoryId)
  const cat = subcat ? await LabourCategory.findById(subcat.categoryId) : null
  return sendSuccess(res, {
    data: {
      service: {
        ...s.toJSON(),
        subcategoryName: subcat?.name || 'Unknown',
        parentHidden: subcat?.isActive === false || cat?.isActive === false,
      },
    },
  })
})

export const patchService = asyncHandler(async (req, res) => {
  const s = await LabourService.findById(req.params.id)
  if (!s) {
    return sendError(res, { message: 'Service not found', statusCode: HTTP_STATUS.NOT_FOUND, code: 'NOT_FOUND' })
  }
  const {
    name, description, basePrice, estimatedDurationMins, isActive, iconUrl, images,
    hourlyPrice, minHours, maxHours, discountType, discountValue, isAllZones, zones,
    durationPricing,
    features, whatWeProvide, whatWeDontProvide,
  } = req.body
  if (name != null) s.name = String(name).trim()
  if (description != null) s.description = String(description)
  if (features != null) {
    s.features = Array.isArray(features) ? features.map(f => String(f).trim()).filter(Boolean) : []
  }
  if (whatWeProvide != null) {
    s.whatWeProvide = Array.isArray(whatWeProvide) ? whatWeProvide.map(f => String(f).trim()).filter(Boolean) : []
  }
  if (whatWeDontProvide != null) {
    s.whatWeDontProvide = Array.isArray(whatWeDontProvide) ? whatWeDontProvide.map(f => String(f).trim()).filter(Boolean) : []
  }
  if (images != null) {
    s.images = Array.isArray(images) ? images.map(img => String(img).trim()).filter(Boolean) : []
  }
  if (basePrice != null) s.basePrice = Number(basePrice)
  if (estimatedDurationMins != null) s.estimatedDurationMins = Number(estimatedDurationMins)
  if (isActive != null) s.isActive = Boolean(isActive)
  if (hourlyPrice != null) s.hourlyPrice = Number(hourlyPrice)
  if (minHours != null) s.minHours = Number(minHours)
  if (maxHours != null) s.maxHours = Number(maxHours)
  if (discountType != null) s.discountType = discountType
  if (discountValue != null) s.discountValue = Number(discountValue)
  if (isAllZones != null) s.isAllZones = Boolean(isAllZones)
  if (iconUrl !== undefined) {
    const normalized = normalizeImageUrl(iconUrl)
    if (normalized === null) {
      return sendError(res, {
        message: 'iconUrl must be empty or a valid https:// URL',
        statusCode: HTTP_STATUS.BAD_REQUEST,
        code: 'VALIDATION',
      })
    }
    s.iconUrl = normalized
  }

  // Update durationPricing if provided
  if (Array.isArray(durationPricing)) {
    const { SystemSetting } = await import('../models/SystemSetting.js')
    const settings = await SystemSetting.findOne({ configKey: 'master_config' }).lean()
    const globalOptions = settings?.durationOptions || []
    s.durationPricing = durationPricing
      .filter((d) => d && Number(d.minutes) > 0 && Number(d.price) >= 0)
      .map((d) => {
        const globalOpt = globalOptions.find((g) => g.minutes === Number(d.minutes))
        return {
          minutes: Number(d.minutes),
          label: d.label || globalOpt?.label || `${d.minutes} min`,
          tag: d.tag || globalOpt?.tag || null,
          price: Number(d.price),
          discountType: d.discountType === 'FIXED' ? 'FIXED' : 'PERCENTAGE',
          discountValue: Math.max(0, Number(d.discountValue) || 0),
          isActive: d.isActive !== false,
        }
      })
      .sort((a, b) => a.minutes - b.minutes)

    // Auto-update minHours/maxHours from durationPricing if not also provided
    const activeSlots = s.durationPricing.filter((d) => d.isActive && d.price > 0)
    if (activeSlots.length > 0) {
      if (minHours == null) s.minHours = activeSlots[0].minutes / 60
      if (maxHours == null) s.maxHours = activeSlots[activeSlots.length - 1].minutes / 60
    }
  }

  if (zones != null && Array.isArray(zones)) {
    const activeServiceSlotMinutes = new Set(
      (s.durationPricing || []).filter(d => d.isActive).map(d => d.minutes)
    )
    s.zones = zones.map((z) => ({
      zone: z.zone?._id || z.zone,
      price: Number(z.price) || 0,
      discountType: z.discountType === 'FIXED' ? 'FIXED' : 'PERCENTAGE',
      discountValue: Math.max(0, Number(z.discountValue) || 0),
      isActive: z.isActive !== false,
      durationPricing: Array.isArray(z.durationPricing)
        ? z.durationPricing
            .filter((d) => d && Number(d.minutes) > 0 && Number(d.price) >= 0 && (activeServiceSlotMinutes.size === 0 || activeServiceSlotMinutes.has(Number(d.minutes))))
            .map((d) => ({
              minutes: Number(d.minutes),
              label: d.label || `${d.minutes} min`,
              tag: d.tag || null,
              price: Number(d.price) || 0,
              discountType: d.discountType === 'FIXED' ? 'FIXED' : 'PERCENTAGE',
              discountValue: Math.max(0, Number(d.discountValue) || 0),
              isActive: d.isActive !== false,
            }))
        : [],
    }))
  }

  await s.save()
  return sendSuccess(res, { message: 'Service updated', data: { service: s } })
})


export const deleteCategory = asyncHandler(async (req, res) => {
  const c = await LabourCategory.findByIdAndDelete(req.params.id)
  if (!c) {
    return sendError(res, { message: 'Category not found', statusCode: HTTP_STATUS.NOT_FOUND, code: 'NOT_FOUND' })
  }
  return sendSuccess(res, { message: 'Category deleted successfully' })
})

export const deleteSubcategory = asyncHandler(async (req, res) => {
  const sc = await LabourSubcategory.findByIdAndDelete(req.params.id)
  if (!sc) {
    return sendError(res, { message: 'Subcategory not found', statusCode: HTTP_STATUS.NOT_FOUND, code: 'NOT_FOUND' })
  }
  return sendSuccess(res, { message: 'Subcategory deleted successfully' })
})

export const deleteService = asyncHandler(async (req, res) => {
  const s = await LabourService.findByIdAndDelete(req.params.id)
  if (!s) {
    return sendError(res, { message: 'Service not found', statusCode: HTTP_STATUS.NOT_FOUND, code: 'NOT_FOUND' })
  }
  return sendSuccess(res, { message: 'Service deleted successfully' })
})

export const searchServices = asyncHandler(async (req, res) => {
  const { q = '', page = 1, limit = 10 } = req.query
  const query = {
    name: { $regex: q, $options: 'i' }
  }
  const skip = (Number(page) - 1) * Number(limit)
  
  const services = await LabourService.find(query)
    .populate('subcategoryId', 'name categoryId')
    .sort({ name: 1 })
    .skip(skip)
    .limit(Number(limit))
    .lean()

  const total = await LabourService.countDocuments(query)

  return sendSuccess(res, {
    data: {
      services,
      pagination: {
        total,
        page: Number(page),
        limit: Number(limit),
        pages: Math.ceil(total / Number(limit))
      }
    }
  })
})

export const updateCategoryGst = asyncHandler(async (req, res) => {
  const { id } = req.params
  const { gstPercentage, isGstActive } = req.body

  const category = await LabourCategory.findById(id)
  if (!category) return sendError(res, { message: 'Category not found', statusCode: HTTP_STATUS.NOT_FOUND })

  category.gstPercentage = Number(gstPercentage)
  category.isGstActive = Boolean(isGstActive)
  await category.save()

  sendSuccess(res, {
    message: 'Category GST updated successfully',
    data: { category }
  })
})
