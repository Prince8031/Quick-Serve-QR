import { jsPDF } from 'jspdf';
import type { Order, PaymentMethod, PaymentRecord, Restaurant, RestaurantSettings, RunningBill } from '../types';
import { formatCurrency, fromPaise, resolveCurrencySymbol, roundMoney, toPaise } from './domainRules';

export type InvoicePaperFormat = 'A4' | 'THERMAL_80' | 'THERMAL_58';

export type DisplayPaymentStatus = 'PAID' | 'PENDING' | 'PARTIAL' | 'REFUNDED' | 'FAILED' | 'CANCELLED';

export interface InvoiceLineItem {
  id: string;
  name: string;
  quantity: number;
  unitPrice: number;
  lineTotal: number;
  notes?: string;
  orderCode?: string;
}

export interface InvoiceData {
  invoiceNumber: string;
  runningBillId?: string;
  orderCodes?: string[];
  orderId: string;
  orderCode: string;
  tableNumber: string;
  customerName: string;
  customerNotes: string;
  orderDate: string;
  issuedAt: string;
  confirmedAt: string;
  restaurantName: string;
  restaurantAddress: string;
  restaurantPhone: string;
  currencySymbol: string;
  items: InvoiceLineItem[];
  subtotal: number;
  discountAmount: number;
  taxRate: number;
  taxAmount: number;
  serviceChargeRate: number;
  serviceChargeAmount: number;
  grandTotal: number;
  paidAmount: number;
  balanceDue: number;
  paymentMethods: PaymentMethod[];
  paymentMethodLabel: string;
  paymentReference: string;
  paymentStatus: DisplayPaymentStatus;
  paymentRecords: PaymentRecord[];
  footerMessage: string;
}

/**
 * Generates a deterministic, unique receipt number tied 1:1 to an existing order
 * so viewing or reprinting never creates duplicate receipt entries.
 */
export function buildInvoiceNumber(order: Pick<Order, 'id' | 'orderCode'>): string {
  const cleaned = String(order.orderCode || order.id || '')
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9-]+/g, '');
  if (!cleaned) return 'RCP-ORDER';
  return cleaned.startsWith('RCP-') ? cleaned : `RCP-${cleaned}`;
}

