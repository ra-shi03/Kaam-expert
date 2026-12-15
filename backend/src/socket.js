import { Server } from 'socket.io'
import jwt from 'jsonwebtoken'
import { User } from './models/User.js'
import { USER_ROLES } from './constants/roles.js'
import { corsOptions } from './config/cors.js'
import { isAccessTokenRevoked } from './services/tokenService.js'

let io

export const initSocket = (httpServer) => {
  io = new Server(httpServer, {
    cors: {
      ...corsOptions,
      methods: ['GET', 'POST'],
    },
  })

  // Middleware to authenticate socket connections
  io.use(async (socket, next) => {
    try {
      const token = socket.handshake.auth.token || socket.handshake.query.token
      if (!token) return next(new Error('Authentication error: Token missing'))

      const decoded = jwt.verify(token, process.env.JWT_SECRET)
      if (await isAccessTokenRevoked(token)) return next(new Error('Authentication error: Session ended'))
      const user = await User.findById(decoded.sub)
      
      if (!user) return next(new Error('Authentication error: User not found'))
      
      socket.user = user
      next()
    } catch (error) {
      next(new Error('Authentication error: Invalid token'))
    }
  })

  io.on('connection', (socket) => {
    console.log(`Socket connected: ${socket.id} (User: ${socket.user._id})`)
    
    // Join a room specific to this user ID so we can emit directly to them
    socket.join(socket.user._id.toString())
    if (socket.user?.role === USER_ROLES.ADMIN) {
      socket.join('admins')
    }

    socket.on('disconnect', () => {
      console.log(`Socket disconnected: ${socket.id}`)
    })

    // Listen for live location updates from labourer
    socket.on('LABOUR_LOCATION_UPDATE', (data) => {
      // data should contain { customerId, bookingId, lat, lng }
      if (data && data.customerId) {
        // Forward it to the customer
        emitToUser(data.customerId, 'LABOUR_LOCATION_UPDATE', data)
      }
    })
  })

  return io
}

export const getIo = () => {
  if (!io) {
    throw new Error('Socket.io has not been initialized!')
  }
  return io
}

export const emitToUser = (userId, eventName, payload) => {
  if (io && userId) {
    io.to(userId.toString()).emit(eventName, payload)
  }
}

export const emitToAdmins = (eventName, payload) => {
  if (io) {
    io.to('admins').emit(eventName, payload)
  }
}
