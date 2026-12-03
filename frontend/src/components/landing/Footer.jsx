import { HardHat } from 'lucide-react'
import { footerLinks, SITE } from '../../data/landingContent'
import { useBranding } from '../../context/BrandingContext.jsx'
import { Container } from '../ui/Container'

function IconLinkedIn(props) {
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden {...props}>
      <path d="M4.98 3.5C4.98 4.88 3.86 6 2.5 6S0 4.88 0 3.5 1.12 1 2.5 1 4.98 2.12 4.98 3.5zM.5 8.5h4V23h-4V8.5zM8.5 8.5h3.8v1.9h.1c.5-1 1.8-2 3.7-2 4 0 4.7 2.6 4.7 6v7.6h-4v-6.7c0-1.6 0-3.7-2.3-3.7-2.3 0-2.6 1.8-2.6 3.6V23h-4V8.5z" />
    </svg>
  )
}

function IconX(props) {
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden {...props}>
      <path d="M18.244 2.25h3.308l-7.227 8.26 8.502 11.24H16.17l-5.214-6.817L4.99 21.75H1.68l7.73-8.835L1.254 2.25H8.08l4.713 6.231zm-1.161 17.52h1.833L7.084 4.126H5.117z" />
    </svg>
  )
}

function IconInstagram(props) {
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden {...props}>
      <path d="M7 2h10a5 5 0 0 1 5 5v10a5 5 0 0 1-5 5H7a5 5 0 0 1-5-5V7a5 5 0 0 1 5-5zm0 2a3 3 0 0 0-3 3v10a3 3 0 0 0 3 3h10a3 3 0 0 0 3-3V7a3 3 0 0 0-3-3H7zm5 3.5A5.5 5.5 0 1 1 6.5 13 5.5 5.5 0 0 1 12 7.5zm0 2A3.5 3.5 0 1 0 15.5 13 3.5 3.5 0 0 0 12 9.5zm5.25-3.75a1.25 1.25 0 1 1-1.25 1.25 1.25 1.25 0 0 1 1.25-1.25z" />
    </svg>
  )
}

