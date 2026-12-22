import { jsPDF } from 'jspdf';
import type { Order, PaymentMethod, PaymentRecord, Restaurant, RestaurantSettings } from '../types';
import { formatCurrency, resolveCurrencySymbol, roundMoney } from './domainRules';

export type InvoicePaperFormat = 'A4' | 'THERMAL_80' | 'THERMAL_58';

export type DisplayPaymentStatus = 'PAID' | 'PENDING' | 'PARTIAL' | 'REFUNDED' | 'FAILED' | 'CANCELLED';

export interface InvoiceLineItem {
  id: string;
  name: string;
  quantity: number;
  unitPrice: number;
  lineTotal: number;
  notes?: string;
}

export interface InvoiceData {
  invoiceNumber: string;
  orderId: string;
  orderCode: string;
  tableNumber: string;
  customerName: string;
  customerNotes: string;
  issuedAt: string;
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
 * Generates a deterministic, unique invoice number tied 1:1 to an existing order
 * so reprinting or viewing never creates duplicate invoice entries.
 */
export function buildInvoiceNumber(order: Pick<Order, 'id' | 'orderCode'>): string {
  const cleaned = String(order.orderCode || order.id || '')
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9-]+/g, '');
  if (!cleaned) return 'INV-ORDER';
  return cleaned.startsWith('INV-') ? cleaned : `INV-${cleaned}`;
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

  const paidAmount = roundMoney(paidPayments.reduce((sum, p) => sum + Number(p.amount || 0), 0));
  const grandTotal = roundMoney(Number(order.grandTotal || 0));
  const balanceDue = Math.max(0, roundMoney(grandTotal - paidAmount));

  const methodsSet = Array.from(new Set(paidPayments.map((p) => p.method)));
  const paymentMethodLabel =
    methodsSet.length === 0 ? 'Unpaid' : methodsSet.length === 1 ? methodsSet[0] : methodsSet.join(' + ');

  const refs = paidPayments
    .map((p) => String(p.reference || '').trim())
    .filter(Boolean);

  let paymentStatus: DisplayPaymentStatus = 'PENDING';
  if (order.status === 'CANCELLED') {
    paymentStatus = refundedPayments.length > 0 ? 'REFUNDED' : 'CANCELLED';
  } else if (paidAmount <= 0 && refundedPayments.length > 0) {
    paymentStatus = 'REFUNDED';
  } else if (order.paymentStatus === 'PAID' || (grandTotal > 0 && paidAmount >= grandTotal)) {
    paymentStatus = 'PAID';
  } else if (order.paymentStatus === 'PARTIAL' || paidAmount > 0) {
    paymentStatus = 'PARTIAL';
  } else {
    paymentStatus = 'PENDING';
  }

  const items: InvoiceLineItem[] = (order.items || []).map((line) => ({
    id: line.id,
    name: line.itemName,
    quantity: Number(line.quantity || 0),
    unitPrice: roundMoney(Number(line.unitPrice || 0)),
    lineTotal: roundMoney(Number(line.lineTotal || Number(line.unitPrice || 0) * Number(line.quantity || 0))),
    notes: line.notes || '',
  }));

  const latestPaidAt = paidPayments.length > 0 ? paidPayments[paidPayments.length - 1].paidAt : '';

  return {
    invoiceNumber: buildInvoiceNumber(order),
    orderId: order.id,
    orderCode: order.orderCode,
    tableNumber: order.tableNumber,
    customerName: String(order.customerName || '').trim(),
    customerNotes: String(order.customerNotes || '').trim(),
    issuedAt: latestPaidAt || order.updatedAt || order.createdAt,
    restaurantName: String(restaurant?.name || 'Quick Serve QR').trim(),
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
      settings.receiptFooter || `Thank you for dining at ${restaurant?.name || 'our restaurant'}.`
    ).trim(),
  };
}

/**
 * Formats currency safely for built-in PDF Helvetica font (which does not include the ₹ glyph).
 */
export function formatPdfCurrency(amount: number, symbol: string): string {
  const safeSym = symbol === '₹' ? 'Rs. ' : symbol === '€' ? 'EUR ' : symbol === '£' ? 'GBP ' : symbol;
  const formatted = formatCurrency(amount, symbol);
  return symbol === '₹' ? formatted.replace(/₹/g, safeSym) : formatted.replace(symbol, safeSym);
}

