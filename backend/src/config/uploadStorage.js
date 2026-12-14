/**
 * Where uploaded files go.
 *   UPLOAD_STORAGE=local      -> save on this server in UPLOAD_DIR (default /var/www/uploads)
 *   (anything else / unset)   -> Cloudinary (previous behaviour)
 *
 * UPLOAD_PUBLIC_URL is the public HTTPS prefix that maps to UPLOAD_DIR, e.g. https://yourdomain.com/uploads
 */
export function isLocalStorage() {
  return String(process.env.UPLOAD_STORAGE || '').toLowerCase() === 'local'
}

export function getUploadDir() {
  return process.env.UPLOAD_DIR || '/var/www/uploads'
}

export function getPublicUploadBase() {
  const base = String(process.env.UPLOAD_PUBLIC_URL || '').trim().replace(/\/+$/, '')
  if (!base) {
    const e = new Error('UPLOAD_PUBLIC_URL is not set (e.g. https://yourdomain.com/uploads)')
    e.statusCode = 503
    e.code = 'UPLOAD_PUBLIC_URL_MISSING'
    throw e
  }
  return base
}
