import { getFirebaseAdmin } from '../config/firebase.js'
import { User } from '../models/User.js'
import { Notification } from '../models/Notification.js'
import { emitToUser } from '../socket.js'

/** Firebase error codes that mean the device token is dead and should be forgotten. */
// NOTE: 'messaging/invalid-argument' is deliberately NOT here — it can describe a bad payload, and
// treating it as a dead token would wipe every device the first time the message shape is wrong.
const DEAD_TOKEN_CODES = new Set([
  'messaging/registration-token-not-registered',
  'messaging/invalid-registration-token',
])

// Allows tests / alternative transports to replace the Firebase messaging client
let messagingOverride = null
export function setMessagingClient(client) {
  messagingOverride = client
}
function getMessagingClient() {
  if (messagingOverride) return messagingOverride
  const admin = getFirebaseAdmin()
  if (!admin || !admin.messaging) return null
  return admin.messaging()
}

/** Removes tokens Firebase reported as dead or rejected by the push gateway (e.g. VAPID mismatch 403). */
async function pruneDeadTokens(userId, tokens, responses) {
  const dead = []
  responses.forEach((r, i) => {
    if (r.success) return
    const code = r.error?.code
    const msg = String(r.error?.message || '')
    if (DEAD_TOKEN_CODES.has(code) || msg.includes('THIRD_PARTY_PERMISSION_DENIED')) {
      dead.push(tokens[i])
    }
  })
  if (dead.length === 0) return 0
  await User.updateOne({ _id: userId }, { $pull: { fcmTokens: { $in: dead }, fcmTokenMobile: { $in: dead }, fcmDevices: { token: { $in: dead } } } })
  return dead.length
}

/**
 * Single entry point for every user notification:
 *   1. saves it to the in-app inbox (unless `persist: false`)
 *   2. sends it live over the socket (NOTIFICATION_NEW) so open apps update instantly
 *   3. sends the Firebase push to every registered device
 * Never throws — notifications are a side effect and must not break the caller.
 *
 * payload: { title, body, data?: { type, url, bookingId, ... }, icon?, persist? }
 */
