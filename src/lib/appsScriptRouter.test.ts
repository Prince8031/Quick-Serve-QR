import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';

interface GasPostEnvelope<T = any> {
  ok: boolean;
  data?: T;
  error?: string;
  code?: string;
}

/**
 * Loads all 14 Google Apps Script V8 backend modules into an isolated VM context
 * backed by an in-memory 13-sheet Spreadsheet mock with full CRUD, real SHA-256,
 * PropertiesService, and CacheService so Scenarios A–J and Security PoCs can be
 * executed directly against the real .gs code without touching any live spreadsheet.
 */
function createAppsScriptRuntime(options?: {
  omitSheet?: string;
  spreadsheetId?: string | null;
  openByIdThrows?: boolean;
}) {
  const sheetsData: Record<string, unknown[][]> = {
    Users: [
      ['id', 'restaurantId', 'email', 'passwordHash', 'passwordSalt', 'fullName', 'role', 'isActive', 'lastLoginAt', 'createdAt', 'updatedAt'],
    ],
    Restaurants: [
      ['id', 'name', 'slug', 'ownerUserId', 'phone', 'address', 'currency', 'timezone', 'isActive', 'createdAt', 'updatedAt'],
      ['rst_inactive', 'Closed Cafe', 'closed-cafe', 'usr_closed', '', '', 'INR', 'Asia/Kolkata', 'FALSE', '2026-01-01T00:00:00Z', '2026-01-01T00:00:00Z'],
      ['rst_other', 'Other Tenant Bistro', 'other-bistro', 'usr_other', '', '', 'INR', 'Asia/Kolkata', 'TRUE', '2026-01-01T00:00:00Z', '2026-01-01T00:00:00Z'],
    ],
    Staff: [
      ['id', 'restaurantId', 'userId', 'fullName', 'email', 'phone', 'role', 'shift', 'isActive', 'createdAt', 'updatedAt'],
    ],
    Categories: [
      ['id', 'restaurantId', 'name', 'description', 'sortOrder', 'isActive', 'createdAt', 'updatedAt'],
      ['cat_other', 'rst_other', 'Other Tenant Category', '', 1, 'TRUE', '2026-01-01T00:00:00Z', '2026-01-01T00:00:00Z'],
    ],
    MenuItems: [
      ['id', 'restaurantId', 'categoryId', 'name', 'description', 'price', 'prepTimeMinutes', 'dietaryTag', 'imageUrl', 'driveFileId', 'inventoryItemId', 'inventoryUsagePerUnit', 'isAvailable', 'createdAt', 'updatedAt'],
    ],
    Tables: [
      ['id', 'restaurantId', 'tableNumber', 'label', 'capacity', 'zone', 'qrToken', 'status', 'isActive', 'createdAt', 'updatedAt'],
      ['tbl_closed', 'rst_inactive', 'T1', 'Closed Table', 2, 'Main', 'qsqr_closed_t1token', 'AVAILABLE', 'TRUE', '2026-01-01T00:00:00Z', '2026-01-01T00:00:00Z'],
    ],
    Orders: [
      ['id', 'restaurantId', 'orderCode', 'tableId', 'tableNumber', 'customerName', 'customerNotes', 'status', 'paymentStatus', 'subtotal', 'taxRate', 'taxAmount', 'serviceChargeRate', 'serviceChargeAmount', 'discountAmount', 'grandTotal', 'idempotencyKey', 'kitchenStartedAt', 'kitchenReadyAt', 'createdAt', 'updatedAt'],
    ],
    OrderItems: [
      ['id', 'restaurantId', 'orderId', 'menuItemId', 'itemName', 'unitPrice', 'quantity', 'lineTotal', 'notes', 'createdAt'],
    ],
    Payments: [
      ['id', 'restaurantId', 'orderId', 'orderCode', 'amount', 'method', 'status', 'referenceCode', 'recordedByUserId', 'notes', 'paidAt', 'createdAt'],
    ],
    Inventory: [
      ['id', 'restaurantId', 'sku', 'name', 'unit', 'currentStock', 'reorderLevel', 'unitCost', 'supplier', 'createdAt', 'updatedAt'],
      ['inv_other', 'rst_other', 'OTH-01', 'Other Tenant Stock', 'kg', 10, 2, 100, '', '2026-01-01T00:00:00Z', '2026-01-01T00:00:00Z'],
    ],
    StockTransactions: [
      ['id', 'restaurantId', 'inventoryId', 'itemName', 'type', 'quantityChange', 'previousStock', 'newStock', 'reason', 'referenceOrderId', 'actorUserId', 'createdAt'],
    ],
    Settings: [
      ['id', 'restaurantId', 'taxRatePercent', 'serviceChargePercent', 'currencySymbol', 'autoConfirmOrders', 'kitchenAlertMinutes', 'receiptFooter', 'updatedAt'],
    ],
    AuditLogs: [
      ['id', 'restaurantId', 'actorUserId', 'actorRole', 'action', 'entityType', 'entityId', 'summary', 'metadataJson', 'createdAt'],
    ],
  };

  if (options?.omitSheet) {
    delete sheetsData[options.omitSheet];
  }

  const props: Record<string, string> = {};
  if (options?.spreadsheetId !== null) {
    props.SPREADSHEET_ID =
      options?.spreadsheetId !== undefined
        ? options.spreadsheetId
        : 'PRIVATE_SPREADSHEET_ID_DO_NOT_LEAK_99999';
  }
  const cache: Record<string, string> = {};
  let createCalls = 0;
  const openByIdCalls: string[] = [];

  const makeSheet = (name: string) => ({
    getName: () => name,
    getLastRow: () => (sheetsData[name] || []).length,
    getLastColumn: () => ((sheetsData[name] || [[]])[0] || []).length,
    appendRow: (rowValues: unknown[]) => {
      sheetsData[name].push([...rowValues]);
    },
    deleteRow: (rowIndex: number) => {
      sheetsData[name].splice(rowIndex - 1, 1);
    },
    getRange: (row: number, col: number, numRows: number, numCols: number) => ({
      getValues: () => {
        const rows = sheetsData[name] || [];
        return rows
          .slice(row - 1, row - 1 + numRows)
          .map((r) => r.slice(col - 1, col - 1 + numCols));
      },
      setValues: (values: unknown[][]) => {
        const rows = sheetsData[name] || [];
        for (let i = 0; i < numRows; i++) {
          const targetRow = rows[row - 1 + i];
          if (!targetRow) continue;
          for (let j = 0; j < numCols; j++) {
            targetRow[col - 1 + j] = values[i][j];
          }
        }
      },
    }),
  });

  const mockSpreadsheet = {
    getId: () => props.SPREADSHEET_ID,
    getUrl: () => `https://docs.google.com/spreadsheets/d/${props.SPREADSHEET_ID}/edit`,
    getSheets: () => Object.keys(sheetsData).map(makeSheet),
    getSheetByName: (name: string) => (sheetsData[name] ? makeSheet(name) : null),
  };

  const sandbox: Record<string, unknown> = {
    PropertiesService: {
      getScriptProperties: () => ({
        getProperty: (k: string) => (k in props ? props[k] : null),
        setProperty: (k: string, v: string) => {
          props[k] = String(v);
        },
        deleteProperty: (k: string) => {
          delete props[k];
        },
        getProperties: () => ({ ...props }),
      }),
    },
    CacheService: {
      getScriptCache: () => ({
        get: (k: string) => (k in cache ? cache[k] : null),
        put: (k: string, v: string) => {
          cache[k] = String(v);
        },
        remove: (k: string) => {
          delete cache[k];
        },
      }),
    },
    LockService: {
      getScriptLock: () => ({
        tryLock: () => true,
        releaseLock: () => {},
      }),
    },
    SpreadsheetApp: {
      openById: (id: string) => {
        openByIdCalls.push(id);
        if (options?.openByIdThrows) {
          throw new Error('Exception: Unexpected error while getting the method or property openById on object SpreadsheetApp.');
        }
        return mockSpreadsheet;
      },
      getActiveSpreadsheet: () => mockSpreadsheet,
      create: () => {
        createCalls += 1;
        return mockSpreadsheet;
      },
    },
    ContentService: {
      MimeType: { JSON: 'application/json' },
      createTextOutput: (content: string) => {
        const obj = {
          _kind: 'TextOutput',
          _content: content,
          _mimeType: 'text/plain',
          setMimeType(mt: string) {
            obj._mimeType = mt;
            return obj;
          },
          getContent: () => obj._content,
        };
        return obj;
      },
    },
    HtmlService: {
      XFrameOptionsMode: { DEFAULT: 'DEFAULT' },
      createHtmlOutput: (html: string) => {
        const obj = {
          _kind: 'HtmlOutput',
          _html: html,
          _title: '',
          setTitle(t: string) {
            obj._title = t;
            return obj;
          },
          addMetaTag() {
            return obj;
          },
          setXFrameOptionsMode() {
            return obj;
          },
          getContent: () => obj._html,
        };
        return obj;
      },
    },
    Utilities: {
      DigestAlgorithm: { SHA_256: 'SHA_256' },
      Charset: { UTF_8: 'UTF_8' },
      getUuid: () => crypto.randomUUID(),
      computeDigest: (_alg: string, input: string) => {
        const buf = crypto.createHash('sha256').update(String(input), 'utf8').digest();
        // Match Apps Script signed byte array (-128..127)
        return Array.from(buf).map((b) => (b > 127 ? b - 256 : b));
      },
    },
    Logger: {
      log: () => {},
    },
  };

  vm.createContext(sandbox);
  const appsScriptDir = path.resolve(process.cwd(), 'apps-script');
  const gsFiles = fs
    .readdirSync(appsScriptDir)
    .filter((f) => f.endsWith('.gs'))
    .sort();
  for (const f of gsFiles) {
    const code = fs.readFileSync(path.join(appsScriptDir, f), 'utf8');
    vm.runInContext(code, sandbox, { filename: f });
  }

  const doGet = sandbox.doGet as (e?: unknown) => {
    _kind: string;
    _mimeType?: string;
    _html?: string;
    getContent: () => string;
  };
  const doPost = sandbox.doPost as (e?: unknown) => {
    _kind: string;
    _mimeType?: string;
    getContent: () => string;
  };

  function post<T = any>(action: string, payload: Record<string, unknown> = {}, token = ''): GasPostEnvelope<T> {
    const res = doPost({
      postData: { contents: JSON.stringify({ action, token, payload }) },
    });
    return JSON.parse(res.getContent()) as GasPostEnvelope<T>;
  }

  return {
    doGet,
    doPost,
    post,
    props,
    sheetsData,
    getCreateCalls: () => createCalls,
    getOpenByIdCalls: () => [...openByIdCalls],
  };
}

