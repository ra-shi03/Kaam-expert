import { useEffect, useState } from 'react'
import { AlertTriangle, CheckCircle2, Cloud, HardDrive, Image as ImageIcon, Info, Loader2 } from 'lucide-react'
import { adminSettingsApi } from '../../api/adminSettingsApi.js'
import { GlassPanel } from '../../components/ui/GlassPanel.jsx'
import { friendlyMessage } from '../../lib/friendlyError.js'

const PROVIDERS = [
  { key: 'local', label: 'Local Storage', Icon: HardDrive, desc: "Saved on this server's disk" },
  { key: 'cloudinary', label: 'Cloudinary', Icon: Cloud, desc: 'Saved on Cloudinary (CDN)' },
]

const UNAVAILABLE = {
  local: 'Set UPLOAD_PUBLIC_URL (https) in the server .env first',
  cloudinary: 'CLOUDINARY_* keys are not set on the server',
}

/** Where newly uploaded images are stored: this server's upload folder or Cloudinary. */
export function AdminImageSettingPage() {
  const [info, setInfo] = useState(null)
  const [busyKey, setBusyKey] = useState('')
  const [notice, setNotice] = useState(null)

  useEffect(() => {
    let alive = true
    adminSettingsApi
      .getUploadSettings()
      .then((res) => alive && setInfo(res.data))
      .catch((err) => alive && setNotice({ type: 'error', text: friendlyMessage(err, { fallback: 'Could not load image settings.' }) }))
    return () => {
      alive = false
    }
  }, [])

  const choose = async (key) => {
    if (busyKey || key === info.imageUploadProvider) return
    setBusyKey(key)
    setNotice(null)
    try {
      const res = await adminSettingsApi.updateUploadSettings(key)
      setInfo(res.data)
      setNotice({
        type: 'success',
        text: key === 'local' ? 'New images will be saved on this server.' : 'New images will go to Cloudinary.',
      })
    } catch (err) {
      setNotice({ type: 'error', text: friendlyMessage(err, { fallback: 'Could not save image setting.' }) })
    } finally {
      setBusyKey('')
    }
  }

  const available = info ? { local: info.localAvailable, cloudinary: info.cloudinaryConfigured } : {}

  return (
    <div className="space-y-6">
      <div className="flex items-center gap-3.5">
        <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-linear-to-br from-brand to-blue-700 text-white shadow-md shadow-brand/20">
          <ImageIcon className="h-5 w-5" aria-hidden />
        </span>
        <div>
          <h1 className="text-2xl font-black tracking-tight text-slate-900">Image Setting</h1>
          <p className="text-sm font-medium text-slate-500">Choose where newly uploaded images are stored</p>
        </div>
      </div>

      {notice ? (
        <div
          role="status"
          className={`flex items-center gap-2.5 rounded-2xl border px-4 py-3 text-sm font-bold ${
            notice.type === 'error'
              ? 'border-rose-200 bg-rose-50 text-rose-800'
              : 'border-emerald-200 bg-emerald-50 text-emerald-800'
          }`}
        >
          {notice.type === 'error' ? <AlertTriangle className="h-4 w-4 shrink-0" /> : <CheckCircle2 className="h-4 w-4 shrink-0" />}
          <span>{notice.text}</span>
        </div>
      ) : null}

      {!info && !notice ? (
        <div className="flex justify-center py-16">
          <Loader2 className="h-8 w-8 animate-spin text-brand" aria-label="Loading" />
        </div>
      ) : null}

      {info ? (
        <>
          {info.nodeEnv === 'production' && !info.localAvailable ? (
            <div className="flex items-start gap-2.5 rounded-2xl border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-900">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
              <p>Images cannot be saved on this server yet. Set UPLOAD_PUBLIC_URL in the server .env and restart the backend.</p>
            </div>
          ) : null}

          <GlassPanel className="space-y-5 p-5 sm:p-6">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2 className="text-lg font-bold text-slate-900">Image upload storage</h2>
              <span className="inline-flex items-center gap-1.5 rounded-full border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs font-semibold text-slate-600">
                <span className={`h-1.5 w-1.5 rounded-full ${info.nodeEnv === 'production' ? 'bg-emerald-500' : 'bg-amber-500'}`} />
                Server mode: {info.nodeEnv}
              </span>
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              {PROVIDERS.map(({ key, label, Icon, desc }) => {
                const active = info.imageUploadProvider === key
                return (
                  <button
                    key={key}
                    type="button"
                    aria-pressed={active}
                    disabled={!available[key] || Boolean(busyKey)}
                    onClick={() => choose(key)}
                    className={`flex items-center gap-3 rounded-2xl border p-4 text-left transition disabled:cursor-not-allowed ${
                      active ? 'border-brand bg-brand/5 ring-2 ring-brand/20' : 'border-slate-200 bg-white enabled:hover:border-slate-300'
                    } ${available[key] ? '' : 'opacity-70'}`}
                  >
                    <Icon className={`h-6 w-6 shrink-0 ${active ? 'text-brand' : 'text-slate-400'}`} aria-hidden />
                    <span className="min-w-0 flex-1">
                      <span className="block text-sm font-bold text-slate-900">{label}</span>
                      <span className="block text-xs text-slate-500">{desc}</span>
                      {available[key] ? null : <span className="mt-1 block text-xs font-medium text-amber-700">{UNAVAILABLE[key]}</span>}
                    </span>
                    {busyKey === key ? (
                      <Loader2 className="h-5 w-5 shrink-0 animate-spin text-brand" />
                    ) : active ? (
                      <CheckCircle2 className="h-5 w-5 shrink-0 text-brand" />
                    ) : null}
                  </button>
                )
              })}
            </div>

            <div className="rounded-2xl border border-slate-200 bg-slate-50 p-4 text-sm text-slate-600">
              <p className="mb-2 flex items-center gap-2 font-bold text-slate-800">
                <Info className="h-4 w-4" aria-hidden /> How it works
              </p>
              <ul className="list-disc space-y-1 pl-5">
                <li>By default, the live server saves images on its own disk and a developer machine uses Cloudinary.</li>
                <li>The live server and a developer machine each keep their own choice.</li>
                <li>Switching only affects new uploads. Existing images stay where they are.</li>
                <li>Videos and PDFs go to Cloudinary whenever its keys are set.</li>
                <li className="break-all">Folder on this server: <code className="rounded bg-white px-1">{info.localUploadDir}</code></li>
                {info.publicUploadUrl ? (
                  <li className="break-all">Public address: <code className="rounded bg-white px-1">{info.publicUploadUrl}</code></li>
                ) : null}
              </ul>
            </div>
          </GlassPanel>
        </>
      ) : null}
    </div>
  )
}
