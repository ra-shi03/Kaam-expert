
import { buildLabourEarningsSummary } from './labourEarningsFlow.js'
import { readWalletState } from './labourWalletStorage.js'

export const LABOUR_SUPPORT_PHONE = '+917610125193'
export const LABOUR_EMERGENCY_PHONE = '+917610125193'

export const SAFETY_BANNERS = [
  {
    id: 'helmet',
    title: 'Wear your helmet on site',
    subtitle: 'Hard hat mandatory in active zones — report missing PPE to your supervisor.',
    tone: 'from-amber-500 to-orange-600',
    icon: 'helmet',
  },
  {
    id: 'rights',
    title: 'Know your labour rights',
    subtitle: 'Fair wages, safe conditions, and documented attendance protect your pay.',
    tone: 'from-brand-bright to-brand',
    icon: 'shield',
  },
  {
    id: 'hydration',
    title: 'Stay hydrated in summer',
    subtitle: 'Take water breaks every 2 hours — heat stress is preventable.',
    tone: 'from-sky-500 to-blue-600',
    icon: 'droplet',
  },
  {
    id: 'training',
    title: 'Free safety training',
    subtitle: 'Short videos on scaffolding, electrical lock-out, and first aid — coming in-app.',
    tone: 'from-violet-500 to-purple-600',
    icon: 'book',
  },
]

const DEFAULT_FACILITIES = ['Water', 'Safety kit', 'Rest area']

/** @param {import('./labourJobDemoStorage.js').loadJobDemoState extends Function ? ReturnType<typeof import('./labourJobDemoStorage.js').loadJobDemoState>['active'][0] : object} job */
export function enrichJobForHome(job) {
  if (!job) return null
  const shiftParts = String(job.shiftWindow || '').split('·')
  const timePart = shiftParts.length > 1 ? shiftParts[1].trim() : job.shiftWindow
  const durationDays = Math.max(1, Number(job.projectDurationDays) || 1)
  const startIso = job.projectStartDate || null
  let endIso = null
  if (startIso && durationDays > 0) {
    const d = new Date(`${startIso}T12:00:00`)
    if (!Number.isNaN(d.getTime())) {
      d.setDate(d.getDate() + durationDays - 1)
      endIso = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
    }
  }

  return {
    id: job.id,
    title: job.title,
    siteName: job.title?.replace(/^[^—]+—\s*/, '') || job.title,
    contractor: job.contractorName || 'Assigned contractor',
    location: job.site,
    role: job.trade,
    shiftLabel: timePart || '9:00 AM – 6:00 PM',
    rateLabel: job.rateLabel,
    supervisor: job.supervisor,
    supervisorPhone: job.supervisorPhone,
    daysLabel: job.headcount,
    facilities: job.facilities || DEFAULT_FACILITIES,
    notes: job.notes,
    urgency: job.urgency,
    mapQuery: encodeURIComponent(job.site || 'construction site'),
    contractorName: job.contractorName,
    projectCode: job.projectCode,
    projectDurationDays: durationDays,
    projectStartDate: startIso,
    projectEndDate: endIso,
    reportingTime: job.reportingTime,
    endTime: job.endTime,
    gateInstruction: job.gateInstruction,
    acceptedAt: job.acceptedAt,
  }
}

export function pickTodayAssignment(demoState) {
  const active = demoState?.active?.[0]
  if (active) return { kind: 'active', job: enrichJobForHome(active), raw: active }
  const todayOffer = (demoState?.offers || []).find((o) => {
    const w = String(o.shiftWindow || '')
    const d = new Date()
    const todayLabel = d.toLocaleDateString(undefined, { weekday: 'short' })
    return w.toLowerCase().includes(todayLabel.toLowerCase()) || w.includes('Today')
  })
  if (todayOffer) return { kind: 'offer', job: enrichJobForHome(todayOffer), raw: todayOffer }
  return { kind: 'none', job: null, raw: null }
}

export function buildUpcomingSchedule(demoState, limit = 4) {
  const rows = []
  for (const j of demoState?.active || []) {
    rows.push({ ...enrichJobForHome(j), when: 'Active now', tone: 'brand' })
  }
  for (const j of demoState?.offers || []) {
    const when = String(j.shiftWindow || '').split('·')[0]?.trim() || 'Upcoming'
    rows.push({ ...enrichJobForHome(j), when, tone: j.urgency === 'high' ? 'amber' : 'slate' })
  }
  return rows.slice(0, limit)
}


