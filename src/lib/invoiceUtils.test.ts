import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildInvoiceData,
  buildInvoiceNumber,
  buildRunningBillReceiptData,
  formatPdfCurrency,
  generateInvoicePdf,
  validateInvoiceIntegrity,
} from './invoiceUtils';
import type { Order, PaymentRecord, Restaurant, RestaurantSettings, RunningBill } from '../types';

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

test('buildInvoiceNumber produces deterministic unique receipt IDs without duplication', () => {
  const first = buildInvoiceNumber(sampleOrder);
  const second = buildInvoiceNumber(sampleOrder);
  assert.equal(first, 'RCP-QS-4812');
  assert.equal(first, second);
});

test('buildInvoiceData computes accurate totals, payment status, and passes integrity validation', () => {
  const paidInv = buildInvoiceData(sampleOrder, [samplePayment], sampleRestaurant, sampleSettings);
  assert.equal(paidInv.invoiceNumber, 'RCP-QS-4812');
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

  // Unpaid order stays PENDING with full balance due and NO confirmedAt timestamp
  const unpaidOrder: Order = { ...sampleOrder, id: 'ord_102', orderCode: 'QS-4813', status: 'SERVED', paymentStatus: 'UNPAID' };
  const unpaidInv = buildInvoiceData(unpaidOrder, [], sampleRestaurant, sampleSettings);
  assert.equal(unpaidInv.paymentStatus, 'PENDING');
  assert.equal(unpaidInv.confirmedAt, '');
  assert.equal(unpaidInv.balanceDue, 1017.5);
  assert.equal(unpaidInv.paymentMethodLabel, 'Unpaid');

  // Pending UPI verification request must NOT mark receipt PAID
  const pendingUpiPay: PaymentRecord = { ...samplePayment, id: 'pay_pend', orderId: 'ord_102', status: 'PENDING', paidAt: '' };
  const pendingInv = buildInvoiceData(unpaidOrder, [pendingUpiPay], sampleRestaurant, sampleSettings);
  assert.equal(pendingInv.paymentStatus, 'PENDING');
  assert.equal(pendingInv.confirmedAt, '');
  assert.equal(pendingInv.paidAmount, 0);
  assert.equal(pendingInv.balanceDue, 1017.5);
  assert.equal(pendingInv.paymentMethodLabel, 'UPI (Pending Verification)');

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

test('generateInvoicePdf creates valid one-page no-GST PDF binaries for A4, 80mm thermal, and 58mm thermal receipts', () => {
  const decimalOrder: Order = {
    ...sampleOrder,
    orderCode: 'QS-1043',
    subtotal: 993.81,
    taxAmount: 24.85,
    serviceChargeAmount: 24.84,
    grandTotal: 1043.5,
  };
  const inv = buildInvoiceData(
    decimalOrder,
    [{ ...samplePayment, orderCode: 'QS-1043', amount: 1043.5 }],
    sampleRestaurant,
    sampleSettings
  );
  assert.equal(inv.grandTotal, 1043.5);
  assert.equal(formatPdfCurrency(1043.5, '₹'), 'Rs. 1,043.50');

  for (const format of ['A4', 'THERMAL_80', 'THERMAL_58'] as const) {
    const doc = generateInvoicePdf(inv, format);
    const pdfStr = doc.output();
    assert.ok(pdfStr.startsWith('%PDF-'), `Expected valid PDF header for ${format}`);
    assert.ok(pdfStr.length > 1000, `Expected non-trivial PDF content for ${format}`);
    assert.equal(doc.getNumberOfPages(), 1, `Expected single-page PDF for ${format}`);
    // Strictly forbid any GST/CGST/SGST/IGST/TAX INVOICE wording inside generated PDF stream
    for (const forbidden of ['GST', 'CGST', 'SGST', 'IGST', 'TAX INVOICE']) {
      assert.equal(
        pdfStr.toUpperCase().includes(forbidden),
        false,
        `Forbidden term "${forbidden}" found in ${format} receipt PDF`
      );
    }
    assert.ok(pdfStr.includes('DIGITAL PAYMENT RECEIPT'), `Expected DIGITAL PAYMENT RECEIPT heading for ${format}`);
    assert.ok(pdfStr.includes('RCP-QS-1043'), `Expected deterministic receipt number for ${format}`);
  }

  // Unpaid order PDF MUST NOT claim PAID or DIGITAL PAYMENT RECEIPT
  const pendingInv = buildInvoiceData(
    { ...decimalOrder, id: 'ord_unp', paymentStatus: 'UNPAID', status: 'PENDING' },
    [{ ...samplePayment, id: 'pay_u', orderId: 'ord_unp', status: 'PENDING', paidAt: '' }],
    sampleRestaurant,
    sampleSettings
  );
  const pendingPdf = generateInvoicePdf(pendingInv, 'A4').output();
  assert.ok(pendingPdf.includes('ORDER BILL SUMMARY'));
  assert.equal(pendingPdf.includes('DIGITAL PAYMENT RECEIPT'), false);
  assert.ok(pendingPdf.includes('PAYMENT PENDING'));
});

test('buildRunningBillReceiptData creates combined no-GST single-page receipts for multi-order UPI & Cash bills', () => {
  const bill: RunningBill = {
    id: 'RB-T1-84K2',
    restaurantId: 'rst_gip',
    tableId: 'tbl_1',
    tableNumber: 'T1',
    customerName: 'Aarav',
    status: 'CLOSED',
    paymentStatus: 'PAID',
    receiptNumber: 'RCP-RB-T1-84K2',
    orderIds: ['ord_101', 'ord_102'],
    orderCodes: ['QS-4812', 'QS-4819'],
    orders: [],
    items: [
      {
        id: 'oi_1',
        restaurantId: 'rst_gip',
        orderId: 'ord_101',
        orderCode: 'QS-4812',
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
        orderId: 'ord_102',
        orderCode: 'QS-4819',
        menuItemId: 'm_2',
        itemName: 'Garlic Butter Naan',
        unitPrice: 75,
        quantity: 3,
        lineTotal: 225,
        notes: '',
        createdAt: '2026-12-22T09:42:00.000Z',
      },
    ],
    subtotal: 925,
    discountAmount: 0,
    taxAmount: 46.25,
    serviceChargeAmount: 46.25,
    grandTotal: 1017.5,
    paidAmount: 1017.5,
    balanceDue: 0,
    paymentMethods: ['CASH'],
    paymentMethodLabel: 'CASH',
    paymentReference: '',
    openedAt: '2026-12-22T09:30:00.000Z',
    closedAt: '2026-12-22T10:05:00.000Z',
    confirmedAt: '2026-12-22T10:05:00.000Z',
    paymentSummary: {
      status: 'PAID',
      pendingVerification: false,
      pendingAmount: 0,
      pendingReference: '',
      pendingSubmittedAt: '',
      lastRejected: false,
      rejectedReference: '',
      method: 'CASH',
      reference: '',
      paidAmount: 1017.5,
      balanceDue: 0,
      confirmedAt: '2026-12-22T10:05:00.000Z',
      runningBillId: 'RB-T1-84K2',
    },
  };

  const receipt = buildRunningBillReceiptData(bill, sampleRestaurant, sampleSettings, []);
  assert.equal(receipt.invoiceNumber, 'RCP-RB-T1-84K2');
  assert.equal(receipt.runningBillId, 'RB-T1-84K2');
  assert.deepEqual(receipt.orderCodes, ['QS-4812', 'QS-4819']);
  assert.equal(receipt.paymentStatus, 'PAID');
  assert.equal(receipt.paymentMethodLabel, 'CASH');
  assert.equal(receipt.items[0].orderCode, 'QS-4812');
  assert.equal(receipt.items[1].orderCode, 'QS-4819');

  for (const format of ['A4', 'THERMAL_80', 'THERMAL_58'] as const) {
    const doc = generateInvoicePdf(receipt, format);
    const pdfStr = doc.output();
    assert.equal(doc.getNumberOfPages(), 1, `Expected 1-page combined PDF for ${format}`);
    assert.ok(pdfStr.includes('RCP-RB-T1-84K2'), `Missing combined receipt ID in ${format}`);
    assert.ok(pdfStr.includes('RB-T1-84K2'), `Missing running bill ID in ${format}`);
    assert.ok(pdfStr.includes('QS-4812'), `Missing first order code in ${format}`);
    assert.ok(pdfStr.includes('QS-4819'), `Missing second order code in ${format}`);
    assert.ok(pdfStr.includes('CASH'), `Missing CASH payment method in ${format}`);
    for (const forbidden of ['GST', 'CGST', 'SGST', 'IGST', 'TAX INVOICE']) {
      assert.equal(
        pdfStr.toUpperCase().includes(forbidden),
        false,
        `Forbidden term "${forbidden}" found in combined ${format} receipt PDF`
      );
    }
  }
});
