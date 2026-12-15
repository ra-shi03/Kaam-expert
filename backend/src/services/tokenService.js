import crypto from 'crypto'
import jwt from 'jsonwebtoken'
import { RevokedToken } from '../models/RevokedToken.js'

export function signAccessToken(user) {
  const secret = process.env.JWT_SECRET
  if (!secret) throw new Error('JWT_SECRET is not set')
  const expiresIn = process.env.JWT_EXPIRES_IN || '7d'
  return jwt.sign(
    {
      sub: user._id.toString(),
      role: user.role,
      phone: user.phone,
    },
    secret,
    { expiresIn },
  )
}

export function verifyAccessToken(token) {
  const secret = process.env.JWT_SECRET
  if (!secret) throw new Error('JWT_SECRET is not set')
  return jwt.verify(token, secret)
}

const hashToken = (token) => crypto.createHash('sha256').update(token).digest('hex')

/** Sign-out: make this exact token unusable even if the device still has it stored. */
export async function revokeAccessToken(token) {
  let payload
  try {
    payload = verifyAccessToken(token)
  } catch {
    return false // already invalid or expired — nothing to revoke
  }
  const expiresAt = payload.exp ? new Date(payload.exp * 1000) : new Date(Date.now() + 7 * 864e5)
  await RevokedToken.updateOne({ tokenHash: hashToken(token) }, { $setOnInsert: { expiresAt } }, { upsert: true })
  return true
}

export async function isAccessTokenRevoked(token) {
  return Boolean(await RevokedToken.exists({ tokenHash: hashToken(token) }))
}