/**
 * Validates that an invoice matches its line totals and has required identifying metadata.
 */
export function validateInvoiceIntegrity(invoice: InvoiceData): { valid: boolean; issues: string[] } {
  const issues: string[] = [];
  if (!invoice.invoiceNumber) issues.push('Missing invoice number.');
  if (!invoice.orderCode) issues.push('Missing order code.');
  if (invoice.items.length === 0) issues.push('Invoice contains no line items.');

  const computedSubtotal = roundMoney(
    invoice.items.reduce((sum, line) => sum + roundMoney(line.unitPrice * line.quantity), 0)
  );
  if (Math.abs(computedSubtotal - invoice.subtotal) > 0.05) {
    issues.push(`Line items total (${computedSubtotal}) differs from subtotal (${invoice.subtotal}).`);
  }

  const expectedGrand = Math.max(
    0,
    roundMoney(invoice.subtotal - invoice.discountAmount + invoice.taxAmount + invoice.serviceChargeAmount)
  );
  if (Math.abs(expectedGrand - invoice.grandTotal) > 0.05) {
    issues.push(`Computed grand total (${expectedGrand}) differs from recorded grand total (${invoice.grandTotal}).`);
  }

  return { valid: issues.length === 0, issues };
}

/**
 * Generates and downloads a real PDF invoice formatted for A4, 80mm thermal, or 58mm thermal paper.
 */