export function Footer() {
  const { logoUrl, hasCustomLogo, companyInfo } = useBranding()
  const brandName = companyInfo?.brandName || SITE.name
  const contactEmail = companyInfo?.email || SITE.contactEmail
  const contactPhone = companyInfo?.phone || SITE.phone
  const supportPhone = companyInfo?.supportPhone || ''
  const description =
    companyInfo?.footerDescription ||
    'Verified construction labour, on demand—built for India’s contractors, builders, and hardworking crews.'
  const copyright = companyInfo?.copyrightText || `© ${new Date().getFullYear()} ${brandName}. All rights reserved.`

  const social = [
    { Icon: IconLinkedIn, href: companyInfo?.linkedinUrl, label: 'LinkedIn' },
    { Icon: IconX, href: companyInfo?.twitterUrl, label: 'X (Twitter)' },
    { Icon: IconInstagram, href: companyInfo?.instagramUrl, label: 'Instagram' },
  ].filter((s) => Boolean(s.href))

  return (
    <footer id="footer" className="border-t border-white/10 bg-surface-950 pt-14 pb-[max(3.5rem,env(safe-area-inset-bottom))] text-zinc-400">
      <Container>
        <div className="grid grid-cols-2 gap-x-6 gap-y-10 lg:grid-cols-4">
          <div className="col-span-2 space-y-4 lg:col-span-1">
            <div className="flex items-center gap-2.5 text-white">
              {hasCustomLogo && logoUrl ? (
                <img src={logoUrl} alt={brandName} className="h-9 w-9 rounded-2xl bg-white p-1 object-contain" />
              ) : (
                <span className="flex h-9 w-9 items-center justify-center rounded-2xl bg-gradient-to-br from-brand-bright to-brand text-white">
                  <HardHat className="h-5 w-5" aria-hidden />
                </span>
              )}
              <span className="text-lg font-extrabold tracking-tight">{brandName}</span>
            </div>
            <p className="max-w-sm text-sm leading-relaxed">{description}</p>
            <div className="flex gap-2">
              {social.map((s) => (
                <a
                  key={s.label}
                  href={s.href}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="flex h-11 w-11 items-center justify-center rounded-xl border border-white/10 bg-white/[0.03] text-zinc-300 transition-all duration-300 hover:-translate-y-1 hover:border-brand/50 hover:bg-brand/10 hover:text-brand-bright"
                  aria-label={s.label}
                >
                  <s.Icon className="h-4 w-4" />
                </a>
              ))}
            </div>
          </div>

          <div>
            <h3 className="text-xs font-bold uppercase tracking-wider text-zinc-500">Product</h3>
            <ul className="mt-4 space-y-1.5 text-sm">
              {footerLinks.product.map((l) => (
                <li key={l.label}>
                  <a href={l.href} className="lp-link py-1 transition-colors duration-200 hover:text-white">
                    {l.label}
                  </a>
                </li>
              ))}
            </ul>
          </div>

          <div>
            <h3 className="text-xs font-bold uppercase tracking-wider text-zinc-500">Company</h3>
            <ul className="mt-4 space-y-1.5 text-sm">
              {footerLinks.company.map((l) => (
                <li key={l.label}>
                  <a href={l.href} className="lp-link py-1 transition-colors duration-200 hover:text-white">
                    {l.label}
                  </a>
                </li>
              ))}
            </ul>
          </div>

          <div className="col-span-2 space-y-4 lg:col-span-1">
            <h3 className="text-xs font-bold uppercase tracking-wider text-zinc-500">Contact</h3>
            <ul className="space-y-2 text-sm">
              <li>
                <a href={`mailto:${contactEmail}`} className="lp-link py-1 transition-colors duration-200 hover:text-white">
                  {contactEmail}
                </a>
              </li>
              <li>
                <a href={`tel:${contactPhone.replace(/\s/g, '')}`} className="lp-link py-1 transition-colors duration-200 hover:text-white">
                  {contactPhone}
                </a>
              </li>
              {supportPhone && supportPhone !== contactPhone ? (
                <li>
                  <a href={`tel:${supportPhone.replace(/\s/g, '')}`} className="lp-link py-1 transition-colors duration-200 hover:text-white">
                    Support: {supportPhone}
                  </a>
                </li>
              ) : null}
              {companyInfo?.address ? (
                <li className="text-xs leading-relaxed text-zinc-500">{companyInfo.address}</li>
              ) : null}
            </ul>
            <div>
              <p className="text-xs font-bold uppercase tracking-wider text-zinc-500">Get the app</p>
              <div className="mt-2 flex flex-wrap gap-2">
                <a
                  href="https://play.google.com/store/apps/details?id=com.kaamexpert.user"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex min-h-10 items-center rounded-xl border border-white/10 bg-white/[0.04] px-3 py-2 text-xs font-semibold text-white transition-all duration-300 hover:-translate-y-0.5 hover:border-brand/50 hover:bg-white/[0.08]"
                >
                  Customer App
                </a>
                <a
                  href="https://play.google.com/store/apps/details?id=com.kaamexpert.labour"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex min-h-10 items-center rounded-xl border border-white/10 bg-white/[0.04] px-3 py-2 text-xs font-semibold text-white transition-all duration-300 hover:-translate-y-0.5 hover:border-brand/50 hover:bg-white/[0.08]"
                >
                  Labour App
                </a>
              </div>
            </div>
          </div>
        </div>

        <div className="mt-12 flex flex-col gap-4 border-t border-white/10 pt-8 text-xs text-zinc-500 md:flex-row md:items-center md:justify-between">
          <p>{copyright}</p>
          <div className="flex flex-wrap gap-4">
            {footerLinks.legal.map((l) => (
              <a key={l.label} href={l.href} className="lp-link transition-colors duration-200 hover:text-zinc-300">
                {l.label}
              </a>
            ))}
          </div>
        </div>
      </Container>
    </footer>
  )
}
