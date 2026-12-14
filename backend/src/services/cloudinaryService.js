import crypto from 'crypto'
import fs from 'fs/promises'
import path from 'path'
import { Readable } from 'stream'
import { getCloudinary } from '../config/cloudinary.js'
import { isLocalStorage, getUploadDir, getPublicUploadBase } from '../config/uploadStorage.js'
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
 * @param {{ buffer: Buffer, mimetype: string, folder: string, userId: string, originalName: string, resourceType?: 'image'|'video'|'raw'|'auto' }}
 */
export function uploadBufferToCloudinary({
  buffer,
  mimetype,
  folder,
  userId,
  originalName,
  resourceType = 'auto',
}) {
  if (isLocalStorage()) {
    return saveBufferToDisk({ buffer, mimetype, folder, userId, originalName, resourceType })
  }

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

const MIME_EXT = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'image/gif': 'gif',
  'application/pdf': 'pdf',
  'video/mp4': 'mp4',
  'video/webm': 'webm',
  'video/quicktime': 'mov',
  'video/x-m4v': 'm4v',
}

/** Save to UPLOAD_DIR (e.g. /var/www/uploads) and return the same shape as a Cloudinary upload. */
async function saveBufferToDisk({ buffer, mimetype, folder, userId, originalName, resourceType }) {
  const safeFolder = String(folder || 'misc')
    .split('/')
    .map((seg) => seg.replace(/[^a-zA-Z0-9_-]/g, ''))
    .filter(Boolean)
    .join('/') || 'misc'
  const uid = userId ? String(userId).replace(/[^a-zA-Z0-9]/g, '') : 'shared'
  const ext = MIME_EXT[mimetype] || (resourceType === 'video' ? 'mp4' : 'bin')
  const fileName = `${Date.now()}-${crypto.randomBytes(6).toString('hex')}-${slugifyBaseName(originalName)}.${ext}`
  const relDir = `${UPLOAD_ROOT_PREFIX}/${safeFolder}/${uid}`.replace(/[^a-zA-Z0-9_/-]/g, '')
  const relPath = `${relDir}/${fileName}`

  const root = path.resolve(getUploadDir())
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
    resourceType: resourceType === 'auto' ? (mimetype.startsWith('video/') ? 'video' : 'image') : resourceType,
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
