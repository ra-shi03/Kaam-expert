import { useEffect } from 'react'
import { createPortal } from 'react-dom'
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion'
import { CheckCircle2, Clock, Download, FileText, Printer, User, X, Zap } from 'lucide-react'
import InvoicePrintView from '../admin/InvoicePrintView.jsx'
import { useBranding } from '../../context/BrandingContext.jsx'
import { downloadInvoicePdf, getBookingTypeInfo, getContractorInvoiceLines, getContractorSummaryRows, getInvoiceBreakdown } from '../../lib/invoicePdf.js'

/**
 * Mobile-friendly invoice receipt modal shown in the customer app when tapping "View Invoice"
 * on a completed booking card or billing history row. Portaled to document.body so it sits cleanly
 * above the bottom navigation bar with a sticky "Download Invoice" PDF button.
 */
export function BookingInvoiceModal({ data, onClose }) {
  const reduce = useReducedMotion()
  const { companyInfo, logoUrl, hasCustomLogo } = useBranding()

  useEffect(() => {
    if (!data) return
    const onKey = (e) => {
      if (e.key === 'Escape') onClose?.()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [data, onClose])

  if (!data) return null

  const { invoice, booking } = data
  const invoiceNumber = invoice?.invoiceNumber || 'INV-000000'
  const issuedDate = invoice?.issuedAt || invoice?.createdAt || booking?.createdAt || Date.now()
  const formattedDate = new Date(issuedDate).toLocaleDateString('en-IN', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  })

  const serviceName =
    booking?.contractorInfo?.services?.length > 0
      ? booking.contractorInfo.services.map((s) => s.serviceId?.name || s.name || 'Service').join(', ')
      : booking?.serviceId?.name || booking?.subcategoryId?.name || 'Service Booking'

  const workerNames =
    booking?.assignments?.length > 0
      ? booking.assignments.map((a) => a.labourId?.fullName).filter(Boolean).join(', ')
      : booking?.laborId?.fullName || ''

  const bookingTypeInfo = getBookingTypeInfo(booking)

  const {
    originalAmount,
    discount,
    discountLabel,
    subtotal,
    platformFee,
    taxes,
    totalAmount,
    walletUsed,
    netPaid,
    contractor,
  } = getInvoiceBreakdown({ invoice, booking })
  const displayLines = contractor?.services?.length ? getContractorInvoiceLines(contractor) : invoice?.lines
  const adjRows = getContractorSummaryRows(contractor)

  const handleDownloadPdf = () => {
    downloadInvoicePdf({ invoice, booking, companyInfo })
  }

  const modalContent = (
    <>
      <AnimatePresence>
        <div
          className="fixed inset-0 z-[300] flex items-end sm:items-center justify-center bg-slate-900/60 backdrop-blur-sm p-3 sm:p-4 hide-on-print"
          onClick={(e) => {
            e.stopPropagation()
            onClose()
          }}
        >
          <motion.div
            initial={reduce ? false : { opacity: 0, y: 24, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={reduce ? undefined : { opacity: 0, y: 24, scale: 0.98 }}
            transition={{ type: 'spring', stiffness: 320, damping: 28 }}
            onClick={(e) => e.stopPropagation()}
            className="flex w-full max-w-md max-h-[86dvh] flex-col overflow-hidden rounded-3xl bg-white shadow-2xl ring-1 ring-slate-900/10"
          >
            {/* Brand Header */}
            <div className="shrink-0 bg-linear-to-r from-[#001a38] via-[#002b5c] to-brand px-5 py-4 text-white flex items-center justify-between">
              <div className="flex items-center gap-3 min-w-0">
                {hasCustomLogo && logoUrl ? (
                  <img
                    src={logoUrl}
                    alt={companyInfo?.brandName || 'Business Logo'}
                    className="h-10 w-10 shrink-0 rounded-xl bg-white p-1 object-contain ring-1 ring-white/25"
                  />
                ) : (
                  <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-white/15 ring-1 ring-white/25">
                    <FileText className="h-5 w-5" aria-hidden />
                  </span>
                )}
                <div className="min-w-0">
                  <p className="text-[11px] font-bold uppercase tracking-wider text-white/75 truncate">
                    {companyInfo?.brandName || 'Kaam Expert'} · Tax Invoice
                  </p>
                  <p className="truncate font-mono text-sm font-black">#{invoiceNumber}</p>
                </div>
              </div>
              <button
                type="button"
                onClick={onClose}
                className="flex h-9 w-9 items-center justify-center rounded-full bg-white/15 text-white transition hover:bg-white/25"
                aria-label="Close invoice"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {/* Scrollable Body */}
            <div className="flex-1 overflow-y-auto p-5 space-y-4">
              {/* Meta Banner */}
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 rounded-2xl border border-slate-100 bg-slate-50/80 px-4 py-3 text-xs">
                <div>
                  <p className="font-bold text-slate-400 uppercase text-[10px]">Issued Date</p>
                  <p className="mt-0.5 font-extrabold text-slate-800">{formattedDate}</p>
                </div>
                {bookingTypeInfo ? (
                  <div className="sm:text-center">
                    <p className="font-bold text-slate-400 uppercase text-[10px]">Booking Type</p>
                    <p
                      className={`mt-0.5 inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-extrabold ${
                        bookingTypeInfo.isScheduled
                          ? 'bg-indigo-100 text-indigo-800'
                          : 'bg-sky-100 text-sky-800'
                      }`}
                    >
                      {bookingTypeInfo.isScheduled ? (
                        <Clock className="h-3 w-3" aria-hidden />
                      ) : (
                        <Zap className="h-3 w-3" aria-hidden />
                      )}
                      {bookingTypeInfo.label}
                    </p>
                  </div>
                ) : null}
                <div className={bookingTypeInfo ? 'col-span-2 sm:col-span-1 sm:text-right' : 'text-right'}>
                  <p className="font-bold text-slate-400 uppercase text-[10px]">Payment</p>
                  <p className="mt-0.5 inline-flex items-center gap-1 font-extrabold text-emerald-700">
                    <CheckCircle2 className="h-3.5 w-3.5" aria-hidden />
                    {booking?.paymentStatus || 'PAID'} · {booking?.paymentMethod || 'ONLINE'}
                  </p>
                </div>
              </div>
              {bookingTypeInfo?.scheduleText ? (
                <div className="flex items-center gap-2 rounded-xl border border-indigo-100 bg-indigo-50/60 px-3.5 py-2 text-xs text-indigo-900">
                  <Clock className="h-3.5 w-3.5 shrink-0 text-indigo-600" aria-hidden />
                  <span>
                    Scheduled For: <strong>{bookingTypeInfo.scheduleText}</strong>
                  </span>
                </div>
              ) : null}

              {/* Service & Worker Summary */}
              <div className="rounded-2xl border border-slate-200/80 p-4 space-y-2.5">
                {booking?.userId?.fullName ? (
                  <div className="flex items-center justify-between gap-2 border-b border-slate-100 pb-2.5 text-xs">
                    <div>
                      <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">Bill To</p>
                      <p className="mt-0.5 font-extrabold text-slate-900">{booking.userId.fullName}</p>
                    </div>
                    {booking.userId.phone ? (
                      <p className="font-mono text-[11px] font-semibold text-slate-500">+91 {booking.userId.phone}</p>
                    ) : null}
                  </div>
                ) : null}
                <div>
                  <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">Service</p>
                  <p className="mt-0.5 text-sm font-extrabold text-slate-900">{serviceName}</p>
                  {booking?.selectedSlotLabel ? (
                    <p className="text-xs font-medium text-slate-500 mt-0.5">
                      Duration: {booking.selectedSlotLabel}
                      {booking?.extraSlotLabel ? ` (+${booking.extraSlotLabel} extra)` : ''}
                    </p>
                  ) : null}
                </div>
                {workerNames ? (
                  <div className="flex items-center gap-2 border-t border-slate-100 pt-2.5 text-xs text-slate-600">
                    <User className="h-3.5 w-3.5 shrink-0 text-brand" aria-hidden />
                    <span>
                      Professional: <strong className="text-slate-900">{workerNames}</strong>
                    </span>
                  </div>
                ) : null}
              </div>

              {/* Line Items */}
              {Array.isArray(displayLines) && displayLines.length > 0 ? (
                <div className="rounded-2xl border border-slate-200/80 overflow-hidden">
                  <div className="bg-slate-50 px-4 py-2 border-b border-slate-100 flex justify-between text-[10px] font-bold uppercase tracking-wider text-slate-500">
                    <span>Item</span>
                    <span>Amount</span>
                  </div>
                  <div className="divide-y divide-slate-100">
                    {displayLines.map((line, i) => (
                      <div key={i} className="flex items-start justify-between gap-3 px-4 py-3 text-xs">
                        <div className="min-w-0">
                          <p className={`font-bold ${line.isDeduction ? 'text-red-600' : 'text-slate-800'}`}>{line.description}</p>
                          <p className="text-[11px] text-slate-500 mt-0.5">
                            Qty {line.billableUnits || 1} × ₹{Math.round(line.ratePerUnit || 0).toLocaleString('en-IN')}
                          </p>
                        </div>
                        <span className={`shrink-0 font-bold ${line.isDeduction ? 'text-red-600' : 'text-slate-900'}`}>
                          {line.amount < 0 ? '-' : ''}₹{Math.abs(Math.round(line.amount || 0)).toLocaleString('en-IN')}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              ) : null}

              {/* Totals */}
              <div className="rounded-2xl border border-slate-200/80 bg-slate-50/70 p-4 space-y-2 text-xs">
                {adjRows.map((r) => (
                  <div key={r.label} className={`flex justify-between ${r.kind === 'minus' ? 'font-semibold text-red-600' : 'text-slate-600'}`}>
                    <span>{r.label}</span>
                    <span>{r.amount < 0 ? '-' : r.kind === 'plus' ? '+' : ''}₹{Math.abs(Math.round(r.amount)).toLocaleString('en-IN')}</span>
                  </div>
                ))}
                {discount > 0 ? (
                  <>
                    <div className="flex justify-between text-slate-600">
                      <span>{adjRows.length ? 'Completed Work' : 'Original Amount'}</span>
                      <span className="font-semibold text-slate-900">₹{Math.round(originalAmount).toLocaleString('en-IN')}</span>
                    </div>
                    <div className="flex justify-between text-emerald-700 font-semibold">
                      <span>Offer {discountLabel ? `(${discountLabel})` : 'Discount'}</span>
                      <span>-₹{Math.round(discount).toLocaleString('en-IN')}</span>
                    </div>
                    <div className="flex justify-between text-slate-600 border-t border-slate-200/70 pt-1.5">
                      <span>Subtotal (After Offer)</span>
                      <span className="font-semibold text-slate-900">₹{Math.round(subtotal).toLocaleString('en-IN')}</span>
                    </div>
                  </>
                ) : (
                  <div className="flex justify-between text-slate-600">
                    <span>Subtotal</span>
                    <span className="font-semibold text-slate-900">₹{Math.round(subtotal).toLocaleString('en-IN')}</span>
                  </div>
                )}
                <div className="flex justify-between text-slate-600">
                  <span>Platform Fee</span>
                  <span className="font-semibold text-slate-900">₹{Math.round(platformFee).toLocaleString('en-IN')}</span>
                </div>
                <div className="flex justify-between text-slate-600">
                  <span>Taxes / GST</span>
                  <span className="font-semibold text-slate-900">₹{Math.round(taxes).toLocaleString('en-IN')}</span>
                </div>
                <div className="flex justify-between border-t border-slate-200 pt-2 text-sm font-extrabold text-slate-900">
                  <span>Total Amount</span>
                  <span className="text-brand">₹{Math.round(totalAmount).toLocaleString('en-IN')}</span>
                </div>
                {walletUsed > 0 && (
                  <>
                    <div className="flex justify-between text-emerald-700 font-semibold">
                      <span>Referral / Wallet Applied</span>
                      <span>-₹{Math.round(walletUsed).toLocaleString('en-IN')}</span>
                    </div>
                    <div className="flex justify-between border-t border-slate-200 pt-2 text-sm font-black text-slate-900">
                      <span>Net Paid</span>
                      <span className="text-emerald-700">₹{Math.round(netPaid).toLocaleString('en-IN')}</span>
                    </div>
                  </>
                )}
              </div>

              {/* Issued By (Business Setup details) */}
              <div className="rounded-2xl border border-slate-100 bg-slate-50/60 px-4 py-3 text-[11px] text-slate-500 space-y-1">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-bold text-slate-700">
                    {companyInfo?.legalName || companyInfo?.brandName || 'Kaam Expert'}
                  </span>
                  {companyInfo?.gstin ? (
                    <span className="font-mono text-[10px] font-semibold text-slate-600">GSTIN: {companyInfo.gstin}</span>
                  ) : companyInfo?.cin ? (
                    <span className="font-mono text-[10px] font-semibold text-slate-600">CIN: {companyInfo.cin}</span>
                  ) : null}
                </div>
                {companyInfo?.address ? <p className="leading-snug">{companyInfo.address}</p> : null}
                {companyInfo?.phone || companyInfo?.email ? (
                  <p className="text-[10px] text-slate-400">
                    {[companyInfo?.phone ? `+91 ${companyInfo.phone}` : '', companyInfo?.email || ''].filter(Boolean).join(' · ')}
                  </p>
                ) : null}
                {companyInfo?.invoiceFooterNote ? (
                  <p className="border-t border-slate-200/70 pt-1.5 text-[10px] text-slate-400">
                    {companyInfo.invoiceFooterNote}
                  </p>
                ) : null}
              </div>
            </div>

            {/* Sticky Action Footer */}
            <div className="shrink-0 flex items-center gap-2 border-t border-slate-100 bg-white px-5 py-3.5">
              <button
                type="button"
                onClick={onClose}
                className="rounded-2xl border border-slate-200 bg-white px-4 py-3 text-xs font-extrabold text-slate-700 transition hover:bg-slate-50"
              >
                Close
              </button>
              <button
                type="button"
                onClick={() => window.print()}
                className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl border border-slate-200 bg-slate-50 text-slate-700 transition hover:bg-slate-100"
                title="Print invoice"
                aria-label="Print invoice"
              >
                <Printer className="h-4 w-4" aria-hidden />
              </button>
              <button
                type="button"
                onClick={handleDownloadPdf}
                className="flex flex-1 items-center justify-center gap-2 rounded-2xl bg-brand py-3 text-xs font-extrabold text-white shadow-md shadow-brand/25 transition hover:bg-brand/90 active:scale-[0.98]"
              >
                <Download className="h-4 w-4" aria-hidden />
                Download Invoice
              </button>
            </div>
          </motion.div>
        </div>
      </AnimatePresence>

      <div className="print-only">
        <InvoicePrintView data={data} />
      </div>
    </>
  )

  return typeof document !== 'undefined' ? createPortal(modalContent, document.body) : modalContent
}
