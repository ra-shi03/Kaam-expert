/** Minimal full-screen loader shown while the session or a route is loading (no logo / splash). */
export function AppRouteLoader() {
  return (
    <div
      className="flex min-h-dvh items-center justify-center bg-white"
      role="status"
      aria-live="polite"
      aria-label="Loading"
    >
      <div className="h-8 w-8 animate-spin rounded-full border-[3px] border-slate-200 border-t-brand" />
    </div>
  )
}
