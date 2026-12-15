/**
 * Razorpay checkout inside the mobile app (an Android/iOS WebView).
 *
 * Problem: in a WebView, Razorpay's UPI "intent" flow navigates the page to `upi://…` / `intent://…` links.
 * A WebView cannot open those, so the app shows its own "No internet connection" page, and "Try again"
 * then flashes "Web page not available". Cards, net banking, wallets and UPI "collect" (enter a UPI ID)
 * all work inside the checkout without leaving the page.
 *
 * So inside a WebView we show only those methods and turn off UPI intent / app-switching.
 * In a normal browser nothing changes.
 */

export function isWebViewApp() {
  if (typeof navigator === 'undefined') return false
  const ua = navigator.userAgent || ''
  // Android WebView: "; wv)". iOS WebView: AppleWebKit without "Safari/". Installed PWA: standalone display mode.
  const androidWv = /; wv\)/i.test(ua) || /Version\/[\d.]+ Chrome\/[\d.]+ Mobile/i.test(ua) && !/Safari\//i.test(ua)
  const iosWv = /iPhone|iPad|iPod/i.test(ua) && /AppleWebKit/i.test(ua) && !/Safari\//i.test(ua)
  return androidWv || iosWv
}

/** Returns Razorpay options that are safe inside the mobile app. Pass the normal options in. */
export function withWebViewSafeCheckout(options) {
  if (!isWebViewApp()) return options
  return {
    ...options,
    config: {
      display: {
        blocks: {
          pay: {
            name: 'Pay securely',
            instruments: [
              { method: 'upi', flows: ['collect'] }, // enter a UPI ID — no app switching
              { method: 'card' },
              { method: 'netbanking' },
              { method: 'wallet' },
            ],
          },
        },
        sequence: ['block.pay'],
        preferences: { show_default_blocks: false },
      },
    },
    retry: { enabled: true, max_count: 3 },
  }
}