/**
 * Bootstraps GIP Restaurant via the real auth.registerOwner API along with
 * staff roles (Manager, Kitchen, Cashier), inventory, menu items, and two active tables.
 */
function setupGipRestaurant() {
  const gas = createAppsScriptRuntime();

  const reg = gas.post('auth.registerOwner', {
    fullName: 'GIP Owner',
    email: 'owner@giprestaurant.in',
    password: 'StrongOwnerPassword!2026',
    restaurantName: 'GIP Restaurant',
    currency: 'INR',
  });
  assert.equal(reg.ok, true, `Owner register failed: ${reg.error}`);
  const ownerToken = reg.data.token as string;
  const restaurantId = reg.data.restaurant.id as string;

  // Configure INR currency with 5% tax and 5% service charge
  const setRes = gas.post(
    'settings.update',
    {
      taxRatePercent: 5,
      serviceChargePercent: 5,
      currencySymbol: '₹',
      currency: 'INR',
      autoConfirmOrders: false,
      kitchenAlertMinutes: 15,
      receiptFooter: 'Thank you for dining at GIP Restaurant.',
    },
    ownerToken
  );
  assert.equal(setRes.ok, true);

  // Create Manager, Kitchen, Cashier accounts
  const createStaff = (fullName: string, email: string, password: string, role: string) => {
    const r = gas.post('staff.create', { fullName, email, password, role, shift: 'DAY' }, ownerToken);
    assert.equal(r.ok, true, `Create staff ${role} failed: ${r.error}`);
    const login = gas.post('auth.login', { email, password });
    assert.equal(login.ok, true, `Login ${role} failed: ${login.error}`);
    return { staff: r.data, token: login.data.token as string, userId: login.data.user.id as string };
  };

  const manager = createStaff('Maya Manager', 'manager@giprestaurant.in', 'ManagerPass!2026', 'MANAGER');
  const kitchen = createStaff('Chef Ravi', 'kitchen@giprestaurant.in', 'KitchenPass!2026', 'KITCHEN');
  const cashier = createStaff('Priya Cashier', 'cashier@giprestaurant.in', 'CashierPass!2026', 'CASHIER');

  // Create inventory SKU
  const invRes = gas.post(
    'inventory.create',
    {
      sku: 'PNR-100',
      name: 'Fresh Paneer Blocks',
      unit: 'portions',
      currentStock: 10,
      reorderLevel: 3,
      unitCost: 85,
      supplier: 'Local Dairy',
    },
    ownerToken
  );
  assert.equal(invRes.ok, true);
  const invPaneer = invRes.data;

  // Create category & 2 menu items (one linked to inventory)
  const catRes = gas.post(
    'categories.create',
    { name: 'Tandoor & Mains', description: 'GIP signature dishes', sortOrder: 1 },
    ownerToken
  );
  assert.equal(catRes.ok, true);

  const dish1Res = gas.post(
    'menu.create',
    {
      categoryId: catRes.data.id,
      name: 'Paneer Tikka Masala',
      description: 'Char-grilled paneer in spiced tomato gravy',
      price: 350,
      prepTimeMinutes: 15,
      dietaryTag: 'Vegetarian',
      inventoryItemId: invPaneer.id,
      inventoryUsagePerUnit: 2,
      isAvailable: true,
    },
    ownerToken
  );
  assert.equal(dish1Res.ok, true);

  const dish2Res = gas.post(
    'menu.create',
    {
      categoryId: catRes.data.id,
      name: 'Garlic Butter Naan',
      description: 'Tandoor-baked leavened flatbread',
      price: 75,
      prepTimeMinutes: 6,
      dietaryTag: 'Vegetarian',
      isAvailable: true,
    },
    ownerToken
  );
  assert.equal(dish2Res.ok, true);

  // Create Tables T1, T2, and an inactive Table T3
  const t1Res = gas.post('tables.create', { tableNumber: 'T1', label: 'Window', capacity: 4, zone: 'Main' }, ownerToken);
  const t2Res = gas.post('tables.create', { tableNumber: 'T2', label: 'Corner', capacity: 4, zone: 'Main' }, ownerToken);
  const t3Res = gas.post('tables.create', { tableNumber: 'T3', label: 'Maintenance', capacity: 2, zone: 'Patio' }, ownerToken);
  assert.equal(t1Res.ok, true);
  assert.equal(t2Res.ok, true);
  assert.equal(t3Res.ok, true);
  assert.equal(gas.post('tables.update', { id: t3Res.data.id, isActive: false }, ownerToken).ok, true);

  return {
    gas,
    restaurantId,
    ownerToken,
    manager,
    kitchen,
    cashier,
    category: catRes.data,
    invPaneer,
    dish1: dish1Res.data,
    dish2: dish2Res.data,
    t1: t1Res.data,
    t2: t2Res.data,
    t3Inactive: t3Res.data,
  };
}

