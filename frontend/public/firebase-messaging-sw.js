// ---------------------------------------------------------------------------------------------
// Weak / no internet: never let the phone show its own "Web page not available" screen (with the URL).
// The app shell and its files are kept on the device and served when the network is slow or gone.
// ---------------------------------------------------------------------------------------------
const CACHE = 'ke-shell-v1';
const OFFLINE_URL = '/offline.html';
const SHELL_URL = '/';
const NAV_TIMEOUT_MS = 6000;

async function precache() {
  const cache = await caches.open(CACHE);
  await cache.add(new Request(OFFLINE_URL, { cache: 'reload' }));
  try {
    const res = await fetch(SHELL_URL, { cache: 'reload' });
    if (!res.ok) return;
    const html = await res.clone().text();
    await cache.put(SHELL_URL, res);
    const assets = [...html.matchAll(/(?:src|href)="(\/assets\/[^"]+)"/g)].map((m) => m[1]);
    await Promise.all(assets.map((a) => cache.add(a).catch(() => {})));
  } catch {
    /* offline during install: the offline page is already saved */
  }
}

self.addEventListener('install', (event) => {
  self.skipWaiting();
  event.waitUntil(precache());
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith('ke-shell-') && k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

// Page opens / reloads: fresh from the network, else the saved app, else the friendly offline page
async function handlePage(request) {
  const cache = await caches.open(CACHE);
  const network = fetch(request).then((res) => {
    if (res.ok && (res.headers.get('content-type') || '').includes('text/html')) cache.put(SHELL_URL, res.clone());
    return res;
  });
  try {
    const cached = await cache.match(SHELL_URL);
    if (!cached) return await network;
    const res = await Promise.race([
      network,
      new Promise((resolve) => setTimeout(() => resolve(cached), NAV_TIMEOUT_MS)),
    ]);
    // Server briefly down behind the proxy (502/503/504): show the app instead of the server's error page
    return res.status >= 500 ? cached : res;
  } catch {
    return (await cache.match(SHELL_URL)) || (await cache.match(OFFLINE_URL)) || Response.error();
  }
}

// Built files have unique names, so a saved copy is always correct
async function handleAsset(request) {
  const cache = await caches.open(CACHE);
  const cached = await cache.match(request);
  if (cached) return cached;
  const res = await fetch(request);
  const type = res.headers.get('content-type') || '';
  if (res.ok && !type.includes('text/html')) cache.put(request, res.clone());
  return res;
}

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname.startsWith('/api/') || url.pathname.startsWith('/socket.io') || url.pathname.startsWith('/uploads/')) return;

  if (request.mode === 'navigate') {
    // Real files (sitemap, robots, images opened directly) keep the browser's normal behaviour
    if (/\.[a-z0-9]+$/i.test(url.pathname)) return;
    event.respondWith(handlePage(request));
  } else if (url.pathname.startsWith('/assets/')) {
    event.respondWith(handleAsset(request));
  }
});

const firebaseConfig = {
  apiKey: "AIzaSyDRxk3hpYDa53V8gVaFd568A3Z5UeslDaE",
  authDomain: "kaamexpert.firebaseapp.com",
  projectId: "kaamexpert",
  storageBucket: "kaamexpert.firebasestorage.app",
  messagingSenderId: "669163351420",
  appId: "1:669163351420:web:7c0240103ce80aa034c8f9",
  measurementId: "G-LVC8GXB1JM"
};

try {
  importScripts('https://www.gstatic.com/firebasejs/10.8.0/firebase-app-compat.js');
  importScripts('https://www.gstatic.com/firebasejs/10.8.0/firebase-messaging-compat.js');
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
} catch (error) {
  console.warn('[firebase-messaging-sw.js] Web push not available here:', error && error.message);
}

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
