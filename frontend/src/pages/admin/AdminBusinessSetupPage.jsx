import { useCallback, useEffect, useRef, useState } from 'react'
import {
  AlertTriangle,
  Building2,
  CheckCircle2,
  FileText,
  Globe,
  Image as ImageIcon,
  Loader2,
  Mail,
  MapPin,
  Phone,
  Receipt,
  Share2,
  Trash2,
  Upload,
} from 'lucide-react'
import { adminSettingsApi, getPublicSettings } from '../../api/adminSettingsApi.js'
import { ApiError } from '../../api/http.js'
import { useBranding } from '../../context/BrandingContext.jsx'
import { DEFAULT_COMPANY } from '../../lib/legalContent.js'
import { GlassPanel } from '../../components/ui/GlassPanel.jsx'
import { AppPrimaryButton } from '../../components/app/AppPrimaryButton.jsx'
import { AppModal } from '../../components/app-ui/feedback/AppModal.jsx'
import { AppButton } from '../../components/app-ui/buttons/AppButton.jsx'
import { friendlyMessage } from '../../lib/friendlyError.js'

const TABS = [
  { id: 'info', label: 'Business Info', icon: Building2 },
  { id: 'invoice', label: 'Invoice & Tax', icon: Receipt },
  { id: 'branding', label: 'Logo, Website & Social', icon: Globe },
]

const inputClass =
  'w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm font-medium text-slate-900 outline-none transition focus:border-brand focus:ring-2 focus:ring-brand/20'

function Field({ label, hint, wide = false, children }) {
  return (
    <label className={`block ${wide ? 'sm:col-span-2' : ''}`}>
      <span className="mb-1.5 block text-xs font-bold uppercase tracking-wider text-slate-500">{label}</span>
      {children}
      {hint ? <span className="mt-1 block text-[11px] text-slate-400">{hint}</span> : null}
    </label>
  )
}