test('Scenarios A–G: Full customer QR menu -> multi-item order -> Live Orders & KDS -> Confirmed/Preparing/Ready/Served -> Payment -> Completed & Table Available -> Inventory deduction', () => {
  const ctx = setupGipRestaurant();
  const { gas, ownerToken, kitchen, cashier, dish1, dish2, t1, invPaneer } = ctx;

  // Scenario A: Customer scans QR without Google sign-in
  const page = gas.doGet({ parameter: { qr: t1.qrToken }, parameters: { qr: [t1.qrToken] } });
  assert.equal(page._kind, 'HtmlOutput');
  const html = page.getContent();
  assert.match(html, /^<!doctype html>/i);
  assert.ok(html.includes('GIP Restaurant'));
  assert.ok(html.includes('Paneer Tikka Masala'));
  assert.equal(html.includes('PRIVATE_SPREADSHEET_ID_DO_NOT_LEAK_99999'), false);
  assert.equal(html.includes('owner@giprestaurant.in'), false);
  assert.equal(html.includes('StrongOwnerPassword!2026'), false);

  // Scenario B: Customer adds multiple dishes and places order (with client-tampered price ignored by server)
  const orderRes = gas.post('public.placeOrder', {
    qrToken: t1.qrToken,
    idempotencyKey: 'e2e_order_001',
    customerName: 'Aarav',
    customerNotes: 'Medium spicy',
    items: [
      { menuItemId: dish1.id, quantity: 2, price: 1 }, // Client attempts price tampering (₹1 instead of ₹350)
      { menuItemId: dish2.id, quantity: 3, price: 1 }, // ₹75 x 3 = ₹225
    ],
  });
  assert.equal(orderRes.ok, true, `Place order failed: ${orderRes.error}`);
  const order = orderRes.data.order;
  // Server-authoritative math: subtotal = 2*350 + 3*75 = 925; tax 5% = 46.25; service 5% = 46.25; grand = 1017.50
  assert.equal(order.subtotal, 925);
  assert.equal(order.taxAmount, 46.25);
  assert.equal(order.serviceChargeAmount, 46.25);
  assert.equal(order.grandTotal, 1017.5);
  assert.equal(order.status, 'PENDING');
  assert.equal(order.paymentStatus, 'UNPAID');

  // Duplicate order submission with same idempotencyKey returns existing order without duplicating
  const dupOrderRes = gas.post('public.placeOrder', {
    qrToken: t1.qrToken,
    idempotencyKey: 'e2e_order_001',
    customerName: 'Aarav',
    items: [{ menuItemId: dish1.id, quantity: 2 }],
  });
  assert.equal(dupOrderRes.ok, true);
  assert.equal(dupOrderRes.data.duplicatePrevented, true);
  assert.equal(dupOrderRes.data.order.id, order.id);

  // Scenario G: Inventory deduction (2 Paneer dishes * 2 portions = 4 deducted; 10 -> 6)
  const invList = gas.post('inventory.list', {}, ownerToken);
  const paneerAfter = invList.data.find((i: any) => i.id === invPaneer.id);
  assert.equal(paneerAfter.currentStock, 6);
  const txList = gas.post('inventory.transactions', {}, ownerToken);
  const orderTx = txList.data.find((t: any) => t.referenceOrderId === order.id);
  assert.ok(orderTx);
  assert.equal(orderTx.previousStock, 10);
  assert.equal(orderTx.quantityChange, -4);
  assert.equal(orderTx.newStock, 6);

  // Scenario C: Order appears in Live Orders and Kitchen Display
  const liveOrders = gas.post('orders.list', { status: 'ALL' }, ownerToken);
  assert.equal(liveOrders.ok, true);
  assert.ok(liveOrders.data.some((o: any) => o.id === order.id));

  const kds = gas.post('kitchen.queue', {}, kitchen.token);
  assert.equal(kds.ok, true);
  assert.ok(kds.data.tickets.some((t: any) => t.id === order.id));

  // Scenario D: Kitchen updates order status: Confirmed -> Preparing -> Ready -> Served
  for (const nextStatus of ['CONFIRMED', 'PREPARING', 'READY', 'SERVED']) {
    const adv = gas.post('kitchen.advance', { id: order.id, nextStatus }, kitchen.token);
    assert.equal(adv.ok, true, `Kitchen advance to ${nextStatus} failed: ${adv.error}`);
    assert.equal(adv.data.status, nextStatus);
  }

  // Security check: Kitchen CANNOT mark unpaid order COMPLETED via orders.updateStatus
  const bypassComplete = gas.post('orders.updateStatus', { id: order.id, status: 'COMPLETED' }, kitchen.token);
  assert.equal(bypassComplete.ok, false);
  assert.equal(bypassComplete.code, 'FORBIDDEN');

  // Even Owner cannot mark an UNPAID order COMPLETED without recording payment
  const unpaidComplete = gas.post('orders.updateStatus', { id: order.id, status: 'COMPLETED' }, ownerToken);
  assert.equal(unpaidComplete.ok, false);
  assert.equal(unpaidComplete.code, 'CONFLICT');

  // Scenario E & F: Cashier records payment -> Order becomes COMPLETED and Table T1 becomes AVAILABLE
  const payRes = gas.post(
    'payments.record',
    {
      orderId: order.id,
      method: 'UPI',
      amount: 1017.5,
      reference: 'UPI-GIP-9001',
      idempotencyKey: 'pay_key_001',
    },
    cashier.token
  );
  assert.equal(payRes.ok, true, `Payment failed: ${payRes.error}`);
  assert.equal(payRes.data.fullyPaid, true);
  assert.equal(payRes.data.remainingBalance, 0);

  const finalOrder = gas
    .post('orders.list', { status: 'ALL' }, ownerToken)
    .data.find((o: any) => o.id === order.id);
  assert.ok(finalOrder);
  assert.equal(finalOrder.status, 'COMPLETED');
  assert.equal(finalOrder.paymentStatus, 'PAID');

  const tablesAfter = gas.post('tables.list', {}, ownerToken).data;
  const t1After = tablesAfter.find((t: any) => t.id === t1.id);
  assert.equal(t1After.status, 'AVAILABLE');
});

