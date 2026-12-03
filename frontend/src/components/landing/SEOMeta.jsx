import { Helmet } from 'react-helmet-async'
import { SITE } from '../../data/landingContent'
import { useBranding } from '../../context/BrandingContext.jsx'

const description =
  'Hire Aadhaar-verified masons, electricians, plumbers, helpers & more—instant booking, transparent pricing, and secure digital payments across Indian cities. Register as labour to get nearby jobs.'

export function SEOMeta() {
  const { companyInfo, faviconUrl } = useBranding()
  const brandName = companyInfo?.brandName || SITE.name
  const siteUrl = companyInfo?.website || SITE.url
  const phone = companyInfo?.supportPhone || companyInfo?.phone || SITE.phone
  const socialLinks = [companyInfo?.linkedinUrl, companyInfo?.twitterUrl, companyInfo?.instagramUrl].filter(Boolean)

  const schema = {
    '@context': 'https://schema.org',
    '@type': 'Organization',
    name: brandName,
    url: siteUrl,
    description,
    logo: faviconUrl || `${siteUrl}/favicon.svg`,
    sameAs: socialLinks,
    contactPoint: {
      '@type': 'ContactPoint',
      telephone: phone,
      contactType: 'customer support',
      areaServed: 'IN',
      availableLanguage: ['English', 'Hindi'],
    },
  }

  const serviceSchema = {
    '@context': 'https://schema.org',
    '@type': 'Service',
    name: `${brandName} On-demand Construction Labour`,
    provider: { '@type': 'Organization', name: brandName, url: siteUrl },
    areaServed: { '@type': 'Country', name: 'India' },
    serviceType: 'Construction labour hiring and workforce matching',
    description,
  }

  return (
    <Helmet>
      <html lang="en" />
      <title>{`${brandName} — Book Trusted Construction Labour in Minutes`}</title>
      <meta name="description" content={description} />
      <link rel="canonical" href={siteUrl} />

      <meta property="og:type" content="website" />
      <meta property="og:site_name" content={brandName} />
      <meta property="og:title" content={`${brandName} — Book Trusted Construction Labour in Minutes`} />
      <meta property="og:description" content={description} />
      <meta property="og:url" content={siteUrl} />
      <meta property="og:image" content={`${siteUrl}/og-kaamexpert.png`} />
      <meta property="og:locale" content="en_IN" />

      <meta name="twitter:card" content="summary_large_image" />
      <meta name="twitter:title" content={`${brandName} — ${companyInfo?.tagline || 'Verified construction labour, on demand'}`} />
      <meta name="twitter:description" content={description} />
      <meta name="twitter:image" content={`${siteUrl}/og-kaamexpert.png`} />

      <script type="application/ld+json">{JSON.stringify(schema)}</script>
      <script type="application/ld+json">{JSON.stringify(serviceSchema)}</script>
    </Helmet>
  )
}