export function AdminBusinessSetupPage() {
  const { refreshBranding } = useBranding()
  const [activeTab, setActiveTab] = useState('info')
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [brandingBusy, setBrandingBusy] = useState('')
  const [form, setForm] = useState(DEFAULT_COMPANY)
  const [logoUrl, setLogoUrl] = useState(null)
  const [faviconUrl, setFaviconUrl] = useState(null)
  const [notice, setNotice] = useState(null)
  const [deleteConfirmType, setDeleteConfirmType] = useState(null)

  const fileInputRef = useRef(null)
  const [uploadType, setUploadType] = useState('logo')

  const showNotice = useCallback((type, text) => {
    setNotice({ type, text })
    window.setTimeout(() => setNotice(null), 4000)
  }, [])

  useEffect(() => {
    let alive = true
    getPublicSettings()
      .then((res) => {
        if (!alive) return
        if (res.data?.companyInfo) {
          setForm({ ...DEFAULT_COMPANY, ...res.data.companyInfo })
        }
        if (res.data?.branding) {
          setLogoUrl(res.data.branding.logoUrl || null)
          setFaviconUrl(res.data.branding.faviconUrl || null)
        }
      })
      .catch(() => {})
      .finally(() => {
        if (alive) setLoading(false)
      })
    return () => {
      alive = false
    }
  }, [])

  const setField = (key) => (e) => {
    const val = e.target.value
    setForm((prev) => ({ ...prev, [key]: val }))
  }

  const handleSave = async (e) => {
    e.preventDefault()
    setSaving(true)
    setNotice(null)
    try {
      const res = await adminSettingsApi.updateCompanyInfo(form)
      if (res.data?.companyInfo) {
        setForm({ ...DEFAULT_COMPANY, ...res.data.companyInfo })
      }
      await refreshBranding()
      showNotice('success', 'Business setup saved and synced across invoices & website')
    } catch (err) {
      showNotice('error', err instanceof ApiError ? err.message : friendlyMessage(err, { fallback: 'Failed to save business setup' }))
    } finally {
      setSaving(false)
    }
  }

  const handleBrandingFile = async (e) => {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return

    setBrandingBusy(uploadType)
    try {
      const fd = new FormData()
      fd.append('type', uploadType)
      fd.append('file', file)
      const res = await adminSettingsApi.uploadBranding(fd)
      const b = res.data?.branding
      if (uploadType === 'logo') setLogoUrl(b?.logoUrl || null)
      else setFaviconUrl(b?.faviconUrl || null)
      await refreshBranding()
      showNotice('success', `${uploadType === 'logo' ? 'Logo' : 'Favicon'} updated successfully`)
    } catch (err) {
      showNotice('error', err instanceof ApiError ? err.message : 'Failed to upload image')
    } finally {
      setBrandingBusy('')
    }
  }

  const confirmDeleteBranding = async () => {
    if (!deleteConfirmType) return
    const type = deleteConfirmType
    setBrandingBusy(`delete-${type}`)
    try {
      await adminSettingsApi.deleteBranding(type)
      if (type === 'logo') setLogoUrl(null)
      else setFaviconUrl(null)
      await refreshBranding()
      showNotice('success', `${type === 'logo' ? 'Logo' : 'Favicon'} removed`)
    } catch (err) {
      showNotice('error', err instanceof ApiError ? err.message : 'Failed to remove image')
    } finally {
      setBrandingBusy('')
      setDeleteConfirmType(null)
    }
  }

  if (loading) {
    return (
      <div className="flex items-center justify-center py-24">
        <Loader2 className="h-8 w-8 animate-spin text-brand" />
      </div>
    )
  }

  return (
    <div className="mx-auto max-w-6xl space-y-6 pb-16">
      <input
        ref={fileInputRef}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={handleBrandingFile}
      />

      <AppModal
        open={Boolean(deleteConfirmType)}
        onClose={() => setDeleteConfirmType(null)}
        title={`Remove ${deleteConfirmType === 'logo' ? 'Business Logo' : 'Favicon'}`}
        description="The platform will revert to its default asset across headers and invoices."
        footer={
          <div className="flex justify-end gap-3">
            <AppButton variant="secondary" onClick={() => setDeleteConfirmType(null)}>
              Cancel
            </AppButton>
            <AppButton
              variant="danger"
              loading={brandingBusy.startsWith('delete-')}
              onClick={confirmDeleteBranding}
            >
              Remove
            </AppButton>
          </div>
        }
      >
        <p className="text-sm text-slate-600">Are you sure you want to remove the uploaded {deleteConfirmType}?</p>
      </AppModal>

      {/* Header */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-center gap-3.5">
          <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-linear-to-br from-brand to-blue-700 text-white shadow-md shadow-brand/20">
            <Building2 className="h-5 w-5" aria-hidden />
          </span>
          <div>
            <div className="flex items-center gap-2.5">
              <h1 className="text-2xl font-black tracking-tight text-slate-900">Business Setup</h1>
              <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 px-2.5 py-0.5 text-[11px] font-bold text-emerald-700 ring-1 ring-emerald-200/80">
                <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
                Dynamic across Invoice &amp; Website
              </span>
            </div>
            <p className="text-sm font-medium text-slate-500">
              Central business profile used across customer/admin invoices, website headers, footer, and legal pages
            </p>
          </div>
        </div>
      </div>

      {notice ? (
        <div
          className={`flex items-center gap-2.5 rounded-2xl border px-4 py-3 text-sm font-bold shadow-2xs ${
            notice.type === 'error'
              ? 'border-rose-200 bg-rose-50 text-rose-800'
              : 'border-emerald-200 bg-emerald-50 text-emerald-800'
          }`}
        >
          {notice.type === 'error' ? (
            <AlertTriangle className="h-4 w-4 shrink-0" />
          ) : (
            <CheckCircle2 className="h-4 w-4 shrink-0" />
          )}
          <span>{notice.text}</span>
        </div>
      ) : null}

      {/* Tabs */}
      <div className="flex flex-wrap items-center gap-1.5 rounded-2xl border border-slate-200/80 bg-white p-2 shadow-2xs">
        {TABS.map((tab) => {
          const Icon = tab.icon
          const active = activeTab === tab.id
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              className={`inline-flex items-center gap-2 rounded-xl px-4 py-2 text-xs font-extrabold transition ${
                active
                  ? 'bg-brand text-white shadow-sm shadow-brand/20'
                  : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
              }`}
            >
              <Icon className="h-4 w-4" aria-hidden />
              <span>{tab.label}</span>
            </button>
          )
        })}
      </div>

      <form onSubmit={handleSave} className="space-y-6">
        {activeTab === 'info' ? (
          <GlassPanel className="border border-slate-200/80 p-6 shadow-sm space-y-5">
            <div>
              <h2 className="text-base font-extrabold text-slate-900">Company &amp; Contact Information</h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Used as the sender identity on invoices, customer support pages, and website contact details
              </p>
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Business / Brand Name" hint="Shown in website navbar, footer & invoice header">
                <input type="text" required value={form.brandName} onChange={setField('brandName')} className={inputClass} />
              </Field>
              <Field label="Legal / Registered Company Name" hint="Used in official billing & legal terms">
                <input type="text" required value={form.legalName} onChange={setField('legalName')} className={inputClass} />
              </Field>
              <Field label="Business Tagline" hint="Short subtitle under brand name on invoices & banners" wide>
                <input
                  type="text"
                  value={form.tagline}
                  onChange={setField('tagline')}
                  placeholder="Verified Workforce & Home Services"
                  className={inputClass}
                />
              </Field>
              <Field label="Business Phone" hint="Shown on invoices and website contact details">
                <div className="relative">
                  <Phone className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                  <input type="text" required value={form.phone} onChange={setField('phone')} className={`${inputClass} pl-10`} />
                </div>
              </Field>
              <Field
                label="Support Number (Helpline)"
                hint="Used for Call Support & WhatsApp in apps; defaults to Business Phone if left blank"
              >
                <div className="relative">
                  <Phone className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-emerald-500" />
                  <input
                    type="text"
                    value={form.supportPhone}
                    onChange={setField('supportPhone')}
                    placeholder={form.phone || 'e.g. 6267752613'}
                    className={`${inputClass} pl-10`}
                  />
                </div>
              </Field>
              <Field label="Support / Billing Email" hint="Used for support, invoices & website contact">
                <div className="relative">
                  <Mail className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                  <input type="email" required value={form.email} onChange={setField('email')} className={`${inputClass} pl-10`} />
                </div>
              </Field>
              <Field label="Website URL" hint="Canonical URL used in sharing links & SEO">
                <div className="relative">
                  <Globe className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                  <input type="text" value={form.website} onChange={setField('website')} className={`${inputClass} pl-10`} />
                </div>
              </Field>
              <Field label="Support Hours" hint="e.g. Monday to Saturday, 9:00 AM – 7:00 PM">
                <input type="text" value={form.supportHours} onChange={setField('supportHours')} className={inputClass} />
              </Field>
              <Field label="Registered Business Address" hint="Printed on every Tax Invoice & legal document" wide>
                <div className="relative">
                  <MapPin className="pointer-events-none absolute left-3.5 top-3 h-4 w-4 text-slate-400" />
                  <textarea
                    rows={2}
                    required
                    value={form.address}
                    onChange={setField('address')}
                    className={`${inputClass} pl-10`}
                  />
                </div>
              </Field>
            </div>
          </GlassPanel>
        ) : activeTab === 'invoice' ? (
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
            <GlassPanel className="lg:col-span-7 border border-slate-200/80 p-6 shadow-sm space-y-5">
              <div>
                <h2 className="text-base font-extrabold text-slate-900">Tax &amp; Invoice Configuration</h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Automatically appears on customer app invoices, PDF downloads, and admin print sheets
                </p>
              </div>

              <div className="grid gap-4 sm:grid-cols-2">
                <Field label="GSTIN / Tax ID" hint="Optional; printed in invoice header when set">
                  <input
                    type="text"
                    value={form.gstin}
                    onChange={setField('gstin')}
                    placeholder="e.g. 27AABCT1234F1Z5"
                    className={`${inputClass} uppercase font-mono`}
                  />
                </Field>
                <Field label="CIN / Registration No." hint="Optional; corporate identification number">
                  <input
                    type="text"
                    value={form.cin}
                    onChange={setField('cin')}
                    placeholder="e.g. U70200MP2024PTC070197"
                    className={`${inputClass} uppercase font-mono`}
                  />
                </Field>
                <Field
                  label="Invoice Footer Note"
                  hint="Displayed at the bottom of every PDF & printed invoice"
                  wide
                >
                  <textarea
                    rows={3}
                    value={form.invoiceFooterNote}
                    onChange={setField('invoiceFooterNote')}
                    placeholder="This is a computer-generated invoice and does not require a physical signature."
                    className={inputClass}
                  />
                </Field>
              </div>
            </GlassPanel>

            {/* Live Mini Invoice Preview */}
            <GlassPanel className="lg:col-span-5 border border-slate-200/80 p-0 overflow-hidden shadow-sm flex flex-col">
              <div className="border-b border-slate-100 bg-slate-50/80 px-5 py-3.5 flex items-center justify-between">
                <div className="flex items-center gap-2 text-xs font-extrabold uppercase tracking-wider text-slate-600">
                  <FileText className="h-4 w-4 text-brand" aria-hidden />
                  <span>Live Invoice Header Preview</span>
                </div>
              </div>
              <div className="p-5 space-y-4 flex-1 bg-white">
                <div className="rounded-2xl overflow-hidden border border-slate-200 shadow-2xs">
                  <div className="bg-[#002b5c] text-white p-4 flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        {logoUrl ? (
                          <img src={logoUrl} alt="" className="h-7 w-7 rounded bg-white p-0.5 object-contain shrink-0" />
                        ) : null}
                        <p className="text-sm font-black tracking-tight truncate">
                          {form.brandName || 'Kaam Expert'}
                        </p>
                      </div>
                      {form.tagline ? <p className="text-[10px] text-blue-100/85 mt-1">{form.tagline}</p> : null}
                      {form.address ? <p className="text-[10px] text-blue-200/80 mt-1.5 leading-snug">{form.address}</p> : null}
                      {form.gstin ? (
                        <p className="text-[10px] font-mono text-blue-100 mt-1">GSTIN: {form.gstin}</p>
                      ) : form.cin ? (
                        <p className="text-[10px] font-mono text-blue-100 mt-1">CIN: {form.cin}</p>
                      ) : null}
                    </div>
                    <div className="text-right shrink-0">
                      <p className="text-xs font-black uppercase">Tax Invoice</p>
                      <p className="font-mono text-[10px] text-blue-100 mt-1">#INV-SAMPLE01</p>
                    </div>
                  </div>
                  <div className="p-4 text-[11px] text-slate-500 space-y-2 bg-slate-50/50">
                    <div className="flex justify-between">
                      <span>Contact: {form.phone ? `+91 ${form.phone}` : '—'}</span>
                      <span>{form.email || '—'}</span>
                    </div>
                    <div className="border-t border-slate-200/70 pt-2 text-[10px] text-slate-500">
                      <p className="font-bold text-slate-700">Thank you for choosing {form.brandName || 'Kaam Expert'}.</p>
                      <p className="mt-0.5">{form.invoiceFooterNote || 'This is a computer-generated invoice.'}</p>
                    </div>
                  </div>
                </div>
              </div>
            </GlassPanel>
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
            {/* Logo & Favicon */}
            <GlassPanel className="lg:col-span-5 border border-slate-200/80 p-6 shadow-sm space-y-5">
              <div className="flex items-center gap-2">
                <ImageIcon className="h-4 w-4 text-brand" aria-hidden />
                <h2 className="text-base font-extrabold text-slate-900">Logo &amp; Favicon</h2>
              </div>

              <div className="space-y-4">
                <div className="rounded-xl border border-slate-200/80 bg-slate-50/60 p-4 space-y-3">
                  <div className="flex items-center gap-4">
                    <div className="flex h-16 w-24 shrink-0 items-center justify-center rounded-xl border border-dashed border-slate-300 bg-white overflow-hidden">
                      {logoUrl ? (
                        <img src={logoUrl} alt="Business Logo" className="h-full w-full object-contain p-1.5" />
                      ) : (
                        <span className="text-[10px] font-bold uppercase text-slate-400">Default</span>
                      )}
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-bold text-slate-900">Primary Logo</p>
                      <p className="text-xs text-slate-500">Shown on website navbar, footer, auth &amp; invoices</p>
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      disabled={Boolean(brandingBusy)}
                      onClick={() => {
                        setUploadType('logo')
                        fileInputRef.current?.click()
                      }}
                      className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl bg-brand px-3.5 py-2 text-xs font-bold text-white transition hover:bg-brand/90 disabled:opacity-50"
                    >
                      {brandingBusy === 'logo' ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Upload className="h-3.5 w-3.5" />}
                      Upload Logo
                    </button>
                    {logoUrl ? (
                      <button
                        type="button"
                        disabled={Boolean(brandingBusy)}
                        onClick={() => setDeleteConfirmType('logo')}
                        className="inline-flex items-center justify-center rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-rose-600 transition hover:bg-rose-100"
                        title="Remove Logo"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    ) : null}
                  </div>
                </div>

                <div className="rounded-xl border border-slate-200/80 bg-slate-50/60 p-4 space-y-3">
                  <div className="flex items-center gap-4">
                    <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-xl border border-dashed border-slate-300 bg-white overflow-hidden">
                      {faviconUrl ? (
                        <img src={faviconUrl} alt="Favicon" className="h-full w-full object-contain p-1.5" />
                      ) : (
                        <span className="text-[10px] font-bold uppercase text-slate-400">Icon</span>
                      )}
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-bold text-slate-900">Browser Favicon</p>
                      <p className="text-xs text-slate-500">Shown in browser tabs and bookmarks</p>
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      disabled={Boolean(brandingBusy)}
                      onClick={() => {
                        setUploadType('favicon')
                        fileInputRef.current?.click()
                      }}
                      className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-bold text-slate-700 transition hover:bg-slate-50 disabled:opacity-50"
                    >
                      {brandingBusy === 'favicon' ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Upload className="h-3.5 w-3.5" />}
                      Upload Favicon
                    </button>
                    {faviconUrl ? (
                      <button
                        type="button"
                        disabled={Boolean(brandingBusy)}
                        onClick={() => setDeleteConfirmType('favicon')}
                        className="inline-flex items-center justify-center rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-rose-600 transition hover:bg-rose-100"
                        title="Remove Favicon"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    ) : null}
                  </div>
                </div>
              </div>
            </GlassPanel>

            {/* Website Footer & Social */}
            <GlassPanel className="lg:col-span-7 border border-slate-200/80 p-6 shadow-sm space-y-5">
              <div className="flex items-center gap-2">
                <Share2 className="h-4 w-4 text-brand" aria-hidden />
                <h2 className="text-base font-extrabold text-slate-900">Website Footer &amp; Social Links</h2>
              </div>

              <div className="grid gap-4">
                <Field label="Footer Brand Description" hint="Appears below your brand logo in the public website footer">
                  <textarea rows={2} value={form.footerDescription} onChange={setField('footerDescription')} className={inputClass} />
                </Field>
                <Field
                  label="Copyright Text"
                  hint="Leave blank to auto-generate © {Year} {Brand Name}. All rights reserved."
                >
                  <input
                    type="text"
                    value={form.copyrightText}
                    onChange={setField('copyrightText')}
                    placeholder={`© ${new Date().getFullYear()} ${form.brandName || 'Kaam Expert'}. All rights reserved.`}
                    className={inputClass}
                  />
                </Field>
                <div className="grid gap-4 sm:grid-cols-3">
                  <Field label="LinkedIn URL">
                    <input type="text" value={form.linkedinUrl} onChange={setField('linkedinUrl')} className={inputClass} />
                  </Field>
                  <Field label="X (Twitter) URL">
                    <input type="text" value={form.twitterUrl} onChange={setField('twitterUrl')} className={inputClass} />
                  </Field>
                  <Field label="Instagram URL">
                    <input type="text" value={form.instagramUrl} onChange={setField('instagramUrl')} className={inputClass} />
                  </Field>
                </div>
              </div>
            </GlassPanel>
          </div>
        )}

        <div className="flex justify-end">
          <AppPrimaryButton type="submit" disabled={saving} className="px-8 py-3">
            {saving ? (
              <>
                <Loader2 className="mr-2 h-4 w-4 animate-spin" /> Saving Business Setup...
              </>
            ) : (
              'Save Business Setup'
            )}
          </AppPrimaryButton>
        </div>
      </form>
    </div>
  )
}
