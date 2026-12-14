/**
 * Lightweight, zero-dependency A4 PDF 1.4 generator for customer booking invoices.
 * Produces a valid vector PDF with standard Type1 Helvetica/Helvetica-Bold fonts
 * and triggers a direct `.pdf` file download without opening a print dialog.
 */

import { calculateCompletedBookingBill } from './completedBillingHelper.js'

function sanitizePdfText(value) {
  return String(value ?? '')
    .replace(/₹/g, 'Rs. ')
    .replace(/•|·/g, '-')
    .replace(/–|—/g, '-')
    .replace(/[^\x20-\x7E]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

function pdfString(text) {
  const clean = sanitizePdfText(text)
    .replace(/\\/g, '\\\\')
    .replace(/\(/g, '\\(')
    .replace(/\)/g, '\\)')
  return `(${clean})`
}

function wrapText(text, maxChars) {
  const words = sanitizePdfText(text).split(' ').filter(Boolean)
  if (words.length === 0) return ['']
  const lines = []
  let current = ''
  for (const w of words) {
    if (!current) {
      current = w
    } else if (current.length + 1 + w.length <= maxChars) {
      current += ` ${w}`
    } else {
      lines.push(current)
      current = w
    }
  }
  if (current) lines.push(current)
  return lines
}

function formatInrText(amount) {
  return `Rs. ${Math.round(Number(amount) || 0).toLocaleString('en-IN')}`
}

/** Shared financial breakdown for Invoice UI, Print sheet, and PDF export */
/** Line items for a contractor invoice: completed work per service, plus a negative line for workers not completed. */
export function getContractorInvoiceLines(c) {
  const out = []
  for (const sv of c?.services || []) {
    out.push({
      description: `Service - ${sv.name} (${sv.completedQty} of ${sv.requestedQty} completed${sv.extraHours > 0 ? `, +${sv.extraHours} extra hr` : ''})`,
      billableUnits: sv.completedQty,
      ratePerUnit: sv.slotPrice,
      amount: sv.completedAmount,
    })
    if (sv.pendingQty > 0) {
      out.push({
        description: `Deducted - ${sv.name}: ${sv.pendingQty} worker${sv.pendingQty > 1 ? 's' : ''} did not complete`,
        billableUnits: sv.pendingQty,
        ratePerUnit: sv.slotPrice,
        amount: -sv.deductedAmount,
        isDeduction: true,
      })
    }
  }
  return out
}

/** Booked / deducted / extra rows shown above the totals of a contractor invoice. */
export function getContractorSummaryRows(c) {
  if (!c || (!(c.deducted > 0) && !(c.extra > 0))) return []
  const rows = [{ label: 'Booked Amount', amount: c.bookedAmount }]
  if (c.deducted > 0) rows.push({ label: 'Deducted (not completed)', amount: -c.deducted, kind: 'minus' })
  if (c.extra > 0) rows.push({ label: 'Extra Time', amount: c.extra, kind: 'plus' })
  return rows
}

export function getInvoiceBreakdown({ invoice, booking }) {
  // Contractor bookings are billed for COMPLETED workers only. Use the same calculation as the billing screen so
  // the invoice shows the same total, plus what was deducted for workers who did not complete.
  if (booking?.contractorInfo?.services?.length > 0) {
    const cb = calculateCompletedBookingBill(booking)
    const services = cb.serviceBreakdown || []
    const bookedAmount = services.reduce((sum, sv) => sum + sv.slotPrice * sv.requestedQty, 0)
    const deducted = services.reduce((sum, sv) => sum + sv.deductedAmount, 0)
    const extra = Math.max(0, cb.completedOriginalBasePrice - (bookedAmount - deducted))
    const walletUsed = !booking?.walletRefunded ? Math.max(0, Number(booking?.walletAmountUsed) || 0) : 0
    return {
      originalAmount: cb.completedOriginalBasePrice,
      discount: cb.completedDiscount,
      discountLabel: cb.discountLabel,
      subtotal: cb.completedBasePrice,
      platformFee: cb.completedPlatformFee,
      taxes: cb.completedTaxes,
      totalAmount: cb.completedTotalAmount,
      walletUsed,
      netPaid: Math.max(0, cb.completedTotalAmount - walletUsed),
      contractor: {
        services,
        bookedAmount,
        deducted,
        extra,
        totalRequested: cb.totalRequestedLabours,
        totalCompleted: cb.totalCompletedLabours,
      },
    }
  }

  const subtotal = Number(invoice?.subtotal ?? booking?.basePrice ?? 0)
  const discount = Math.max(
    0,
    Number(booking?.discount ?? ((Number(booking?.zoneDiscount) || 0) + (Number(booking?.maxHourDiscount) || 0))) || 0,
  )
  const originalAmount = Number(booking?.subTotal) > 0 ? Number(booking.subTotal) : subtotal + discount
  const discountLabel = booking?.discountLabel || (discount > 0 && originalAmount > 0 ? `${Math.round((discount / originalAmount) * 100)}% Off` : '')
  const platformFee = Number(booking?.platformFee ?? 0)
  const taxes = Number(invoice?.gstTotal ?? booking?.taxes ?? 0)
  const totalAmount = Number(invoice?.total ?? booking?.totalAmount ?? 0)
  const walletUsed = !booking?.walletRefunded ? Math.max(0, Number(booking?.walletAmountUsed) || 0) : 0
  const netPaid = Math.max(0, totalAmount - walletUsed)

  return {
    originalAmount,
    discount,
    discountLabel,
    subtotal,
    platformFee,
    taxes,
    totalAmount,
    walletUsed,
    netPaid,
  }
}

export function getBookingTypeInfo(booking) {
  const raw = String(booking?.type || booking?.bookingType || '').trim().toUpperCase()
  if (!raw) return null
  const isScheduled = raw === 'SCHEDULED' || raw === 'SCHEDULE'
  const label = isScheduled ? 'Scheduled' : raw === 'INSTANT' ? 'Instant' : raw
  let scheduleText = ''
  if (isScheduled && (booking?.scheduledAt || booking?.timeSlot)) {
    const datePart = booking?.scheduledAt
      ? new Date(booking.scheduledAt).toLocaleDateString('en-IN', {
          day: 'numeric',
          month: 'short',
          year: 'numeric',
        })
      : ''
    scheduleText = [datePart, booking?.timeSlot].filter(Boolean).join(' · ')
  }
  return { raw, isScheduled, label, scheduleText }
}

export function buildInvoicePdfBytes({ invoice, booking, companyInfo }) {
  const company = {
    brandName: 'Kaam Expert',
    legalName: 'Kaam Expert',
    tagline: 'Verified Workforce & Home Services',
    gstin: '',
    cin: '',
    address: '',
    phone: '',
    email: '',
    invoiceFooterNote: 'This is a computer-generated invoice and does not require a physical signature.',
    ...(companyInfo || {}),
  }
  const brandTitle = (company.brandName || company.legalName || 'Kaam Expert').toUpperCase()
  const tagline = company.tagline || 'Verified Workforce & Home Services'
  const taxLine = company.gstin ? `GSTIN: ${company.gstin}` : company.cin ? `CIN: ${company.cin}` : ''
  const addressLines = company.address ? wrapText(company.address, 48).slice(0, 2) : []
  const contactLine = [company.phone ? `+91 ${company.phone}` : '', company.email || ''].filter(Boolean).join('  |  ')

  const W = 595.28
  const H = 841.89
  const M = 44
  const cmds = []

  const drawRect = (x, yBottom, w, h, rgb) => {
    cmds.push(`${rgb[0]} ${rgb[1]} ${rgb[2]} rg`)
    cmds.push(`${x.toFixed(2)} ${yBottom.toFixed(2)} ${w.toFixed(2)} ${h.toFixed(2)} re f`)
  }

  const drawLine = (x1, y1, x2, y2, rgb = [0.85, 0.88, 0.92], lw = 0.75) => {
    cmds.push(`${lw} w`)
    cmds.push(`${rgb[0]} ${rgb[1]} ${rgb[2]} RG`)
    cmds.push(`${x1.toFixed(2)} ${y1.toFixed(2)} m ${x2.toFixed(2)} ${y2.toFixed(2)} l S`)
  }

  const drawText = (text, x, y, size = 10, font = 'F1', rgb = [0.08, 0.11, 0.17]) => {
    cmds.push('BT')
    cmds.push(`/${font} ${size} Tf`)
    cmds.push(`${rgb[0]} ${rgb[1]} ${rgb[2]} rg`)
    cmds.push(`1 0 0 1 ${x.toFixed(2)} ${y.toFixed(2)} Tm`)
    cmds.push(`${pdfString(text)} Tj`)
    cmds.push('ET')
  }

  const drawRightText = (text, rightX, y, size = 10, font = 'F1', rgb = [0.08, 0.11, 0.17]) => {
    const clean = sanitizePdfText(text)
    const approxWidth = clean.length * size * (font === 'F2' ? 0.54 : 0.50)
    drawText(clean, Math.max(M, rightX - approxWidth), y, size, font, rgb)
  }

  const invoiceNumber = invoice?.invoiceNumber || 'INV-000000'
  const issuedDate = new Date(invoice?.issuedAt || invoice?.createdAt || booking?.createdAt || Date.now())
    .toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })

  const clientName = booking?.userId?.fullName || 'Customer'
  const clientPhone = booking?.userId?.phone ? `+91 ${booking.userId.phone}` : ''
  const clientEmail = booking?.userId?.email || ''
  const locationText = booking?.address?.locationText || ''

  const workerNames =
    booking?.assignments?.length > 0
      ? booking.assignments.map((a) => a.labourId?.fullName).filter(Boolean).join(', ')
      : booking?.laborId?.fullName || ''

  // Top Header Banner
  drawRect(0, H - 122, W, 122, [0.0, 0.17, 0.36])
  drawText(brandTitle, M, H - 36, 17, 'F2', [1, 1, 1])
  drawText(tagline, M, H - 52, 9.5, 'F1', [0.78, 0.86, 0.96])
  let headerLeftY = H - 67
  for (const addrLine of addressLines) {
    drawText(addrLine, M, headerLeftY, 8.2, 'F1', [0.74, 0.83, 0.94])
    headerLeftY -= 11
  }
  if (taxLine) {
    drawText(taxLine, M, headerLeftY, 8.2, 'F1', [0.72, 0.81, 0.93])
  }

  drawRightText('TAX INVOICE', W - M, H - 36, 16, 'F2', [1, 1, 1])
  drawRightText(`Invoice #${invoiceNumber}`, W - M, H - 54, 10, 'F2', [0.92, 0.96, 1])
  drawRightText(`Date: ${issuedDate}`, W - M, H - 70, 9, 'F1', [0.78, 0.86, 0.96])
  if (contactLine) {
    drawRightText(contactLine, W - M, H - 86, 8, 'F1', [0.72, 0.81, 0.93])
  }

  let y = H - 152

  // Bill To & Booking Meta
  drawText('BILL TO', M, y, 8.5, 'F2', [0.45, 0.50, 0.58])
  drawText('PAYMENT & STATUS', 340, y, 8.5, 'F2', [0.45, 0.50, 0.58])
  y -= 16
  drawText(clientName, M, y, 12, 'F2', [0.06, 0.09, 0.16])
  drawText(`${booking?.paymentStatus || 'PAID'} - ${booking?.paymentMethod || 'ONLINE'}`, 340, y, 10.5, 'F2', [0.04, 0.48, 0.28])

  let leftY = y - 15
  let rightY = y - 15
  if (clientPhone) {
    drawText(clientPhone, M, leftY, 9.5, 'F1', [0.28, 0.33, 0.41])
    leftY -= 14
  }
  if (clientEmail) {
    drawText(clientEmail, M, leftY, 9.5, 'F1', [0.28, 0.33, 0.41])
    leftY -= 14
  }
  const bookingTypeInfo = getBookingTypeInfo(booking)
  if (bookingTypeInfo) {
    drawText(`Booking Type: ${bookingTypeInfo.label}`, 340, rightY, 9.5, 'F1', [0.28, 0.33, 0.41])
    rightY -= 14
    if (bookingTypeInfo.scheduleText) {
      drawText(`Scheduled For: ${bookingTypeInfo.scheduleText}`, 340, rightY, 9.2, 'F1', [0.28, 0.33, 0.41])
      rightY -= 14
    }
  }
  if (booking?.selectedSlotLabel) {
    drawText(`Duration: ${booking.selectedSlotLabel}`, 340, rightY, 9.5, 'F1', [0.28, 0.33, 0.41])
    rightY -= 14
  }
  if (workerNames) {
    drawText(`Professional: ${workerNames}`, 340, rightY, 9.5, 'F1', [0.28, 0.33, 0.41])
    rightY -= 14
  }
  if (locationText) {
    for (const line of wrapText(`Location: ${locationText}`, 48).slice(0, 3)) {
      drawText(line, M, leftY, 9, 'F1', [0.38, 0.43, 0.51])
      leftY -= 13
    }
  }

  y = Math.min(leftY, rightY) - 18
  drawLine(M, y, W - M, y)
  y -= 24

  // Table Header
  drawRect(M, y - 6, W - M * 2, 24, [0.95, 0.96, 0.98])
  drawText('DESCRIPTION', M + 10, y + 3, 8.5, 'F2', [0.35, 0.40, 0.48])
  drawRightText('QTY', 360, y + 3, 8.5, 'F2', [0.35, 0.40, 0.48])
  drawRightText('RATE', 450, y + 3, 8.5, 'F2', [0.35, 0.40, 0.48])
  drawRightText('AMOUNT', W - M - 10, y + 3, 8.5, 'F2', [0.35, 0.40, 0.48])
  y -= 24

  const contractorBreakdown = getInvoiceBreakdown({ invoice, booking }).contractor
  const lines = contractorBreakdown?.services?.length
    ? getContractorInvoiceLines(contractorBreakdown)
    : Array.isArray(invoice?.lines) && invoice.lines.length > 0
    ? invoice.lines
    : [{
        description: `Service - ${booking?.serviceId?.name || 'Booking Service'}`,
        billableUnits: booking?.quantity || 1,
        ratePerUnit: booking?.basePrice || 0,
        amount: booking?.basePrice || 0,
      }]

  for (const line of lines) {
    const descLines = wrapText(line.description || 'Service', 44)
    const lineRgb = line.isDeduction ? [0.75, 0.15, 0.15] : [0.08, 0.11, 0.17]
    drawText(descLines[0], M + 10, y, 10, 'F2', lineRgb)
    drawRightText(String(line.billableUnits ?? 1), 360, y, 10, 'F1', [0.20, 0.25, 0.33])
    drawRightText(formatInrText(line.ratePerUnit || 0), 450, y, 10, 'F1', [0.20, 0.25, 0.33])
    drawRightText(`${line.amount < 0 ? '-' : ''}${formatInrText(Math.abs(line.amount || 0))}`, W - M - 10, y, 10, 'F2', lineRgb)
    for (let i = 1; i < descLines.length; i++) {
      y -= 13
      drawText(descLines[i], M + 10, y, 9.5, 'F1', [0.35, 0.40, 0.48])
    }
    y -= 16
    drawLine(M, y, W - M, y, [0.92, 0.94, 0.96], 0.5)
    y -= 18
  }

  y -= 8

  // Totals Block (right-aligned)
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

  const sumX = 330
  const drawSummaryRow = (label, val, bold = false, rgb = [0.25, 0.30, 0.38]) => {
    drawText(label, sumX, y, bold ? 11 : 9.5, bold ? 'F2' : 'F1', rgb)
    drawRightText(val, W - M - 6, y, bold ? 11 : 9.5, bold ? 'F2' : 'F1', rgb)
    y -= 18
  }

  const adjRows = getContractorSummaryRows(contractor)
  for (const r of adjRows) {
    drawSummaryRow(
      r.label,
      `${r.amount < 0 ? '-' : r.kind === 'plus' ? '+' : ''}${formatInrText(Math.abs(r.amount))}`,
      false,
      r.kind === 'minus' ? [0.75, 0.15, 0.15] : [0.25, 0.30, 0.38],
    )
  }
  if (discount > 0) {
    drawSummaryRow(adjRows.length ? 'Completed Work' : 'Original Amount', formatInrText(originalAmount))
    drawSummaryRow(`Offer${discountLabel ? ` (${discountLabel})` : ' Discount'}`, `-${formatInrText(discount)}`, false, [0.04, 0.52, 0.30])
    drawSummaryRow('Subtotal (After Offer)', formatInrText(subtotal))
  } else {
    drawSummaryRow('Subtotal', formatInrText(subtotal))
  }
  drawSummaryRow('Platform Fee', formatInrText(platformFee))
  drawSummaryRow('Taxes / GST', formatInrText(taxes))
  drawLine(sumX, y + 8, W - M, y + 8, [0.80, 0.84, 0.89], 0.8)
  y -= 4
  drawSummaryRow('Total Amount', formatInrText(totalAmount), true, [0.06, 0.09, 0.16])

  if (walletUsed > 0) {
    drawSummaryRow('Referral / Wallet Applied', `-${formatInrText(walletUsed)}`, false, [0.04, 0.52, 0.30])
    drawLine(sumX, y + 8, W - M, y + 8, [0.80, 0.84, 0.89], 0.8)
    y -= 4
    drawSummaryRow('Net Paid', formatInrText(netPaid), true, [0.04, 0.45, 0.25])
  }

  // Footer
  drawLine(M, 82, W - M, 82)
  drawText(`Thank you for choosing ${company.brandName || 'Kaam Expert'}.`, M, 62, 9.5, 'F2', [0.30, 0.35, 0.43])
  drawText(
    company.invoiceFooterNote || 'This is a computer-generated invoice and does not require a physical signature.',
    M,
    47,
    8.5,
    'F1',
    [0.50, 0.55, 0.62],
  )

  const contentStream = cmds.join('\n')
  const encoder = new TextEncoder()
  const contentLen = encoder.encode(contentStream).length

  const objects = [
    '1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n',
    '2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n',
    `3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${W} ${H}] /Contents 4 0 R /Resources << /Font << /F1 5 0 R /F2 6 0 R >> >> >>\nendobj\n`,
    `4 0 obj\n<< /Length ${contentLen} >>\nstream\n${contentStream}\nendstream\nendobj\n`,
    '5 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj\n',
    '6 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>\nendobj\n',
  ]

  let pdf = '%PDF-1.4\n'
  const offsets = [0]
  for (const obj of objects) {
    offsets.push(encoder.encode(pdf).length)
    pdf += obj
  }
  const xrefStart = encoder.encode(pdf).length
  pdf += `xref\n0 ${objects.length + 1}\n`
  pdf += '0000000000 65535 f \n'
  for (let i = 1; i < offsets.length; i++) {
    pdf += `${String(offsets[i]).padStart(10, '0')} 00000 n \n`
  }
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefStart}\n%%EOF\n`

  return encoder.encode(pdf)
}

/**
 * Saves the invoice PDF. Mobile app WebViews/Android browsers often ignore `<a download>` on blob URLs
 * (that is what surfaced as an "exception" on phones), so on touch devices we hand the file to the
 * native share sheet (Save to Files / Drive / WhatsApp) and only fall back to a normal download.
 * Always resolves to true/false — never throws raw errors at the UI.
 */
export async function downloadInvoicePdf({ invoice, booking, companyInfo }) {
  try {
    const bytes = buildInvoicePdfBytes({ invoice, booking, companyInfo })
    const blob = new Blob([bytes], { type: 'application/pdf' })
    const safeBrand = sanitizePdfText(companyInfo?.brandName || 'KaamExpert').replace(/[^A-Za-z0-9_-]/g, '') || 'KaamExpert'
    const safeInv = sanitizePdfText(invoice?.invoiceNumber || booking?._id || 'invoice').replace(/[^A-Za-z0-9_-]/g, '') || 'invoice'
    const fileName = `${safeBrand}-Invoice-${safeInv}.pdf`

    const isTouch = typeof navigator !== 'undefined' && /Android|iPhone|iPad|iPod/i.test(navigator.userAgent || '')
    if (isTouch && typeof File !== 'undefined' && navigator.canShare && navigator.share) {
      try {
        const file = new File([blob], fileName, { type: 'application/pdf' })
        if (navigator.canShare({ files: [file] })) {
          await navigator.share({ files: [file], title: 'Invoice' })
          return true
        }
      } catch (err) {
        if (err?.name === 'AbortError') return true // user closed the share sheet
        // otherwise fall through to a normal download
      }
    }

    const url = URL.createObjectURL(blob)
    // Android WebView app wrappers ("; wv)") save blob downloads as an empty/broken file, which is what
    // phones report as "cannot display PDF". Open it inline in the viewer there instead.
    if (isTouch && /; wv\)|\bwv\b/i.test(navigator.userAgent || '')) {
      const w = window.open(url, '_blank')
      if (w) {
        window.setTimeout(() => URL.revokeObjectURL(url), 120000)
        return true
      }
    }
    const link = document.createElement('a')
    link.href = url
    link.download = fileName
    link.rel = 'noopener'
    document.body.appendChild(link)
    link.click()
    document.body.removeChild(link)
    window.setTimeout(() => URL.revokeObjectURL(url), 60000)
    return true
  } catch (err) {
    console.error('Invoice download failed', err)
    window.alert('We could not download the invoice right now. Please try again, or use the Print option.')
    return false
  }
}
