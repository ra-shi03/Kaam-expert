import { CancellationReason } from '../models/CancellationReason.js'
import { Booking } from '../models/Booking.js'
import { ensureDefaultReasons } from '../services/cancellationReasonService.js'
import { asyncHandler } from '../utils/asyncHandler.js'
import { HTTP_STATUS, sendError, sendSuccess } from '../utils/apiResponse.js'

const slugCode = (label) =>
  String(label || '')
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 40)

/** GET /admin/cancellation-reasons — every reason with how often it was used */
export const listReasons = asyncHandler(async (_req, res) => {
  await ensureDefaultReasons()
  const [reasons, usage] = await Promise.all([
    CancellationReason.find().sort({ sortOrder: 1, createdAt: 1 }).lean(),
    Booking.aggregate([
      { $match: { status: 'CANCELLED', 'cancellation.reasonCode': { $exists: true } } },
      { $group: { _id: '$cancellation.reasonCode', count: { $sum: 1 } } },
    ]),
  ])
  const counts = Object.fromEntries(usage.map((u) => [u._id, u.count]))
  return sendSuccess(res, { data: { reasons: reasons.map((r) => ({ ...r, usedCount: counts[r.code] || 0 })) } })
})

/** POST /admin/cancellation-reasons */
export const createReason = asyncHandler(async (req, res) => {
  const label = String(req.body?.label || '').trim()
  const audience = ['all', 'customer', 'contractor'].includes(req.body?.audience) ? req.body.audience : 'all'
  if (label.length < 3) {
    return sendError(res, { message: 'Please enter the reason (at least 3 characters).', statusCode: HTTP_STATUS.BAD_REQUEST })
  }
  await ensureDefaultReasons()
  let code = slugCode(label) || 'REASON'
  if (code === 'OTHER') code = 'OTHER_REASON'
  while (await CancellationReason.exists({ code })) code = `${code.slice(0, 34)}_${Math.floor(Math.random() * 900 + 100)}`
  const last = await CancellationReason.findOne({ code: { $ne: 'OTHER' } }).sort({ sortOrder: -1 }).lean()
  const reason = await CancellationReason.create({ code, label, audience, sortOrder: (last?.sortOrder ?? 0) + 10 })
  return sendSuccess(res, { message: 'Reason added', data: { reason }, statusCode: HTTP_STATUS.CREATED })
})

/** PATCH /admin/cancellation-reasons/:id — rename, change audience, switch on/off, reorder */
export const updateReason = asyncHandler(async (req, res) => {
  const reason = await CancellationReason.findById(req.params.id)
  if (!reason) return sendError(res, { message: 'Reason not found', statusCode: HTTP_STATUS.NOT_FOUND })

  if (req.body?.label !== undefined) {
    const label = String(req.body.label).trim()
    if (label.length < 3) return sendError(res, { message: 'The reason must be at least 3 characters.', statusCode: HTTP_STATUS.BAD_REQUEST })
    reason.label = label
  }
  if (req.body?.audience !== undefined && ['all', 'customer', 'contractor'].includes(req.body.audience)) {
    reason.audience = req.body.audience
  }
  if (req.body?.isActive !== undefined) {
    if (reason.isSystem && !req.body.isActive) {
      return sendError(res, { message: '"Other" is built in and cannot be switched off.', statusCode: HTTP_STATUS.BAD_REQUEST })
    }
    reason.isActive = Boolean(req.body.isActive)
  }
  if (req.body?.sortOrder !== undefined && Number.isFinite(Number(req.body.sortOrder))) {
    reason.sortOrder = Number(req.body.sortOrder)
  }
  await reason.save()
  return sendSuccess(res, { message: 'Reason updated', data: { reason } })
})

/** DELETE /admin/cancellation-reasons/:id — removed outright; past cancellations keep their saved wording */
export const deleteReason = asyncHandler(async (req, res) => {
  const reason = await CancellationReason.findById(req.params.id)
  if (!reason) return sendError(res, { message: 'Reason not found', statusCode: HTTP_STATUS.NOT_FOUND })
  if (reason.isSystem) {
    return sendError(res, { message: '"Other" is built in and cannot be deleted.', statusCode: HTTP_STATUS.BAD_REQUEST })
  }
  await reason.deleteOne()
  return sendSuccess(res, { message: 'Reason deleted' })
})

/** GET /admin/cancellations — bookings cancelled by customers / contractors, newest first */
export const listCancellations = asyncHandler(async (req, res) => {
  const page = Math.max(1, Number(req.query.page) || 1)
  const limit = Math.min(50, Math.max(1, Number(req.query.limit) || 15))
  const query = { status: 'CANCELLED', 'cancellation.cancelledAt': { $exists: true } }
  if (['customer', 'contractor', 'system'].includes(req.query.role)) query['cancellation.cancelledByRole'] = req.query.role
  if (req.query.reason) query['cancellation.reasonCode'] = String(req.query.reason).toUpperCase()
  if (req.query.startDate || req.query.endDate) {
    query['cancellation.cancelledAt'] = {
      ...(req.query.startDate ? { $gte: new Date(req.query.startDate) } : {}),
      ...(req.query.endDate ? { $lte: new Date(`${req.query.endDate}T23:59:59.999Z`) } : {}),
    }
  }

  const [rows, total, byReason, byRole] = await Promise.all([
    Booking.find(query)
      .sort({ 'cancellation.cancelledAt': -1 })
      .skip((page - 1) * limit)
      .limit(limit)
      .populate('userId', 'fullName phone role')
      .populate('serviceId', 'name')
      .populate('contractorInfo.services.serviceId', 'name')
      .select('userId serviceId type scheduledAt totalAmount paymentMethod contractorInfo cancellation createdAt')
      .lean(),
    Booking.countDocuments(query),
    Booking.aggregate([
      { $match: query },
      { $group: { _id: '$cancellation.reasonCode', label: { $first: '$cancellation.reasonLabel' }, count: { $sum: 1 } } },
      { $sort: { count: -1 } },
    ]),
    Booking.aggregate([{ $match: query }, { $group: { _id: '$cancellation.cancelledByRole', count: { $sum: 1 } } }]),
  ])

  return sendSuccess(res, {
    data: {
      cancellations: rows,
      pagination: { page, limit, total, pages: Math.max(1, Math.ceil(total / limit)) },
      summary: {
        byReason: byReason.map((r) => ({ code: r._id, label: r.label || '', count: r.count })),
        byRole: Object.fromEntries(byRole.map((r) => [r._id || 'unknown', r.count])),
      },
    },
  })
})
