import mongoose from 'mongoose'

const otpChallengeSchema = new mongoose.Schema(
  {
    phone: { type: String, required: true, index: true },
    codeHash: { type: String, required: true },
    purpose: { type: String, enum: ['register', 'login', 'link_crew', 'link_vendor_crew'], required: true },
    attempts: { type: Number, default: 0 },
    // 'sms' = real code sent by SMS (last-6 bypass never accepted); 'none' = review/dev mode
    deliveredVia: { type: String, enum: ['sms', 'none'], default: 'none' },
    expiresAt: { type: Date, required: true },
  },
  { timestamps: true },
)

otpChallengeSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 })

export const OtpChallenge = mongoose.model('OtpChallenge', otpChallengeSchema)
