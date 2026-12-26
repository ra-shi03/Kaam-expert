import mongoose from 'mongoose'

/** Image Setting: one document per environment, because a developer machine and the live server may share a database. */
const uploadSettingSchema = new mongoose.Schema(
  {
    key: { type: String, enum: ['production', 'development'], required: true, unique: true },
    imageUploadProvider: { type: String, enum: ['local', 'cloudinary'], required: true },
    updatedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  },
  { timestamps: true },
)

export const UploadSetting = mongoose.model('UploadSetting', uploadSettingSchema)
