import { useState, useEffect, useRef } from 'react'
import { Plus, Trash2, Image as ImageIcon, Loader2, Video as VideoIcon } from 'lucide-react'
import { AppPrimaryButton } from '../../components/app/AppPrimaryButton.jsx'
import { fetchAdminBanners, createAdminBanner, deleteAdminBanner } from '../../api/adminBannersApi.js'
import { GlassPanel } from '../../components/ui/GlassPanel.jsx'
import { BANNER_SPECS, matchesBannerRatio } from '../../lib/bannerSpecs.js'
import { friendlyMessage } from '../../lib/friendlyError.js'

export function AdminBannersPage() {
  const [activeTab, setActiveTab] = useState('APP')
  const [banners, setBanners] = useState([])
  const [loading, setLoading] = useState(true)
  const [uploading, setUploading] = useState(false)
  const [error, setError] = useState('')
  const fileInputRef = useRef(null)
  const [sizes, setSizes] = useState({}) // banner id -> { width, height } of the uploaded file
  const spec = BANNER_SPECS[activeTab]

  const recordSize = (id, width, height) => setSizes((prev) => ({ ...prev, [id]: { width, height } }))

  const loadBanners = async () => {
    try {
      setLoading(true)
      const res = await fetchAdminBanners(activeTab)
      setBanners(res.data?.banners ?? [])
      setError('')
    } catch (e) {
      setError(friendlyMessage(e, { fallback: 'Failed to load banners' }))
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    loadBanners()
  }, [activeTab])

  const handleFileChange = async (e) => {
    const file = e.target.files?.[0]
    if (!file) return

    try {
      setUploading(true)
      setError('')
      const formData = new FormData()
      formData.append('file', file)
      formData.append('panel', activeTab)
      
      await createAdminBanner(formData)
      await loadBanners()
    } catch (err) {
      setError(friendlyMessage(err, { fallback: 'Failed to upload banner' }))
    } finally {
      setUploading(false)
      if (fileInputRef.current) {
        fileInputRef.current.value = ''
      }
    }
  }

  const handleDelete = async (id) => {
    if (!window.confirm('Are you sure you want to delete this item?')) return
    try {
      setError('')
      await deleteAdminBanner(id)
      await loadBanners()
    } catch (err) {
      setError(friendlyMessage(err, { fallback: 'Failed to delete banner' }))
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <h1 className="text-2xl font-bold text-slate-900">Banners</h1>
        <input 
          type="file" 
          accept={activeTab === 'EXPLORE' ? "image/*,video/mp4,video/webm,video/quicktime" : "image/*"} 
          className="hidden" 
          ref={fileInputRef}
          onChange={handleFileChange}
        />
        <AppPrimaryButton fullWidth={false} size="sm" className="shrink-0 whitespace-nowrap" onClick={() => fileInputRef.current?.click()} disabled={uploading}>
          {uploading ? (
            <Loader2 className="mr-2 h-4 w-4 animate-spin" />
          ) : (
            <Plus className="mr-2 h-4 w-4" />
          )}
          Upload {activeTab === 'EXPLORE' ? 'Media' : 'Banner'}
        </AppPrimaryButton>
      </div>

      <div className="flex border-b border-slate-200">
        <button
          className={`px-4 py-2 font-medium text-sm ${activeTab === 'APP' ? 'border-b-2 border-brand text-brand' : 'text-slate-500 hover:text-slate-700'}`}
          onClick={() => setActiveTab('APP')}
        >
          App Banners
        </button>
        <button
          className={`px-4 py-2 font-medium text-sm ${activeTab === 'EXPLORE' ? 'border-b-2 border-brand text-brand' : 'text-slate-500 hover:text-slate-700'}`}
          onClick={() => setActiveTab('EXPLORE')}
        >
          Explore Media
        </button>
      </div>

      <div className="flex flex-col gap-4 rounded-xl border border-blue-200 bg-blue-50 p-4 sm:flex-row sm:items-center">
        <div className={`flex w-48 shrink-0 items-center justify-center rounded-xl border-2 border-dashed border-blue-400 bg-white text-lg font-black text-blue-700 ${spec.aspectClass}`}>
          {spec.ratioLabel}
        </div>
        <div className="text-sm text-slate-700">
          <p className="text-base font-bold text-slate-900">
            Upload {activeTab === 'EXPLORE' ? 'media' : 'banners'} in {spec.ratioLabel} ratio — recommended {spec.width} × {spec.height} px
          </p>
          <p className="mt-1">{spec.placement}</p>
          <p className="mt-1">With any other ratio, {spec.mismatchEffect}. The previews below show exactly how each one appears in the app.</p>
        </div>
      </div>

      {error && (
        <div className="rounded-lg bg-red-50 p-4 text-sm text-red-700">
          {error}
        </div>
      )}

      {loading ? (
        <div className="flex h-40 items-center justify-center">
          <Loader2 className="h-8 w-8 animate-spin text-brand" />
        </div>
      ) : banners.length === 0 ? (
        <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-slate-300 py-12 text-slate-500">
          <ImageIcon className="mb-2 h-10 w-10 opacity-20" />
          <p>No {activeTab === 'EXPLORE' ? 'media' : 'banners'} uploaded yet</p>
        </div>
      ) : (
        <div className="grid grid-cols-1 items-start gap-6 md:grid-cols-2">
          {banners.map((banner) => {
            const size = sizes[banner._id]
            const fits = size ? matchesBannerRatio(size.width, size.height, spec) : true
            return (
            <GlassPanel key={banner._id} className="group relative overflow-hidden">
              <div className={`${spec.aspectClass} w-full overflow-hidden rounded-[1.25rem] flex items-center justify-center bg-slate-100`}>
                {banner.mediaType === 'video' ? (
                  <video
                    src={banner.imageUrl}
                    className={`h-full w-full ${spec.fitClass}`}
                    controls
                    preload="metadata"
                    onLoadedMetadata={(e) => recordSize(banner._id, e.currentTarget.videoWidth, e.currentTarget.videoHeight)}
                  />
                ) : (
                  <img 
                    src={banner.imageUrl} 
                    alt="Banner" 
                    className={`h-full w-full ${spec.fitClass}`}
                    onLoad={(e) => recordSize(banner._id, e.currentTarget.naturalWidth, e.currentTarget.naturalHeight)}
                  />
                )}
              </div>
              <button
                onClick={() => handleDelete(banner._id)}
                className="absolute right-2 top-2 rounded-full bg-white/90 p-2 text-red-600 opacity-0 shadow-sm transition hover:bg-red-50 group-hover:opacity-100"
                title="Delete Banner"
              >
                <Trash2 className="h-4 w-4" />
              </button>
              {size ? (
                <p className={`px-3 py-2 text-xs font-semibold ${fits ? 'text-emerald-700' : 'text-amber-700'}`}>
                  {size.width} × {size.height} px — {fits ? `fits ${spec.ratioLabel}` : `not ${spec.ratioLabel}, ${spec.mismatchEffect}`}
                </p>
              ) : null}
            </GlassPanel>
            )
          })}
        </div>
      )}
    </div>
  )
}
