import mongoose from 'mongoose'

/** A reason customers / contractors can pick when cancelling a booking. Managed by admins. */
const cancellationReasonSchema = new mongoose.Schema(
  {
    code: { type: String, required: true, unique: true, uppercase: true, trim: true },
    label: { type: String, required: true, trim: true, maxlength: 120 },
    /** Who sees it: everyone, or only customers / only contractors */
    audience: { type: String, enum: ['all', 'customer', 'contractor'], default: 'all' },
    isActive: { type: Boolean, default: true },
    sortOrder: { type: Number, default: 0 },
    /** The "Other" reason (free text) is built in and cannot be removed or switched off. */
    isSystem: { type: Boolean, default: false },
  },
  { timestamps: true },
)

export const CancellationReason = mongoose.model('CancellationReason', cancellationReasonSchema)