export function buildInvoiceData(
  order: Order,
  allPayments: PaymentRecord[],
  restaurant: Partial<Restaurant> | undefined,
  settings: RestaurantSettings
): InvoiceData {
  const orderPayments = allPayments
    .filter((p) => p.orderId === order.id)
    .sort((a, b) => new Date(a.paidAt || a.createdAt).getTime() - new Date(b.paidAt || b.createdAt).getTime());

  const paidPayments = orderPayments.filter((p) => p.status === 'PAID');
  const refundedPayments = orderPayments.filter((p) => p.status === 'REFUNDED');

  const paidPaise = paidPayments.reduce((sum, p) => sum + toPaise(Number(p.amount || 0)), 0);
  const grandPaise = toPaise(Number(order.grandTotal || 0));
  const balancePaise = Math.max(0, grandPaise - paidPaise);
  const paidAmount = fromPaise(paidPaise);
  const grandTotal = fromPaise(grandPaise);
  const balanceDue = fromPaise(balancePaise);

  const methodsSet = Array.from(new Set(paidPayments.map((p) => p.method)));
  const pendingPayment = orderPayments.find((p) => p.status === 'PENDING');
  const paymentMethodLabel =
    methodsSet.length === 0
      ? pendingPayment
        ? `${pendingPayment.method} (Pending Verification)`
        : 'Unpaid'
      : methodsSet.length === 1
      ? methodsSet[0]
      : methodsSet.join(' + ');

  const refs = paidPayments
    .map((p) => String(p.reference || '').trim())
    .filter(Boolean);

  let paymentStatus: DisplayPaymentStatus = 'PENDING';
  if (order.status === 'CANCELLED') {
    paymentStatus = refundedPayments.length > 0 ? 'REFUNDED' : 'CANCELLED';
  } else if (paidPaise <= 0 && refundedPayments.length > 0) {
    paymentStatus = 'REFUNDED';
  } else if (order.paymentStatus === 'PAID' || (grandPaise > 0 && paidPaise >= grandPaise)) {
    paymentStatus = 'PAID';
  } else if (order.paymentStatus === 'PARTIAL' || paidPaise > 0) {
    paymentStatus = 'PARTIAL';
  } else {
    paymentStatus = 'PENDING';
  }

  const items: InvoiceLineItem[] = (order.items || []).map((line) => {
    const qty = Number(line.quantity || 0);
    const unitPaise = toPaise(Number(line.unitPrice || 0));
    const lineTotalPaise = line.lineTotal !== undefined ? toPaise(Number(line.lineTotal)) : unitPaise * qty;
    return {
      id: line.id,
      name: line.itemName,
      quantity: qty,
      unitPrice: fromPaise(unitPaise),
      lineTotal: fromPaise(lineTotalPaise),
      notes: line.notes || '',
    };
  });

  const latestPaidAt = paidPayments.length > 0 ? paidPayments[paidPayments.length - 1].paidAt : '';

  return {
    invoiceNumber: buildInvoiceNumber(order),
    orderId: order.id,
    orderCode: order.orderCode,
    tableNumber: order.tableNumber,
    customerName: String(order.customerName || '').trim(),
    customerNotes: String(order.customerNotes || '').trim(),
    orderDate: order.createdAt || order.updatedAt || new Date().toISOString(),
    issuedAt: latestPaidAt || order.updatedAt || order.createdAt,
    confirmedAt: paymentStatus === 'PAID' ? latestPaidAt || order.updatedAt || '' : '',
    restaurantName: String(restaurant?.name || 'GIP Restaurant').trim(),
    restaurantAddress: String(restaurant?.address || '').trim(),
    restaurantPhone: String(restaurant?.phone || '').trim(),
    currencySymbol: resolveCurrencySymbol(settings.currencySymbol, restaurant?.currency),
    items,
    subtotal: roundMoney(Number(order.subtotal || 0)),
    discountAmount: roundMoney(Number(order.discountAmount || 0)),
    taxRate: Number(order.taxRate || 0),
    taxAmount: roundMoney(Number(order.taxAmount || 0)),
    serviceChargeRate: Number(order.serviceChargeRate || 0),
    serviceChargeAmount: roundMoney(Number(order.serviceChargeAmount || 0)),
    grandTotal,
    paidAmount,
    balanceDue,
    paymentMethods: methodsSet,
    paymentMethodLabel,
    paymentReference: refs.join(', '),
    paymentStatus,
    paymentRecords: orderPayments,
    footerMessage: String(
      settings.receiptFooter || `Thank you for dining at ${restaurant?.name || 'our restaurant'}!`
    ).trim(),
  };
}

/**
 * Builds a combined, strictly no-GST digital receipt for a table's Running Bill.
 * Receipt ID format: RCP-<RunningBillID>.
 * Marks status PAID ONLY when the entire running bill balance is confirmed paid by staff.
 */
