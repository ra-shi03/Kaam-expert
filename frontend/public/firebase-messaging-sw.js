importScripts('https://www.gstatic.com/firebasejs/10.8.0/firebase-app-compat.js');
importScripts('https://www.gstatic.com/firebasejs/10.8.0/firebase-messaging-compat.js');

const firebaseConfig = {
  apiKey: "AIzaSyDRxk3hpYDa53V8gVaFd568A3Z5UeslDaE",
  authDomain: "kaamexpert.firebaseapp.com",
  projectId: "kaamexpert",
  storageBucket: "kaamexpert.firebasestorage.app",
  messagingSenderId: "669163351420",
  appId: "1:669163351420:web:7c0240103ce80aa034c8f9",
  measurementId: "G-LVC8GXB1JM"
};

firebase.initializeApp(firebaseConfig);

const messaging = firebase.messaging();

messaging.onBackgroundMessage((payload) => {
  console.log('[firebase-messaging-sw.js] Received background message ', payload);
  const notificationTitle = payload?.data?.title || payload?.notification?.title || 'Notification';
  const data = payload?.data || {};
  const notificationOptions = {
    body: payload?.data?.body || payload?.notification?.body || '',
    icon: '/icon-192.png',
    badge: '/favicon.png',
    data,
    // Same tag as the server-sent one, so the alert is replaced instead of shown twice
    tag: String(data.bookingId || data.type || 'kaamexpert'),
    renotify: false,
    vibrate: [200, 100, 200],
    requireInteraction: data.type === 'booking_received',
  };

  self.registration.showNotification(notificationTitle, notificationOptions);
});

// Fires for ALL background WebPush payloads (including when FCM auto-displays `notification` and skips onBackgroundMessage)
self.addEventListener('push', (event) => {
  try {
    const raw = event.data ? event.data.json() : null;
    const data = raw?.data || {};
    if (data.type === 'booking_received') {
      event.waitUntil(
        self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((windows) => {
          windows.forEach((client) => client.postMessage({ type: 'PLAY_BROADCAST_SOUND', bookingId: data.bookingId }));
        })
      );
    }
  } catch {
    /* non-JSON push payload */
  }
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const rawData = event.notification.data?.FCM_MSG?.data || event.notification.data || {};
  const rawTarget = rawData.url || event.notification.data?.FCM_MSG?.fcmOptions?.link || '/app';
  const targetUrl = new URL(rawTarget, self.location.origin).href;
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((windows) => {
      for (const client of windows) {
        if ('focus' in client) {
          if ('navigate' in client && targetUrl) client.navigate(targetUrl).catch(() => {});
          return client.focus();
        }
      }
      return self.clients.openWindow(targetUrl);
    })
  );
});