export async function sendNotificationToUser(userId, payload, includeMobile = true) {
  try {
    const type = String(payload.data?.type || 'general')
    const url = payload.data?.url || '/app'
    // FCM data values must be strings
    const data = Object.fromEntries(
      Object.entries({ ...(payload.data || {}), type, url }).map(([k, v]) => [k, String(v)]),
    )

    // 1 + 2: inbox + live socket event
    if (payload.persist !== false && type !== 'test') {
      try {
        const doc = await Notification.create({
          userId,
          type,
          title: payload.title,
          body: payload.body || '',
          url,
          data: payload.data || {},
        })
        data.notificationId = String(doc._id)
        try {
          emitToUser(userId, 'NOTIFICATION_NEW', {
            _id: doc._id,
            type,
            title: doc.title,
            body: doc.body,
            url,
            data: doc.data,
            createdAt: doc.createdAt,
            readAt: null,
          })
        } catch {
          /* socket server not running (e.g. scripts) */
        }
      } catch (err) {
        console.warn('[NOTIFY] could not save inbox entry:', err.message || err)
      }
    }

    // 3: Firebase push
    const user = await User.findById(userId).select('fcmTokens fcmTokenMobile fcmDevices')
    if (!user) return

    let tokens = [...(user.fcmTokens || [])]
    if (includeMobile) tokens = [...tokens, ...(user.fcmTokenMobile || [])]
    const uniqueTokens = [...new Set(tokens.filter(Boolean))]
    if (uniqueTokens.length === 0) {
      console.log(`No FCM tokens found for user ${userId}`)
      return
    }

    const frontendBaseUrl = String(process.env.FRONTEND_URL || process.env.PUBLIC_URL || '').trim().replace(/\/+$/, '')
    const httpsLink = /^https:\/\//i.test(frontendBaseUrl)
      ? `${frontendBaseUrl}${url.startsWith('/') ? url : `/${url}`}`
      : null

    const isBroadcast = type === 'booking_received'
    // Web tokens get a DATA-ONLY message: if a `notification` block is present the FCM web SDK shows it
    // by itself AND our service worker's onBackgroundMessage shows it again → every push appears twice.
    // The service worker is the single place that displays web pushes (title/body travel in `data`).
    // Native Android/iOS tokens need the `notification` block so the OS can display it while the app is closed.
    // Browsers always report a userAgent when registering; a "web" token with none came from the native app
    // (older app builds registered through the web route) and needs the native notification block to display.
    const nativeByDevice = new Set(
      (user.fcmDevices || []).filter((d) => d.platform !== 'web' || !String(d.userAgent || '').trim()).map((d) => d.token),
    )
    const webTokenSet = new Set((user.fcmTokens || []).filter((t) => !nativeByDevice.has(t)))
    const webTokens = uniqueTokens.filter((t) => webTokenSet.has(t))
    const nativeTokens = uniqueTokens.filter((t) => !webTokenSet.has(t))
    const baseMessage = {
      data,
      // Ring with the phone's default notification sound (and vibrate) even when the app is in the background
      android: {
        priority: 'high',
        // A job offer is worthless once the broadcast window (5 min) closes
        ...(isBroadcast ? { ttl: 300000 } : {}),
        notification: {
          sound: 'default',
          defaultSound: true,
          defaultVibrateTimings: true,
          // Only set channelId if explicitly configured; otherwise FCM uses the app manifest default / fallback channel
          ...(process.env.FIREBASE_ANDROID_CHANNEL_ID
            ? { channelId: process.env.FIREBASE_ANDROID_CHANNEL_ID }
            : {}),
        },
      },
      apns: {
        headers: {
          'apns-priority': '10',
          ...(isBroadcast ? { 'apns-expiration': String(Math.floor(Date.now() / 1000) + 300) } : {}),
        },
        payload: { aps: { sound: 'default' } },
      },
      webpush: {
        headers: { Urgency: 'high', ...(isBroadcast ? { TTL: '300' } : {}) },
        notification: {
          icon: '/icon-192.png',
          badge: '/favicon.png',
          vibrate: isBroadcast ? [250, 120, 250, 120, 250] : [200, 100, 200],
          requireInteraction: isBroadcast,
          // Same tag per booking: a newer notification replaces the older one instead of stacking
          tag: String(payload.data?.bookingId || type || 'kaamexpert'),
        },
        ...(httpsLink ? { fcmOptions: { link: httpsLink } } : {}),
      },
    }

    const messaging = getMessagingClient()
    if (!messaging) throw new Error('Firebase Admin not configured properly')

    const batches = []
    if (webTokens.length) {
      batches.push({
        tokens: webTokens,
        message: {
          ...baseMessage,
          data: { ...data, title: String(payload.title || ''), body: String(payload.body || ''), ...(payload.icon ? { icon: String(payload.icon) } : {}) },
          // Web push has no OS-level notification block; keep only the webpush transport options
          android: undefined,
          apns: undefined,
          // No webpush.notification either: it would make the browser display a second alert by itself
          webpush: { headers: baseMessage.webpush.headers },
        },
      })
    }
    if (nativeTokens.length) {
      const notification = { title: payload.title, body: payload.body }
      if (payload.icon) notification.imageUrl = payload.icon
      batches.push({ tokens: nativeTokens, message: { ...baseMessage, notification } })
    }

    const sent = await Promise.all(
      batches.map(async (b) => ({ tokens: b.tokens, res: await messaging.sendEachForMulticast({ ...b.message, tokens: b.tokens }) })),
    )
    const sentTokens = sent.flatMap((x) => x.tokens)
    const response = {
      successCount: sent.reduce((n, x) => n + (x.res.successCount || 0), 0),
      failureCount: sent.reduce((n, x) => n + (x.res.failureCount || 0), 0),
      responses: sent.flatMap((x) => x.res.responses || []),
    }
    // Per-device outcome (used by the test endpoint to show exactly which device failed and why)
    response.results = response.responses.map((r, i) => ({ token: sentTokens[i], ok: !!r.success, error: r.error?.code || null }))
    console.log(`Successfully sent: ${response.successCount} messages to user ${userId} (${type})`)
    if (response.failureCount > 0) {
      const reasons = (response.responses || [])
        .filter((r) => !r.success)
        .map((r) => r.error?.code || r.error?.message || 'unknown')
      const removed = await pruneDeadTokens(userId, sentTokens, response.responses || [])
      console.log(`Failed: ${response.failureCount} messages to user ${userId} (${reasons.join(', ')}); removed ${removed} dead token(s)`)
    }
    return response
  } catch (error) {
    console.error(`Error sending notification to user ${userId}:`, error.message || error)
    // Don't throw - notifications are usually non-critical side effects
  }
}
