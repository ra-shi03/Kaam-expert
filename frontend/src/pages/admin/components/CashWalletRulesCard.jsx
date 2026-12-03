import { useState } from 'react'
import { AlertCircle, CheckCircle2, ShieldCheck, Wallet, ArrowUpDown } from 'lucide-react'
import { GlassPanel } from '../../../components/ui/GlassPanel.jsx'
import { AppPrimaryButton } from '../../../components/app/AppPrimaryButton.jsx'
import { adminSettingsApi } from '../../../api/adminSettingsApi.js'
import { ApiError } from '../../../api/http.js'

const inputClass =
  'w-full pl-8 pr-3.5 py-2.5 bg-white border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-brand/25 focus:border-brand text-sm font-bold tabular-nums text-slate-800 transition-shadow'

function RupeeInput({ label, hint, value, onChange, min = 0 }) {
  return (
    <div>
      <label className="block text-xs font-bold text-slate-700 mb-1.5">{label}</label>
      <div className="relative">
        <span className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400 text-sm font-bold">₹</span>
        <input type="number" min={min} step="1" required value={value} onChange={(e) => onChange(e.target.value)} className={inputClass} />
      </div>
      {hint ? <p className="mt-1.5 text-[11px] leading-relaxed text-slate-500">{hint}</p> : null}
    </div>
  )
}

