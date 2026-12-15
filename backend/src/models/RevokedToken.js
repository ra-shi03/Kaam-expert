import mongoose from 'mongoose'

/** Access tokens that were signed out. Auto-deleted by MongoDB once the token would have expired anyway. */
const revokedTokenSchema = new mongoose.Schema(
  {
    tokenHash: { type: String, required: true, unique: true },
    expiresAt: { type: Date, required: true, index: { expireAfterSeconds: 0 } },
  },
  { timestamps: true },
)

export const RevokedToken = mongoose.model('RevokedToken', revokedTokenSchema)
