import { useEffect, useState } from 'react'
import { ArrowRight } from 'lucide-react'
import { fetchActiveBanners } from '../../../api/bannersApi.js'
import { BANNER_SPECS } from '../../../lib/bannerSpecs.js'

export function IndividualHomeHeroCarousel({ onBook }) {
  const [index, setIndex] = useState(0)
  const [banners, setBanners] = useState([])
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    let cancelled = false
    fetchActiveBanners()
      .then((res) => {
        if (!cancelled) {
          setBanners(res.data?.banners ?? [])
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [])

  useEffect(() => {
    if (banners.length <= 1) return
    const id = window.setInterval(() => {
      setIndex((i) => (i + 1) % banners.length)
    }, 5000)
    return () => window.clearInterval(id)
  }, [banners.length])

  if (loading) {
    return (
      <section className="mb-1 animate-pulse">
        <article className={`lc-home-hero-slide bg-slate-200 !min-h-0 ${BANNER_SPECS.APP.aspectClass}`} />
      </section>
    )
  }

  if (banners.length === 0) {
    return null
  }

  const slide = banners[index] || banners[0]

  return (
    <section aria-label="Offers" className="mb-1">
      <article className={`lc-home-hero-slide !min-h-0 !bg-transparent ${BANNER_SPECS.APP.aspectClass} relative overflow-hidden rounded-[1.25rem]`}>
        <img
          key={slide._id}
          src={slide.imageUrl}
          alt=""
          className={`w-full h-full ${BANNER_SPECS.APP.fitClass} shadow-sm`}
          loading="lazy"
          decoding="async"
        />
      </article>

      {banners.length > 1 && (
        <div className="lc-home-hero-dots" role="tablist" aria-label="Promo slides">
          {banners.map((s, i) => (
            <button
              key={s._id}
              type="button"
              role="tab"
              aria-selected={i === index}
              aria-label={`Slide ${i + 1}`}
              className="lc-home-hero-dot"
              data-active={i === index ? 'true' : 'false'}
              onClick={() => setIndex(i)}
            />
          ))}
        </div>
      )}
    </section>
  )
}