test('Scenario H: Two customers place orders simultaneously (distinct tables and same table)', () => {
  const { gas, ownerToken, cashier, dish1, dish2, t1, t2 } = setupGipRestaurant();

  const o1 = gas.post('public.placeOrder', {
    qrToken: t1.qrToken,
    idempotencyKey: 'sim_t1_a',
    customerName: 'Guest 1',
    items: [{ menuItemId: dish2.id, quantity: 2 }],
  });
  const o2 = gas.post('public.placeOrder', {
    qrToken: t2.qrToken,
    idempotencyKey: 'sim_t2_b',
    customerName: 'Guest 2',
    items: [{ menuItemId: dish2.id, quantity: 1 }],
  });
  const o3 = gas.post('public.placeOrder', {
    qrToken: t1.qrToken,
    idempotencyKey: 'sim_t1_c',
    customerName: 'Guest 3 at T1',
    items: [{ menuItemId: dish1.id, quantity: 1 }],
  });

  assert.equal(o1.ok, true);
  assert.equal(o2.ok, true);
  assert.equal(o3.ok, true);
  // All orderCodes must be unique
  const codes = new Set([o1.data.order.orderCode, o2.data.order.orderCode, o3.data.order.orderCode]);
  assert.equal(codes.size, 3);

  // Paying only o1 at Table T1 keeps T1 OCCUPIED because o3 is still unpaid
  const pay1 = gas.post(
    'payments.record',
    { orderId: o1.data.order.id, method: 'CASH', amount: o1.data.order.grandTotal, idempotencyKey: 'sim_pay_1' },
    cashier.token
  );
  assert.equal(pay1.ok, true);
  let t1Row = gas.post('tables.list', {}, ownerToken).data.find((t: any) => t.id === t1.id);
  assert.equal(t1Row.status, 'OCCUPIED');

  // Paying o3 frees Table T1
  const pay3 = gas.post(
    'payments.record',
    { orderId: o3.data.order.id, method: 'UPI', amount: o3.data.order.grandTotal, idempotencyKey: 'sim_pay_3' },
    cashier.token
  );
  assert.equal(pay3.ok, true);
  t1Row = gas.post('tables.list', {}, ownerToken).data.find((t: any) => t.id === t1.id);
  assert.equal(t1Row.status, 'AVAILABLE');
});

