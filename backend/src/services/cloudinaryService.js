import crypto from 'crypto'
import fs from 'fs/promises'
import path from 'path'
import { Readable } from 'stream'
import { getCloudinary, isCloudinaryConfigured } from '../config/cloudinary.js'
import { canStoreLocally, getUploadDir, getPublicUploadBase } from '../config/uploadStorage.js'
import { getImageProvider, sniffImage } from './imageStorageService.js'
import { UPLOAD_ROOT_PREFIX } from '../constants/uploadFolders.js'

const SLUG_RE = /[^a-z0-9]+/gi

function slugifyBaseName(originalName) {
  const base = String(originalName || 'file')
    .replace(/\.[^.]+$/, '')
    .replace(SLUG_RE, '-')
    .replace(/^-+|-+$/g, '')
    .toLowerCase()
    .slice(0, 48)
  return base || 'file'
}

/** Unique Cloudinary path: `{root}/{folder}/{userId}/{ts}-{rand}-{name}` */
export function buildUploadPaths({ folder, userId, originalName }) {
  const uid = userId ? String(userId) : 'shared'
  const folderPath = `${UPLOAD_ROOT_PREFIX}/${folder}/${uid}`
  const publicId = `${Date.now()}-${crypto.randomBytes(6).toString('hex')}-${slugifyBaseName(originalName)}`
  return { folderPath, publicId }
}

function formatUploadResult(result, meta) {
  return {
    url: result.secure_url,
    publicId: result.public_id,
    resourceType: result.resource_type,
    format: result.format,
    bytes: result.bytes,
    width: result.width ?? null,
    height: result.height ?? null,
    duration: result.duration ?? null,
    folder: meta.folder,
    originalName: meta.originalName,
    uploadedAt: new Date().toISOString(),
  }
}

/**
 * Extension to save under on this server's disk, or null to use Cloudinary.
 * Images follow Admin > Image Setting; videos and PDFs are kept here only when Cloudinary is not set up.
 */
async function localExtension(buffer, mimetype) {
  const imageExt = sniffImage(buffer)
  if (imageExt) return (await getImageProvider()) === 'local' ? imageExt : null
  if (isCloudinaryConfigured() || !canStoreLocally()) return null
  return NON_IMAGE_EXT[mimetype] || null
}

/**
 * Stores an upload on this server or on Cloudinary and returns the same shape either way.
 * @param {{ buffer: Buffer, mimetype: string, folder: string, userId: string, originalName: string, resourceType?: 'image'|'video'|'raw'|'auto' }}
 */
export async function uploadBufferToCloudinary({
  buffer,
  mimetype,
  folder,
  userId,
  originalName,
  resourceType = 'auto',
}) {
  const ext = await localExtension(buffer, mimetype)
  if (ext) return saveBufferToDisk({ buffer, ext, folder, userId, originalName })

  const cloudinary = getCloudinary()
  const { folderPath, publicId } = buildUploadPaths({ folder, userId, originalName })

  return new Promise((resolve, reject) => {
    const stream = cloudinary.uploader.upload_stream(
      {
        folder: folderPath,
        public_id: publicId,
        resource_type: resourceType,
        overwrite: false,
        unique_filename: false,
        use_filename: false,
      },
      (err, result) => {
        if (err) {
          const e = new Error(err.message || 'Cloudinary upload failed')
          e.statusCode = 400
          e.code = 'CLOUDINARY_UPLOAD_FAILED'
          e.cause = err
          return reject(e)
        }
        resolve(
          formatUploadResult(result, {
            folder,
            originalName: originalName || 'file',
          }),
        )
      },
    )
    Readable.from(buffer).pipe(stream)
  })
}

const NON_IMAGE_EXT = {
  'application/pdf': 'pdf',
  'video/mp4': 'mp4',
  'video/webm': 'webm',
  'video/quicktime': 'mov',
  'video/x-m4v': 'm4v',
}

/** Save to UPLOAD_DIR (e.g. /var/www/uploads) and return the same shape as a Cloudinary upload. */
async function saveBufferToDisk({ buffer, ext, folder, userId, originalName }) {
  const safeFolder = String(folder || 'misc')
    .split('/')
    .map((seg) => seg.replace(/[^a-zA-Z0-9_-]/g, ''))
    .filter(Boolean)
    .join('/') || 'misc'
  const uid = userId ? String(userId).replace(/[^a-zA-Z0-9]/g, '') : 'shared'
  const fileName = `${Date.now()}-${crypto.randomBytes(6).toString('hex')}-${slugifyBaseName(originalName)}.${ext}`
  const relDir = `${UPLOAD_ROOT_PREFIX}/${safeFolder}/${uid}`.replace(/[^a-zA-Z0-9_/-]/g, '')
  const relPath = `${relDir}/${fileName}`

  const root = getUploadDir()
  const absDir = path.resolve(root, relDir)
  if (!absDir.startsWith(root + path.sep)) {
    const e = new Error('Invalid upload path')
    e.statusCode = 400
    throw e
  }
  await fs.mkdir(absDir, { recursive: true })
  await fs.writeFile(path.join(absDir, fileName), buffer)

  return {
    url: `${getPublicUploadBase()}/${relPath}`,
    publicId: relPath,
    resourceType: ext === 'pdf' ? 'raw' : Object.values(NON_IMAGE_EXT).includes(ext) ? 'video' : 'image',
    format: ext,
    bytes: buffer.length,
    width: null,
    height: null,
    duration: null,
    folder,
    originalName: originalName || 'file',
    uploadedAt: new Date().toISOString(),
  }
}