export function buildRunningBillReceiptData(
  bill: RunningBill,
  restaurant: Partial<Restaurant> | undefined,
  settings: Partial<RestaurantSettings> | undefined,
  relatedPayments: PaymentRecord[] = []
): InvoiceData {
  const rbId = String(bill.id || '').trim().toUpperCase();
  const receiptNumber = bill.receiptNumber || `RCP-${rbId}`;
  const isPaid = bill.paymentStatus === 'PAID' && toPaise(bill.balanceDue) <= 0;
  const paymentStatus: DisplayPaymentStatus = isPaid
    ? 'PAID'
    : bill.paymentStatus === 'PARTIAL' || toPaise(bill.paidAmount) > 0
    ? 'PARTIAL'
    : 'PENDING';

  const items: InvoiceLineItem[] = (bill.items || []).map((line) => {
    const qty = Number(line.quantity || 0);
    const unitPaise = toPaise(Number(line.unitPrice || 0));
    const lineTotalPaise = line.lineTotal !== undefined ? toPaise(Number(line.lineTotal)) : unitPaise * qty;
    return {
      id: line.id,
      name: line.itemName,
      quantity: qty,
      unitPrice: fromPaise(unitPaise),
      lineTotal: fromPaise(lineTotalPaise),
      notes: line.notes || '',
      orderCode: line.orderCode || '',
    };
  });

  const billPaymentRows = relatedPayments.filter(
    (p) =>
      (p.runningBillId && p.runningBillId.toUpperCase() === rbId) ||
      String(p.orderCode || '').toUpperCase() === rbId ||
      bill.orderIds.includes(p.orderId)
  );

  const methodLabel =
    bill.paymentMethods && bill.paymentMethods.length > 0
      ? bill.paymentMethods.join(' + ')
      : bill.paymentSummary?.pendingVerification
      ? `${bill.paymentSummary.pendingMethod || 'UPI'} (Pending Verification)`
      : 'Unpaid';

  return {
    invoiceNumber: receiptNumber,
    runningBillId: rbId,
    orderCodes: bill.orderCodes || [],
    orderId: bill.orderIds[0] || rbId,
    orderCode: (bill.orderCodes || []).join(', ') || rbId,
    tableNumber: bill.tableNumber,
    customerName: String(bill.customerName || '').trim(),
    customerNotes: '',
    orderDate: bill.openedAt || new Date().toISOString(),
    issuedAt: bill.confirmedAt || bill.closedAt || bill.openedAt || new Date().toISOString(),
    confirmedAt: isPaid ? bill.confirmedAt || bill.closedAt || '' : '',
    restaurantName: String(restaurant?.name || 'GIP Restaurant').trim(),
    restaurantAddress: String(restaurant?.address || '').trim(),
    restaurantPhone: String(restaurant?.phone || '').trim(),
    currencySymbol: resolveCurrencySymbol(settings?.currencySymbol, restaurant?.currency),
    items,
    subtotal: fromPaise(toPaise(bill.subtotal)),
    discountAmount: fromPaise(toPaise(bill.discountAmount)),
    taxRate: 0,
    taxAmount: fromPaise(toPaise(bill.taxAmount)),
    serviceChargeRate: 0,
    serviceChargeAmount: fromPaise(toPaise(bill.serviceChargeAmount)),
    grandTotal: fromPaise(toPaise(bill.grandTotal)),
    paidAmount: fromPaise(toPaise(bill.paidAmount)),
    balanceDue: fromPaise(toPaise(bill.balanceDue)),
    paymentMethods: bill.paymentMethods || [],
    paymentMethodLabel: methodLabel,
    paymentReference: bill.paymentReference || '',
    paymentStatus,
    paymentRecords: billPaymentRows,
    footerMessage: String(
      settings?.receiptFooter || `Thank you for dining at ${restaurant?.name || 'our restaurant'}!`
    ).trim(),
  };
}

/**
 * Formats currency safely for built-in PDF Helvetica font (which lacks the ₹ glyph).
 */
export function formatPdfCurrency(amount: number, symbol: string): string {
  const safeSym = symbol === '₹' ? 'Rs. ' : symbol === '€' ? 'EUR ' : symbol === '£' ? 'GBP ' : symbol;
  const formatted = formatCurrency(amount, symbol);
  return symbol === '₹' ? formatted.replace(/₹/g, safeSym) : formatted.replace(symbol, safeSym);
}

/**
 * Validates that receipt line totals, subtotal, charges, and grand total match exactly in integer paise.
 */
