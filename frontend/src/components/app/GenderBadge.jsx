const LABELS = { male: 'Male', female: 'Female', other: 'Other' }

/** Small pill showing a worker's gender on booking screens; renders nothing when it isn't set. */
export function GenderBadge({ gender, className = '' }) {
  const label = LABELS[String(gender || '').toLowerCase()]
  if (!label) return null
  return (
    <span className={`inline-flex items-center rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-slate-600 ${className}`}>
      {label}
    </span>
  )
}

export const genderText = (gender) => LABELS[String(gender || '').toLowerCase()] || ''
