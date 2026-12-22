import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildInvoiceData,
  buildInvoiceNumber,
  formatPdfCurrency,
  generateInvoicePdf,
  validateInvoiceIntegrity,
} from './invoiceUtils';
import type { Order, PaymentRecord, Restaurant, RestaurantSettings } from '../types';

const sampleRestaurant: Partial<Restaurant> = {
  id: 'rst_gip',
  name: 'GIP Restaurant',
  address: 'Main Market Road, Patna',
  phone: '+91 9876543210',
  currency: 'INR',
};

const sampleSettings: RestaurantSettings = {
  restaurantId: 'rst_gip',
  taxRatePercent: 5,
  serviceChargePercent: 5,
  currencySymbol: '₹',
  autoConfirmOrders: false,
  kitchenAlertMinutes: 15,
  receiptFooter: 'Thank you for dining at GIP Restaurant.',
};

const sampleOrder: Order = {
  id: 'ord_101',
  restaurantId: 'rst_gip',
  orderCode: 'QS-4812',
  tableId: 'tbl_1',
  tableNumber: 'T1',
  customerName: 'Aarav',
  customerNotes: 'Less spicy',
  status: 'COMPLETED',
  paymentStatus: 'PAID',
  subtotal: 925,
  taxRate: 5,
  taxAmount: 46.25,
  serviceChargeRate: 5,
  serviceChargeAmount: 46.25,
  discountAmount: 0,
  grandTotal: 1017.5,
  idempotencyKey: 'idem_101',
  kitchenStartedAt: '',
  kitchenReadyAt: '',
  createdAt: '2026-12-22T09:30:00.000Z',
  updatedAt: '2026-12-22T10:00:00.000Z',
  items: [
    {
      id: 'oi_1',
      restaurantId: 'rst_gip',
      orderId: 'ord_101',
      menuItemId: 'm_1',
      itemName: 'Paneer Tikka Masala',
      unitPrice: 350,
      quantity: 2,
      lineTotal: 700,
      notes: '',
      createdAt: '2026-12-22T09:30:00.000Z',
    },
    {
      id: 'oi_2',
      restaurantId: 'rst_gip',
      orderId: 'ord_101',
      menuItemId: 'm_2',
      itemName: 'Garlic Butter Naan',
      unitPrice: 75,
      quantity: 3,
      lineTotal: 225,
      notes: '',
      createdAt: '2026-12-22T09:30:00.000Z',
    },
  ],
};

const samplePayment: PaymentRecord = {
  id: 'pay_101',
  restaurantId: 'rst_gip',
  orderId: 'ord_101',
  orderCode: 'QS-4812',
  amount: 1017.5,
  method: 'UPI',
  reference: 'UTR123456789',
  status: 'PAID',
  idempotencyKey: 'payk_101',
  processedByUserId: 'usr_cashier',
  paidAt: '2026-12-22T10:00:00.000Z',
  createdAt: '2026-12-22T10:00:00.000Z',
};

test('buildInvoiceNumber produces deterministic unique invoice IDs without duplication', () => {
  const first = buildInvoiceNumber(sampleOrder);
  const second = buildInvoiceNumber(sampleOrder);
  assert.equal(first, 'INV-QS-4812');
  assert.equal(first, second);
});

test('buildInvoiceData computes accurate totals, payment status, and passes integrity validation', () => {
  const paidInv = buildInvoiceData(sampleOrder, [samplePayment], sampleRestaurant, sampleSettings);
  assert.equal(paidInv.invoiceNumber, 'INV-QS-4812');
  assert.equal(paidInv.restaurantName, 'GIP Restaurant');
  assert.equal(paidInv.subtotal, 925);
  assert.equal(paidInv.taxAmount, 46.25);
  assert.equal(paidInv.serviceChargeAmount, 46.25);
  assert.equal(paidInv.grandTotal, 1017.5);
  assert.equal(paidInv.paidAmount, 1017.5);
  assert.equal(paidInv.balanceDue, 0);
  assert.equal(paidInv.paymentStatus, 'PAID');
  assert.equal(paidInv.paymentMethodLabel, 'UPI');
  assert.equal(paidInv.paymentReference, 'UTR123456789');
  assert.equal(validateInvoiceIntegrity(paidInv).valid, true);

  // Unpaid order stays PENDING with full balance due
  const unpaidOrder: Order = { ...sampleOrder, id: 'ord_102', orderCode: 'QS-4813', status: 'SERVED', paymentStatus: 'UNPAID' };
  const unpaidInv = buildInvoiceData(unpaidOrder, [], sampleRestaurant, sampleSettings);
  assert.equal(unpaidInv.paymentStatus, 'PENDING');
  assert.equal(unpaidInv.balanceDue, 1017.5);
  assert.equal(unpaidInv.paymentMethodLabel, 'Unpaid');

  // Partial payment shows PARTIAL status and exact remainder
  const partialPay: PaymentRecord = { ...samplePayment, orderId: 'ord_102', amount: 400 };
  const partialInv = buildInvoiceData(unpaidOrder, [partialPay], sampleRestaurant, sampleSettings);
  assert.equal(partialInv.paymentStatus, 'PARTIAL');
  assert.equal(partialInv.paidAmount, 400);
  assert.equal(partialInv.balanceDue, 617.5);

  // Refunded payment shows REFUNDED
  const refundedInv = buildInvoiceData(
    { ...unpaidOrder, status: 'CANCELLED' },
    [{ ...partialPay, status: 'REFUNDED' }],
    sampleRestaurant,
    sampleSettings
  );
  assert.equal(refundedInv.paymentStatus, 'REFUNDED');
});

test('validateInvoiceIntegrity flags mismatched totals', () => {
  const broken = buildInvoiceData({ ...sampleOrder, grandTotal: 999 }, [samplePayment], sampleRestaurant, sampleSettings);
  const res = validateInvoiceIntegrity(broken);
  assert.equal(res.valid, false);
  assert.ok(res.issues.length > 0);
});

test('formatPdfCurrency converts INR symbol safely for standard PDF Helvetica fonts', () => {
  assert.equal(formatPdfCurrency(1017.5, '₹'), 'Rs. 1,017.50');
  assert.equal(formatPdfCurrency(49.5, '$'), '$49.50');
});

test('generateInvoicePdf creates valid PDF binaries for A4, 80mm thermal, and 58mm thermal receipts', () => {
  const inv = buildInvoiceData(sampleOrder, [samplePayment], sampleRestaurant, sampleSettings);
  for (const format of ['A4', 'THERMAL_80', 'THERMAL_58'] as const) {
    const doc = generateInvoicePdf(inv, format);
    const pdfStr = doc.output();
    assert.ok(pdfStr.startsWith('%PDF-'), `Expected valid PDF header for ${format}`);
    assert.ok(pdfStr.length > 1000, `Expected non-trivial PDF content for ${format}`);
  }
});