/** Admin rules for who can receive cash bookings */
export function CashWalletRulesCard({ settings, onSaved }) {
  const cw = settings?.cashWallet || {}
  const [form, setForm] = useState(() => ({
    isEnabled: cw.isEnabled ?? true,
    minBalance: String(cw.minBalance ?? 0),
    minRecharge: String(cw.minRecharge ?? 100),
    maxRecharge: String(cw.maxRecharge ?? 10000),
    labourCashLimit: String(settings?.labourCashLimit ?? 500),
  }))
  const [saving, setSaving] = useState(false)
  const [msg, setMsg] = useState(null)
  const set = (key) => (value) => setForm((f) => ({ ...f, [key]: value }))

  async function handleSubmit(e) {
    e.preventDefault()
    setSaving(true)
    setMsg(null)
    try {
      await adminSettingsApi.updateCashWalletSettings({
        isEnabled: form.isEnabled,
        minBalance: Number(form.minBalance),
        minRecharge: Number(form.minRecharge),
        maxRecharge: Number(form.maxRecharge),
      })
      await adminSettingsApi.updateLabourCashLimit({ labourCashLimit: Number(form.labourCashLimit) })
      setMsg({ type: 'success', text: 'Cash wallet rules saved' })
      onSaved?.()
    } catch (err) {
      setMsg({ type: 'error', text: err instanceof ApiError ? err.message : 'Failed to save' })
    } finally {
      setSaving(false)
    }
  }

  const bufferNum = Math.max(0, Number(form.minBalance) || 0)

  return (
    <GlassPanel className="p-0 overflow-hidden border border-slate-200/80 shadow-sm h-full flex flex-col">
      <div className="border-b border-slate-100 bg-slate-50/70 px-5 py-4 flex items-center justify-between gap-3">
        <div className="flex items-center gap-2.5 min-w-0">
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-brand/10 text-brand">
            <Wallet className="h-4 w-4" aria-hidden />
          </span>
          <div className="min-w-0">
            <h2 className="text-base font-extrabold text-slate-900 truncate">Cash Wallet Rules</h2>
            <p className="text-[11px] font-medium text-slate-500">Eligibility &amp; risk limits</p>
          </div>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <span
            className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[11px] font-bold ${
              form.isEnabled ? 'bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200' : 'bg-amber-50 text-amber-700 ring-1 ring-amber-200'
            }`}
          >
            <span className={`h-1.5 w-1.5 rounded-full ${form.isEnabled ? 'bg-emerald-500' : 'bg-amber-500'}`} />
            {form.isEnabled ? 'Active' : 'Paused'}
          </span>
          <button
            type="button"
            role="switch"
            aria-checked={form.isEnabled}
            aria-label="Require wallet money for cash bookings"
            onClick={() => set('isEnabled')(!form.isEnabled)}
            className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out focus:outline-none focus:ring-2 focus:ring-brand/40 ${form.isEnabled ? 'bg-brand' : 'bg-slate-300'}`}
          >
            <span aria-hidden="true" className={`pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white shadow transition duration-200 ease-in-out ${form.isEnabled ? 'translate-x-5' : 'translate-x-0'}`} />
          </button>
        </div>
      </div>

      <form onSubmit={handleSubmit} className="p-5 space-y-4 flex-1 flex flex-col justify-between">
        <div className="space-y-4">
          <div className={`rounded-xl border px-3.5 py-2.5 text-xs leading-relaxed ${form.isEnabled ? 'border-blue-100 bg-blue-50/50 text-blue-900' : 'border-amber-200 bg-amber-50/70 text-amber-900'}`}>
            {form.isEnabled ? (
              <span className="flex items-start gap-2">
                <ShieldCheck className="h-4 w-4 shrink-0 text-blue-600 mt-0.5" aria-hidden />
                <span>
                  To see cash jobs, wallet must hold <strong>Service fee + ₹{bufferNum.toLocaleString('en-IN')}</strong>. Online bookings are unaffected.
                </span>
              </span>
            ) : (
              <span>Rule paused — all labourers see cash jobs and uncovered fees become dues.</span>
            )}
          </div>

          {msg ? (
            <div className={`flex items-center gap-2.5 rounded-xl border px-3.5 py-2.5 text-xs font-bold ${msg.type === 'error' ? 'border-rose-200 bg-rose-50 text-rose-700' : 'border-emerald-200 bg-emerald-50 text-emerald-700'}`}>
              {msg.type === 'error' ? <AlertCircle className="h-4 w-4 shrink-0" /> : <CheckCircle2 className="h-4 w-4 shrink-0" />}
              <span>{msg.text}</span>
            </div>
          ) : null}

          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <div className="rounded-xl border border-slate-100 bg-slate-50/70 p-4 space-y-3.5">
              <RupeeInput
                label="Extra wallet buffer (₹)"
                hint="Added on top of the job's platform fee to filter cash offers. Set 0 for exact fee only."
                value={form.minBalance}
                onChange={set('minBalance')}
              />
              <div className="border-t border-slate-200/70 pt-3.5">
                <RupeeInput
                  label="Maximum dues limit (₹)"
                  hint="Stops all new bookings (cash & online) once unpaid dues reach this amount."
                  value={form.labourCashLimit}
                  onChange={set('labourCashLimit')}
                />
              </div>
            </div>

            <div className="rounded-xl border border-slate-100 bg-slate-50/70 p-4 flex flex-col justify-between">
              <div>
                <div className="flex items-center gap-1.5 mb-3 text-[11px] font-bold uppercase tracking-wider text-slate-500">
                  <ArrowUpDown className="h-3.5 w-3.5" aria-hidden />
                  <span>Worker Top-Up Range</span>
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <RupeeInput label="Smallest top-up" value={form.minRecharge} onChange={set('minRecharge')} min={1} />
                  <RupeeInput label="Largest top-up" value={form.maxRecharge} onChange={set('maxRecharge')} min={1} />
                </div>
                <p className="mt-3 text-[11px] leading-relaxed text-slate-500">
                  Workers can top up any whole-rupee amount within this range via Razorpay. Recharges clear existing dues first.
                </p>
              </div>

              <div className="pt-4 mt-4 border-t border-slate-200/70 flex justify-end">
                <AppPrimaryButton type="submit" disabled={saving} className="w-full sm:w-auto justify-center px-6 py-2.5">
                  {saving ? 'Saving Rules...' : 'Save Rules'}
                </AppPrimaryButton>
              </div>
            </div>
          </div>
        </div>
      </form>
    </GlassPanel>
  )
}
