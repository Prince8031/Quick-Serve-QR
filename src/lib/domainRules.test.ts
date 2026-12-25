import test from 'node:test';
import assert from 'node:assert/strict';
import {
  assertSameRestaurant,
  buildCustomerQrLink,
  canRolePerformAction,
  canTransitionOrderStatus,
  computeAuthoritativeOrderTotals,
  formatCurrency,
  formatIndianNumber,
  hashPasswordSalted,
  isPrivatePreviewHost,
  isSafeImageUrl,
  isValidAppsScriptUrl,
  resolveCurrencySymbol,
  roundMoney,
} from './domainRules';

test('formatCurrency formats INR using Indian numbering system (e.g. ₹1,50,000.00)', () => {
  assert.equal(formatCurrency(150000), '₹1,50,000.00');
  assert.equal(formatCurrency(150000, '₹'), '₹1,50,000.00');
  assert.equal(formatCurrency(150000, 'INR'), '₹1,50,000.00');
  assert.equal(formatCurrency(1234567.5, '₹'), '₹12,34,567.50');
  assert.equal(formatCurrency(49.66, '₹'), '₹49.66');
  assert.equal(formatCurrency(0, '₹'), '₹0.00');
  assert.equal(formatCurrency(-0, '₹'), '₹0.00');
  assert.equal(formatCurrency(-150000, '₹'), '-₹1,50,000.00');
  assert.equal(formatIndianNumber(2500000), '25,00,000.00');
});

test('resolveCurrencySymbol dynamically respects restaurant saved currency and defaults to INR ₹', () => {
  assert.equal(resolveCurrencySymbol(undefined, undefined), '₹');
  assert.equal(resolveCurrencySymbol('', 'INR'), '₹');
  assert.equal(resolveCurrencySymbol('₹', 'USD'), '₹');
  assert.equal(resolveCurrencySymbol('', 'EUR'), '€');
  assert.equal(formatCurrency(12500, '€'), '€12,500.00');
});

test('computeAuthoritativeOrderTotals calculates subtotal, tax, service charge, and grand total from catalog', () => {
  const catalog = {
    itm_1: { id: 'itm_1', name: 'Truffle Burger', price: 16.5, isAvailable: true },
    itm_2: { id: 'itm_2', name: 'Matcha Latte', price: 6.25, isAvailable: true },
  };
  const result = computeAuthoritativeOrderTotals(
    [
      { menuItemId: 'itm_1', quantity: 2 },
      { menuItemId: 'itm_2', quantity: 1 },
    ],
    catalog,
    8.5,
    5
  );
  assert.equal(result.subtotal, 39.25);
  assert.equal(result.taxAmount, 3.34);
  assert.equal(result.serviceChargeAmount, 1.96);
  assert.equal(result.grandTotal, 44.55);
  assert.equal(result.lines.length, 2);
});

test('computeAuthoritativeOrderTotals rejects unavailable items and empty baskets', () => {
  const catalog = {
    itm_out: { id: 'itm_out', name: 'Sold Out Dish', price: 12, isAvailable: false },
  };
  assert.throws(() => computeAuthoritativeOrderTotals([], catalog, 8, 0), /at least one menu item/);
  assert.throws(
    () => computeAuthoritativeOrderTotals([{ menuItemId: 'itm_out', quantity: 1 }], catalog, 8, 0),
    /currently unavailable/
  );
});

test('order status state machine allows valid transitions and blocks terminal reversals', () => {
  assert.equal(canTransitionOrderStatus('PENDING', 'CONFIRMED'), true);
  assert.equal(canTransitionOrderStatus('CONFIRMED', 'PREPARING'), true);
  assert.equal(canTransitionOrderStatus('PREPARING', 'READY'), true);
  assert.equal(canTransitionOrderStatus('READY', 'SERVED'), true);
  assert.equal(canTransitionOrderStatus('SERVED', 'COMPLETED'), true);
  assert.equal(canTransitionOrderStatus('COMPLETED', 'PENDING'), false);
  assert.equal(canTransitionOrderStatus('CANCELLED', 'PREPARING'), false);
});

test('RBAC and restaurant isolation guards enforce strict tenant boundaries', () => {
  assert.equal(canRolePerformAction('OWNER', ['OWNER', 'MANAGER']), true);
  assert.equal(canRolePerformAction('KITCHEN', ['OWNER', 'MANAGER']), false);
  assert.equal(canRolePerformAction('SUPER_ADMIN', ['OWNER']), true);

  assert.equal(assertSameRestaurant('OWNER', 'rst_a', 'rst_a'), true);
  assert.equal(assertSameRestaurant('OWNER', 'rst_a', 'rst_b'), false);
  assert.equal(assertSameRestaurant('SUPER_ADMIN', 'rst_a', 'rst_b'), true);
});

test('isValidAppsScriptUrl accepts only HTTPS Google Apps Script Web App /exec URLs', () => {
  assert.equal(
    isValidAppsScriptUrl('https://script.google.com/macros/s/AKfycbx123456789/exec'),
    true
  );
  assert.equal(isValidAppsScriptUrl('http://script.google.com/macros/s/abc/exec'), false);
  assert.equal(isValidAppsScriptUrl('https://evil.example.com/macros/s/abc/exec'), false);
  assert.equal(isValidAppsScriptUrl('javascript:alert(1)'), false);
});