export function buildEarningsGlance(entries, ratePaisePerMin, _withdrawnPaise = 0) {
  const wallet = readWalletState()
  const w =
    ratePaisePerMin && ratePaisePerMin !== wallet.ratePaisePerMin
      ? { ...wallet, ratePaisePerMin }
      : wallet
  const s = buildLabourEarningsSummary([], w)
  return {
    todayPaise: s.todayPaise,
    weekPaise: s.weekPaise,
    monthPaise: s.monthPaise,
    pendingPaise: s.pendingPaise,
    availablePaise: s.availableNetPaise,
    availableGrossPaise: s.availableGrossPaise,
    earnedPaise: s.grossPaise,
  }
}

export function formatInrFromPaise(paise) {
  const rupees = Math.round((Number(paise) || 0) / 100)
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    minimumFractionDigits: 0,
    maximumFractionDigits: 0,
  }).format(rupees)
}

export function offerDistanceKm(offerId) {
  let h = 0
  const s = String(offerId || '')
  for (let i = 0; i < s.length; i += 1) h = (h * 31 + s.charCodeAt(i)) % 997
  return (h % 8) + 1
}

export function whatsAppSupportUrl(message = 'Hi KaamExpert, I need help on site.', supportPhone = LABOUR_SUPPORT_PHONE) {
  const digits = String(supportPhone || LABOUR_SUPPORT_PHONE).replace(/\D/g, '')
  const local = digits.length >= 10 ? digits.slice(-10) : digits
  return `https://wa.me/91${local}?text=${encodeURIComponent(message)}`
}

/**
 * Value for Google Maps' `query=` parameter. Uses the customer's address text so the map opens on the named
 * place (street, landmark, city); bare coordinates make Maps show "22.717399, 75.871619" as the title.
 * Coordinates are only the fallback for bookings that have no address text.
 */
export function buildMapQuery(booking) {
  const text = String(booking?.address?.locationText || '').trim()
  if (text) return encodeURIComponent(text)
  const c = booking?.address?.coordinates?.coordinates
  const lng = Number(c?.[0])
  const lat = Number(c?.[1])
  if (Number.isFinite(lat) && Number.isFinite(lng)) return `${lat},${lng}`
  return encodeURIComponent('construction site')
}

const IST = 'Asia/Kolkata'

/** YYYY-MM-DD for a date in IST (en-CA gives that format). */
export function istDateKey(value) {
  const d = value instanceof Date ? value : new Date(value)
  if (Number.isNaN(d.getTime())) return ''
  return d.toLocaleDateString('en-CA', { timeZone: IST })
}

/** The day a booking is meant for: its scheduled date, or the day it was created for instant jobs. */
export function bookingDayKey(booking) {
  const isScheduled = String(booking?.type || '').toUpperCase() === 'SCHEDULED' && booking?.scheduledAt
  return istDateKey(isScheduled ? booking.scheduledAt : booking?.createdAt)
}

/**
 * Should this accepted booking appear in "Today's assignment"?
 * - In progress (on the way / started): always.
 * - Not started yet: only if it is for today. Future jobs belong to the schedule, past ones are expired.
 */
export function isBookingForToday(booking, workerStatus) {
  if (['EN_ROUTE', 'STARTED'].includes(workerStatus)) return true
  return bookingDayKey(booking) === istDateKey(new Date())
}

/** "Today · 10:00 AM", "Wed, 17 Dec · 10:00 AM" — when the job is due. */
export function bookingWhenLabel(booking) {
  const isScheduled = String(booking?.type || '').toUpperCase() === 'SCHEDULED' && booking?.scheduledAt
  const when = new Date(isScheduled ? booking.scheduledAt : booking?.createdAt)
  if (Number.isNaN(when.getTime())) return booking?.timeSlot || ''
  const todayKey = istDateKey(new Date())
  const dayKey = istDateKey(when)
  const dayLabel = dayKey === todayKey
    ? 'Today'
    : when.toLocaleDateString('en-IN', { timeZone: IST, weekday: 'short', day: 'numeric', month: 'short' })
  if (!isScheduled) return `${dayLabel} · Instant`
  const time = when.toLocaleTimeString('en-IN', { timeZone: IST, hour: 'numeric', minute: '2-digit', hour12: true }).toUpperCase()
  return `${dayLabel} · ${time}`
}
