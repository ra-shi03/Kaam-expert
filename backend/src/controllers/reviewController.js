import { Review } from '../models/Review.js'
import { Booking } from '../models/Booking.js'
import { User } from '../models/User.js'
import { sendNotificationToUser } from '../utils/pushNotificationHelper.js'
import { asyncHandler } from '../utils/asyncHandler.js'
import { HTTP_STATUS, sendError, sendSuccess } from '../utils/apiResponse.js'

export const submitReview = asyncHandler(async (req, res) => {
  const { bookingId, rating, comment, revieweeId: providedRevieweeId } = req.body

  const booking = await Booking.findById(bookingId)
  if (!booking) {
    return sendError(res, { message: 'Booking not found', statusCode: HTTP_STATUS.NOT_FOUND })
  }

  if (booking.status !== 'COMPLETED') {
    return sendError(res, { message: 'Can only review completed bookings', statusCode: HTTP_STATUS.BAD_REQUEST })
  }

  let revieweeId
  if (String(booking.userId) === String(req.user._id)) {
    revieweeId = providedRevieweeId || booking.laborId // Customer reviewing Labor
  } else if (String(booking.laborId) === String(req.user._id) || (booking.assignments && booking.assignments.some(a => String(a.labourId) === String(req.user._id)))) {
    revieweeId = booking.userId // Labor reviewing Customer
  } else {
    return sendError(res, { message: 'Unauthorized to review this booking', statusCode: HTTP_STATUS.FORBIDDEN })
  }

  const existingReview = await Review.findOne({ bookingId, reviewerId: req.user._id, revieweeId })
  if (existingReview) {
    return sendError(res, { message: 'You have already reviewed this booking', statusCode: HTTP_STATUS.CONFLICT })
  }

  const review = await Review.create({
    bookingId,
    reviewerId: req.user._id,
    revieweeId,
    rating,
    comment
  })

  sendNotificationToUser(revieweeId, {
    title: `New ${rating}★ review`,
    body: comment ? `"${String(comment).slice(0, 120)}"` : 'Someone rated your recent job.',
    data: { type: 'review_received', bookingId: String(bookingId), reviewId: String(review._id), url: '/app/profile' },
  })

  return sendSuccess(res, { message: 'Review submitted successfully', data: { review } })
})

export const getReviews = asyncHandler(async (req, res) => {
  const { userId } = req.params
  
  const reviews = await Review.find({ revieweeId: userId }).populate('reviewerId', 'name').sort({ createdAt: -1 })
  
  // Calculate average
  const total = reviews.reduce((sum, r) => sum + r.rating, 0)
  const averageRating = reviews.length > 0 ? (total / reviews.length).toFixed(1) : 0

  return sendSuccess(res, { data: { reviews, averageRating, totalReviews: reviews.length } })
})

export const getAllReviews = asyncHandler(async (req, res) => {
  const reviews = await Review.find({})
    .populate('reviewerId', 'name fullName email phone profileImageUrl')
    .populate('revieweeId', 'name fullName email phone profileImageUrl')
    .populate({
      path: 'bookingId',
      select: 'type scheduledAt timeSlot status',
    })
    .sort({ createdAt: -1 })
    
  return sendSuccess(res, { data: { reviews, totalReviews: reviews.length } })
})

export const deleteReview = asyncHandler(async (req, res) => {
  const { id } = req.params
  const review = await Review.findByIdAndDelete(id)
  if (!review) {
    return sendError(res, { message: 'Review not found', statusCode: HTTP_STATUS.NOT_FOUND })
  }
  return sendSuccess(res, { message: 'Review deleted successfully' })
})

/** GET /reviews/booking/:bookingId/mine — who the signed-in user has already rated for this booking (so the app never asks twice). */
export const getMyBookingReviews = asyncHandler(async (req, res) => {
  const reviews = await Review.find({ bookingId: req.params.bookingId, reviewerId: req.user._id }).select('revieweeId').lean()
  return sendSuccess(res, { data: { revieweeIds: reviews.map((r) => String(r.revieweeId)) } })
})