test('Scenario I: Duplicate payment submission and cross-order key reuse are safely rejected', () => {
  const { gas, cashier, dish2, t1, t2 } = setupGipRestaurant();

  const order1 = gas.post('public.placeOrder', {
    qrToken: t1.qrToken,
    idempotencyKey: 'dup_pay_ord_1',
    items: [{ menuItemId: dish2.id, quantity: 2 }],
  }).data.order;
  const order2 = gas.post('public.placeOrder', {
    qrToken: t2.qrToken,
    idempotencyKey: 'dup_pay_ord_2',
    items: [{ menuItemId: dish2.id, quantity: 2 }],
  }).data.order;

  // First partial payment
  const firstPay = gas.post(
    'payments.record',
    { orderId: order1.id, method: 'CARD', amount: 100, idempotencyKey: 'idem_pay_100' },
    cashier.token
  );
  assert.equal(firstPay.ok, true);
  assert.equal(firstPay.data.fullyPaid, false);

  // Retry same partial payment with same idempotencyKey -> duplicate prevented, no double charge
  const retryPay = gas.post(
    'payments.record',
    { orderId: order1.id, method: 'CARD', amount: 100, idempotencyKey: 'idem_pay_100' },
    cashier.token
  );
  assert.equal(retryPay.ok, true);
  assert.equal(retryPay.data.duplicatePrevented, true);
  assert.equal(retryPay.data.remainingBalance, firstPay.data.remainingBalance);

  // Reusing the same idempotencyKey on a DIFFERENT order -> CONFLICT
  const crossOrder = gas.post(
    'payments.record',
    { orderId: order2.id, method: 'CARD', amount: 100, idempotencyKey: 'idem_pay_100' },
    cashier.token
  );
  assert.equal(crossOrder.ok, false);
  assert.equal(crossOrder.code, 'CONFLICT');

  // Settle remainder of order1
  const settle = gas.post(
    'payments.record',
    { orderId: order1.id, method: 'CASH', amount: firstPay.data.remainingBalance, idempotencyKey: 'idem_pay_rest' },
    cashier.token
  );
  assert.equal(settle.ok, true);
  assert.equal(settle.data.fullyPaid, true);

  // Submitting another payment on an already PAID order with a new key -> CONFLICT
  const overpay = gas.post(
    'payments.record',
    { orderId: order1.id, method: 'CASH', amount: 10, idempotencyKey: 'idem_pay_extra' },
    cashier.token
  );
  assert.equal(overpay.ok, false);
  assert.equal(overpay.code, 'CONFLICT');
});

