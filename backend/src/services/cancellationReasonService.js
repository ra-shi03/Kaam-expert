import { CancellationReason } from '../models/CancellationReason.js'
import { CANCELLATION_REASONS } from '../constants/cancellationReasons.js'

let seeding = null

/** First run: copy the built-in reasons into the database so admins can edit them. */
export async function ensureDefaultReasons() {
  if (seeding) return seeding
  seeding = (async () => {
    const count = await CancellationReason.estimatedDocumentCount()
    if (count > 0) return
    await CancellationReason.insertMany(
      CANCELLATION_REASONS.map((r, i) => ({
        code: r.code,
        label: r.label,
        sortOrder: i * 10,
        isSystem: r.code === 'OTHER',
      })),
      { ordered: false },
    ).catch(() => {})
  })().finally(() => {
    seeding = null
  })
  return seeding
}

/** Reasons a user of this role may pick right now, in display order ("Other" always last). */
export async function getReasonsForRole(role) {
  await ensureDefaultReasons()
  const audience = role === 'contractor' ? 'contractor' : 'customer'
  const rows = await CancellationReason.find({ isActive: true, audience: { $in: ['all', audience] } })
    .sort({ sortOrder: 1, createdAt: 1 })
    .lean()
  const normal = rows.filter((r) => r.code !== 'OTHER')
  const other = rows.find((r) => r.code === 'OTHER')
  return [...normal, ...(other ? [other] : [])].map((r) => ({ code: r.code, label: r.label }))
}

export async function findActiveReason(code, role) {
  const list = await getReasonsForRole(role)
  return list.find((r) => r.code === code) || null
}
