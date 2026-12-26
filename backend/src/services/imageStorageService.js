import { isCloudinaryConfigured } from '../config/cloudinary.js'
import {
  canStoreLocally,
  getPublicUploadBase,
  getStorageEnvDefault,
  getUploadDir,
  isProduction,
} from '../config/uploadStorage.js'
import { UploadSetting } from '../models/UploadSetting.js'

// Admin > Image Setting: images go to this server's disk on the live server and to Cloudinary on a developer machine.
// The admin can switch; each environment keeps its own choice. Videos and PDFs go to Cloudinary whenever it is set up.

const CACHE_MS = 15000
let cache = { value: null, at: 0 }

const settingKey = () => (isProduction() ? 'production' : 'development')
const defaultProvider = () => getStorageEnvDefault() || (isProduction() ? 'local' : 'cloudinary')

/** The provider in use: the admin's choice (or the default), falling back to whichever one can actually work. */
export async function getImageProvider() {
  if (cache.value && Date.now() - cache.at < CACHE_MS) return cache.value
  let chosen = defaultProvider()
  try {
    const doc = await UploadSetting.findOne({ key: settingKey() }).select('imageUploadProvider').lean()
    chosen = doc?.imageUploadProvider || chosen
  } catch (e) {
    console.error('[uploads] Could not read Image Setting, using the default:', e.message)
  }
  let value = chosen
  if (chosen === 'local' && !canStoreLocally()) value = 'cloudinary'
  if (chosen === 'cloudinary' && !isCloudinaryConfigured() && canStoreLocally()) value = 'local'
  cache = { value, at: Date.now() }
  return value
}

export async function setImageProvider(provider, adminId) {
  await UploadSetting.findOneAndUpdate(
    { key: settingKey() },
    { $set: { imageUploadProvider: provider, updatedBy: adminId } },
    { upsert: true },
  )
  cache = { value: null, at: 0 }
}

export async function getUploadStatus() {
  return {
    imageUploadProvider: await getImageProvider(),
    cloudinaryConfigured: isCloudinaryConfigured(),
    localAvailable: canStoreLocally(),
    publicUploadUrl: getPublicUploadBase(),
    localUploadDir: getUploadDir(),
    nodeEnv: settingKey(),
  }
}

/** Image type from the first bytes (not the name or declared type), or null when it is not a plain raster image. */
export function sniffImage(buffer) {
  const b = buffer.subarray(0, 12)
  if (b[0] === 0x89 && b.toString('latin1', 1, 4) === 'PNG') return 'png'
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'jpg'
  if (b.toString('latin1', 0, 4) === 'GIF8') return 'gif'
  if (b.toString('latin1', 0, 4) === 'RIFF' && b.toString('latin1', 8, 12) === 'WEBP') return 'webp'
  return null // e.g. SVG, which could run script when served from this domain
}