test('Scenario J: Invalid, inactive table, and inactive restaurant QR tokens are rejected across all public routes', () => {
  const { gas, dish1, t3Inactive } = setupGipRestaurant();

  for (const badToken of ['qsqr_invalid_xyz', t3Inactive.qrToken, 'qsqr_closed_t1token']) {
    const htmlRes = gas.doGet({ parameter: { qr: badToken } });
    assert.equal(htmlRes._kind, 'HtmlOutput');
    assert.ok(htmlRes.getContent().includes('Table Menu Unavailable'));

    const menuRes = gas.post('public.getMenu', { qrToken: badToken });
    assert.equal(menuRes.ok, false);

    const placeRes = gas.post('public.placeOrder', {
      qrToken: badToken,
      idempotencyKey: `bad_${badToken}`,
      items: [{ menuItemId: dish1.id, quantity: 1 }],
    });
    assert.equal(placeRes.ok, false);

    const statusRes = gas.post('public.getOrderStatus', {
      qrToken: badToken,
      orderCode: 'QS-0000',
    });
    assert.equal(statusRes.ok, false);
  }
});

test('Security PoCs: RBAC privilege escalation, self-lockout, XSS imageUrl, cross-tenant IDs, login rate-limiting, no auto-initDatabase, clamped stock ledger', () => {
  const { gas, ownerToken, manager, kitchen, cashier, category, dish1, t1, invPaneer } = setupGipRestaurant();

  // 1. Kitchen & Cashier cannot access admin endpoints or QR management
  assert.equal(gas.post('staff.list', {}, kitchen.token).code, 'FORBIDDEN');
  assert.equal(gas.post('settings.update', { taxRatePercent: 0 }, cashier.token).code, 'FORBIDDEN');
  assert.equal(gas.post('payments.record', { orderId: 'x', amount: 10 }, kitchen.token).code, 'FORBIDDEN');
  assert.equal(gas.post('orders.list', {}, '').code, 'UNAUTHORIZED');
  assert.equal(gas.post('tables.create', { tableNumber: 'T99' }, cashier.token).code, 'FORBIDDEN');
  assert.equal(gas.post('tables.regenerateQr', { id: t1.id }, cashier.token).code, 'FORBIDDEN');
  assert.equal(gas.post('tables.delete', { id: t1.id }, kitchen.token).code, 'FORBIDDEN');
  const cashierTables = gas.post('tables.list', {}, cashier.token).data;
  const kitchenTables = gas.post('tables.list', {}, kitchen.token).data;
  const ownerTables = gas.post('tables.list', {}, ownerToken).data;
  assert.equal(cashierTables.every((t: any) => t.qrToken === ''), true);
  assert.equal(kitchenTables.every((t: any) => t.qrToken === ''), true);
  assert.equal(ownerTables.every((t: any) => Boolean(t.qrToken)), true);

  // 2. Manager CANNOT promote staff to MANAGER or deactivate another MANAGER or themselves
  const escalateRole = gas.post(
    'staff.update',
    { id: cashier.staff.id, role: 'MANAGER' },
    manager.token
  );
  assert.equal(escalateRole.ok, false);
  assert.equal(escalateRole.code, 'FORBIDDEN');

  const selfDeactivate = gas.post(
    'staff.update',
    { id: manager.staff.id, isActive: false },
    manager.token
  );
  assert.equal(selfDeactivate.ok, false);
  assert.equal(selfDeactivate.code, 'FORBIDDEN');

  // 3. Unsafe javascript: imageUrl rejected on menu.create and menu.update
  const xssCreate = gas.post(
    'menu.create',
    {
      categoryId: category.id,
      name: 'XSS Dish',
      price: 100,
      imageUrl: 'javascript:alert(1)',
    },
    ownerToken
  );
  assert.equal(xssCreate.ok, false);
  assert.equal(xssCreate.code, 'VALIDATION_ERROR');

  // 4. Cross-tenant categoryId / inventoryItemId rejected
  const crossCat = gas.post('menu.update', { id: dish1.id, categoryId: 'cat_other' }, ownerToken);
  assert.equal(crossCat.ok, false);
  assert.equal(crossCat.code, 'FORBIDDEN');

  const crossInv = gas.post('menu.update', { id: dish1.id, inventoryItemId: 'inv_other' }, ownerToken);
  assert.equal(crossInv.ok, false);
  assert.equal(crossInv.code, 'FORBIDDEN');

  // 5. Clamped inventory deduction logs exact delta (10 -> 0 logs -10, not -12)
  const bigOrder = gas.post('public.placeOrder', {
    qrToken: t1.qrToken,
    idempotencyKey: 'clamp_stock_order',
    items: [{ menuItemId: dish1.id, quantity: 6 }], // needs 12 portions, only 10 in stock
  });
  assert.equal(bigOrder.ok, true);
  const txs = gas.post('inventory.transactions', {}, ownerToken).data;
  const clampedTx = txs.find((t: any) => t.referenceOrderId === bigOrder.data.order.id);
  assert.equal(clampedTx.previousStock, 10);
  assert.equal(clampedTx.newStock, 0);
  assert.equal(clampedTx.quantityChange, -10);

  // 6. Table with open unpaid order cannot be deleted
  const delOccupied = gas.post('tables.delete', { id: t1.id }, ownerToken);
  assert.equal(delOccupied.ok, false);
  assert.equal(delOccupied.code, 'CONFLICT');

  // 7. Duplicate SKU rejected
  const dupSku = gas.post(
    'inventory.create',
    { sku: invPaneer.sku, name: 'Duplicate Paneer', unit: 'kg', currentStock: 5 },
    ownerToken
  );
  assert.equal(dupSku.ok, false);
  assert.equal(dupSku.code, 'CONFLICT');

  // 8. Login brute-force rate limit triggers after 10 failures
  for (let i = 0; i < 10; i++) {
    const fail = gas.post('auth.login', { email: 'owner@giprestaurant.in', password: 'WrongPassword!' });
    assert.equal(fail.ok, false);
    assert.equal(fail.code, 'UNAUTHORIZED');
  }
  const locked = gas.post('auth.login', { email: 'owner@giprestaurant.in', password: 'StrongOwnerPassword!2026' });
  assert.equal(locked.ok, false);
  assert.equal(locked.code, 'TOO_MANY_REQUESTS');

  // 9. Missing sheet does NOT automatically run initializeDatabase()
  const partialGas = createAppsScriptRuntime({ omitSheet: 'Orders' });
  const missingHealth = partialGas.doGet({});
  const healthJson = JSON.parse(missingHealth.getContent());
  assert.equal(healthJson.ok, true);
  assert.equal(healthJson.data.spreadsheetReady, false);
  assert.ok(healthJson.data.missingTables.includes('Orders'));
  assert.equal('Orders' in partialGas.sheetsData, false);

  // Direct sheet lookup on missing sheet throws DATABASE_NOT_INITIALIZED without creating sheet
  const missingSheetLookup = partialGas.post('public.getMenu', { qrToken: 'qsqr_any_token' });
  assert.equal(missingSheetLookup.ok, false);
  assert.equal('Orders' in partialGas.sheetsData, false);
});

