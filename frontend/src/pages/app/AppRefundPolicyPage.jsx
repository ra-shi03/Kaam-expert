import { Undo2 } from 'lucide-react'
import { useAuth } from '../../hooks/useAuth.js'
import { useLegalContent } from '../../hooks/useLegalContent.js'
import { LegalDocument } from '../../components/legal/LegalDocument.jsx'

/** Logged-in view of the admin-managed refund policy (same renderer as Privacy / Terms / Cancellation). */
export function AppRefundPolicyPage() {
  const { user } = useAuth()
  const { content, updatedAt, loading, error, company } = useLegalContent('refund', user?.role ?? 'customer')

  return (
    <div className="mx-auto max-w-3xl pb-12 pt-2">
      <div className="mb-6 px-1">
        <h1 className="flex items-center gap-2 text-2xl font-extrabold tracking-tight text-slate-900">
          <Undo2 className="h-6 w-6 text-brand" /> Refund Policy
        </h1>
        <p className="mt-1 text-sm font-medium text-slate-500">
          When you get a refund, how it is paid, and how to raise a dispute.
          {updatedAt ? ` Last updated ${new Date(updatedAt).toLocaleDateString('en-IN', { day: 'numeric', month: 'long', year: 'numeric' })}.` : ''}
        </p>
      </div>
      {loading ? (
        <div className="flex h-32 items-center justify-center">
          <div className="h-6 w-6 animate-spin rounded-full border-2 border-brand border-r-transparent" />
        </div>
      ) : error ? (
        <div className="rounded-xl bg-rose-50 p-4 text-sm font-medium text-rose-600">{error}</div>
      ) : (
        <LegalDocument content={content || 'No refund policy available.'} company={company} />
      )}
    </div>
  )
}