export function validateInvoiceIntegrity(invoice: InvoiceData): { valid: boolean; issues: string[] } {
  const issues: string[] = [];
  if (!invoice.invoiceNumber) issues.push('Missing receipt number.');
  if (!invoice.orderCode) issues.push('Missing order ID.');
  if (invoice.items.length === 0) issues.push('Receipt contains no line items.');

  const computedSubtotalPaise = invoice.items.reduce((sum, line) => sum + toPaise(line.unitPrice) * line.quantity, 0);
  if (Math.abs(computedSubtotalPaise - toPaise(invoice.subtotal)) > 5) {
    issues.push(`Line items total (${fromPaise(computedSubtotalPaise)}) differs from subtotal (${invoice.subtotal}).`);
  }

  const expectedGrandPaise = Math.max(
    0,
    toPaise(invoice.subtotal) -
      toPaise(invoice.discountAmount) +
      toPaise(invoice.taxAmount) +
      toPaise(invoice.serviceChargeAmount)
  );
  if (Math.abs(expectedGrandPaise - toPaise(invoice.grandTotal)) > 5) {
    issues.push(`Computed final total (${fromPaise(expectedGrandPaise)}) differs from recorded total (${invoice.grandTotal}).`);
  }

  return { valid: issues.length === 0, issues };
}

/**
 * Generates a clean, one-page digital receipt PDF formatted for A4, 80mm thermal, or 58mm thermal paper.
 * Strictly omits GST numbers, GST percentages, CGST, SGST, IGST, and tax breakdowns.
 * Never shows a PAID status before staff confirmation.
 */