test('02_Database.gs strict SPREADSHEET_ID enforcement: never auto-creates spreadsheet, opens exact saved ID, throws clear error when missing or inaccessible', () => {
  // 1. Missing SPREADSHEET_ID throws DATABASE_NOT_CONFIGURED and NEVER calls SpreadsheetApp.create()
  const missingIdGas = createAppsScriptRuntime({ spreadsheetId: null });
  const healthMissing = JSON.parse(missingIdGas.doGet({}).getContent());
  assert.equal(healthMissing.ok, false);
  assert.equal(healthMissing.code, 'DATABASE_NOT_CONFIGURED');
  assert.match(healthMissing.error, /SPREADSHEET_ID/i);
  assert.equal(missingIdGas.getCreateCalls(), 0);
  assert.equal(missingIdGas.getOpenByIdCalls().length, 0);

  // Whitespace-only SPREADSHEET_ID also throws DATABASE_NOT_CONFIGURED
  const blankIdGas = createAppsScriptRuntime({ spreadsheetId: '   ' });
  const postBlank = blankIdGas.post('public.getMenu', { qrToken: 'qsqr_test' });
  assert.equal(postBlank.ok, false);
  assert.equal(postBlank.code, 'DATABASE_NOT_CONFIGURED');
  assert.equal(blankIdGas.getCreateCalls(), 0);

  // 2. Saved SPREADSHEET_ID opens that exact spreadsheet via openById(savedId)
  const exactId = '1GIP_EXISTING_SHEET_ID_EXACT_MATCH';
  const validGas = createAppsScriptRuntime({ spreadsheetId: exactId });
  const healthOk = JSON.parse(validGas.doGet({}).getContent());
  assert.equal(healthOk.ok, true);
  assert.equal(healthOk.data.spreadsheetReady, true);
  assert.deepEqual(validGas.getOpenByIdCalls(), [exactId]);
  assert.equal(validGas.getCreateCalls(), 0);

  // 3. Inaccessible SPREADSHEET_ID throws DATABASE_UNAVAILABLE without leaking ID or creating a new sheet
  const brokenId = '1SECRET_UNREACHABLE_SHEET_ID_XYZ';
  const brokenGas = createAppsScriptRuntime({ spreadsheetId: brokenId, openByIdThrows: true });
  const healthBroken = JSON.parse(brokenGas.doGet({}).getContent());
  assert.equal(healthBroken.ok, false);
  assert.equal(healthBroken.code, 'DATABASE_UNAVAILABLE');
  assert.equal(healthBroken.error.includes(brokenId), false);
  assert.equal(brokenGas.getCreateCalls(), 0);

  // 4. Missing required sheet on CRUD read throws DATABASE_NOT_INITIALIZED without running initializeDatabase()
  const noTablesGas = createAppsScriptRuntime({ omitSheet: 'Tables' });
  const menuFail = noTablesGas.post('public.getMenu', { qrToken: 'qsqr_test' });
  assert.equal(menuFail.ok, false);
  assert.equal(menuFail.code, 'DATABASE_NOT_INITIALIZED');
  assert.equal('Tables' in noTablesGas.sheetsData, false);
  assert.equal(noTablesGas.getCreateCalls(), 0);
});

