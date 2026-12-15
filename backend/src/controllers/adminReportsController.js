import { Booking } from '../models/Booking.js'
import '../models/LabourService.js'
import '../models/LabourSubcategory.js'
import { User } from '../models/User.js'
import { Complaint } from '../models/Complaint.js'
import { PaymentTransaction } from '../models/PaymentTransaction.js'
import { UserSubscription } from '../models/UserSubscription.js'
import { USER_ROLES } from '../constants/roles.js'
import { CANCELLATION_REASON_LABELS } from '../constants/cancellationReasons.js'

export const getDashboardStats = async (req, res) => {
  try {
    // 1. User Stats
    const totalCustomers = await User.countDocuments({ role: USER_ROLES.CUSTOMER })
    const totalLabour = await User.countDocuments({ role: USER_ROLES.LABOUR })
    const totalContractor = await User.countDocuments({ role: USER_ROLES.CONTRACTOR })
    const totalAdmins = await User.countDocuments({ role: USER_ROLES.ADMIN })
    const totalUsers = totalCustomers + totalLabour + totalContractor + totalAdmins

    // 2. Booking Stats
    const totalBookings = await Booking.countDocuments()
    const pendingBookings = await Booking.countDocuments({ status: { $in: ['CREATED', 'BROADCASTING'] } })
    const acceptedBookings = await Booking.countDocuments({ status: { $in: ['ACCEPTED', 'ASSIGNED', 'EN_ROUTE', 'STARTED'] } })
    const failedBookings = await Booking.countDocuments({ status: 'FAILED' })
    const completedBookings = await Booking.countDocuments({ status: 'COMPLETED' })
    const cancelledBookings = await Booking.countDocuments({ status: 'CANCELLED' })

    // 3. Complaint Stats
    const totalComplaints = await Complaint.countDocuments()
    const openComplaints = await Complaint.countDocuments({ status: 'OPEN' })
    
    // 4. Financial Stats
    // 4. Financial Stats
    
    // a. All Paid Bookings (includes cash and online, covers platform fee & GST as they are part of totalAmount)
    const paidBookings = await Booking.aggregate([
      { $match: { paymentStatus: 'PAID', status: 'COMPLETED' } },
      { $group: { _id: null, totalRevenue: { $sum: '$totalAmount' } } }
    ])
    const bookingRevenue = paidBookings.length > 0 ? paidBookings[0].totalRevenue : 0

    // b. Other Online Payments (Exclude BOOKING and SUBSCRIPTION to avoid duplicates)
    const extraPayments = await PaymentTransaction.aggregate([
      { $match: { status: 'CAPTURED', purpose: { $nin: ['BOOKING', 'SUBSCRIPTION'] } } },
      { $group: { _id: null, totalRevenue: { $sum: '$amount' } } }
    ])
    const extraRevenue = extraPayments.length > 0 ? extraPayments[0].totalRevenue : 0

    // c. Labour Subscriptions (all plans)
    const labourSubscriptions = await UserSubscription.aggregate([
      { $match: { labour: { $exists: true }, status: { $in: ['active', 'expired'] } } },
      { $group: { _id: null, totalRevenue: { $sum: '$amountPaid' } } }
    ])
    const subscriptionRevenue = labourSubscriptions.length > 0 ? labourSubscriptions[0].totalRevenue : 0

    const totalRevenue = bookingRevenue + extraRevenue + subscriptionRevenue

    res.status(200).json({
      success: true,
      stats: {
        users: {
          total: totalUsers,
          customer: totalCustomers,
          labour: totalLabour,
          contractor: totalContractor,
          admin: totalAdmins
        },
        bookings: {
          total: totalBookings,
          pending: pendingBookings,
          accepted: acceptedBookings,
          completed: completedBookings,
          cancelled: cancelledBookings,
          failed: failedBookings
        },
        complaints: {
          total: totalComplaints,
          open: openComplaints
        },
        finance: {
          totalRevenue
        }
      }
    })
  } catch (error) {
    console.error('Error in getDashboardStats:', error)
    res.status(500).json({ success: false, message: 'Server Error while fetching stats' })
  }
}

