import { useCallback, useEffect, useState } from 'react'
import { Ban, Check, Loader2, Pencil, Plus, Trash2, X } from 'lucide-react'
import { GlassPanel } from '../../components/ui/GlassPanel.jsx'
import { adminCancellationsApi } from '../../api/adminCancellationsApi.js'
import { friendlyMessage } from '../../lib/friendlyError.js'

const AUDIENCE_LABELS = { all: 'Customers & contractors', customer: 'Customers only', contractor: 'Contractors only' }

function formatDateTime(value) {
  if (!value) return '—'
  return new Date(value).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' })
}

// ─── Reasons (what customers / contractors can pick) ───────────────────────
function ReasonsTab({ onChanged }) {
  const [reasons, setReasons] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [newLabel, setNewLabel] = useState('')
  const [newAudience, setNewAudience] = useState('all')
  const [busyId, setBusyId] = useState('')
  const [editId, setEditId] = useState('')
  const [editLabel, setEditLabel] = useState('')

  const load = useCallback(async () => {
    try {
      const res = await adminCancellationsApi.listReasons()
      setReasons(res?.data?.reasons || [])
      setError('')
    } catch (e) {
      setError(friendlyMessage(e, { fallback: 'Could not load the reasons' }))
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => { load() }, [load])

  const run = async (id, fn) => {
    setBusyId(id)
    setError('')
    try {
      await fn()
      await load()
      onChanged?.()
    } catch (e) {
      setError(friendlyMessage(e, { fallback: 'That did not work. Please try again.' }))
    } finally {
      setBusyId('')
    }
  }

  const add = (e) => {
    e.preventDefault()
    if (newLabel.trim().length < 3) return
    run('new', async () => {
      await adminCancellationsApi.createReason({ label: newLabel.trim(), audience: newAudience })
      setNewLabel('')
    })
  }

  const move = (index, dir) => {
    const list = reasons.filter((r) => r.code !== 'OTHER')
    const target = index + dir
    if (target < 0 || target >= list.length) return
    const a = list[index]
    const b = list[target]
    run(a._id, async () => {
      await Promise.all([
        adminCancellationsApi.updateReason(a._id, { sortOrder: b.sortOrder }),
        adminCancellationsApi.updateReason(b._id, { sortOrder: a.sortOrder }),
      ])
    })
  }

  if (loading) return <div className="flex justify-center py-16"><Loader2 className="h-8 w-8 animate-spin text-brand" /></div>

  const normal = reasons.filter((r) => r.code !== 'OTHER')
  const other = reasons.find((r) => r.code === 'OTHER')
  const ordered = [...normal, ...(other ? [other] : [])]

  return (
    <div className="space-y-4">
      <p className="text-sm text-slate-500">
        These are the choices customers and contractors see when they cancel a booking (before a worker accepts). Changes appear in the app straight away.
        &ldquo;Other&rdquo; is built in — it lets them type their own reason.
      </p>

      <form onSubmit={add} className="flex flex-col gap-2 rounded-2xl border border-slate-200 bg-white p-3 sm:flex-row">
        <input
          value={newLabel}
          onChange={(e) => setNewLabel(e.target.value)}
          maxLength={120}
          placeholder="Add a new reason, e.g. “Worker price too high”"
          className="min-w-0 flex-1 rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm outline-none focus:border-brand"
        />
        <select
          value={newAudience}
          onChange={(e) => setNewAudience(e.target.value)}
          className="rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm outline-none"
        >
          {Object.entries(AUDIENCE_LABELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
        </select>
        <button
          type="submit"
          disabled={busyId === 'new' || newLabel.trim().length < 3}
          className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-brand px-4 py-2.5 text-sm font-bold text-white disabled:opacity-50"
        >
          {busyId === 'new' ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plus className="h-4 w-4" />}
          Add reason
        </button>
      </form>

      {error ? <p className="rounded-xl bg-rose-50 px-3.5 py-2.5 text-sm font-semibold text-rose-700">{error}</p> : null}

      <GlassPanel className="overflow-hidden p-0">
        <ul className="divide-y divide-slate-100">
          {ordered.map((r) => {
            const isOther = r.code === 'OTHER'
            const idx = normal.findIndex((x) => x._id === r._id)
            const editing = editId === r._id
            return (
              <li key={r._id} className={`flex flex-wrap items-center gap-3 px-4 py-3 ${r.isActive ? '' : 'bg-slate-50/70'}`}>
                {!isOther ? (
                  <div className="flex flex-col">
                    <button type="button" onClick={() => move(idx, -1)} disabled={idx === 0 || !!busyId} className="px-1 text-xs leading-none text-slate-400 hover:text-slate-700 disabled:opacity-30" aria-label="Move up">▲</button>
                    <button type="button" onClick={() => move(idx, 1)} disabled={idx === normal.length - 1 || !!busyId} className="px-1 text-xs leading-none text-slate-400 hover:text-slate-700 disabled:opacity-30" aria-label="Move down">▼</button>
                  </div>
                ) : <span className="w-4" />}

                <div className="min-w-0 flex-1">
                  {editing ? (
                    <div className="flex gap-2">
                      <input
                        autoFocus
                        value={editLabel}
                        onChange={(e) => setEditLabel(e.target.value)}
                        maxLength={120}
                        className="min-w-0 flex-1 rounded-lg border border-slate-200 px-3 py-1.5 text-sm outline-none focus:border-brand"
                      />
                      <button
                        type="button"
                        onClick={() => run(r._id, async () => { await adminCancellationsApi.updateReason(r._id, { label: editLabel.trim() }); setEditId('') })}
                        className="rounded-lg bg-emerald-600 p-2 text-white" aria-label="Save"
                      ><Check className="h-4 w-4" /></button>
                      <button type="button" onClick={() => setEditId('')} className="rounded-lg border border-slate-200 p-2 text-slate-500" aria-label="Cancel"><X className="h-4 w-4" /></button>
                    </div>
                  ) : (
                    <>
                      <p className={`text-sm font-bold ${r.isActive ? 'text-slate-900' : 'text-slate-400 line-through'}`}>{r.label}</p>
                      <p className="mt-0.5 text-[11px] font-medium text-slate-500">
                        {isOther ? 'Customers type their own reason · built in' : AUDIENCE_LABELS[r.audience]}
                        {' · '}used {r.usedCount} time{r.usedCount === 1 ? '' : 's'}
                      </p>
                    </>
                  )}
                </div>

                {!editing ? (
                  <div className="flex items-center gap-2">
                    {!isOther ? (
                      <select
                        value={r.audience}
                        onChange={(e) => run(r._id, () => adminCancellationsApi.updateReason(r._id, { audience: e.target.value }))}
                        className="rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-xs font-semibold text-slate-600 outline-none"
                        aria-label="Who sees this reason"
                      >
                        {Object.entries(AUDIENCE_LABELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                      </select>
                    ) : null}
                    <button
                      type="button"
                      disabled={isOther || busyId === r._id}
                      onClick={() => run(r._id, () => adminCancellationsApi.updateReason(r._id, { isActive: !r.isActive }))}
                      className={`rounded-full px-3 py-1.5 text-[11px] font-extrabold uppercase tracking-wide ${r.isActive ? 'bg-emerald-100 text-emerald-700' : 'bg-slate-200 text-slate-500'} disabled:opacity-60`}
                      title={isOther ? 'Always on' : r.isActive ? 'Click to hide from the app' : 'Click to show in the app'}
                    >
                      {r.isActive ? 'Shown' : 'Hidden'}
                    </button>
                    <button type="button" onClick={() => { setEditId(r._id); setEditLabel(r.label) }} className="rounded-lg border border-slate-200 p-2 text-slate-500 hover:bg-slate-50" aria-label="Edit"><Pencil className="h-3.5 w-3.5" /></button>
                    {!isOther ? (
                      <button
                        type="button"
                        onClick={() => { if (window.confirm(`Delete “${r.label}”? Past cancellations keep their wording.`)) run(r._id, () => adminCancellationsApi.deleteReason(r._id)) }}
                        className="rounded-lg border border-rose-200 p-2 text-rose-600 hover:bg-rose-50" aria-label="Delete"
                      ><Trash2 className="h-3.5 w-3.5" /></button>
                    ) : null}
                  </div>
                ) : null}
              </li>
            )
          })}
        </ul>
      </GlassPanel>
    </div>
  )
}

// ─── Cancelled bookings ────────────────────────────────────────────────────
function CancelledTab({ refreshKey }) {
  const [data, setData] = useState({ cancellations: [], pagination: { page: 1, pages: 1, total: 0 }, summary: { byReason: [], byRole: {} } })
  const [loading, setLoading] = useState(true)
  const [role, setRole] = useState('all')
  const [reason, setReason] = useState('all')
  const [page, setPage] = useState(1)

  useEffect(() => {
    let alive = true
    setLoading(true)
    adminCancellationsApi
      .listCancellations({ role, reason, page, limit: 15 })
      .then((res) => { if (alive && res?.data) setData(res.data) })
      .catch(() => {})
      .finally(() => { if (alive) setLoading(false) })
    return () => { alive = false }
  }, [role, reason, page, refreshKey])

  const { cancellations, pagination, summary } = data

  return (
    <div className="space-y-4">
      <div className="grid gap-3 sm:grid-cols-3">
        <div className="rounded-2xl border border-slate-200 bg-white p-4">
          <p className="text-xs font-bold uppercase tracking-wider text-slate-500">Total cancelled</p>
          <p className="mt-1 text-2xl font-black text-slate-900">{pagination.total}</p>
        </div>
        <div className="rounded-2xl border border-slate-200 bg-white p-4">
          <p className="text-xs font-bold uppercase tracking-wider text-slate-500">By customers</p>
          <p className="mt-1 text-2xl font-black text-slate-900">{summary.byRole?.customer || 0}</p>
        </div>
        <div className="rounded-2xl border border-slate-200 bg-white p-4">
          <p className="text-xs font-bold uppercase tracking-wider text-slate-500">By contractors</p>
          <p className="mt-1 text-2xl font-black text-slate-900">{summary.byRole?.contractor || 0}</p>
        </div>
      </div>

      {summary.byReason?.length ? (
        <div className="flex flex-wrap gap-2">
          {summary.byReason.map((r) => (
            <button
              key={r.code}
              type="button"
              onClick={() => { setReason(reason === r.code ? 'all' : r.code); setPage(1) }}
              className={`rounded-full px-3 py-1.5 text-xs font-bold ring-1 transition ${reason === r.code ? 'bg-brand text-white ring-brand' : 'bg-white text-slate-700 ring-slate-200 hover:bg-slate-50'}`}
            >
              {r.label || r.code.replace(/_/g, ' ').toLowerCase()} · {r.count}
            </button>
          ))}
        </div>
      ) : null}

      <div className="flex flex-wrap items-center gap-2">
        <select value={role} onChange={(e) => { setRole(e.target.value); setPage(1) }} className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm outline-none">
          <option value="all">Customers &amp; contractors</option>
          <option value="customer">Customers</option>
          <option value="contractor">Contractors</option>
        </select>
        {(role !== 'all' || reason !== 'all') ? (
          <button type="button" onClick={() => { setRole('all'); setReason('all'); setPage(1) }} className="text-xs font-bold text-brand underline">Clear filters</button>
        ) : null}
      </div>

      <GlassPanel className="overflow-hidden p-0">
        {loading ? (
          <div className="flex justify-center py-14"><Loader2 className="h-7 w-7 animate-spin text-brand" /></div>
        ) : cancellations.length === 0 ? (
          <div className="flex flex-col items-center gap-2 py-14 text-center text-slate-500">
            <Ban className="h-8 w-8 text-slate-300" />
            <p className="text-sm font-semibold">No cancelled bookings yet</p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[820px] text-left text-sm">
              <thead className="border-b border-slate-100 bg-slate-50/80 text-[11px] font-bold uppercase tracking-wider text-slate-500">
                <tr>
                  <th className="px-4 py-3">Cancelled by</th>
                  <th className="px-4 py-3">Service</th>
                  <th className="px-4 py-3">Reason</th>
                  <th className="px-4 py-3">When</th>
                  <th className="px-4 py-3 text-right">Amount</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 bg-white">
                {cancellations.map((b) => {
                  const c = b.cancellation || {}
                  const service = b.contractorInfo?.services?.length
                    ? b.contractorInfo.services.map((s) => s.serviceId?.name).filter(Boolean).join(', ')
                    : b.serviceId?.name
                  const reasonText = c.reasonCode === 'OTHER' ? (c.reasonText || 'Other') : (c.reasonLabel || c.reasonCode?.replace(/_/g, ' ').toLowerCase() || '—')
                  return (
                    <tr key={b._id} className="align-top">
                      <td className="px-4 py-3">
                        <p className="font-bold text-slate-900">{b.userId?.fullName || 'Unknown'}</p>
                        <p className="text-xs text-slate-500">{b.userId?.phone ? `+91 ${b.userId.phone}` : ''}</p>
                        <span className={`mt-1 inline-flex rounded-full px-2 py-0.5 text-[10px] font-extrabold uppercase ${c.cancelledByRole === 'contractor' ? 'bg-blue-100 text-blue-700' : 'bg-slate-100 text-slate-600'}`}>
                          {c.cancelledByRole === 'system' ? 'Auto · worker no-show' : (c.cancelledByRole || 'customer')}
                        </span>
                      </td>
                      <td className="px-4 py-3">
                        <p className="font-semibold text-slate-800">{service || '—'}</p>
                        <p className="font-mono text-[11px] text-slate-400">#{String(b._id).slice(-6).toUpperCase()} · {b.type}</p>
                      </td>
                      <td className="max-w-[18rem] px-4 py-3">
                        <p className="font-semibold text-slate-800">{reasonText}</p>
                        {c.reasonCode === 'OTHER' ? <span className="mt-0.5 inline-block rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-bold text-slate-500">typed by user</span> : null}
                        {c.refundNote ? <p className="mt-1 text-[11px] font-bold text-amber-700">⚠ {c.refundNote}</p> : null}
                      </td>
                      <td className="whitespace-nowrap px-4 py-3 text-xs font-medium text-slate-600">{formatDateTime(c.cancelledAt)}</td>
                      <td className="whitespace-nowrap px-4 py-3 text-right font-bold text-slate-900">₹{Math.round(b.totalAmount || 0).toLocaleString('en-IN')}</td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        )}
      </GlassPanel>

      {pagination.pages > 1 ? (
        <div className="flex items-center justify-between text-sm text-slate-500">
          <span>Page {pagination.page} of {pagination.pages} ({pagination.total} total)</span>
          <div className="flex gap-2">
            <button disabled={page <= 1} onClick={() => setPage((p) => p - 1)} className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 disabled:opacity-40">Prev</button>
            <button disabled={page >= pagination.pages} onClick={() => setPage((p) => p + 1)} className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 disabled:opacity-40">Next</button>
          </div>
        </div>
      ) : null}
    </div>
  )
}

export function AdminCancellationsPage() {
  const [tab, setTab] = useState('cancelled')
  const [refreshKey, setRefreshKey] = useState(0)

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-slate-900">Booking cancellations</h1>
        <p className="mt-1 text-sm text-slate-500">See who cancelled a booking and why, and choose the reasons customers and contractors can pick.</p>
      </div>
      <div className="flex border-b border-slate-200">
        {[['cancelled', 'Cancelled bookings'], ['reasons', 'Cancellation reasons']].map(([id, label]) => (
          <button
            key={id}
            type="button"
            onClick={() => setTab(id)}
            className={`px-4 py-2 text-sm font-medium ${tab === id ? 'border-b-2 border-brand text-brand' : 'text-slate-500 hover:text-slate-700'}`}
          >
            {label}
          </button>
        ))}
      </div>
      {tab === 'cancelled' ? <CancelledTab refreshKey={refreshKey} /> : <ReasonsTab onChanged={() => setRefreshKey((k) => k + 1)} />}
    </div>
  )
}
