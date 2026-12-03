import { useCallback, useEffect, useState } from 'react'
import { ChevronLeft, ChevronRight, FileText, Search, Users, X } from 'lucide-react'
import { GlassPanel } from '../../../components/ui/GlassPanel.jsx'
import { adminWalletsApi } from '../../../api/adminWalletsApi.js'
import { ApiError } from '../../../api/http.js'
import { useSocket } from '../../../context/SocketContext.jsx'
import { formatRupees } from '../../../lib/walletLabels.js'
import { LabourWalletStatementModal } from './LabourWalletStatementModal.jsx'

const FILTERS = [
  { id: 'all', label: 'All' },
  { id: 'dues', label: 'Owe us' },
  { id: 'low', label: 'Low wallet' },
  { id: 'recharged', label: 'Added money' },
]

/** Every labourer's wallet: balance, recharge credit, dues — with their statement */
export function LabourWalletsPanel({ onStatsChange, showStats = true }) {
  const [searchInput, setSearchInput] = useState('')
  const [search, setSearch] = useState('')
  const [filter, setFilter] = useState('all')
  const [page, setPage] = useState(1)
  const [data, setData] = useState(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [statementFor, setStatementFor] = useState(null)
  const socket = useSocket()

  useEffect(() => {
    const t = window.setTimeout(() => setSearch(searchInput.trim()), 350)
    return () => window.clearTimeout(t)
  }, [searchInput])

  const load = useCallback(async (silent = false) => {
    if (!silent) setLoading(true)
    setError('')
    try {
      const res = await adminWalletsApi.getLabourWallets({ search, filter, page, limit: 10 })
      setData(res.data)
      if (res.data?.stats) {
        onStatsChange?.(res.data.stats)
      }
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'Could not load labour wallets')
    } finally {
      if (!silent) setLoading(false)
    }
  }, [search, filter, page, onStatsChange])

  useEffect(() => {
    load()
  }, [load])

  useEffect(() => {
    if (!socket) return
    const handleLiveRefresh = () => {
      load(true)
    }
    socket.on('ADMIN_WALLETS_UPDATED', handleLiveRefresh)
    socket.on('ADMIN_BOOKINGS_UPDATED', handleLiveRefresh)
    socket.on('WITHDRAWAL_REQUEST_CREATED', handleLiveRefresh)
    socket.on('WITHDRAWAL_STATUS_UPDATE', handleLiveRefresh)
    socket.on('CASH_SETTINGS_UPDATED', handleLiveRefresh)
    return () => {
      socket.off('ADMIN_WALLETS_UPDATED', handleLiveRefresh)
      socket.off('ADMIN_BOOKINGS_UPDATED', handleLiveRefresh)
      socket.off('WITHDRAWAL_REQUEST_CREATED', handleLiveRefresh)
      socket.off('WITHDRAWAL_STATUS_UPDATE', handleLiveRefresh)
      socket.off('CASH_SETTINGS_UPDATED', handleLiveRefresh)
    }
  }, [socket, load])

  useEffect(() => {
    const handleVisibility = () => {
      if (document.visibilityState === 'visible') {
        load(true)
      }
    }
    document.addEventListener('visibilitychange', handleVisibility)
    return () => document.removeEventListener('visibilitychange', handleVisibility)
  }, [load])

  const stats = data?.stats
  const items = data?.items ?? []

  return (
    <GlassPanel className="overflow-hidden p-0 border border-slate-200/80 shadow-sm">
      <div className="space-y-4 border-b border-slate-100 bg-white p-5 sm:p-6">
        <div className="flex flex-col justify-between gap-4 lg:flex-row lg:items-center">
          <div className="flex items-center gap-3">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-slate-100 text-slate-700">
              <Users className="h-4 w-4" aria-hidden />
            </span>
            <div>
              <h2 className="text-base font-extrabold text-slate-900">Labour Wallets</h2>
              <p className="text-xs font-medium text-slate-500">Balances, prepaid cash-job credit, dues &amp; cash booking eligibility</p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <div className="relative w-full sm:w-64">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                placeholder="Search name or mobile…"
                value={searchInput}
                onChange={(e) => {
                  setSearchInput(e.target.value)
                  setPage(1)
                }}
                className="w-full rounded-xl border border-slate-200 bg-slate-50/60 py-2 pl-9 pr-8 text-xs font-medium text-slate-800 placeholder:text-slate-400 focus:border-brand focus:bg-white focus:outline-none focus:ring-2 focus:ring-brand/20"
              />
              {searchInput ? (
                <button
                  type="button"
                  onClick={() => {
                    setSearchInput('')
                    setPage(1)
                  }}
                  aria-label="Clear search"
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              ) : null}
            </div>

            <div className="inline-flex items-center gap-1 overflow-x-auto rounded-xl bg-slate-100 p-1">
              {FILTERS.map((f) => (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => {
                    setFilter(f.id)
                    setPage(1)
                  }}
                  className={`whitespace-nowrap rounded-lg px-3 py-1.5 text-xs font-bold transition-all ${
                    filter === f.id ? 'bg-white text-brand shadow-xs' : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {f.label}
                </button>
              ))}
            </div>
          </div>
        </div>

        {showStats && stats ? (
          <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
            {[
              ['Money added by labourers', formatRupees(stats.rechargeHeld)],
              ['Total owed to us', formatRupees(stats.outstandingDues)],
              ['Labourers who owe us', stats.inDues],
              ['Not shown cash bookings', stats.cannotTakeCash],
            ].map(([label, value]) => (
              <div key={label} className="rounded-xl border border-slate-100 bg-slate-50/70 px-4 py-3">
                <p className="text-[11px] font-bold uppercase tracking-wide text-slate-500">{label}</p>
                <p className="mt-1 text-lg font-extrabold tabular-nums text-slate-900">{value}</p>
              </div>
            ))}
          </div>
        ) : null}
      </div>

      {error ? <p className="border-b border-rose-100 bg-rose-50 px-6 py-3 text-xs font-semibold text-rose-700">{error}</p> : null}

      {loading && !data ? (
        <div className="flex justify-center py-16">
          <div className="h-8 w-8 animate-spin rounded-full border-2 border-slate-200 border-t-brand"></div>
        </div>
      ) : items.length === 0 ? (
        <div className="flex flex-col items-center justify-center py-16 px-4 text-center">
          <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-slate-100 text-slate-400 mb-3">
            <Users className="h-6 w-6" aria-hidden />
          </span>
          <p className="text-sm font-bold text-slate-700">No labour wallets match this filter</p>
          <p className="mt-1 text-xs text-slate-500">Try clearing the search query or switching tabs.</p>
        </div>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[820px] border-collapse text-left">
            <thead>
              <tr className="border-b border-slate-200/80 bg-slate-50/80 text-[11px] font-bold uppercase tracking-wider text-slate-500">
                <th className="px-5 py-3.5">Labour</th>
                <th className="px-4 py-3.5 text-right">Net Balance</th>
                <th className="px-4 py-3.5 text-right">Added / Withdraw</th>
                <th className="px-4 py-3.5 text-right">Owes Us</th>
                <th className="px-4 py-3.5 text-right">Cash Activity</th>
                <th className="px-4 py-3.5 text-right">Fees Taken</th>
                <th className="px-4 py-3.5 text-center" title="Receiving: gets cash bookings · Add money: wallet too low for cash bookings · Stopped: owes maximum allowed, gets no bookings">
                  Cash Status
                </th>
                <th className="px-5 py-3.5 text-right">Statement</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 bg-white">
              {items.map((u) => {
                const s = u.summary
                const blocked = s.outstandingDues > 0 && s.outstandingDues >= (data.labourCashLimit ?? Infinity)
                const canTakeCash = !data.cashRuleEnabled || s.balance > (data.minBalance ?? 0)
                const c = u.cash || {}
                const initial = (u.fullName || 'L').trim().charAt(0).toUpperCase()
                return (
                  <tr key={u._id} className="transition-colors hover:bg-slate-50/70">
                    <td className="px-5 py-3.5">
                      <div className="flex items-center gap-3">
                        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-brand/10 text-xs font-extrabold text-brand">
                          {initial}
                        </span>
                        <div className="min-w-0">
                          <p className="truncate text-sm font-bold text-slate-900">{u.fullName || 'Unnamed Labour'}</p>
                          <p className="font-mono text-xs text-slate-500">+91 {u.phone}</p>
                        </div>
                      </div>
                    </td>
                    <td className={`px-4 py-3.5 text-right font-mono text-sm font-black tabular-nums ${s.balance < 0 ? 'text-rose-600' : 'text-slate-900'}`}>
                      {formatRupees(s.balance)}
                    </td>
                    <td className="px-4 py-3.5 text-right font-mono text-xs tabular-nums">
                      <div className="font-bold text-slate-700">{formatRupees(s.rechargeBalance)} added</div>
                      <div className="text-[11px] font-semibold text-emerald-700">{formatRupees(s.withdrawable)} withdraw</div>
                    </td>
                    <td className="px-4 py-3.5 text-right font-mono text-sm tabular-nums">
                      {s.outstandingDues > 0 ? (
                        <span className="inline-flex rounded-lg bg-rose-50 px-2 py-0.5 font-bold text-rose-700 ring-1 ring-rose-200/70">
                          {formatRupees(s.outstandingDues)}
                        </span>
                      ) : (
                        <span className="text-slate-300">—</span>
                      )}
                    </td>
                    <td className="px-4 py-3.5 text-right text-xs tabular-nums">
                      <div className="font-bold text-slate-800">{c.jobs ?? 0} {c.jobs === 1 ? 'job' : 'jobs'}</div>
                      <div className="font-mono text-[11px] text-slate-500">{formatRupees(c.collected ?? 0)} cash</div>
                      {c.pendingJobs ? (
                        <span className="mt-0.5 inline-block text-[10px] font-bold text-amber-600">
                          {c.pendingJobs} unpaid
                        </span>
                      ) : null}
                    </td>
                    <td className="px-4 py-3.5 text-right font-mono text-sm font-bold text-slate-700 tabular-nums">
                      {formatRupees(c.feesCharged ?? 0)}
                    </td>
                    <td className="px-4 py-3.5 text-center">
                      <span
                        className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-bold ring-1 ${
                          blocked
                            ? 'bg-rose-50 text-rose-700 ring-rose-200'
                            : !canTakeCash
                              ? 'bg-amber-50 text-amber-800 ring-amber-200'
                              : 'bg-emerald-50 text-emerald-700 ring-emerald-200'
                        }`}
                      >
                        <span
                          className={`h-1.5 w-1.5 rounded-full ${
                            blocked ? 'bg-rose-500' : !canTakeCash ? 'bg-amber-500' : 'bg-emerald-500'
                          }`}
                        />
                        {blocked ? 'Stopped' : !canTakeCash ? 'Add money' : 'Receiving'}
                      </span>
                    </td>
                    <td className="px-5 py-3.5 text-right">
                      <button
                        type="button"
                        onClick={() => setStatementFor(u._id)}
                        className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-bold text-slate-700 shadow-2xs transition hover:border-brand/40 hover:bg-brand/5 hover:text-brand"
                      >
                        <FileText className="size-3.5" /> View
                      </button>
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      )}

      {(data?.pages ?? 1) > 1 ? (
        <div className="flex items-center justify-between border-t border-slate-100 bg-slate-50/50 px-5 py-3.5">
          <p className="text-xs font-medium text-slate-500">
            Page <span className="font-bold text-slate-800">{page}</span> of <span className="font-bold text-slate-800">{data.pages}</span>
          </p>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              disabled={page === 1 || loading}
              className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-bold text-slate-700 transition hover:bg-slate-50 disabled:opacity-45"
            >
              <ChevronLeft className="h-3.5 w-3.5" /> Prev
            </button>
            <button
              type="button"
              onClick={() => setPage((p) => Math.min(data.pages, p + 1))}
              disabled={page === data.pages || loading}
              className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-bold text-slate-700 transition hover:bg-slate-50 disabled:opacity-45"
            >
              Next <ChevronRight className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      ) : null}

      {statementFor ? <LabourWalletStatementModal userId={statementFor} onClose={() => setStatementFor(null)} /> : null}
    </GlassPanel>
  )
}