test('buildCustomerQrLink routes mobile QR codes to public Apps Script /exec instead of private AI Studio hosts', () => {
  assert.equal(isPrivatePreviewHost('ais-dev-h7nbtjoi7asopiczt74xtb-374098256438.asia-southeast1.run.app'), true);
  assert.equal(isPrivatePreviewHost('ais-pre-h7nbtjoi7asopiczt74xtb-374098256438.asia-southeast1.run.app'), true);
  assert.equal(isPrivatePreviewHost('localhost'), true);
  assert.equal(isPrivatePreviewHost('menu.smartdine.in'), false);

  const gasResult = buildCustomerQrLink('qsqr_bistro01_t1a8f92e', {
    appsScriptUrl: 'https://script.google.com/macros/s/AKfycbx123456789/exec',
    currentOriginUrl: 'https://ais-dev-h7nbtjoi7asopiczt74xtb-374098256438.asia-southeast1.run.app/',
  });
  assert.equal(
    gasResult.url,
    'https://script.google.com/macros/s/AKfycbx123456789/exec?qr=qsqr_bistro01_t1a8f92e'
  );
  assert.equal(gasResult.mode, 'APPS_SCRIPT_PUBLIC');
  assert.equal(gasResult.isPublicMobileSafe, true);

  const privatePreviewResult = buildCustomerQrLink('qsqr_bistro01_t1a8f92e', {
    appsScriptUrl: '',
    currentOriginUrl: 'https://ais-dev-h7nbtjoi7asopiczt74xtb-374098256438.asia-southeast1.run.app/',
  });
  assert.equal(privatePreviewResult.mode, 'PRIVATE_PREVIEW_ONLY');
  assert.equal(privatePreviewResult.isPublicMobileSafe, false);

  const customPublicResult = buildCustomerQrLink('qsqr_bistro01_t1a8f92e', {
    appsScriptUrl: 'https://script.google.com/macros/s/AKfycbx123456789/exec',
    publicBaseUrl: 'https://menu.smartdine.in/order',
  });
  assert.equal(customPublicResult.url, 'https://menu.smartdine.in/order?qr=qsqr_bistro01_t1a8f92e');
  assert.equal(customPublicResult.mode, 'CUSTOM_PUBLIC');
  assert.equal(customPublicResult.isPublicMobileSafe, true);
});

test('isSafeImageUrl blocks javascript: URLs and permits Drive HTTPS and local assets', () => {
  assert.equal(isSafeImageUrl('/src/assets/images/dish_truffle_burger.jpg'), true);
  assert.equal(isSafeImageUrl('https://lh3.googleusercontent.com/d/abc123=w1000'), true);
  assert.equal(isSafeImageUrl('javascript:alert(1)'), false);
  assert.equal(isSafeImageUrl('http://insecure.example.com/img.png'), false);
});

test('hashPasswordSalted produces deterministic non-plaintext salted digests', () => {
  const h1 = hashPasswordSalted('MySecret123!', 'salt_a');
  const h2 = hashPasswordSalted('MySecret123!', 'salt_a');
  const h3 = hashPasswordSalted('MySecret123!', 'salt_b');
  assert.equal(h1, h2);
  assert.notEqual(h1, h3);
  assert.equal(h1.length, 64);
  assert.equal(roundMoney(10.005), 10.01);
});

test('integer-paise arithmetic avoids floating-point drift on INR bills (e.g. ₹1,043.50)', () => {
  const catalog = {
    a: { id: 'a', name: 'Special Thali', price: 347.83, isAvailable: true },
    b: { id: 'b', name: 'Sweet Lassi', price: 19.99, isAvailable: true },
  };
  const priced = computeAuthoritativeOrderTotals(
    [{ menuItemId: 'a', quantity: 3 }],
    catalog,
    0,
    0
  );
  // 347.83 * 3 = 1043.49 exactly (no .4900000000000002)
  assert.equal(priced.subtotal, 1043.49);
  assert.equal(priced.grandTotal, 1043.49);

  const lassi = computeAuthoritativeOrderTotals(
    [{ menuItemId: 'b', quantity: 3 }],
    catalog,
    0,
    0
  );
  assert.equal(lassi.subtotal, 59.97);
  assert.equal(formatCurrency(1043.5, '₹'), '₹1,043.50');

  assert.throws(() => computeAuthoritativeOrderTotals([{ menuItemId: 'b', quantity: 0 }], catalog, 0, 0), /Invalid quantity/);
  assert.throws(() => computeAuthoritativeOrderTotals([{ menuItemId: 'b', quantity: 1.5 }], catalog, 0, 0), /Invalid quantity/);
  assert.throws(() => computeAuthoritativeOrderTotals([{ menuItemId: 'b', quantity: -2 }], catalog, 0, 0), /Invalid quantity/);
});
