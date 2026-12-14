import mongoose from 'mongoose'
import { HTTP_STATUS, sendError } from '../utils/apiResponse.js'

export function errorHandler(err, req, res, _next) {
  // Always log the real error server-side; clients only ever get a friendly message
  console.error(err)

  if (err instanceof mongoose.Error.ValidationError) {
    const errors = Object.values(err.errors).map((e) => ({
      field: e.path,
      message: e.message,
      code: 'MONGOOSE_VALIDATION',
    }))
    return sendError(res, {
      message: 'Some of the details you entered are missing or invalid. Please check and try again.',
      statusCode: HTTP_STATUS.UNPROCESSABLE,
      code: 'VALIDATION_ERROR',
      errors,
    })
  }

  if (err.code === 11000) {
    return sendError(res, {
      message: 'This already exists. Please use a different value.',
      statusCode: HTTP_STATUS.CONFLICT,
      code: 'DUPLICATE_KEY',
    })
  }

  if (err.name === 'JsonWebTokenError' || err.name === 'TokenExpiredError') {
    return sendError(res, {
      message: 'Your session has expired. Please log in again.',
      statusCode: HTTP_STATUS.UNAUTHORIZED,
      code: 'INVALID_TOKEN',
    })
  }

  const statusCode = err.statusCode || HTTP_STATUS.SERVER_ERROR
  // Never leak internals (stack hints, DB / gateway wording) on server errors
  const clientMessage =
    statusCode >= 500
      ? 'Something went wrong on our side. Please try again in a moment.'
      : err.error?.description || err.message || 'Something went wrong. Please try again.'
  return sendError(res, {
    message: clientMessage,
    statusCode,
    code: err.error?.code || err.code || 'SERVER_ERROR',
  })
}