export function generateInvoicePdf(invoice: InvoiceData, format: InvoicePaperFormat): jsPDF {
  const isThermal = format !== 'A4';
  const pageWidth = format === 'A4' ? 210 : format === 'THERMAL_80' ? 80 : 58;
  const margin = format === 'A4' ? 16 : format === 'THERMAL_80' ? 4.5 : 3;
  const contentWidth = pageWidth - margin * 2;
  const estimatedHeight = isThermal
    ? Math.max(120, 88 + invoice.items.length * 9 + (invoice.restaurantAddress ? 6 : 0) + (invoice.restaurantPhone ? 5 : 0))
    : 297;

  const doc = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: format === 'A4' ? 'a4' : [pageWidth, estimatedHeight],
  });

  const centerX = pageWidth / 2;
  let y = format === 'A4' ? 20 : 8;
  const money = (v: number) => formatPdfCurrency(v, invoice.currencySymbol);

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
    y += isThermal ? 3.8 : 5;
  };

  // Header branding
  doc.setTextColor(0, 0, 0);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(format === 'A4' ? 18 : format === 'THERMAL_80' ? 12 : 10);
  doc.text(invoice.restaurantName.toUpperCase(), centerX, y, { align: 'center' });
  y += isThermal ? 4.2 : 6;

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(format === 'A4' ? 9.5 : 7.2);
  if (invoice.restaurantAddress) {
    const addrLines = doc.splitTextToSize(invoice.restaurantAddress, contentWidth) as string[];
    doc.text(addrLines, centerX, y, { align: 'center' });
    y += addrLines.length * (isThermal ? 3.2 : 4.2);
  }
  if (invoice.restaurantPhone) {
    doc.text(`Tel: ${invoice.restaurantPhone}`, centerX, y, { align: 'center' });
    y += isThermal ? 3.5 : 4.5;
  }

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(format === 'A4' ? 11 : 8);
  doc.text('TAX INVOICE / BILL RECEIPT', centerX, y, { align: 'center' });
  y += isThermal ? 3 : 4;
  drawRule(false);

  // Invoice Metadata
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(format === 'A4' ? 9.5 : format === 'THERMAL_80' ? 7.5 : 6.7);
  const addMetaRow = (label: string, value: string) => {
    doc.setFont('helvetica', 'bold');
    doc.text(label, margin, y);
    doc.setFont('helvetica', 'normal');
    doc.text(value, pageWidth - margin, y, { align: 'right' });
    y += isThermal ? 3.6 : 5;
  };

  addMetaRow('Invoice No:', invoice.invoiceNumber);
  addMetaRow('Order No:', invoice.orderCode);
  addMetaRow('Table:', `Table ${invoice.tableNumber}`);
  addMetaRow('Date:', new Date(invoice.issuedAt).toLocaleString('en-IN'));
  if (invoice.customerName && invoice.customerName !== 'Table Guest') {
    addMetaRow('Customer:', invoice.customerName);
  }
  drawRule(true);

  // Table header
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(format === 'A4' ? 9.5 : format === 'THERMAL_80' ? 7.4 : 6.5);
  const qtyX = format === 'A4' ? pageWidth - margin - 62 : pageWidth - margin - (format === 'THERMAL_80' ? 29 : 21);
  const rateX = format === 'A4' ? pageWidth - margin - 32 : pageWidth - margin - (format === 'THERMAL_80' ? 15 : 10.5);
  const amtX = pageWidth - margin;
  const nameMaxWidth = qtyX - margin - 2;

  doc.text('Item', margin, y);
  doc.text('Qty', qtyX, y, { align: 'right' });
  doc.text('Rate', rateX, y, { align: 'right' });
  doc.text('Total', amtX, y, { align: 'right' });
  y += isThermal ? 3.2 : 4.2;
  drawRule(true);

  // Line Items
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(format === 'A4' ? 9.5 : format === 'THERMAL_80' ? 7.2 : 6.3);
  invoice.items.forEach((line) => {
    const wrapped = doc.splitTextToSize(line.name, nameMaxWidth) as string[];
    doc.text(wrapped, margin, y);
    doc.text(String(line.quantity), qtyX, y, { align: 'right' });
    doc.text(format === 'THERMAL_58' ? line.unitPrice.toFixed(0) : line.unitPrice.toFixed(2), rateX, y, {
      align: 'right',
    });
    doc.text(money(line.lineTotal), amtX, y, { align: 'right' });
    y += Math.max(1, wrapped.length) * (isThermal ? 3.6 : 5.2);
  });

  drawRule(true);

  // Totals
  const addTotalRow = (label: string, value: string, bold = false) => {
    doc.setFont('helvetica', bold ? 'bold' : 'normal');
    doc.setFontSize(bold ? (format === 'A4' ? 12 : format === 'THERMAL_80' ? 9.2 : 8) : format === 'A4' ? 9.5 : 7.4);
    doc.text(label, margin, y);
    doc.text(value, pageWidth - margin, y, { align: 'right' });
    y += bold ? (isThermal ? 5 : 6.8) : isThermal ? 3.8 : 5;
  };

  addTotalRow('Subtotal', money(invoice.subtotal));
  if (invoice.discountAmount > 0) {
    addTotalRow('Discount', `-${money(invoice.discountAmount)}`);
  }
  if (invoice.taxAmount > 0 || invoice.taxRate > 0) {
    addTotalRow(`Tax / GST (${invoice.taxRate}%)`, money(invoice.taxAmount));
  }
  if (invoice.serviceChargeAmount > 0 || invoice.serviceChargeRate > 0) {
    addTotalRow(`Service Charge (${invoice.serviceChargeRate}%)`, money(invoice.serviceChargeAmount));
  }
  drawRule(false);
  addTotalRow('GRAND TOTAL', money(invoice.grandTotal), true);
  drawRule(true);

  // Payment Summary
  addMetaRow('Payment Method:', invoice.paymentMethodLabel);
  addMetaRow('Payment Status:', invoice.paymentStatus);
  if (invoice.paidAmount > 0) {
    addMetaRow('Amount Paid:', money(invoice.paidAmount));
  }
  if (invoice.balanceDue > 0) {
    addMetaRow('Balance Due:', money(invoice.balanceDue));
  }
  if (invoice.paymentReference) {
    addMetaRow('Reference:', invoice.paymentReference.slice(0, 28));
  }

  y += isThermal ? 2.5 : 6;
  drawRule(true);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(format === 'A4' ? 9.2 : 7);
  const footerLines = doc.splitTextToSize(invoice.footerMessage, contentWidth) as string[];
  doc.text(footerLines, centerX, y, { align: 'center' });
  y += footerLines.length * (isThermal ? 3.4 : 4.5) + 2;
  doc.setFontSize(format === 'A4' ? 8 : 6.2);
  doc.text('Powered by Quick Serve QR', centerX, y, { align: 'center' });

  return doc;
}

export function downloadInvoicePdf(invoice: InvoiceData, format: InvoicePaperFormat): void {
  const doc = generateInvoicePdf(invoice, format);
  const suffix = format === 'A4' ? 'A4' : format === 'THERMAL_80' ? '80mm' : '58mm';
  doc.save(`${invoice.invoiceNumber}_${suffix}.pdf`);
}