export function generateInvoicePdf(invoice: InvoiceData, format: InvoicePaperFormat): jsPDF {
  const isThermal = format !== 'A4';
  const pageWidth = format === 'A4' ? 210 : format === 'THERMAL_80' ? 80 : 58;
  const margin = format === 'A4' ? 16 : format === 'THERMAL_80' ? 4.5 : 3;
  const contentWidth = pageWidth - margin * 2;
  const estimatedHeight = isThermal
    ? Math.max(
        130,
        102 +
          invoice.items.length * 8.5 +
          (invoice.runningBillId ? 6 : 0) +
          (invoice.restaurantAddress ? 6 : 0) +
          (invoice.restaurantPhone ? 5 : 0)
      )
    : 297;

  const doc = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: format === 'A4' ? 'a4' : [pageWidth, estimatedHeight],
  });

  const centerX = pageWidth / 2;
  let y = format === 'A4' ? 18 : 7.5;
  const money = (v: number) => formatPdfCurrency(v, invoice.currencySymbol);
  const isPaid = invoice.paymentStatus === 'PAID';

  const drawRule = (dashed = false) => {
    doc.setDrawColor(0, 0, 0);
    doc.setLineWidth(dashed ? 0.2 : 0.35);
    if (dashed && typeof (doc as unknown as { setLineDashPattern?: (p: number[], ph: number) => void }).setLineDashPattern === 'function') {
      (doc as unknown as { setLineDashPattern: (p: number[], ph: number) => void }).setLineDashPattern([1.2, 1.2], 0);
    }
    doc.line(margin, y, pageWidth - margin, y);
    if (dashed && typeof (doc as unknown as { setLineDashPattern?: (p: number[], ph: number) => void }).setLineDashPattern === 'function') {
      (doc as unknown as { setLineDashPattern: (p: number[], ph: number) => void }).setLineDashPattern([], 0);
    }
    y += isThermal ? 3.5 : 4.8;
  };

  // Header branding: Quick Serve QR + Restaurant Name
  doc.setTextColor(0, 0, 0);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(format === 'A4' ? 9.5 : 6.8);
  doc.text('QUICK SERVE QR', centerX, y, { align: 'center' });
  y += isThermal ? 4 : 5.5;

  doc.setFontSize(format === 'A4' ? 18 : format === 'THERMAL_80' ? 12 : 9.8);
  doc.text(invoice.restaurantName.toUpperCase(), centerX, y, { align: 'center' });
  y += isThermal ? 4 : 5.8;

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(format === 'A4' ? 9.2 : 7);
  if (invoice.restaurantAddress) {
    const addrLines = doc.splitTextToSize(invoice.restaurantAddress, contentWidth) as string[];
    doc.text(addrLines, centerX, y, { align: 'center' });
    y += addrLines.length * (isThermal ? 3.1 : 4.1);
  }
  if (invoice.restaurantPhone) {
    doc.text(`Tel: ${invoice.restaurantPhone}`, centerX, y, { align: 'center' });
    y += isThermal ? 3.3 : 4.2;
  }

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(format === 'A4' ? 10.5 : 7.6);
  doc.text(isPaid ? 'DIGITAL PAYMENT RECEIPT' : 'ORDER BILL SUMMARY', centerX, y, { align: 'center' });
  y += isThermal ? 2.8 : 3.8;
  drawRule(false);

  // Receipt Metadata
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(format === 'A4' ? 9.3 : format === 'THERMAL_80' ? 7.4 : 6.5);
  const addMetaRow = (label: string, value: string) => {
    doc.setFont('helvetica', 'bold');
    doc.text(label, margin, y);
    doc.setFont('helvetica', 'normal');
    doc.text(value, pageWidth - margin, y, { align: 'right' });
    y += isThermal ? 3.4 : 4.7;
  };

  addMetaRow('Receipt ID:', invoice.invoiceNumber);
  if (invoice.runningBillId) {
    addMetaRow('Running Bill ID:', invoice.runningBillId);
  }
  const codesLabel =
    invoice.orderCodes && invoice.orderCodes.length > 0 ? invoice.orderCodes.join(', ') : invoice.orderCode;
  if (codesLabel.length > (isThermal ? 20 : 38)) {
    doc.setFont('helvetica', 'bold');
    doc.text(invoice.orderCodes && invoice.orderCodes.length > 1 ? 'Order IDs:' : 'Order ID:', margin, y);
    y += isThermal ? 3.2 : 4.2;
    doc.setFont('helvetica', 'normal');
    const codeLines = doc.splitTextToSize(codesLabel, contentWidth) as string[];
    doc.text(codeLines, margin, y);
    y += codeLines.length * (isThermal ? 3.1 : 4.1);
  } else {
    addMetaRow(invoice.orderCodes && invoice.orderCodes.length > 1 ? 'Order IDs:' : 'Order ID:', codesLabel);
  }
  addMetaRow('Table:', `Table ${invoice.tableNumber}`);
  addMetaRow('Order Date:', new Date(invoice.orderDate || invoice.issuedAt).toLocaleString('en-IN'));
  if (invoice.customerName && invoice.customerName !== 'Table Guest') {
    addMetaRow('Customer:', invoice.customerName);
  }
  drawRule(true);

  // Table header
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(format === 'A4' ? 9.3 : format === 'THERMAL_80' ? 7.2 : 6.4);
  const qtyX = format === 'A4' ? pageWidth - margin - 62 : pageWidth - margin - (format === 'THERMAL_80' ? 29 : 21);
  const rateX = format === 'A4' ? pageWidth - margin - 32 : pageWidth - margin - (format === 'THERMAL_80' ? 15 : 10.5);
  const amtX = pageWidth - margin;
  const nameMaxWidth = qtyX - margin - 2;

  doc.text('Item', margin, y);
  doc.text('Qty', qtyX, y, { align: 'right' });
  doc.text('Rate', rateX, y, { align: 'right' });
  doc.text('Total', amtX, y, { align: 'right' });
  y += isThermal ? 3 : 4;
  drawRule(true);

  // Line Items
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(format === 'A4' ? 9.2 : format === 'THERMAL_80' ? 7.1 : 6.2);
  const lineStep = invoice.items.length > 14 && format === 'A4' ? 4.2 : isThermal ? 3.4 : 5;
  invoice.items.forEach((line) => {
    const showTag = Boolean(invoice.orderCodes && invoice.orderCodes.length > 1 && line.orderCode);
    const displayName = showTag ? `${line.name} [${line.orderCode}]` : line.name;
    const wrapped = doc.splitTextToSize(displayName, nameMaxWidth) as string[];
    doc.text(wrapped, margin, y);
    doc.text(String(line.quantity), qtyX, y, { align: 'right' });
    doc.text(format === 'THERMAL_58' ? line.unitPrice.toFixed(0) : line.unitPrice.toFixed(2), rateX, y, {
      align: 'right',
    });
    doc.text(money(line.lineTotal), amtX, y, { align: 'right' });
    y += Math.max(1, wrapped.length) * lineStep;
  });

  drawRule(true);

  // Totals (NO GST labels, percentages, numbers, or breakdowns)
  const addTotalRow = (label: string, value: string, bold = false) => {
    doc.setFont('helvetica', bold ? 'bold' : 'normal');
    doc.setFontSize(bold ? (format === 'A4' ? 12 : format === 'THERMAL_80' ? 9.2 : 8) : format === 'A4' ? 9.3 : 7.3);
    doc.text(label, margin, y);
    doc.text(value, pageWidth - margin, y, { align: 'right' });
    y += bold ? (isThermal ? 4.8 : 6.5) : isThermal ? 3.6 : 4.8;
  };

  addTotalRow('Subtotal', money(invoice.subtotal));
  if (invoice.discountAmount > 0) {
    addTotalRow('Discount', `-${money(invoice.discountAmount)}`);
  }
  if (invoice.serviceChargeAmount > 0) {
    addTotalRow('Service Charge', money(invoice.serviceChargeAmount));
  }
  if (invoice.taxAmount > 0) {
    addTotalRow('Additional Charge', money(invoice.taxAmount));
  }
  drawRule(false);
  addTotalRow(isPaid ? 'TOTAL PAID' : 'TOTAL AMOUNT', money(invoice.grandTotal), true);
  drawRule(true);

  // Payment Summary — PAID shown ONLY after staff confirmation
  addMetaRow('Payment Method:', invoice.paymentMethodLabel);
  addMetaRow('Payment Status:', isPaid ? 'PAID' : invoice.paymentStatus === 'PARTIAL' ? 'PARTIAL (PENDING)' : 'PAYMENT PENDING');
  if (isPaid && invoice.confirmedAt) {
    addMetaRow('Confirmed At:', new Date(invoice.confirmedAt).toLocaleString('en-IN'));
  }
  if (invoice.paidAmount > 0) {
    addMetaRow('Amount Paid:', money(invoice.paidAmount));
  }
  if (invoice.balanceDue > 0 && !isPaid) {
    addMetaRow('Remaining Balance:', money(invoice.balanceDue));
  }
  if (invoice.paymentReference) {
    addMetaRow('Transaction Ref:', invoice.paymentReference.slice(0, 28));
  }

  y += isThermal ? 2.2 : 5;
  drawRule(true);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(format === 'A4' ? 9 : 6.9);
  const footerLines = doc.splitTextToSize(invoice.footerMessage, contentWidth) as string[];
  doc.text(footerLines, centerX, y, { align: 'center' });
  y += footerLines.length * (isThermal ? 3.2 : 4.2) + 2;
  doc.setFontSize(format === 'A4' ? 7.8 : 6);
  doc.text('Powered by Quick Serve QR', centerX, y, { align: 'center' });

  return doc;
}

export function downloadInvoicePdf(invoice: InvoiceData, format: InvoicePaperFormat): void {
  const doc = generateInvoicePdf(invoice, format);
  const suffix = format === 'A4' ? 'A4' : format === 'THERMAL_80' ? '80mm' : '58mm';
  doc.save(`${invoice.invoiceNumber}_${suffix}.pdf`);
}
