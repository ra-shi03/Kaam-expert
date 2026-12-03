import { useState, useEffect, useCallback } from 'react'
import {
  AlertTriangle,
  Banknote,
  Calendar,
  ChevronLeft,
  ChevronRight,
  Landmark,
  RefreshCw,
  Search,
  ShieldAlert,
  SlidersHorizontal,
  Users,
  Wallet,
  X,
} from 'lucide-react'
import { GlassPanel } from '../../components/ui/GlassPanel.jsx'
import { adminSettingsApi } from '../../api/adminSettingsApi.js'
import { adminBookingsApi } from '../../api/adminBookingsApi.js'
import { adminWalletsApi } from '../../api/adminWalletsApi.js'
import { useSocket } from '../../context/SocketContext.jsx'
import { formatRupees } from '../../lib/walletLabels.js'
import { CashWalletRulesCard } from './components/CashWalletRulesCard.jsx'
import { LabourWalletsPanel } from './components/LabourWalletsPanel.jsx'

export function AdminCashManagementPage() {
  const [settings, setSettings] = useState(null)
  const [loading, setLoading] = useState(true)
  const [walletStats, setWalletStats] = useState(null)
  const [activeTab, setActiveTab] = useState('cash_flow')

  // Bookings state
  const [bookings, setBookings] = useState([])
  const [loadingBookings, setLoadingBookings] = useState(true)
  const [refreshing, setRefreshing] = useState(false)
  const [settlementFilter, setSettlementFilter] = useState('ALL')
  const [page, setPage] = useState(1)
  const [totalPages, setTotalPages] = useState(1)
  const [totalBookings, setTotalBookings] = useState(0)
  const [searchTerm, setSearchTerm] = useState('')
  const [startDate, setStartDate] = useState('')
  const [endDate, setEndDate] = useState('')

  const socket = useSocket()

  const fetchSettings = useCallback(async () => {
    try {
      const res = await adminSettingsApi.getSettings()
      const data = res.data?.settings
      if (data) {
        setSettings(data)
      }
    } catch (err) {
      console.error('Failed to load settings:', err)
    }
  }, [])

  const fetchBookings = useCallback(async (silent = false) => {
    if (!silent) setLoadingBookings(true)
    try {
      const res = await adminBookingsApi.getAllBookings({
        paymentMethod: 'CASH',
        adminSettlementStatus: settlementFilter,
        search: searchTerm,
        startDate,
        endDate,
        page,
        limit: 10,
      })
      if (res.data) {
        const total = res.data.pagination?.total || 0
        setBookings(res.data.bookings || [])
        setTotalBookings(total)
        setTotalPages(Math.ceil(total / 10) || 1)
      }
    } catch (err) {
      console.error('Failed to load bookings:', err)
    } finally {
      if (!silent) setLoadingBookings(false)
    }
  }, [settlementFilter, searchTerm, startDate, endDate, page])

  const fetchWalletStats = useCallback(async () => {
    try {
      const res = await adminWalletsApi.getLabourWallets({ page: 1, limit: 1 })
      if (res.data?.stats) {
        setWalletStats(res.data.stats)
      }
    } catch (err) {
      console.error('Failed to load wallet stats:', err)
    }
  }, [])

  useEffect(() => {
    Promise.all([fetchSettings(), fetchBookings(), fetchWalletStats()]).then(() => setLoading(false))
  }, [])

  useEffect(() => {
    if (!loading) {
      const delay = setTimeout(() => {
        fetchBookings()
      }, 300)
      return () => clearTimeout(delay)
    }
  }, [settlementFilter, page, searchTerm, startDate, endDate, fetchBookings])

  useEffect(() => {
    if (!socket) return
    const handleBookingsRefresh = () => {
      fetchBookings(true)
      fetchWalletStats()
    }
    const handleSettingsRefresh = () => {
      fetchSettings()
      fetchWalletStats()
    }
    socket.on('ADMIN_BOOKINGS_UPDATED', handleBookingsRefresh)
    socket.on('ADMIN_WALLETS_UPDATED', handleBookingsRefresh)
    socket.on('WITHDRAWAL_REQUEST_CREATED', handleBookingsRefresh)
    socket.on('WITHDRAWAL_STATUS_UPDATE', handleBookingsRefresh)
    socket.on('CASH_SETTINGS_UPDATED', handleSettingsRefresh)
    return () => {
      socket.off('ADMIN_BOOKINGS_UPDATED', handleBookingsRefresh)
      socket.off('ADMIN_WALLETS_UPDATED', handleBookingsRefresh)
      socket.off('WITHDRAWAL_REQUEST_CREATED', handleBookingsRefresh)
      socket.off('WITHDRAWAL_STATUS_UPDATE', handleBookingsRefresh)
      socket.off('CASH_SETTINGS_UPDATED', handleSettingsRefresh)
    }
  }, [socket, fetchBookings, fetchSettings, fetchWalletStats])

  useEffect(() => {
    const handleVisibility = () => {
      if (document.visibilityState === 'visible') {
        fetchBookings(true)
        fetchSettings()
        fetchWalletStats()
      }
    }
    document.addEventListener('visibilitychange', handleVisibility)
    return () => document.removeEventListener('visibilitychange', handleVisibility)
  }, [fetchBookings, fetchSettings, fetchWalletStats])

  const handleManualRefresh = async () => {
    setRefreshing(true)
    await Promise.all([fetchSettings(), fetchBookings(true), fetchWalletStats()])
    setRefreshing(false)
  }

  const hasActiveFilters = Boolean(searchTerm || startDate || endDate || settlementFilter !== 'ALL')

  const clearFilters = () => {
    setSearchTerm('')
    setStartDate('')
    setEndDate('')
    setSettlementFilter('ALL')
    setPage(1)
  }

  return (
    <div className="max-w-7xl mx-auto space-y-6 pb-20">
      {/* Page Header */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-center gap-3.5">
          <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-linear-to-br from-brand to-blue-700 text-white shadow-md shadow-brand/20">
            <Landmark className="h-5 w-5" aria-hidden />
          </span>
          <div>
            <div className="flex items-center gap-2.5">
              <h1 className="text-2xl font-black tracking-tight text-slate-900">Cash Management</h1>
              <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 px-2.5 py-0.5 text-[11px] font-bold text-emerald-700 ring-1 ring-emerald-200/80">
                <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-emerald-500" />
                Live sync
              </span>
            </div>
            <p className="text-sm font-medium text-slate-500">
              Monitor cash bookings, platform fee collection &amp; worker wallet risk limits
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={handleManualRefresh}
          disabled={refreshing}
          className="inline-flex items-center gap-2 self-start sm:self-auto rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-bold text-slate-700 shadow-2xs transition hover:bg-slate-50 disabled:opacity-60"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? 'animate-spin' : ''}`} aria-hidden />
          Refresh
        </button>
      </div>

      {/* Top KPI Cards */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <div className="rounded-2xl border border-blue-100 bg-linear-to-br from-blue-50/80 to-white p-5 shadow-2xs">
          <div className="flex items-center justify-between">
            <p className="text-xs font-bold uppercase tracking-wider text-blue-800/75">Prepaid Recharge Held</p>
            <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-blue-100 text-blue-700">
              <Wallet className="h-4 w-4" aria-hidden />
            </span>
          </div>
          <p className="mt-2.5 font-mono text-2xl font-black tabular-nums text-slate-900">
            {walletStats ? formatRupees(walletStats.rechargeHeld) : <span className="inline-block h-7 w-24 animate-pulse rounded bg-slate-200/70" />}
          </p>
          <p className="mt-1 text-[11px] font-medium text-slate-500">Available across worker recharge buckets</p>
        </div>

        <div className="rounded-2xl border border-rose-100 bg-linear-to-br from-rose-50/75 to-white p-5 shadow-2xs">
          <div className="flex items-center justify-between">
            <p className="text-xs font-bold uppercase tracking-wider text-rose-800/75">Total Owed to Us</p>
            <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-rose-100 text-rose-700">
              <AlertTriangle className="h-4 w-4" aria-hidden />
            </span>
          </div>
          <p className="mt-2.5 font-mono text-2xl font-black tabular-nums text-rose-700">
            {walletStats ? formatRupees(walletStats.outstandingDues) : <span className="inline-block h-7 w-24 animate-pulse rounded bg-slate-200/70" />}
          </p>
          <p className="mt-1 text-[11px] font-medium text-slate-500">Uncovered cash-job platform fees</p>
        </div>

        <div className="rounded-2xl border border-amber-100 bg-linear-to-br from-amber-50/75 to-white p-5 shadow-2xs">
          <div className="flex items-center justify-between">
            <p className="text-xs font-bold uppercase tracking-wider text-amber-800/75">Workers in Dues</p>
            <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-amber-100 text-amber-700">
              <Users className="h-4 w-4" aria-hidden />
            </span>
          </div>
          <p className="mt-2.5 font-mono text-2xl font-black tabular-nums text-slate-900">
            {walletStats ? walletStats.inDues : <span className="inline-block h-7 w-14 animate-pulse rounded bg-slate-200/70" />}
          </p>
          <p className="mt-1 text-[11px] font-medium text-slate-500">Accounts currently carrying negative balance</p>
        </div>

        <div className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-2xs">
          <div className="flex items-center justify-between">
            <p className="text-xs font-bold uppercase tracking-wider text-slate-500">Cash Jobs Restricted</p>
            <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-slate-100 text-slate-700">
              <ShieldAlert className="h-4 w-4" aria-hidden />
            </span>
          </div>
          <p className="mt-2.5 font-mono text-2xl font-black tabular-nums text-slate-900">
            {walletStats ? walletStats.cannotTakeCash : <span className="inline-block h-7 w-14 animate-pulse rounded bg-slate-200/70" />}
          </p>
          <p className="mt-1 text-[11px] font-medium text-slate-500">
            {walletStats?.blocked ? `${walletStats.blocked} fully blocked at dues limit` : 'Below required wallet buffer'}
          </p>
        </div>
      </div>

      {loading ? (
        <div className="flex items-center justify-center py-20">
          <div className="h-8 w-8 animate-spin rounded-full border-2 border-slate-200 border-t-brand"></div>
        </div>
      ) : (
        <div className="space-y-5">
          {/* Segmented Section Tabs + Active Rule Summary */}
          <div className="flex flex-col gap-3 rounded-2xl border border-slate-200/80 bg-white p-2.5 shadow-2xs lg:flex-row lg:items-center lg:justify-between">
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={() => setActiveTab('cash_flow')}
                className={`inline-flex items-center gap-2 rounded-xl px-4 py-2 text-xs font-extrabold transition ${
                  activeTab === 'cash_flow'
                    ? 'bg-brand text-white shadow-sm shadow-brand/20'
                    : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                }`}
              >
                <Banknote className="h-4 w-4" aria-hidden />
                <span>Cash Flow Details</span>
                <span
                  className={`rounded-full px-2 py-0.5 text-[10px] font-bold tabular-nums ${
                    activeTab === 'cash_flow' ? 'bg-white/20 text-white' : 'bg-slate-100 text-slate-600'
                  }`}
                >
                  {totalBookings}
                </span>
              </button>

              <button
                type="button"
                onClick={() => setActiveTab('wallets')}
                className={`inline-flex items-center gap-2 rounded-xl px-4 py-2 text-xs font-extrabold transition ${
                  activeTab === 'wallets'
                    ? 'bg-brand text-white shadow-sm shadow-brand/20'
                    : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                }`}
              >
                <Users className="h-4 w-4" aria-hidden />
                <span>Labour Wallets</span>
                {walletStats?.inDues > 0 ? (
                  <span
                    className={`rounded-full px-2 py-0.5 text-[10px] font-bold tabular-nums ${
                      activeTab === 'wallets' ? 'bg-rose-400/30 text-white' : 'bg-rose-100 text-rose-700'
                    }`}
                  >
                    {walletStats.inDues} dues
                  </span>
                ) : null}
              </button>

              <button
                type="button"
                onClick={() => setActiveTab('rules')}
                className={`inline-flex items-center gap-2 rounded-xl px-4 py-2 text-xs font-extrabold transition ${
                  activeTab === 'rules'
                    ? 'bg-brand text-white shadow-sm shadow-brand/20'
                    : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                }`}
              >
                <SlidersHorizontal className="h-4 w-4" aria-hidden />
                <span>Wallet Rules</span>
                <span
                  className={`h-2 w-2 rounded-full ${
                    settings?.cashWallet?.isEnabled ?? true ? 'bg-emerald-400' : 'bg-amber-400'
                  }`}
                />
              </button>
            </div>

            {settings ? (
              <button
                type="button"
                onClick={() => setActiveTab('rules')}
                className="inline-flex flex-wrap items-center gap-2 self-start lg:self-auto rounded-xl border border-slate-200/80 bg-slate-50/80 px-3 py-1.5 text-[11px] font-semibold text-slate-600 transition hover:border-brand/30 hover:bg-blue-50/50"
              >
                <span className={`h-1.5 w-1.5 rounded-full ${settings.cashWallet?.isEnabled ?? true ? 'bg-emerald-500' : 'bg-amber-500'}`} />
                <span>
                  Buffer <strong>₹{Number(settings.cashWallet?.minBalance ?? 0).toLocaleString('en-IN')}</strong>
                </span>
                <span className="text-slate-300">·</span>
                <span>
                  Max owe <strong>₹{Number(settings.labourCashLimit ?? 500).toLocaleString('en-IN')}</strong>
                </span>
                <span className="text-slate-300">·</span>
                <span>
                  Top-up <strong>₹{Number(settings.cashWallet?.minRecharge ?? 100).toLocaleString('en-IN')}–₹{Number(settings.cashWallet?.maxRecharge ?? 10000).toLocaleString('en-IN')}</strong>
                </span>
              </button>
            ) : null}
          </div>

          {activeTab === 'cash_flow' ? (
            <GlassPanel className="flex flex-col overflow-hidden border border-slate-200/80 p-0 shadow-sm">
              <div className="border-b border-slate-100 bg-white p-5 sm:p-6">
                <div className="mb-4 flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
                  <div className="flex items-center gap-3">
                    <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-emerald-50 text-emerald-700">
                      <Banknote className="h-4 w-4" aria-hidden />
                    </span>
                    <div>
                      <h2 className="text-base font-extrabold text-slate-900">Cash Flow Details</h2>
                      <p className="text-xs font-medium text-slate-500">
                        All cash bookings and whether the platform fee has been recovered
                      </p>
                    </div>
                  </div>

                  <div className="inline-flex items-center gap-1 overflow-x-auto rounded-xl bg-slate-100 p-1">
                    {['ALL', 'PENDING', 'SETTLED'].map((status) => (
                      <button
                        key={status}
                        type="button"
                        onClick={() => {
                          setPage(1)
                          setSettlementFilter(status)
                        }}
                        className={`whitespace-nowrap rounded-lg px-3.5 py-1.5 text-xs font-bold transition-all ${
                          settlementFilter === status ? 'bg-white text-brand shadow-xs' : 'text-slate-600 hover:text-slate-900'
                        }`}
                      >
                        {status === 'ALL' ? 'All' : status === 'PENDING' ? 'Fee pending' : 'Fee collected'}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="flex flex-col gap-3 rounded-xl border border-slate-100 bg-slate-50/70 p-3 sm:flex-row sm:items-center">
                  <div className="relative flex-1">
                    <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                    <input
                      type="text"
                      placeholder="Search by labourer or booking ID…"
                      value={searchTerm}
                      onChange={(e) => {
                        setPage(1)
                        setSearchTerm(e.target.value)
                      }}
                      className="w-full rounded-lg border border-slate-200 bg-white py-2 pl-9 pr-8 text-xs font-medium text-slate-800 placeholder:text-slate-400 focus:border-brand focus:outline-none focus:ring-2 focus:ring-brand/20"
                    />
                    {searchTerm ? (
                      <button
                        type="button"
                        onClick={() => {
                          setPage(1)
                          setSearchTerm('')
                        }}
                        aria-label="Clear search"
                        className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700"
                      >
                        <X className="h-3.5 w-3.5" />
                      </button>
                    ) : null}
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <div className="relative">
                      <Calendar className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
                      <input
                        type="date"
                        aria-label="From date"
                        value={startDate}
                        onChange={(e) => {
                          setPage(1)
                          setStartDate(e.target.value)
                        }}
                        className="rounded-lg border border-slate-200 bg-white py-2 pl-8 pr-2.5 text-xs font-medium text-slate-600 focus:border-brand focus:outline-none focus:ring-2 focus:ring-brand/20"
                      />
                    </div>
                    <span className="text-xs font-semibold text-slate-400">to</span>
                    <input
                      type="date"
                      aria-label="To date"
                      value={endDate}
                      onChange={(e) => {
                        setPage(1)
                        setEndDate(e.target.value)
                      }}
                      className="rounded-lg border border-slate-200 bg-white px-2.5 py-2 text-xs font-medium text-slate-600 focus:border-brand focus:outline-none focus:ring-2 focus:ring-brand/20"
                    />
                    {hasActiveFilters ? (
                      <button
                        type="button"
                        onClick={clearFilters}
                        className="rounded-lg px-2.5 py-2 text-xs font-bold text-slate-500 transition hover:bg-white hover:text-slate-800"
                      >
                        Clear
                      </button>
                    ) : null}
                  </div>
                </div>
              </div>

              <div>
                {loadingBookings ? (
                  <div className="flex justify-center py-16">
                    <div className="h-8 w-8 animate-spin rounded-full border-2 border-slate-200 border-t-brand"></div>
                  </div>
                ) : bookings.length === 0 ? (
                  <div className="flex flex-col items-center justify-center px-4 py-16 text-center">
                    <span className="mb-3 flex h-12 w-12 items-center justify-center rounded-2xl bg-slate-100 text-slate-400">
                      <Banknote className="h-6 w-6" aria-hidden />
                    </span>
                    <p className="text-sm font-bold text-slate-700">No cash bookings found</p>
                    <p className="mt-1 text-xs text-slate-500">
                      {hasActiveFilters ? 'No cash bookings match your active filters.' : 'New cash bookings will appear here automatically.'}
                    </p>
                  </div>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full min-w-[680px] border-collapse text-left">
                      <thead>
                        <tr className="border-b border-slate-200/80 bg-slate-50/80 text-[11px] font-bold uppercase tracking-wider text-slate-500">
                          <th className="px-5 py-3.5">Booking</th>
                          <th className="px-4 py-3.5">Labour</th>
                          <th className="px-4 py-3.5">Service</th>
                          <th className="px-4 py-3.5 text-right">Customer Paid</th>
                          <th className="px-4 py-3.5 text-right" title="Taken from the labourer’s wallet once the customer confirms they paid cash">
                            Service Fee
                          </th>
                          <th className="px-5 py-3.5 text-center">Settlement</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 bg-white">
                        {bookings.map((booking) => {
                          const adminDues = (booking.platformFee || 0) + (booking.commissionAmount || 0) + (booking.taxes || 0)
                          const paid = booking.paymentStatus === 'PAID'
                          const settled = booking.adminSettlementStatus === 'SETTLED'
                          return (
                            <tr key={booking._id} className="transition-colors hover:bg-slate-50/70">
                              <td className="px-5 py-3.5 align-middle">
                                <span className="inline-flex rounded-md bg-slate-100 px-2 py-0.5 font-mono text-xs font-extrabold text-slate-800">
                                  #{booking._id.slice(-6).toUpperCase()}
                                </span>
                                <div className="mt-1 text-[11px] font-medium text-slate-500">
                                  {new Date(booking.createdAt).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' })}
                                </div>
                              </td>
                              <td className="px-4 py-3.5 align-middle">
                                {!booking.laborId && booking.assignments?.length > 0 ? (
                                  <div className="space-y-1">
                                    {booking.assignments.map((a) => (
                                      <div key={a._id || a.labourId?._id} className="text-xs">
                                        <span className="font-bold text-slate-900">{a.labourId?.fullName || 'Labour'}</span>
                                        {a.labourId?.phone ? <span className="block font-mono text-[11px] text-slate-500">+91 {a.labourId.phone}</span> : null}
                                      </div>
                                    ))}
                                  </div>
                                ) : booking.laborId ? (
                                  <div className="flex items-center gap-2.5">
                                    {booking.laborId.profileImageUrl ? (
                                      <img src={booking.laborId.profileImageUrl} alt="" className="h-8 w-8 rounded-full bg-slate-100 object-cover" />
                                    ) : (
                                      <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-brand/10 text-xs font-extrabold text-brand">
                                        {booking.laborId.fullName?.charAt(0) || 'L'}
                                      </div>
                                    )}
                                    <div className="min-w-0">
                                      <div className="truncate text-sm font-bold text-slate-900">{booking.laborId.fullName}</div>
                                      <div className="font-mono text-[11px] text-slate-500">+91 {booking.laborId.phone}</div>
                                    </div>
                                  </div>
                                ) : (
                                  <span className="inline-flex rounded-full bg-slate-100 px-2.5 py-0.5 text-[11px] font-semibold text-slate-500">
                                    Unassigned
                                  </span>
                                )}
                              </td>
                              <td className="px-4 py-3.5 align-middle">
                                <div className="max-w-[220px] truncate text-sm font-bold text-slate-800">{booking.serviceId?.name || 'Unknown'}</div>
                                {booking.subcategoryId?.name ? (
                                  <div className="max-w-[180px] truncate text-[11px] font-medium text-slate-500">{booking.subcategoryId.name}</div>
                                ) : null}
                              </td>
                              <td className="px-4 py-3.5 text-right align-middle font-mono text-sm font-black tabular-nums text-slate-900">
                                ₹{(booking.totalAmount || 0).toLocaleString('en-IN')}
                              </td>
                              <td className="px-4 py-3.5 text-right align-middle font-mono text-sm font-bold tabular-nums text-rose-600">
                                ₹{adminDues.toLocaleString('en-IN')}
                              </td>
                              <td className="px-5 py-3.5 text-center align-middle">
                                <span
                                  className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-bold ring-1 whitespace-nowrap ${
                                    !paid
                                      ? 'bg-slate-50 text-slate-600 ring-slate-200'
                                      : settled
                                        ? 'bg-emerald-50 text-emerald-700 ring-emerald-200'
                                        : 'bg-rose-50 text-rose-700 ring-rose-200'
                                  }`}
                                >
                                  <span
                                    className={`h-1.5 w-1.5 rounded-full ${
                                      !paid ? 'bg-slate-400' : settled ? 'bg-emerald-500' : 'bg-rose-500'
                                    }`}
                                  />
                                  {!paid ? 'Customer unpaid' : settled ? 'Fee collected' : 'Dues pending'}
                                </span>
                              </td>
                            </tr>
                          )
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>

              {totalPages > 1 || totalBookings > 0 ? (
                <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 bg-slate-50/50 px-5 py-3.5">
                  <p className="text-xs font-medium text-slate-500">
                    Showing <span className="font-bold text-slate-800">{bookings.length}</span> of{' '}
                    <span className="font-bold text-slate-800">{totalBookings}</span> cash bookings · Page{' '}
                    <span className="font-bold text-slate-800">{page}</span> of <span className="font-bold text-slate-800">{totalPages}</span>
                  </p>
                  {totalPages > 1 ? (
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => setPage((p) => Math.max(1, p - 1))}
                        disabled={page === 1}
                        className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-bold text-slate-700 transition hover:bg-slate-50 disabled:opacity-45"
                      >
                        <ChevronLeft className="h-3.5 w-3.5" /> Prev
                      </button>
                      <button
                        type="button"
                        onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                        disabled={page === totalPages}
                        className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-bold text-slate-700 transition hover:bg-slate-50 disabled:opacity-45"
                      >
                        Next <ChevronRight className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  ) : null}
                </div>
              ) : null}
            </GlassPanel>
          ) : activeTab === 'wallets' ? (
            <LabourWalletsPanel onStatsChange={setWalletStats} showStats={false} />
          ) : (
            <CashWalletRulesCard settings={settings} onSaved={fetchSettings} />
          )}
        </div>
      )}
    </div>
  )
}
