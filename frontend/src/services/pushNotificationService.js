import { app, messaging } from '../config/firebase.js';
import { getToken, onMessage } from 'firebase/messaging';
import { apiRequest } from '../api/http.js';
import { store } from '../store/index.js';
import { playNotificationSound } from '../lib/notificationSound.js';

const VAPID_KEY = import.meta.env.VITE_FIREBASE_VAPID_KEY;

// Request notification permission
export async function requestNotificationPermission() {
  if ('Notification' in window) {
    if (Notification.permission === 'granted') return true
    if (Notification.permission === 'denied') return false
    const permission = await Notification.requestPermission();
    if (permission === 'granted') {
      console.log('Notification permission granted');
      return true;
    } else {
      console.log('Notification permission denied');
      return false;
    }
  }
  return false;
}

// Register service worker explicitly and wait until it is active
async function registerServiceWorker() {
  if (!('serviceWorker' in navigator)) {
    return null
  }
  try {
    const registration = await navigator.serviceWorker.register('/firebase-messaging-sw.js')
    if (!registration.active) {
      await Promise.race([
        navigator.serviceWorker.ready,
        new Promise((resolve) => setTimeout(resolve, 4000)),
      ])
    }
    return registration
  } catch (error) {
    console.warn('Service Worker registration unavailable:', error?.message || error)
    return null
  }
}

function urlBase64ToUint8Array(base64String) {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4)
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/')
  const raw = atob(base64)
  const out = new Uint8Array(raw.length)
  for (let i = 0; i < raw.length; i += 1) out[i] = raw.charCodeAt(i)
  return out
}

/** Unsubscribes any stale PushManager subscription whose applicationServerKey doesn't match the current VAPID key. */
async function ensureMatchingPushSubscription(registration) {
  if (!VAPID_KEY || !registration?.pushManager) return
  try {
    const existing = await registration.pushManager.getSubscription()
    const existingKeyBuf = existing?.options?.applicationServerKey
    if (!existing || !existingKeyBuf) return
    const current = new Uint8Array(existingKeyBuf)
    const expected = urlBase64ToUint8Array(VAPID_KEY)
    const matches = current.length === expected.length && current.every((b, i) => b === expected[i])
    if (!matches) {
      await existing.unsubscribe()
      localStorage.removeItem('fcm_token_web')
    }
  } catch {
    /* ignore pushManager inspection failures */
  }
}

// Get FCM token
export async function getFCMToken() {
  if (!messaging) {
    console.warn('Firebase messaging is not initialized')
    return null
  }
  try {
    const registration = await registerServiceWorker()
    if (!registration) return null

    try {
      await registration.update()
    } catch {
      /* ignore transient SW update checks */
    }

    await ensureMatchingPushSubscription(registration)

    const token = await getToken(messaging, {
      vapidKey: VAPID_KEY || undefined,
      serviceWorkerRegistration: registration,
    })

    return token || null
  } catch (error) {
    console.error('Error getting FCM token:', error)
    throw error
  }
}

// Register FCM token with backend
export async function registerFCMToken(forceUpdate = false) {
  try {
    const state = store.getState();
    if (!state?.auth?.token) {
      console.log('User not authenticated, skipping FCM registration');
      return null;
    }

    const savedToken = localStorage.getItem('fcm_token_web');
    if (savedToken && !forceUpdate) {
      console.log('FCM token already registered locally');
      return savedToken;
    }

    const hasPermission = await requestNotificationPermission();
    if (!hasPermission) {
      console.log('Notification permission was not granted by the browser. Skipping FCM registration.');
      return null;
    }

    const token = await getFCMToken();
    if (!token) {
      throw new Error('Failed to retrieve FCM token from Firebase.');
    }

    const response = await apiRequest('/fcm-tokens/save', {
      method: 'POST',
      body: { token, platform: 'web', userAgent: navigator.userAgent }
    });

    if (response?.success) {
      localStorage.setItem('fcm_token_web', token);
      console.log('FCM token registered with backend');
      return token;
    } else {
      throw new Error(response?.message || 'Failed to register token with backend');
    }
  } catch (error) {
    console.error('Error registering FCM token:', error);
    throw error;
  }
}

// Send test push notification to the logged-in user
export async function sendTestNotification() {
  // Ensure token is registered with backend
  await registerFCMToken(true);

  // Trigger backend test notification
  const response = await apiRequest('/fcm-tokens/test', {
    method: 'POST',
  });
  return response;
}

/**
 * Shows a system notification while the app is open. Mobile Chrome (Android) does not allow
 * `new Notification()` — it must go through the service worker registration — so use that first
 * and only fall back to the constructor on desktop browsers that lack a registration.
 */
export async function showForegroundNotification(payload, isBroadcast = false) {
  if (typeof Notification === 'undefined' || Notification.permission !== 'granted') return false
  const title = payload?.data?.title || payload?.notification?.title || 'KaamExpert Notification'
  const options = {
    body: payload?.data?.body || payload?.notification?.body || '',
    icon: payload?.data?.icon || payload?.notification?.icon || '/icon-192.png',
    badge: '/favicon.png',
    data: payload?.data,
    tag: String(payload?.data?.bookingId || payload?.data?.type || 'kaamexpert'),
    renotify: false,
    vibrate: isBroadcast ? [250, 120, 250, 120, 250] : [200, 100, 200],
    requireInteraction: isBroadcast,
  }
  try {
    const reg = (await navigator.serviceWorker?.getRegistration('/firebase-messaging-sw.js')) || (await navigator.serviceWorker?.ready)
    if (reg) {
      await reg.showNotification(title, options)
      return true
    }
    new Notification(title, options)
    return true
  } catch (e) {
    console.warn('Could not show system notification in foreground:', e)
    return false
  }
}

// Setup foreground notification handler (returns unsubscribe function for React cleanup)
export function setupForegroundNotificationHandler(handler) {
  if (!messaging) return undefined;
  return onMessage(messaging, (rawPayload) => {
    // Web pushes are data-only (title/body in data); rebuild the notification block for the handlers below
    const payload = rawPayload?.notification || !rawPayload?.data?.title
      ? rawPayload
      : { ...rawPayload, notification: { title: rawPayload.data.title, body: rawPayload.data.body || '' } }
    console.log('Foreground message received:', payload);
    const isBroadcast = payload?.data?.type === 'booking_received'
    playNotificationSound({ urgent: isBroadcast });

    // App is open and visible: the in-app toast / job popup already announces it. Raising a system
    // notification as well is what made every push show twice.
    if (document.visibilityState !== 'visible') showForegroundNotification(payload, isBroadcast)

    if (handler) {
      handler(payload);
    }
  });
}

// Initialize push notifications (call this on app load)
export async function initializePushNotifications() {
  try {
    await registerServiceWorker();
  } catch (error) {
    console.error('Error initializing push notifications:', error);
  }
}
