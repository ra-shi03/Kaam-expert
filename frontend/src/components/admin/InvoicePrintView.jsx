import React from 'react'
import { getBookingTypeInfo, getContractorInvoiceLines, getContractorSummaryRows, getInvoiceBreakdown } from '../../lib/invoicePdf.js'
import { useBranding } from '../../context/BrandingContext.jsx'

export default function InvoicePrintView({ data }) {
  const { companyInfo, logoUrl, hasCustomLogo } = useBranding()
  if (!data) return null
  const { invoice, booking } = data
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
  const adjRows = getContractorSummaryRows(contractor)

  const clientName = booking?.userId?.fullName || 'Client'
  const clientEmail = booking?.userId?.email || ''
  const clientPhone = booking?.userId?.phone || ''
  const locationText = booking?.address?.locationText || ''

  const invoiceNumber = invoice?.invoiceNumber || 'INV-000000'
  const issuedDate = invoice?.issuedAt || invoice?.createdAt || booking?.createdAt || Date.now()
  const date = new Date(issuedDate).toLocaleDateString('en-IN', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  })

  const workerNames =
    booking?.assignments?.length > 0
      ? booking.assignments.map((a) => a.labourId?.fullName).filter(Boolean).join(', ')
      : booking?.laborId?.fullName || ''
  const bookingTypeInfo = getBookingTypeInfo(booking)

  const lines =
    Array.isArray(invoice?.lines) && invoice.lines.length > 0
      ? invoice.lines
      : [
          {
            description: `Service - ${booking?.serviceId?.name || 'Booking Service'}`,
            billableUnits: booking?.quantity || 1,
            ratePerUnit: subtotal,
            amount: subtotal,
          },
        ]

  return (
    <div className="bg-white text-slate-900 mx-auto w-full min-h-[297mm] [print-color-adjust:exact]">
      {/* Branded Navy Header matching Business Setup, PDF & Customer App Invoice */}
      <div className="bg-[#002b5c] text-white px-10 py-8 flex justify-between items-start gap-6">
        <div className="min-w-0">
          <div className="flex items-center gap-3">
            {hasCustomLogo && logoUrl ? (
              <img src={logoUrl} alt="" className="h-10 w-10 rounded-xl bg-white p-1 object-contain shrink-0" />
            ) : null}
            <div>
              <h1 className="text-2xl font-black tracking-tight uppercase">
                {companyInfo?.brandName || companyInfo?.legalName || 'Kaam Expert'}
              </h1>
              {companyInfo?.tagline ? (
                <p className="text-xs text-blue-100/85 mt-0.5">{companyInfo.tagline}</p>
              ) : null}
            </div>
          </div>
          {companyInfo?.address ? (
            <p className="text-[11px] text-blue-200/85 mt-2.5 max-w-md">{companyInfo.address}</p>
          ) : null}
          <div className="flex flex-wrap gap-x-4 gap-y-0.5 text-[11px] text-blue-200/85 mt-1">
            {companyInfo?.gstin ? <span>GSTIN: {companyInfo.gstin}</span> : null}
            {!companyInfo?.gstin && companyInfo?.cin ? <span>CIN: {companyInfo.cin}</span> : null}
            {companyInfo?.phone ? <span>Ph: +91 {companyInfo.phone}</span> : null}
            {companyInfo?.email ? <span>{companyInfo.email}</span> : null}
          </div>
        </div>
        <div className="text-right shrink-0">
          <p className="text-xl font-black tracking-wide uppercase">Tax Invoice</p>
          <p className="font-mono text-sm font-bold text-blue-100 mt-1.5">Invoice #{invoiceNumber}</p>
          <p className="text-xs text-blue-200/85 mt-0.5">Date: {date}</p>
        </div>
      </div>

      <div className="px-10 py-8">
        {/* Bill To & Booking Meta */}
        <div className="grid grid-cols-2 gap-8 pb-6 mb-6 border-b border-slate-200">
          <div>
            <h3 className="text-[11px] font-bold text-slate-400 uppercase tracking-wider mb-2">Bill To</h3>
            <p className="text-base font-extrabold text-slate-900">{clientName}</p>
            {clientPhone ? <p className="text-xs text-slate-600 mt-0.5">+91 {clientPhone}</p> : null}
            {clientEmail ? <p className="text-xs text-slate-600 mt-0.5">{clientEmail}</p> : null}
            {booking?.contractorInfo?.companyName ? (
              <p className="text-xs text-slate-700 mt-1 font-semibold">{booking.contractorInfo.companyName}</p>
            ) : null}
            {locationText ? <p className="text-xs text-slate-500 mt-1.5 leading-relaxed">{locationText}</p> : null}
          </div>

          <div className="text-right">
            <h3 className="text-[11px] font-bold text-slate-400 uppercase tracking-wider mb-2">Payment &amp; Status</h3>
            <p className="text-sm font-extrabold text-emerald-700">
              {booking?.paymentStatus || 'PAID'} · {booking?.paymentMethod || 'ONLINE'}
            </p>
            {bookingTypeInfo ? (
              <p className="text-xs text-slate-600 mt-1">
                Booking Type: <strong className="text-slate-900">{bookingTypeInfo.label}</strong>
              </p>
            ) : null}
            {bookingTypeInfo?.scheduleText ? (
              <p className="text-xs text-slate-600 mt-0.5">Scheduled For: {bookingTypeInfo.scheduleText}</p>
            ) : null}
            {booking?.selectedSlotLabel || booking?.hours ? (
              <p className="text-xs text-slate-600 mt-0.5">
                Duration: {booking?.selectedSlotLabel || `${booking?.hours || 1} hrs`}
                {booking?.extraSlotLabel ? ` (+${booking.extraSlotLabel} extra)` : ''}
              </p>
            ) : null}
            {workerNames ? <p className="text-xs text-slate-600 mt-0.5">Professional: {workerNames}</p> : null}
          </div>
        </div>

        {/* Line Items Table */}
        <table className="w-full mb-8 text-left border-collapse">
          <thead>
            <tr className="bg-slate-100 text-[11px] font-bold uppercase tracking-wider text-slate-600">
              <th className="py-3 px-4 w-1/2 rounded-l-lg">Description</th>
              <th className="py-3 px-4 text-right">Qty</th>
              <th className="py-3 px-4 text-right">Rate</th>
              <th className="py-3 px-4 text-right rounded-r-lg">Amount</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {contractor?.services?.length
              ? getContractorInvoiceLines(contractor).map((line, idx) => (
                  <tr key={`c${idx}`}>
                    <td className={`py-3.5 px-4 text-sm font-bold ${line.isDeduction ? 'text-red-600' : 'text-slate-900'}`}>{line.description}</td>
                    <td className="py-3.5 px-4 text-right text-sm text-slate-700">{line.billableUnits}</td>
                    <td className="py-3.5 px-4 text-right text-sm text-slate-700">₹{Math.round(line.ratePerUnit || 0).toLocaleString('en-IN')}</td>
                    <td className={`py-3.5 px-4 text-right text-sm font-bold ${line.isDeduction ? 'text-red-600' : 'text-slate-900'}`}>
                      {line.amount < 0 ? '-' : ''}₹{Math.abs(Math.round(line.amount || 0)).toLocaleString('en-IN')}
                    </td>
                  </tr>
                ))
              : null}
            {(contractor?.services?.length ? [] : lines).map((line, idx) => {
              let relevantAssignments = []
              let actualDescription = line.description

              if (booking?.assignments?.length > 0) {
                const matchedService = booking.contractorInfo?.services?.[idx]
                if (matchedService && matchedService.serviceId) {
                  const targetId = matchedService.serviceId._id || matchedService.serviceId
                  relevantAssignments = booking.assignments.filter((a) => String(a.serviceId) === String(targetId))
                  if (line.description === 'Service - Contractor Service' && matchedService.serviceId.name) {
                    actualDescription = `Service - ${matchedService.serviceId.name}`
                  }
                } else {
                  relevantAssignments = booking.assignments
                }
              }

              const lineLabour =
                relevantAssignments.length > 0
                  ? relevantAssignments.map((a) => a.labourId?.fullName).filter(Boolean).join(', ')
                  : booking?.laborId?.fullName || (booking?.quantity > 1 ? `${booking.quantity} Labours` : '')

              return (
                <tr key={idx}>
                  <td className="py-3.5 px-4 text-sm text-slate-900">
                    <p className="font-bold">{actualDescription}</p>
                    {lineLabour ? <p className="text-xs text-slate-500 mt-0.5">Labour: {lineLabour}</p> : null}
                  </td>
                  <td className="py-3.5 px-4 text-right text-sm text-slate-700">{line.billableUnits || 1}</td>
                  <td className="py-3.5 px-4 text-right text-sm text-slate-700">₹{Math.round(line.ratePerUnit || 0).toLocaleString('en-IN')}</td>
                  <td className="py-3.5 px-4 text-right text-sm font-bold text-slate-900">₹{Math.round(line.amount || 0).toLocaleString('en-IN')}</td>
                </tr>
              )
            })}
          </tbody>
        </table>

        {/* Totals */}
        <div className="flex justify-end">
          <div className="w-full max-w-xs rounded-xl border border-slate-200 bg-slate-50/70 p-4 space-y-2 text-xs">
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
                <div className="flex justify-between font-semibold text-emerald-700">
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
            <div className="flex justify-between border-t border-slate-300 pt-2 text-sm font-extrabold text-slate-900">
              <span>Total Amount</span>
              <span className="text-[#002b5c]">₹{Math.round(totalAmount).toLocaleString('en-IN')}</span>
            </div>
            {walletUsed > 0 ? (
              <>
                <div className="flex justify-between font-semibold text-emerald-700">
                  <span>Referral / Wallet Applied</span>
                  <span>-₹{Math.round(walletUsed).toLocaleString('en-IN')}</span>
                </div>
                <div className="flex justify-between border-t border-slate-300 pt-2 text-sm font-black text-slate-900">
                  <span>Net Paid</span>
                  <span className="text-emerald-700">₹{Math.round(netPaid).toLocaleString('en-IN')}</span>
                </div>
              </>
            ) : null}
          </div>
        </div>

        {/* Footer */}
        <div className="mt-14 pt-6 border-t border-slate-200 text-xs text-slate-500">
          <p className="font-bold text-slate-700">Thank you for choosing {companyInfo?.brandName || 'Kaam Expert'}.</p>
          <p className="mt-1">
            {companyInfo?.invoiceFooterNote || 'This is a computer-generated invoice and does not require a physical signature.'}
          </p>
        </div>
      </div>
    </div>
  )
}