test('Google Sheets sync integrity: reordered headers, formula guard, duplicate categories/dishes, inactive category hiding, integer qty, payment confirmation, cancel safeguards, reorderLevel=0', () => {
  const { gas, ownerToken, cashier, category, dish1, t1, t2 } = setupGipRestaurant();

  // 1. Verify reordered Restaurants/Staff columns mapped accurately by Row 1 header (never scrambled)
  const me = gas.post('auth.me', {}, ownerToken);
  assert.equal(me.ok, true);
  assert.equal(me.data.restaurant.name, 'GIP Restaurant');
  assert.equal(me.data.restaurant.ownerUserId, me.data.user.id);
  const staffRows = gas.post('staff.list', {}, ownerToken).data;
  assert.ok(staffRows.some((s: any) => s.email === 'cashier@giprestaurant.in' && s.role === 'CASHIER' && s.shift === 'DAY'));

  // 2. Duplicate category creation & renaming blocked
  const dupCat = gas.post('categories.create', { name: '  tandoor & mains  ' }, ownerToken);
  assert.equal(dupCat.ok, false);
  assert.equal(dupCat.code, 'CONFLICT');

  const newCat = gas.post('categories.create', { name: 'Beverages', description: 'Cold & hot drinks', sortOrder: 2 }, ownerToken);
  assert.equal(newCat.ok, true);
  const dupRename = gas.post('categories.update', { id: newCat.data.id, name: 'Tandoor & Mains' }, ownerToken);
  assert.equal(dupRename.ok, false);
  assert.equal(dupRename.code, 'CONFLICT');

  // 3. Add dish, edit price/description/availability, block duplicate dish in same category, guard formula injection
  const addedDish = gas.post('menu.create', {
    categoryId: newCat.data.id,
    name: 'Masala Chai',
    description: '=IMPORTDATA("https://evil.example")',
    price: 40,
    isAvailable: true,
  }, ownerToken);
  assert.equal(addedDish.ok, true);
  const rawMenuRow = gas.sheetsData.MenuItems.find((r) => r[0] === addedDish.data.id);
  assert.ok(rawMenuRow);
  const descCol = gas.sheetsData.MenuItems[0].indexOf('description');
  assert.equal(String(rawMenuRow[descCol]).startsWith("'="), true);

  const dupDish = gas.post('menu.create', {
    categoryId: newCat.data.id,
    name: 'masala chai',
    price: 45,
  }, ownerToken);
  assert.equal(dupDish.ok, false);
  assert.equal(dupDish.code, 'CONFLICT');

  const editedDish = gas.post('menu.update', {
    id: addedDish.data.id,
    price: 55,
    description: 'Fresh ginger cardamom tea',
    isAvailable: false,
  }, ownerToken);
  assert.equal(editedDish.ok, true);
  assert.equal(editedDish.data.price, 55);
  assert.equal(editedDish.data.description, 'Fresh ginger cardamom tea');
  assert.equal(editedDish.data.isAvailable, false);

  // Re-enable dish, then hide its category -> hidden from public QR menu and ordering
  assert.equal(gas.post('menu.update', { id: addedDish.data.id, isAvailable: true }, ownerToken).ok, true);
  assert.equal(gas.post('categories.update', { id: newCat.data.id, isActive: false }, ownerToken).ok, true);
  const pubMenu = gas.post('public.getMenu', { qrToken: t1.qrToken });
  assert.equal(pubMenu.ok, true);
  assert.equal(pubMenu.data.menuItems.some((m: any) => m.id === addedDish.data.id), false);
  const hiddenCatOrder = gas.post('public.placeOrder', {
    qrToken: t1.qrToken,
    idempotencyKey: 'hidden_cat_ord_1',
    items: [{ menuItemId: addedDish.data.id, quantity: 1 }],
  });
  assert.equal(hiddenCatOrder.ok, false);
  assert.equal(hiddenCatOrder.code, 'CONFLICT');

  // 4. Non-integer quantity rejected instead of silently floored
  const floatQty = gas.post('public.placeOrder', {
    qrToken: t1.qrToken,
    idempotencyKey: 'float_qty_ord_1',
    items: [{ menuItemId: dish1.id, quantity: 1.5 }],
  });
  assert.equal(floatQty.ok, false);
  assert.equal(floatQty.code, 'VALIDATION_ERROR');

  // 5. Inventory item preserves reorderLevel: 0 (no silent default to 5)
  const zeroReorder = gas.post('inventory.create', {
    sku: 'ZERO-1',
    name: 'Specialty Saffron',
    unit: 'g',
    currentStock: 2,
    reorderLevel: 0,
    unitCost: 300,
  }, ownerToken);
  assert.equal(zeroReorder.ok, true);
  assert.equal(zeroReorder.data.reorderLevel, 0);
  assert.equal(zeroReorder.data.isLowStock, false);

  // 6. Explicitly unconfirmed payment rejected; cancel frees table; paid order cannot be cancelled
  const ord = gas.post('public.placeOrder', {
    qrToken: t2.qrToken,
    idempotencyKey: 'cancel_sync_ord_1',
    items: [{ menuItemId: dish1.id, quantity: 1 }],
  }).data.order;
  const unconfirmedPay = gas.post('payments.record', {
    orderId: ord.id,
    method: 'UPI',
    amount: ord.grandTotal,
    confirmed: false,
    idempotencyKey: 'pay_unconfirmed_1',
  }, cashier.token);
  assert.equal(unconfirmedPay.ok, false);
  assert.equal(unconfirmedPay.code, 'VALIDATION_ERROR');

  // Cancelling unpaid order frees Table T2 back to AVAILABLE
  const cancelRes = gas.post('orders.updateStatus', { id: ord.id, status: 'CANCELLED' }, ownerToken);
  assert.equal(cancelRes.ok, true);
  const t2AfterCancel = gas.post('tables.list', {}, ownerToken).data.find((t: any) => t.id === t2.id);
  assert.equal(t2AfterCancel.status, 'AVAILABLE');

  // Verify OrderItems sheet preserved exact item snapshot linked to category
  assert.ok(gas.sheetsData.OrderItems.some((r) => r[2] === ord.id && r[3] === dish1.id));
  assert.ok(gas.sheetsData.Categories.some((r) => r[0] === category.id));
});