export const getReportsData = async (req, res) => {
  try {
    const { type = 'users', startDate, endDate, page = 1, limit = 50 } = req.query;
    const skip = (parseInt(page) - 1) * parseInt(limit);
    const limitNum = parseInt(limit);

    // Build match criteria for dates
    const dateMatch = {};
    if (startDate && endDate) {
      const endD = new Date(endDate);
      endD.setHours(23, 59, 59, 999);
      dateMatch.createdAt = {
        $gte: new Date(startDate),
        $lte: endD
      };
    } else if (startDate) {
      dateMatch.createdAt = { $gte: new Date(startDate) };
    } else if (endDate) {
      const endD = new Date(endDate);
      endD.setHours(23, 59, 59, 999);
      dateMatch.createdAt = { $lte: endD };
    }

    let rows = [];
    let totalCount = 0;
    let chartData = [];

    if (type === 'users') {
      rows = await User.find(dateMatch).sort({ createdAt: -1 }).skip(skip).limit(limitNum).lean();
      totalCount = await User.countDocuments(dateMatch);

      chartData = await User.aggregate([
        { $match: dateMatch },
        { 
          $group: { 
            _id: { $dateToString: { format: "%Y-%m-%d", date: "$createdAt" } }, 
            count: { $sum: 1 } 
          } 
        },
        { $sort: { _id: 1 } },
        { $project: { _id: 0, date: "$_id", value: "$count" } }
      ]);
    } else if (type === 'bookings') {
      const bookingMatch = { ...dateMatch }
      const statusFilter = String(req.query.status || '').toUpperCase()
      if (statusFilter === 'PENDING') bookingMatch.status = { $in: ['CREATED', 'BROADCASTING'] }
      else if (statusFilter === 'ACTIVE') bookingMatch.status = { $in: ['ACCEPTED', 'ASSIGNED', 'EN_ROUTE', 'STARTED'] }
      else if (statusFilter && statusFilter !== 'ALL') bookingMatch.status = statusFilter
      const raw = await Booking.find(bookingMatch)
        .populate('userId', 'fullName phone role')
        .populate('laborId', 'fullName phone')
        .populate('serviceId', 'name')
        .populate('subcategoryId', 'name')
        .sort({ createdAt: -1 }).skip(skip).limit(limitNum).lean();
      totalCount = await Booking.countDocuments(bookingMatch);

      // Flat, human-readable fields so the table and CSV export explain every row
      rows = raw.map((b) => {
        const c = b.cancellation
        let reason = ''
        let reasonDetail = ''
        if (b.status === 'FAILED') {
          reason = b.failureReason || 'No worker accepted (reason not recorded — booked before failure reasons were tracked)'
          const notified = Number(b.eligibleLabourCount) || 0
          const declined = Array.isArray(b.rejectedBy) ? b.rejectedBy.length : 0
          reasonDetail = notified > 0 ? `${notified} worker${notified === 1 ? '' : 's'} notified, ${declined} declined` : 'No workers could be notified'
        } else if (b.status === 'CANCELLED') {
          reason = c ? (c.reasonCode === 'OTHER' ? c.reasonText || 'Other' : c.reasonLabel || CANCELLATION_REASON_LABELS[c.reasonCode] || c.reasonText || 'Not specified') : 'Cancelled (no reason recorded)'
          reasonDetail = c?.cancelledAt ? `Cancelled by ${c.cancelledByRole || 'customer'} on ${new Date(c.cancelledAt).toISOString().slice(0, 16).replace('T', ' ')}` : ''
        }
        return {
          ...b,
          customerName: b.userId?.fullName || '',
          customerPhone: b.userId?.phone || '',
          serviceName: b.contractorInfo?.services?.length
            ? `${b.contractorInfo.services.length} services (contractor)`
            : b.serviceId?.name || b.subcategoryId?.name || '',
          location: b.address?.locationText || '',
          amount: Number(b.totalAmount) || 0,
          bookingType: b.type || '',
          paymentSummary: `${b.paymentMethod || '-'} / ${b.paymentStatus || '-'}`,
          workerName: b.laborId?.fullName || '',
          reason,
          reasonDetail,
        }
      })

      chartData = await Booking.aggregate([
        { $match: dateMatch },
        { 
          $group: { 
            _id: { $dateToString: { format: "%Y-%m-%d", date: "$createdAt" } }, 
            count: { $sum: 1 } 
          } 
        },
        { $sort: { _id: 1 } },
        { $project: { _id: 0, date: "$_id", value: "$count" } }
      ]);
    } else if (type === 'revenue') {
      const revMatch = { ...dateMatch, purpose: { $ne: 'SUBSCRIPTION' } };
      rows = await PaymentTransaction.find(revMatch)
        .populate('userId', 'phone role')
        .sort({ createdAt: -1 }).skip(skip).limit(limitNum).lean();
      totalCount = await PaymentTransaction.countDocuments(revMatch);

      const ptChartData = await PaymentTransaction.aggregate([
        { $match: { ...dateMatch, status: 'CAPTURED', purpose: { $nin: ['BOOKING', 'SUBSCRIPTION'] } } },
        { 
          $group: { 
            _id: { $dateToString: { format: "%Y-%m-%d", date: "$createdAt" } }, 
            totalAmount: { $sum: "$amount" } 
          } 
        }
      ]);

      const subChartData = await UserSubscription.aggregate([
        { $match: { ...dateMatch, labour: { $exists: true }, status: { $in: ['active', 'expired'] } } },
        { 
          $group: { 
            _id: { $dateToString: { format: "%Y-%m-%d", date: "$createdAt" } }, 
            totalAmount: { $sum: "$amountPaid" } 
          } 
        }
      ]);

      const bookingChartData = await Booking.aggregate([
        { $match: { ...dateMatch, paymentStatus: 'PAID', status: 'COMPLETED' } },
        { 
          $group: { 
            _id: { $dateToString: { format: "%Y-%m-%d", date: "$createdAt" } }, 
            totalAmount: { $sum: "$totalAmount" } 
          } 
        }
      ]);

      const mergedChart = {};
      ptChartData.forEach(d => mergedChart[d._id] = (mergedChart[d._id] || 0) + d.totalAmount);
      subChartData.forEach(d => mergedChart[d._id] = (mergedChart[d._id] || 0) + d.totalAmount);
      bookingChartData.forEach(d => mergedChart[d._id] = (mergedChart[d._id] || 0) + d.totalAmount);

      chartData = Object.keys(mergedChart).map(date => ({
        date,
        value: mergedChart[date]
      })).sort((a, b) => a.date.localeCompare(b.date));
    }

    res.status(200).json({
      success: true,
      data: {
        rows,
        chartData,
        pagination: {
          total: totalCount,
          page: parseInt(page),
          limit: limitNum,
          pages: Math.ceil(totalCount / limitNum)
        }
      }
    });

  } catch (error) {
    console.error('Error in getReportsData:', error);
    res.status(500).json({ success: false, message: 'Server Error while fetching report data' });
  }
}

