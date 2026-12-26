import path from 'path'

/**
 * Folder and public address for images saved on this server's disk.
 * Whether an upload goes to disk or Cloudinary is decided in services/imageStorageService.js.
 *
 *   UPLOAD_PUBLIC_URL  public HTTPS address that maps to the folder, e.g. https://api.yourdomain.com/uploads
 *   UPLOAD_DIR         optional; default /var/www/uploads on a live server, ./uploads on a developer machine
 *   UPLOAD_STORAGE     optional; "local" or "cloudinary" replaces the default until an admin picks one in Image Setting
 */
export const isProduction = () => process.env.NODE_ENV === 'production'

export function getStorageEnvDefault() {
  const value = String(process.env.UPLOAD_STORAGE || '').trim().toLowerCase()
  return value === 'local' || value === 'cloudinary' ? value : null
}

export function getUploadDir() {
  const onServer = isProduction() || getStorageEnvDefault() === 'local'
  return path.resolve(process.env.UPLOAD_DIR || (onServer ? '/var/www/uploads' : 'uploads'))
}

/** Public base without a trailing slash, or '' when it is not usable (saved image links must be https). */
export function getPublicUploadBase() {
  const base = String(process.env.UPLOAD_PUBLIC_URL || '').trim().replace(/\/+$/, '')
  return /^https:\/\/[^/]+/i.test(base) ? base : ''
}

export const canStoreLocally = () => Boolean(getPublicUploadBase())