/**
 * GET /admin/reports/revenue-summary
 * Platform earnings: commission + platform fee + GST (completed online bookings, same basis as the
 * Commission Fee page) plus labour subscription income.
 */
export const getRevenueSummary = async (_req, res) => {
  try {
    const [bookingAgg] = await Booking.aggregate([
      { $match: { paymentMethod: 'ONLINE', status: 'COMPLETED', commissionAmount: { $gt: 0 } } },
      {
        $group: {
          _id: null,
          commission: { $sum: '$commissionAmount' },
          platformFee: { $sum: '$platformFee' },
          gst: { $sum: '$taxes' },
          bookings: { $sum: 1 },
        },
      },
    ])
    const [subAgg] = await UserSubscription.aggregate([
      { $match: { labour: { $exists: true }, status: { $in: ['active', 'expired'] } } },
      { $group: { _id: null, subscription: { $sum: '$amountPaid' }, count: { $sum: 1 } } },
    ])

    const commission = Math.round(bookingAgg?.commission || 0)
    const platformFee = Math.round(bookingAgg?.platformFee || 0)
    const gst = Math.round(bookingAgg?.gst || 0)
    const subscription = Math.round(subAgg?.subscription || 0)

    res.status(200).json({
      success: true,
      data: {
        totalRevenue: commission + platformFee + gst + subscription,
        commission,
        platformFee,
        gst,
        subscription,
        bookingsCounted: bookingAgg?.bookings || 0,
        subscriptionsCounted: subAgg?.count || 0,
      },
    })
  } catch (error) {
    console.error('Error in getRevenueSummary:', error)
    res.status(500).json({ success: false, message: 'Server Error while fetching revenue summary' })
  }
}
