import type {
  AuditLogEntry,
  AuthSession,
  Category,
  DriveImageFile,
  InventoryItem,
  MenuItem,
  Order,
  OrderStatus,
  PaymentMethod,
  PaymentRecord,
  PublicQrMenuData,
  ReportsPayload,
  Restaurant,
  RestaurantSettings,
  RestaurantTable,
  RunningBill,
  RunningBillItem,
  RunningBillOrderSummary,
  StaffMember,
  StockTransaction,
  StockTxType,
  TableStatus,
  User,
  UserRole,
} from '../types';
import {
  assertSameRestaurant,
  canRolePerformAction,
  canTransitionOrderStatus,
  computeAuthoritativeOrderTotals,
  formatCurrency,
  fromPaise,
  hashPasswordSalted,
  resolveCurrencySymbol,
  roundMoney,
  toPaise,
} from './domainRules';

interface StoredUser extends User {
  passwordHash: string;
  passwordSalt: string;
}

interface SandboxState {
  users: StoredUser[];
  restaurants: Restaurant[];
  staff: StaffMember[];
  categories: Category[];
  menuItems: MenuItem[];
  tables: RestaurantTable[];
  orders: Order[];
  payments: PaymentRecord[];
  inventory: InventoryItem[];
  stockTransactions: StockTransaction[];
  settings: RestaurantSettings[];
  auditLogs: AuditLogEntry[];
  driveImages: Record<string, DriveImageFile[]>;
  sessions: Record<string, { userId: string; restaurantId: string; expiresAt: number }>;
  runningBills?: Record<
    string,
    {
      id: string;
      restaurantId: string;
      tableId: string;
      tableNumber: string;
      status: 'OPEN' | 'CLOSED';
      orderIds: string[];
      openedAt: string;
      closedAt: string;
      paidAt: string;
      paymentMethod: string;
      confirmedByUserId: string;
    }
  >;
}

function buildRbId(tableNumber: string, existing: Record<string, unknown>): string {
  const tbl = String(tableNumber || 'T').toUpperCase().replace(/[^A-Z0-9]+/g, '') || 'T';
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  for (let attempt = 0; attempt < 20; attempt++) {
    let suffix = '';
    for (let i = 0; i < 4; i++) suffix += chars[Math.floor(Math.random() * chars.length)];
    const candidate = `RB-${tbl}-${suffix}`;
    if (!existing[candidate]) return candidate;
  }
  return `RB-${tbl}-${String(Date.now()).slice(-5)}`;
}

function legacyRbId(order: Order): string {
  const tbl = String(order.tableNumber || 'T').toUpperCase().replace(/[^A-Z0-9]+/g, '') || 'T';
  const code = String(order.orderCode || order.id).toUpperCase().replace(/[^A-Z0-9]+/g, '').slice(-6);
  return `RB-${tbl}-${code}`;
}

function ensureRbMeta(state: SandboxState) {
  if (!state.runningBills) state.runningBills = {};
  return state.runningBills;
}

function resolveOrderRbId(state: SandboxState, order: Order): string {
  if (order.runningBillId) return order.runningBillId;
  const meta = ensureRbMeta(state);
  for (const key of Object.keys(meta)) {
    if (meta[key].orderIds.includes(order.id)) return key;
  }
  return legacyRbId(order);
}

function findOpenRbForTable(state: SandboxState, restaurantId: string, tableId: string): string {
  const meta = ensureRbMeta(state);
  for (const key of Object.keys(meta)) {
    const m = meta[key];
    if (m.restaurantId === restaurantId && m.tableId === tableId && m.status === 'OPEN') {
      return m.id;
    }
  }
  const openOrders = state.orders
    .filter((o) => o.restaurantId === restaurantId && o.tableId === tableId && o.status !== 'CANCELLED' && o.paymentStatus !== 'PAID')
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  for (const o of openOrders) {
    const rbId = resolveOrderRbId(state, o);
    const m = meta[rbId];
    if (!m || m.status === 'OPEN') return rbId;
  }
  return '';
}

function attachOrderToRunningBill(state: SandboxState, table: RestaurantTable, order: Order): string {
  const meta = ensureRbMeta(state);
  const existingRbId = findOpenRbForTable(state, table.restaurantId, table.id);
  const rbId = existingRbId || buildRbId(table.tableNumber, meta);
  if (!meta[rbId]) {
    meta[rbId] = {
      id: rbId,
      restaurantId: table.restaurantId,
      tableId: table.id,
      tableNumber: table.tableNumber,
      status: 'OPEN',
      orderIds: [order.id],
      openedAt: order.createdAt,
      closedAt: '',
      paidAt: '',
      paymentMethod: '',
      confirmedByUserId: '',
    };
  } else if (!meta[rbId].orderIds.includes(order.id)) {
    meta[rbId].orderIds.push(order.id);
  }
  if (existingRbId && meta[rbId].orderIds.length === 1) {
    state.orders
      .filter(
        (o) =>
          o.restaurantId === table.restaurantId &&
          o.tableId === table.id &&
          o.id !== order.id &&
          o.status !== 'CANCELLED' &&
          o.paymentStatus !== 'PAID'
      )
      .forEach((legacy) => {
        const lId = resolveOrderRbId(state, legacy);
        if (lId === rbId && !meta[rbId].orderIds.includes(legacy.id)) {
          meta[rbId].orderIds.push(legacy.id);
          legacy.runningBillId = rbId;
        }
      });
  }
  order.runningBillId = rbId;
  return rbId;
}

function getPaymentsForRb(state: SandboxState, restaurantId: string, rbId: string, orderIds: string[]): PaymentRecord[] {
  const idSet = new Set(orderIds);
  const seen = new Set<string>();
  return state.payments
    .filter((p) => {
      if (p.restaurantId !== restaurantId || seen.has(p.id)) return false;
      const matches =
        (p.runningBillId && p.runningBillId.toUpperCase() === rbId.toUpperCase()) ||
        String(p.orderCode || '').toUpperCase() === rbId.toUpperCase() ||
        idSet.has(p.orderId);
      if (matches) {
        seen.add(p.id);
        return true;
      }
      return false;
    })
    .sort((a, b) => String(a.createdAt || '').localeCompare(String(b.createdAt || '')));
}

function buildRunningBillObject(state: SandboxState, restaurantId: string, rbId: string, ordersForBill: Order[]): RunningBill | null {
  const nonCancelled = ordersForBill
    .filter((o) => o.status !== 'CANCELLED')
    .sort((a, b) => String(a.createdAt || '').localeCompare(String(b.createdAt || '')));
  // When every order in a running bill is cancelled, remove the bill automatically
  if (nonCancelled.length === 0) return null;
  const activeOrders = nonCancelled;

  const meta = ensureRbMeta(state)[rbId];
  const orderIds = activeOrders.map((o) => o.id);
  const orderCodes = activeOrders.map((o) => o.orderCode);
  const firstOrder = activeOrders[0];
  const lastOrder = activeOrders[activeOrders.length - 1];

  let subtotalPaise = 0;
  let discountPaise = 0;
  let taxPaise = 0;
  let serviceChargePaise = 0;
  let grandTotalPaise = 0;
  const combinedItems: RunningBillItem[] = [];
  const orderSummaries: RunningBillOrderSummary[] = [];
  let customerName = 'Table Guest';

  activeOrders.forEach((o) => {
    if (o.customerName && o.customerName.trim() && o.customerName.trim() !== 'Table Guest') {
      customerName = o.customerName.trim();
    }
    subtotalPaise += toPaise(o.subtotal);
    discountPaise += toPaise(o.discountAmount);
    taxPaise += toPaise(o.taxAmount);
    serviceChargePaise += toPaise(o.serviceChargeAmount);
    grandTotalPaise += toPaise(o.grandTotal);
    o.items.forEach((it) => combinedItems.push({ ...it, orderCode: o.orderCode }));
    orderSummaries.push({
      id: o.id,
      orderCode: o.orderCode,
      status: o.status,
      paymentStatus: o.paymentStatus,
      customerName: o.customerName,
      customerNotes: o.customerNotes,
      subtotal: fromPaise(toPaise(o.subtotal)),
      taxAmount: fromPaise(toPaise(o.taxAmount)),
      serviceChargeAmount: fromPaise(toPaise(o.serviceChargeAmount)),
      discountAmount: fromPaise(toPaise(o.discountAmount)),
      grandTotal: fromPaise(toPaise(o.grandTotal)),
      createdAt: o.createdAt,
      updatedAt: o.updatedAt,
      items: o.items,
    });
  });

  const billPayments = getPaymentsForRb(state, restaurantId, rbId, orderIds);
  const paidPayments = billPayments.filter((p) => p.status === 'PAID');
  const pendingPayments = billPayments.filter((p) => p.status === 'PENDING');
  const rejectedPayments = billPayments.filter((p) => p.status === 'REJECTED');

  const paidPaise = paidPayments.reduce((s, p) => s + toPaise(p.amount), 0);
  const balancePaise = Math.max(0, grandTotalPaise - paidPaise);
  const allPaidFlag = activeOrders.every((o) => o.paymentStatus === 'PAID' || o.status === 'CANCELLED');
  const isPaid = nonCancelled.length > 0 && ((grandTotalPaise > 0 && balancePaise === 0) || allPaidFlag);
  const isClosed = Boolean(meta?.status === 'CLOSED' || isPaid);
  const paymentStatus = isPaid ? 'PAID' : paidPaise > 0 ? 'PARTIAL' : 'UNPAID';
  const methods = Array.from(new Set(paidPayments.map((p) => p.method)));
  const latestPending = pendingPayments[pendingPayments.length - 1] || null;
  const latestRejected = rejectedPayments[rejectedPayments.length - 1] || null;
  const latestPaid = paidPayments[paidPayments.length - 1] || null;
  const showRejected = Boolean(
    latestRejected &&
      !latestPending &&
      !isPaid &&
      (!latestPaid || String(latestRejected.createdAt || '') >= String(latestPaid.createdAt || ''))
  );
  const confirmedAt = isPaid ? meta?.paidAt || latestPaid?.paidAt || lastOrder.updatedAt || '' : '';

  return {
    id: rbId,
    restaurantId,
    tableId: firstOrder.tableId,
    tableNumber: firstOrder.tableNumber,
    customerName,
    status: isClosed ? 'CLOSED' : 'OPEN',
    paymentStatus,
    receiptNumber: `RCP-${rbId}`,
    orderIds,
    orderCodes,
    orders: orderSummaries,
    items: combinedItems,
    subtotal: fromPaise(subtotalPaise),
    discountAmount: fromPaise(discountPaise),
    taxAmount: fromPaise(taxPaise),
    serviceChargeAmount: fromPaise(serviceChargePaise),
    grandTotal: fromPaise(grandTotalPaise),
    paidAmount: fromPaise(paidPaise),
    balanceDue: fromPaise(balancePaise),
    paymentMethods: methods,
    paymentMethodLabel: methods.length ? methods.join(' + ') : latestPending ? `${latestPending.method} (Pending)` : 'Unpaid',
    paymentReference: paidPayments.map((p) => p.reference).filter(Boolean).join(', '),
    openedAt: meta?.openedAt || firstOrder.createdAt,
    latestOrderAt: lastOrder.createdAt || lastOrder.updatedAt || '',
    itemCount: combinedItems.reduce((sum, it) => sum + Number(it.quantity || 0), 0),
    closedAt: isClosed ? meta?.closedAt || confirmedAt || lastOrder.updatedAt : '',
    confirmedAt,
    paymentSummary: {
      status: paymentStatus,
      pendingVerification: Boolean(latestPending && balancePaise > 0),
      pendingAmount: latestPending ? fromPaise(toPaise(latestPending.amount)) : 0,
      pendingMethod: latestPending?.method || '',
      pendingReference: latestPending?.reference || '',
      pendingSubmittedAt: latestPending?.createdAt || '',
      lastRejected: showRejected,
      rejectedMethod: showRejected ? latestRejected?.method || '' : '',
      rejectedReference: showRejected ? latestRejected?.reference || '' : '',
      rejectedReason: showRejected ? latestRejected?.rejectionReason || 'Payment could not be verified by staff.' : '',
      method: methods.length ? methods.join(' + ') : latestPending?.method || '',
      reference: paidPayments.map((p) => p.reference).filter(Boolean).join(', '),
      paidAmount: fromPaise(paidPaise),
      balanceDue: fromPaise(balancePaise),
      confirmedAt,
      runningBillId: rbId,
    },
  };
}

function allocateAndSyncRunningBill(
  state: SandboxState,
  restaurantId: string,
  rbId: string,
  now: string,
  actorUserId: string
): { paidPaise: number; grandTotalPaise: number; balancePaise: number; fullyPaid: boolean; orderIds: string[]; orderCodes: string[] } {
  const billOrders = state.orders
    .filter(
      (o) =>
        o.restaurantId === restaurantId &&
        resolveOrderRbId(state, o).toUpperCase() === rbId.toUpperCase() &&
        o.status !== 'CANCELLED'
    )
    .sort((a, b) => String(a.createdAt || '').localeCompare(String(b.createdAt || '')));

  if (billOrders.length === 0) {
    return { paidPaise: 0, grandTotalPaise: 0, balancePaise: 0, fullyPaid: false, orderIds: [], orderCodes: [] };
  }

  const orderIds = billOrders.map((o) => o.id);
  const orderCodes = billOrders.map((o) => o.orderCode);
  const billPayments = getPaymentsForRb(state, restaurantId, rbId, orderIds);
  const paidPayments = billPayments.filter((p) => p.status === 'PAID');
  const paidPaise = paidPayments.reduce((s, p) => s + toPaise(p.amount), 0);
  const grandTotalPaise = billOrders.reduce((s, o) => s + toPaise(o.grandTotal), 0);
  const balancePaise = Math.max(0, grandTotalPaise - paidPaise);
  const fullyPaid = grandTotalPaise > 0 && balancePaise === 0;

  let rem = paidPaise;
  billOrders.forEach((o) => {
    const oGrand = toPaise(o.grandTotal);
    const alloc = Math.min(oGrand, Math.max(0, rem));
    rem = Math.max(0, rem - alloc);
    const oPaid = fullyPaid || (oGrand > 0 && alloc >= oGrand);
    o.paymentStatus = oPaid ? 'PAID' : alloc > 0 ? 'PARTIAL' : 'UNPAID';
    if (oPaid && ['READY', 'SERVED', 'CONFIRMED', 'PENDING', 'PREPARING'].includes(o.status)) {
      o.status = 'COMPLETED';
    }
    o.updatedAt = now;
  });

  const meta = ensureRbMeta(state);
  const firstOrder = billOrders[0];
  const methods = Array.from(new Set(paidPayments.map((p) => p.method))).join(' + ');
  meta[rbId] = {
    id: rbId,
    restaurantId,
    tableId: firstOrder.tableId,
    tableNumber: firstOrder.tableNumber,
    status: fullyPaid ? 'CLOSED' : 'OPEN',
    orderIds,
    openedAt: meta[rbId]?.openedAt || firstOrder.createdAt,
    closedAt: fullyPaid ? meta[rbId]?.closedAt || now : '',
    paidAt: fullyPaid ? meta[rbId]?.paidAt || now : '',
    paymentMethod: methods,
    confirmedByUserId: fullyPaid ? actorUserId : '',
  };

  if (fullyPaid && firstOrder.tableId) {
    const otherOpen = state.orders.some(
      (o) =>
        o.restaurantId === restaurantId &&
        o.tableId === firstOrder.tableId &&
        !orderIds.includes(o.id) &&
        o.paymentStatus !== 'PAID' &&
        o.status !== 'CANCELLED'
    );
    if (!otherOpen) {
      const tbl = state.tables.find((t) => t.id === firstOrder.tableId);
      if (tbl) {
        tbl.status = 'AVAILABLE';
        tbl.updatedAt = now;
      }
    }
  }

  return { paidPaise, grandTotalPaise, balancePaise, fullyPaid, orderIds, orderCodes };
}

const SANDBOX_STORAGE_KEY = 'qsqr_sandbox_sheets_v1';

function genId(prefix: string): string {
  return `${prefix}_${Math.random().toString(36).slice(2, 10)}${Date.now().toString(36).slice(-4)}`;
}

function nowIso(): string {
  return new Date().toISOString();
}

function buildSeedState(): SandboxState {
  const now = nowIso();
  const earlier18m = new Date(Date.now() - 18 * 60000).toISOString();
  const earlier8m = new Date(Date.now() - 8 * 60000).toISOString();
  const earlier2h = new Date(Date.now() - 120 * 60000).toISOString();

  const restaurantId = 'rst_bistro01';
  const ownerId = 'usr_owner01';
  const kitchenId = 'usr_kitchen01';
  const cashierId = 'usr_cashier01';

  const ownerSalt = 'seed_owner_salt_01';
  const kitchenSalt = 'seed_kitchen_salt_02';
  const cashierSalt = 'seed_cashier_salt_03';

  const users: StoredUser[] = [
    {
      id: ownerId,
      restaurantId,
      email: 'owner@quickserve.local',
      passwordSalt: ownerSalt,
      passwordHash: hashPasswordSalted('Owner@2026', ownerSalt),
      fullName: 'Elena Vance',
      role: 'OWNER',
      isActive: true,
      lastLoginAt: now,
      createdAt: earlier2h,
      updatedAt: now,
    },
    {
      id: kitchenId,
      restaurantId,
      email: 'kitchen@quickserve.local',
      passwordSalt: kitchenSalt,
      passwordHash: hashPasswordSalted('Kitchen@2026', kitchenSalt),
      fullName: 'Marco Rossi',
      role: 'KITCHEN',
      isActive: true,
      lastLoginAt: earlier2h,
      createdAt: earlier2h,
      updatedAt: earlier2h,
    },
    {
      id: cashierId,
      restaurantId,
      email: 'cashier@quickserve.local',
      passwordSalt: cashierSalt,
      passwordHash: hashPasswordSalted('Cashier@2026', cashierSalt),
      fullName: 'Priya Nair',
      role: 'CASHIER',
      isActive: true,
      lastLoginAt: earlier2h,
      createdAt: earlier2h,
      updatedAt: earlier2h,
    },
  ];

  const restaurants: Restaurant[] = [
    {
      id: restaurantId,
      name: 'Alder & Stone Kitchen',
      slug: 'alder-stone-kitchen',
      address: '412 Mercer Street, Suite 100',
      phone: '+1 (555) 234-8910',
      currency: 'INR',
      timezone: 'America/Los_Angeles',
      ownerUserId: ownerId,
      isActive: true,
      createdAt: earlier2h,
      updatedAt: now,
    },
  ];

  const staff: StaffMember[] = users.map((u) => ({
    id: `stf_${u.id.slice(-7)}`,
    restaurantId,
    userId: u.id,
    fullName: u.fullName,
    email: u.email,
    role: u.role,
    shift: u.role === 'OWNER' ? 'ALL_DAY' : u.role === 'KITCHEN' ? 'EVENING' : 'DAY',
    phone: '+1 (555) 200-0100',
    isActive: true,
    createdAt: earlier2h,
    updatedAt: now,
  }));

  const categories: Category[] = [
    { id: 'cat_mains', restaurantId, name: 'Wood-Fired & Mains', description: 'Signature kitchen plates prepared to order', sortOrder: 1, isActive: true, createdAt: earlier2h, updatedAt: now },
    { id: 'cat_bowls', restaurantId, name: 'Seasonal Bowls', description: 'Fresh grains, proteins, and market produce', sortOrder: 2, isActive: true, createdAt: earlier2h, updatedAt: now },
    { id: 'cat_drinks', restaurantId, name: 'Craft Beverages', description: 'Ceremonial teas, espresso, and cold infusions', sortOrder: 3, isActive: true, createdAt: earlier2h, updatedAt: now },
    { id: 'cat_desserts', restaurantId, name: 'Patisserie', description: 'House-made Italian & French desserts', sortOrder: 4, isActive: true, createdAt: earlier2h, updatedAt: now },
  ];

  const inventory: InventoryItem[] = [
    { id: 'inv_brioche', restaurantId, sku: 'BAK-101', name: 'Brioche Burger Buns', unit: 'pcs', currentStock: 42, reorderLevel: 15, unitCost: 0.95, supplier: 'Hearth Bakery Co.', isLowStock: false, createdAt: earlier2h, updatedAt: now },
    { id: 'inv_salmon', restaurantId, sku: 'SEA-204', name: 'Atlantic Salmon Fillet', unit: 'portions', currentStock: 6, reorderLevel: 10, unitCost: 6.4, supplier: 'Pacific Cold Chain', isLowStock: true, createdAt: earlier2h, updatedAt: now },
    { id: 'inv_matcha', restaurantId, sku: 'BEV-309', name: 'Uji Ceremonial Matcha', unit: 'grams', currentStock: 95, reorderLevel: 120, unitCost: 0.35, supplier: 'Kyoto Leaf Imports', isLowStock: true, createdAt: earlier2h, updatedAt: now },
    { id: 'inv_mozz', restaurantId, sku: 'DRY-118', name: 'Fior di Latte Mozzarella', unit: 'balls', currentStock: 28, reorderLevel: 12, unitCost: 2.2, supplier: 'Lombardy Dairy', isLowStock: false, createdAt: earlier2h, updatedAt: now },
  ];

  const menuItems: MenuItem[] = [
    {
      id: 'itm_burger',
      restaurantId,
      categoryId: 'cat_mains',
      name: 'Double Aged Cheddar Smash Burger',
      description: 'Two seared grass-fed patties, caramelized onions, house herbs on toasted brioche.',
      price: 18.5,
      prepTimeMinutes: 14,
      dietaryTag: 'House Favorite',
      imageUrl: '/src/assets/images/dish_truffle_burger_1796926589137.jpg',
      driveFileId: '',
      inventoryItemId: 'inv_brioche',
      inventoryUsagePerUnit: 1,
      isAvailable: true,
      createdAt: earlier2h,
      updatedAt: now,
    },
    {
      id: 'itm_pizza',
      restaurantId,
      categoryId: 'cat_mains',
      name: 'Neapolitan Margherita Sourdough',
      description: '48-hour fermented dough, crushed San Marzano tomatoes, fior di latte, fresh basil.',
      price: 17.0,
      prepTimeMinutes: 12,
      dietaryTag: 'Vegetarian',
      imageUrl: '/src/assets/images/dish_margherita_pizza_1796926591049.jpg',
      driveFileId: '',
      inventoryItemId: 'inv_mozz',
      inventoryUsagePerUnit: 1,
      isAvailable: true,
      createdAt: earlier2h,
      updatedAt: now,
    },
    {
      id: 'itm_salmon',
      restaurantId,
      categoryId: 'cat_bowls',
      name: 'Sesame-Crusted Salmon Grain Bowl',
      description: 'Seared salmon fillet, warm brown rice, avocado, shelled edamame, pickled radish.',
      price: 21.0,
      prepTimeMinutes: 15,
      dietaryTag: 'Gluten-Free',
      imageUrl: '/src/assets/images/dish_salmon_bowl_1796926592196.jpg',
      driveFileId: '',
      inventoryItemId: 'inv_salmon',
      inventoryUsagePerUnit: 1,
      isAvailable: true,
      createdAt: earlier2h,
      updatedAt: now,
    },
    {
      id: 'itm_matcha',
      restaurantId,
      categoryId: 'cat_drinks',
      name: 'Iced Ceremonial Matcha Oat Latte',
      description: 'First-harvest Uji matcha whisked to order over chilled barista oat milk.',
      price: 6.75,
      prepTimeMinutes: 4,
      dietaryTag: 'Vegan',
      imageUrl: '/src/assets/images/dish_matcha_latte_1796926590927.jpg',
      driveFileId: '',
      inventoryItemId: 'inv_matcha',
      inventoryUsagePerUnit: 5,
      isAvailable: true,
      createdAt: earlier2h,
      updatedAt: now,
    },
    {
      id: 'itm_tiramisu',
      restaurantId,
      categoryId: 'cat_desserts',
      name: 'Espresso Mascarpone Tiramisu',
      description: 'Savoiardi soaked in single-origin espresso, whipped mascarpone, dark Valrhona cocoa.',
      price: 9.5,
      prepTimeMinutes: 5,
      dietaryTag: 'Vegetarian',
      imageUrl: '/src/assets/images/dish_tiramisu_1796926590790.jpg',
      driveFileId: '',
      inventoryItemId: '',
      inventoryUsagePerUnit: 0,
      isAvailable: true,
      createdAt: earlier2h,
      updatedAt: now,
    },
  ];

  const tables: RestaurantTable[] = [
    { id: 'tbl_01', restaurantId, tableNumber: 'T1', label: 'Window Two-Top', capacity: 2, zone: 'Main Dining', qrToken: 'qsqr_bistro01_t1a8f92e', status: 'OCCUPIED', isActive: true, createdAt: earlier2h, updatedAt: now },
    { id: 'tbl_02', restaurantId, tableNumber: 'T2', label: 'Center Booth', capacity: 4, zone: 'Main Dining', qrToken: 'qsqr_bistro01_t2b4c71d', status: 'OCCUPIED', isActive: true, createdAt: earlier2h, updatedAt: now },
    { id: 'tbl_03', restaurantId, tableNumber: 'T3', label: 'Courtyard Patio', capacity: 4, zone: 'Patio', qrToken: 'qsqr_bistro01_t3e91a0f', status: 'AVAILABLE', isActive: true, createdAt: earlier2h, updatedAt: now },
    { id: 'tbl_04', restaurantId, tableNumber: 'T4', label: 'Chef Counter', capacity: 6, zone: 'Kitchen Bar', qrToken: 'qsqr_bistro01_t4d72c5b', status: 'RESERVED', isActive: true, createdAt: earlier2h, updatedAt: now },
    { id: 'tbl_05', restaurantId, tableNumber: 'T5', label: 'Garden Alcove', capacity: 4, zone: 'Main Dining', qrToken: 'qsqr_bistro01_t5f81e2c', status: 'AVAILABLE', isActive: true, createdAt: earlier2h, updatedAt: now },
    { id: 'tbl_06', restaurantId, tableNumber: 'T6', label: 'Corner Family Table', capacity: 6, zone: 'Main Dining', qrToken: 'qsqr_bistro01_t6a39b7e', status: 'AVAILABLE', isActive: true, createdAt: earlier2h, updatedAt: now },
    { id: 'tbl_07', restaurantId, tableNumber: 'T7', label: 'Terrace Booth', capacity: 4, zone: 'Patio', qrToken: 'qsqr_bistro01_t7c44d1f', status: 'AVAILABLE', isActive: true, createdAt: earlier2h, updatedAt: now },
  ];

  const orders: Order[] = [
    {
      id: 'ord_seed01',
      restaurantId,
      orderCode: 'QS-4812',
      tableId: 'tbl_01',
      tableNumber: 'T1',
      customerName: 'Hannah K.',
      customerNotes: 'No onions on one burger please',
      status: 'PREPARING',
      paymentStatus: 'UNPAID',
      subtotal: 43.75,
      taxRate: 8.5,
      taxAmount: 3.72,
      serviceChargeRate: 5,
      serviceChargeAmount: 2.19,
      discountAmount: 0,
      grandTotal: 49.66,
      idempotencyKey: 'seed_idem_01',
      kitchenStartedAt: earlier8m,
      kitchenReadyAt: '',
      createdAt: earlier18m,
      updatedAt: earlier8m,
      items: [
        { id: 'oit_s1', restaurantId, orderId: 'ord_seed01', menuItemId: 'itm_burger', itemName: 'Double Aged Cheddar Smash Burger', unitPrice: 18.5, quantity: 2, lineTotal: 37.0, notes: 'One no onions', createdAt: earlier18m },
        { id: 'oit_s2', restaurantId, orderId: 'ord_seed01', menuItemId: 'itm_matcha', itemName: 'Iced Ceremonial Matcha Oat Latte', unitPrice: 6.75, quantity: 1, lineTotal: 6.75, notes: '', createdAt: earlier18m },
      ],
    },
    {
      id: 'ord_seed02',
      restaurantId,
      orderCode: 'QS-4819',
      tableId: 'tbl_02',
      tableNumber: 'T2',
      customerName: 'Devon Lin',
      customerNotes: 'Bring tiramisu after mains',
      status: 'READY',
      paymentStatus: 'UNPAID',
      subtotal: 47.5,
      taxRate: 8.5,
      taxAmount: 4.04,
      serviceChargeRate: 5,
      serviceChargeAmount: 2.38,
      discountAmount: 0,
      grandTotal: 53.92,
      idempotencyKey: 'seed_idem_02',
      kitchenStartedAt: earlier18m,
      kitchenReadyAt: earlier8m,
      createdAt: earlier18m,
      updatedAt: earlier8m,
      items: [
        { id: 'oit_s3', restaurantId, orderId: 'ord_seed02', menuItemId: 'itm_pizza', itemName: 'Neapolitan Margherita Sourdough', unitPrice: 17.0, quantity: 1, lineTotal: 17.0, notes: '', createdAt: earlier18m },
        { id: 'oit_s4', restaurantId, orderId: 'ord_seed02', menuItemId: 'itm_salmon', itemName: 'Sesame-Crusted Salmon Grain Bowl', unitPrice: 21.0, quantity: 1, lineTotal: 21.0, notes: '', createdAt: earlier18m },
        { id: 'oit_s5', restaurantId, orderId: 'ord_seed02', menuItemId: 'itm_tiramisu', itemName: 'Espresso Mascarpone Tiramisu', unitPrice: 9.5, quantity: 1, lineTotal: 9.5, notes: 'Hold until after mains', createdAt: earlier18m },
      ],
    },
    {
      id: 'ord_seed03',
      restaurantId,
      orderCode: 'QS-4795',
      tableId: 'tbl_03',
      tableNumber: 'T3',
      customerName: 'Samira Patel',
      customerNotes: '',
      status: 'COMPLETED',
      paymentStatus: 'PAID',
      subtotal: 27.75,
      taxRate: 8.5,
      taxAmount: 2.36,
      serviceChargeRate: 5,
      serviceChargeAmount: 1.39,
      discountAmount: 0,
      grandTotal: 31.5,
      idempotencyKey: 'seed_idem_03',
      kitchenStartedAt: earlier2h,
      kitchenReadyAt: earlier2h,
      createdAt: earlier2h,
      updatedAt: earlier2h,
      items: [
        { id: 'oit_s6', restaurantId, orderId: 'ord_seed03', menuItemId: 'itm_salmon', itemName: 'Sesame-Crusted Salmon Grain Bowl', unitPrice: 21.0, quantity: 1, lineTotal: 21.0, notes: '', createdAt: earlier2h },
        { id: 'oit_s7', restaurantId, orderId: 'ord_seed03', menuItemId: 'itm_matcha', itemName: 'Iced Ceremonial Matcha Oat Latte', unitPrice: 6.75, quantity: 1, lineTotal: 6.75, notes: '', createdAt: earlier2h },
      ],
    },
  ];

  const payments: PaymentRecord[] = [
    {
      id: 'pay_seed01',
      restaurantId,
      orderId: 'ord_seed03',
      orderCode: 'QS-4795',
      amount: 31.5,
      method: 'CARD',
      reference: 'VISA-4242',
      status: 'PAID',
      idempotencyKey: 'pay_idem_01',
      processedByUserId: cashierId,
      paidAt: earlier2h,
      createdAt: earlier2h,
    },
  ];

  const stockTransactions: StockTransaction[] = [
    { id: 'stx_s1', restaurantId, inventoryId: 'inv_salmon', itemName: 'Atlantic Salmon Fillet', type: 'OUT', quantityChange: -2, previousStock: 8, newStock: 6, reason: 'Order consumption', referenceOrderId: 'ord_seed02', performedByUserId: 'SYSTEM', createdAt: earlier18m },
    { id: 'stx_s2', restaurantId, inventoryId: 'inv_brioche', itemName: 'Brioche Burger Buns', type: 'IN', quantityChange: 44, previousStock: 0, newStock: 44, reason: 'Morning bakery delivery', referenceOrderId: '', performedByUserId: ownerId, createdAt: earlier2h },
  ];

  const settings: RestaurantSettings[] = [
    {
      id: 'set_01',
      restaurantId,
      taxRatePercent: 8.5,
      serviceChargePercent: 5,
      currencySymbol: '₹',
      autoConfirmOrders: false,
      kitchenAlertMinutes: 15,
      receiptFooter: 'Thank you for dining at Alder & Stone Kitchen.',
      updatedAt: now,
    },
  ];

  const auditLogs: AuditLogEntry[] = [
    {
      id: 'aud_s1',
      restaurantId,
      actorUserId: ownerId,
      actorRole: 'OWNER',
      action: 'DATABASE_INITIALIZED',
      entityType: 'System',
      entityId: restaurantId,
      summary: 'Initialized 13-table schema in Local Sandbox preview',
      metadataJson: '{"tables":13}',
      createdAt: earlier2h,
    },
    {
      id: 'aud_s2',
      restaurantId,
      actorUserId: cashierId,
      actorRole: 'CASHIER',
      action: 'PAYMENT_RECORDED',
      entityType: 'Payment',
      entityId: 'pay_seed01',
      summary: 'Recorded CARD payment of 31.50 for order QS-4795',
      metadataJson: '{"method":"CARD","amount":31.5}',
      createdAt: earlier2h,
    },
  ];

  return {
    users,
    restaurants,
    staff,
    categories,
    menuItems,
    tables,
    orders,
    payments,
    inventory,
    stockTransactions,
    settings,
    auditLogs,
    driveImages: { [restaurantId]: [] },
    sessions: {},
  };
}

let cachedState: SandboxState | null = null;

function loadState(): SandboxState {
  if (cachedState) return cachedState;
  try {
    const raw = typeof window !== 'undefined' ? window.localStorage.getItem(SANDBOX_STORAGE_KEY) : null;
    if (raw) {
      const parsed = JSON.parse(raw) as SandboxState;
      if (parsed && Array.isArray(parsed.users) && Array.isArray(parsed.tables)) {
        // Keep sessions in memory only (never restore sessions from localStorage)
        parsed.sessions = {};
        // Non-destructively upgrade the initial seed restaurant currency setting to INR ₹ if untouched
        const seedRest = parsed.restaurants?.find((r) => r.id === 'rst_bistro01');
        const seedSet = parsed.settings?.find((s) => s.id === 'set_01');
        if (seedRest && seedRest.currency === 'USD' && seedSet && seedSet.currencySymbol === '$') {
          seedRest.currency = 'INR';
          seedSet.currencySymbol = '₹';
        }
        // Non-destructively ensure Tables T5–T7 exist for sandbox testing across all 7 tables
        if (seedRest && Array.isArray(parsed.tables)) {
          const defaultExtras: RestaurantTable[] = [
            { id: 'tbl_05', restaurantId: seedRest.id, tableNumber: 'T5', label: 'Garden Alcove', capacity: 4, zone: 'Main Dining', qrToken: 'qsqr_bistro01_t5f81e2c', status: 'AVAILABLE', isActive: true, createdAt: nowIso(), updatedAt: nowIso() },
            { id: 'tbl_06', restaurantId: seedRest.id, tableNumber: 'T6', label: 'Corner Family Table', capacity: 6, zone: 'Main Dining', qrToken: 'qsqr_bistro01_t6a39b7e', status: 'AVAILABLE', isActive: true, createdAt: nowIso(), updatedAt: nowIso() },
            { id: 'tbl_07', restaurantId: seedRest.id, tableNumber: 'T7', label: 'Terrace Booth', capacity: 4, zone: 'Patio', qrToken: 'qsqr_bistro01_t7c44d1f', status: 'AVAILABLE', isActive: true, createdAt: nowIso(), updatedAt: nowIso() },
          ];
          defaultExtras.forEach((extra) => {
            if (!parsed.tables.some((t) => t.id === extra.id)) {
              parsed.tables.push(extra);
            }
          });
        }
        cachedState = parsed;
        return cachedState;
      }
    }
  } catch {
    // Fallback to clean seed
  }
  cachedState = buildSeedState();
  persistState();
  return cachedState;
}

function persistState(): void {
  if (!cachedState || typeof window === 'undefined') return;
  try {
    // Never persist session tokens to localStorage
    const toSave = { ...cachedState, sessions: {} };
    window.localStorage.setItem(SANDBOX_STORAGE_KEY, JSON.stringify(toSave));
  } catch {
    // Ignore storage quota errors
  }
}

export function resetSandboxData(): void {
  cachedState = buildSeedState();
  persistState();
}

function stripPassword(u: StoredUser): User {
  const { passwordHash: _ph, passwordSalt: _ps, ...clean } = u;
  return clean;
}

function writeAudit(
  state: SandboxState,
  restaurantId: string,
  actorUserId: string,
  actorRole: string,
  action: string,
  entityType: string,
  entityId: string,
  summary: string,
  metadata: Record<string, unknown> = {}
) {
  state.auditLogs.unshift({
    id: genId('aud'),
    restaurantId,
    actorUserId,
    actorRole,
    action,
    entityType,
    entityId,
    summary,
    metadataJson: JSON.stringify(metadata),
    createdAt: nowIso(),
  });
}

function requireSandboxAuth(state: SandboxState, token: string): { user: StoredUser; restaurantId: string } {
  if (!token || !state.sessions[token]) {
    throw new Error('Authentication required. Please sign in.');
  }
  const sess = state.sessions[token];
  if (Date.now() > sess.expiresAt) {
    delete state.sessions[token];
    throw new Error('Session expired. Please sign in again.');
  }
  const user = state.users.find((u) => u.id === sess.userId && u.isActive);
  if (!user) throw new Error('Account inactive or not found.');
  return { user, restaurantId: user.restaurantId };
}

function requireRole(user: StoredUser, allowed: UserRole[]) {
  if (!canRolePerformAction(user.role, allowed)) {
    throw new Error(`Insufficient permissions for role ${user.role}.`);
  }
}

function requireTenant(user: StoredUser, entityRestaurantId: string) {
  if (!assertSameRestaurant(user.role, user.restaurantId, entityRestaurantId)) {
    throw new Error('Access denied: resource belongs to another restaurant.');
  }
}

/**
 * Local Sandbox RPC handler mirroring the exact Apps Script 13_Router.gs contract.
 */
export async function executeSandboxAction<T>(
  action: string,
  payload: Record<string, unknown> = {},
  token = ''
): Promise<T> {
  // Brief realistic async tick so loading states render smoothly
  await new Promise((r) => setTimeout(r, 45));
  const state = loadState();

  if (action === 'system.health') {
    return {
      service: 'Quick Serve QR Local Sandbox (Apps Script Contract Simulator)',
      version: '1.0.0',
      spreadsheetReady: true,
      requiredTables: 13,
      missingTables: [],
      serverTime: nowIso(),
    } as unknown as T;
  }

  if (action === 'auth.registerOwner') {
    const email = String(payload.email || '').trim().toLowerCase();
    const password = String(payload.password || '');
    const fullName = String(payload.fullName || '').trim();
    const restaurantName = String(payload.restaurantName || '').trim();
    if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new Error('Valid email is required.');
    if (password.length < 8) throw new Error('Password must be at least 8 characters.');
    if (fullName.length < 2) throw new Error('Full name is required.');
    if (restaurantName.length < 2) throw new Error('Restaurant name is required.');
    if (state.users.some((u) => u.email.toLowerCase() === email)) {
      throw new Error('An account with this email already exists.');
    }

    const now = nowIso();
    const userId = genId('usr');
    const restaurantId = genId('rst');
    const salt = genId('slt');
    const currency = String(payload.currency || 'INR').toUpperCase();

    const restaurant: Restaurant = {
      id: restaurantId,
      name: restaurantName,
      slug: restaurantName.toLowerCase().replace(/[^a-z0-9]+/g, '-'),
      address: String(payload.address || ''),
      phone: String(payload.phone || ''),
      currency,
      timezone: 'UTC',
      ownerUserId: userId,
      isActive: true,
      createdAt: now,
      updatedAt: now,
    };
    const user: StoredUser = {
      id: userId,
      restaurantId,
      email,
      passwordSalt: salt,
      passwordHash: hashPasswordSalted(password, salt),
      fullName,
      role: 'OWNER',
      isActive: true,
      lastLoginAt: now,
      createdAt: now,
      updatedAt: now,
    };
    state.restaurants.push(restaurant);
    state.users.push(user);
    state.staff.push({
      id: genId('stf'),
      restaurantId,
      userId,
      fullName,
      email,
      role: 'OWNER',
      shift: 'ALL_DAY',
      phone: String(payload.phone || ''),
      isActive: true,
      createdAt: now,
      updatedAt: now,
    });
    state.settings.push({
      id: genId('set'),
      restaurantId,
      taxRatePercent: 8.5,
      serviceChargePercent: 5,
      currencySymbol: currency === 'INR' ? '₹' : currency === 'EUR' ? '€' : currency === 'GBP' ? '£' : '$',
      autoConfirmOrders: false,
      kitchenAlertMinutes: 15,
      receiptFooter: `Thank you for dining with ${restaurantName}.`,
      updatedAt: now,
    });
    const sessionToken = `qst_${genId('tok')}`;
    const expiresAt = Date.now() + 12 * 3600 * 1000;
    state.sessions[sessionToken] = { userId, restaurantId, expiresAt };
    writeAudit(state, restaurantId, userId, 'OWNER', 'OWNER_REGISTERED', 'Restaurant', restaurantId, `Registered ${restaurantName}`);
    persistState();
    return { token: sessionToken, expiresAt: new Date(expiresAt).toISOString(), user: stripPassword(user), restaurant } as unknown as T;
  }

  if (action === 'auth.login') {
    const email = String(payload.email || '').trim().toLowerCase();
    const password = String(payload.password || '');
    const user = state.users.find((u) => u.email.toLowerCase() === email);
    if (!user || !user.isActive) throw new Error('Invalid email or password.');
    if (hashPasswordSalted(password, user.passwordSalt) !== user.passwordHash) {
      writeAudit(state, user.restaurantId, user.id, user.role, 'LOGIN_FAILED', 'User', user.id, `Failed login for ${email}`);
      persistState();
      throw new Error('Invalid email or password.');
    }
    user.lastLoginAt = nowIso();
    const restaurant = state.restaurants.find((r) => r.id === user.restaurantId)!;
    const sessionToken = `qst_${genId('tok')}`;
    const expiresAt = Date.now() + 12 * 3600 * 1000;
    state.sessions[sessionToken] = { userId: user.id, restaurantId: user.restaurantId, expiresAt };
    writeAudit(state, user.restaurantId, user.id, user.role, 'LOGIN_SUCCESS', 'User', user.id, `Signed in as ${user.role}`);
    persistState();
    return {
      token: sessionToken,
      expiresAt: new Date(expiresAt).toISOString(),
      user: stripPassword(user),
      restaurant,
    } as unknown as T;
  }

  if (action === 'public.getMenu') {
    const qrToken = String(payload.qrToken || '').trim();
    const table = state.tables.find((t) => t.qrToken === qrToken && t.isActive);
    if (!table) throw new Error('Invalid or inactive table QR code.');
    const restaurant = state.restaurants.find((r) => r.id === table.restaurantId && r.isActive);
    if (!restaurant) throw new Error('Restaurant is currently inactive.');
    const set = state.settings.find((s) => s.restaurantId === restaurant.id);
    const data: PublicQrMenuData = {
      restaurant: {
        id: restaurant.id,
        name: restaurant.name,
        address: restaurant.address,
        phone: restaurant.phone || '',
        currency: restaurant.currency || 'INR',
        currencySymbol: resolveCurrencySymbol(set?.currencySymbol, restaurant.currency),
        taxRatePercent: set?.taxRatePercent ?? 8.5,
        serviceChargePercent: set?.serviceChargePercent ?? 5,
        receiptFooter: set?.receiptFooter || '',
      },
      table: {
        id: table.id,
        tableNumber: table.tableNumber,
        label: table.label,
        zone: table.zone,
        qrToken: table.qrToken,
      },
      categories: state.categories
        .filter((c) => c.restaurantId === restaurant.id && c.isActive)
        .sort((a, b) => a.sortOrder - b.sortOrder),
      menuItems: state.menuItems.filter((m) => m.restaurantId === restaurant.id),
    };
    return data as unknown as T;
  }

  if (action === 'public.placeOrder') {
    const qrToken = String(payload.qrToken || '').trim();
    const idempotencyKey = String(payload.idempotencyKey || '').trim();
    const itemsReq = (payload.items as Array<{ menuItemId: string; quantity: number; notes?: string }>) || [];
    if (!idempotencyKey) throw new Error('Missing idempotency key.');
    if (!Array.isArray(itemsReq) || itemsReq.length === 0) throw new Error('Order must contain at least one menu item.');
    if (itemsReq.length > 50) throw new Error('An order can contain at most 50 line items.');
    const table = state.tables.find((t) => t.qrToken === qrToken && t.isActive);
    if (!table) throw new Error('Invalid or inactive table QR code.');
    const restaurant = state.restaurants.find((r) => r.id === table.restaurantId && r.isActive);
    if (!restaurant) throw new Error('Restaurant is currently inactive.');

    const dup = state.orders.find(
      (o) => o.restaurantId === table.restaurantId && o.idempotencyKey === idempotencyKey
    );
    if (dup) {
      const dupRbId = resolveOrderRbId(state, dup);
      return { duplicatePrevented: true, runningBillId: dupRbId, order: { ...dup, runningBillId: dupRbId } } as unknown as T;
    }

    const catalogById: Record<string, MenuItem> = {};
    state.menuItems
      .filter((m) => m.restaurantId === table.restaurantId)
      .forEach((m) => {
        catalogById[m.id] = m;
      });

    const set = state.settings.find((s) => s.restaurantId === table.restaurantId);
    const taxRate = set?.taxRatePercent ?? 8.5;
    const serviceRate = set?.serviceChargePercent ?? 5;
    const pricing = computeAuthoritativeOrderTotals(itemsReq, catalogById, taxRate, serviceRate);

    const now = nowIso();
    const orderId = genId('ord');
    const orderCode = `QS-${Math.floor(1000 + Math.random() * 9000)}`;
    const newOrder: Order = {
      id: orderId,
      restaurantId: table.restaurantId,
      orderCode,
      tableId: table.id,
      tableNumber: table.tableNumber,
      customerName: String(payload.customerName || 'Table Guest').trim() || 'Table Guest',
      customerNotes: String(payload.customerNotes || '').trim(),
      status: set?.autoConfirmOrders ? 'CONFIRMED' : 'PENDING',
      paymentStatus: 'UNPAID',
      subtotal: pricing.subtotal,
      taxRate,
      taxAmount: pricing.taxAmount,
      serviceChargeRate: serviceRate,
      serviceChargeAmount: pricing.serviceChargeAmount,
      discountAmount: 0,
      grandTotal: pricing.grandTotal,
      idempotencyKey,
      kitchenStartedAt: '',
      kitchenReadyAt: '',
      createdAt: now,
      updatedAt: now,
      items: pricing.lines.map((line, idx) => ({
        id: genId('oit'),
        restaurantId: table.restaurantId,
        orderId,
        menuItemId: line.menuItemId,
        itemName: line.itemName,
        unitPrice: line.unitPrice,
        quantity: line.quantity,
        lineTotal: line.lineTotal,
        notes: String(itemsReq[idx]?.notes || '').trim(),
        createdAt: now,
      })),
    };

    state.orders.unshift(newOrder);
    const runningBillId = attachOrderToRunningBill(state, table, newOrder);
    table.status = 'OCCUPIED';
    table.updatedAt = now;

    // Auto-deduct linked inventory
    for (const line of pricing.lines) {
      const m = catalogById[line.menuItemId];
      if (m?.inventoryItemId && m.inventoryUsagePerUnit > 0) {
        const inv = state.inventory.find((i) => i.id === m.inventoryItemId && i.restaurantId === table.restaurantId);
        if (inv) {
          const prev = inv.currentStock;
          const used = roundMoney(line.quantity * m.inventoryUsagePerUnit);
          inv.currentStock = Math.max(0, roundMoney(prev - used));
          inv.isLowStock = inv.currentStock <= inv.reorderLevel;
          inv.updatedAt = now;
          state.stockTransactions.unshift({
            id: genId('stx'),
            restaurantId: table.restaurantId,
            inventoryId: inv.id,
            itemName: inv.name,
            type: 'OUT',
            quantityChange: roundMoney(inv.currentStock - prev),
            previousStock: prev,
            newStock: inv.currentStock,
            reason: 'Order consumption',
            referenceOrderId: orderId,
            performedByUserId: 'CUSTOMER',
            createdAt: now,
          });
        }
      }
    }

    writeAudit(
      state,
      table.restaurantId,
      'CUSTOMER',
      'CUSTOMER',
      'ORDER_PLACED',
      'Order',
      orderId,
      `Order ${orderCode} placed at ${table.tableNumber} (Bill ${runningBillId}) (${pricing.grandTotal.toFixed(2)})`,
      { itemCount: newOrder.items.length, grandTotal: pricing.grandTotal, runningBillId }
    );
    persistState();
    return { duplicatePrevented: false, runningBillId, order: newOrder } as unknown as T;
  }

  if (action === 'public.getRunningBill') {
    const qrToken = String(payload.qrToken || '').trim();
    const requestedRbId = String(payload.runningBillId || '').trim().toUpperCase();
    const table = state.tables.find((t) => t.qrToken === qrToken && t.isActive);
    if (!table) throw new Error('Invalid or inactive table QR token.');
    const restaurant = state.restaurants.find((r) => r.id === table.restaurantId && r.isActive);
    if (!restaurant) throw new Error('Restaurant is currently inactive.');
    const set = state.settings.find((s) => s.restaurantId === restaurant.id);
    const restaurantInfo = {
      name: restaurant.name,
      address: restaurant.address || '',
      phone: restaurant.phone || '',
      currency: restaurant.currency || 'INR',
      currencySymbol: resolveCurrencySymbol(set?.currencySymbol, restaurant.currency),
      receiptFooter: set?.receiptFooter || `Thank you for dining at ${restaurant.name}.`,
    };

    const grouped: Record<string, Order[]> = {};
    state.orders
      .filter((o) => o.restaurantId === table.restaurantId && o.tableId === table.id)
      .forEach((o) => {
        const key = resolveOrderRbId(state, o).toUpperCase();
        if (!grouped[key]) grouped[key] = [];
        grouped[key].push(o);
      });

    const targetRbId = requestedRbId
      ? grouped[requestedRbId]
        ? requestedRbId
        : ''
      : findOpenRbForTable(state, table.restaurantId, table.id).toUpperCase();

    if (!targetRbId || !grouped[targetRbId]) {
      return {
        runningBill: null,
        receiptNumber: '',
        restaurantInfo,
        polledAt: nowIso(),
      } as unknown as T;
    }

    const bill = buildRunningBillObject(state, table.restaurantId, targetRbId, grouped[targetRbId]);
    const allCancelled =
      !bill &&
      grouped[targetRbId].length > 0 &&
      grouped[targetRbId].every((o) => o.status === 'CANCELLED');
    return {
      runningBill: bill,
      cancelled: allCancelled,
      receiptNumber: bill?.receiptNumber || '',
      restaurantInfo,
      polledAt: nowIso(),
    } as unknown as T;
  }

  if (action === 'public.getOrderStatus') {
    const qrToken = String(payload.qrToken || '').trim();
    const orderCode = String(payload.orderCode || '').trim().toUpperCase();
    const table = state.tables.find((t) => t.qrToken === qrToken && t.isActive);
    if (!table) throw new Error('Invalid or inactive table QR token.');
    const restaurant = state.restaurants.find((r) => r.id === table.restaurantId && r.isActive);
    if (!restaurant) throw new Error('Restaurant is currently inactive.');
    const order = state.orders.find(
      (o) => o.restaurantId === table.restaurantId && o.tableId === table.id && o.orderCode.toUpperCase() === orderCode
    );
    if (!order) throw new Error('Order not found for this table.');

    const rbId = resolveOrderRbId(state, order);
    const billOrderIds = ensureRbMeta(state)[rbId]?.orderIds || [order.id];
    const orderPayments = getPaymentsForRb(state, table.restaurantId, rbId, billOrderIds);
    const paidPayments = orderPayments.filter((p) => p.status === 'PAID');
    const pendingPayments = orderPayments.filter((p) => p.status === 'PENDING');
    const rejectedPayments = orderPayments.filter((p) => p.status === 'REJECTED');
    const paidPaise = paidPayments.reduce((s, p) => s + toPaise(p.amount), 0);
    const grandPaise = toPaise(order.grandTotal);
    const balancePaise = Math.max(0, grandPaise - paidPaise);
    const latestPending = pendingPayments[pendingPayments.length - 1] || null;
    const latestRejected = rejectedPayments[rejectedPayments.length - 1] || null;
    const latestPaid = paidPayments[paidPayments.length - 1] || null;
    const methods = Array.from(new Set(paidPayments.map((p) => p.method)));
    const set = state.settings.find((s) => s.restaurantId === restaurant.id);
    const cleanedCode = String(order.orderCode || order.id).toUpperCase().replace(/[^A-Z0-9-]+/g, '');
    const showRejected = Boolean(
      latestRejected &&
        !latestPending &&
        order.paymentStatus !== 'PAID' &&
        (!latestPaid || String(latestRejected.createdAt || '') >= String(latestPaid.createdAt || ''))
    );

    const { idempotencyKey: _omitKey, ...safeOrder } = order;
    return {
      order: { ...safeOrder, runningBillId: rbId, idempotencyKey: '' },
      receiptNumber: cleanedCode.startsWith('RCP-') ? cleanedCode : `RCP-${cleanedCode}`,
      paymentSummary: {
        status: order.paymentStatus,
        pendingVerification: Boolean(latestPending && balancePaise > 0),
        pendingAmount: latestPending ? fromPaise(toPaise(latestPending.amount)) : 0,
        pendingMethod: latestPending?.method || '',
        pendingReference: latestPending?.reference || '',
        pendingSubmittedAt: latestPending?.createdAt || '',
        lastRejected: showRejected,
        rejectedMethod: showRejected ? latestRejected?.method || '' : '',
        rejectedReference: showRejected ? latestRejected?.reference || '' : '',
        rejectedReason: showRejected ? latestRejected?.rejectionReason || '' : '',
        method: methods.length ? methods.join(' + ') : latestPending?.method || '',
        reference: paidPayments.map((p) => p.reference).filter(Boolean).join(', '),
        paidAmount: fromPaise(paidPaise),
        balanceDue: fromPaise(balancePaise),
        confirmedAt: latestPaid?.paidAt || '',
        runningBillId: rbId,
      },
      restaurantInfo: {
        name: restaurant.name,
        address: restaurant.address || '',
        phone: restaurant.phone || '',
        currency: restaurant.currency || 'INR',
        currencySymbol: resolveCurrencySymbol(set?.currencySymbol, restaurant.currency),
        receiptFooter: set?.receiptFooter || `Thank you for dining at ${restaurant.name}.`,
      },
      polledAt: nowIso(),
    } as unknown as T;
  }

  if (action === 'public.submitPaymentRequest' || action === 'public.submitUpiPaymentRequest') {
    const qrToken = String(payload.qrToken || '').trim();
    const methodRaw = action === 'public.submitUpiPaymentRequest' ? 'UPI' : String(payload.method || 'UPI').trim().toUpperCase();
    if (methodRaw !== 'UPI' && methodRaw !== 'CASH') {
      throw new Error('Customer payment method must be UPI or CASH.');
    }
    const method = methodRaw as 'UPI' | 'CASH';
    const requestedRbId = String(payload.runningBillId || '').trim().toUpperCase();
    const orderCode = String(payload.orderCode || '').trim().toUpperCase();
    const reference = String(payload.reference || '').trim().slice(0, 80);
    const idempotencyKey = String(payload.idempotencyKey || genId('payreq')).trim();
    const table = state.tables.find((t) => t.qrToken === qrToken && t.isActive);
    if (!table) throw new Error('Invalid or inactive table QR token.');
    const restaurant = state.restaurants.find((r) => r.id === table.restaurantId && r.isActive);
    if (!restaurant) throw new Error('Restaurant is currently inactive.');

    const allTableOrders = state.orders
      .filter((o) => o.restaurantId === table.restaurantId && o.tableId === table.id)
      .sort((a, b) => String(a.createdAt || '').localeCompare(String(b.createdAt || '')));
    const tableOrders = allTableOrders.filter((o) => o.status !== 'CANCELLED');
    if (tableOrders.length === 0) {
      const hasCancelledMatch = allTableOrders.some((o) => {
        if (o.status !== 'CANCELLED') return false;
        if (requestedRbId && resolveOrderRbId(state, o).toUpperCase() === requestedRbId) return true;
        if (orderCode && o.orderCode.toUpperCase() === orderCode) return true;
        return !requestedRbId && !orderCode;
      });
      if (hasCancelledMatch) {
        throw new Error('This order was cancelled. No payment is required for this table.');
      }
      throw new Error('No active orders found for this table.');
    }

    let rbId = requestedRbId;
    if (!rbId && orderCode) {
      const matched = tableOrders.find((o) => o.orderCode.toUpperCase() === orderCode);
      if (!matched) {
        const cancelledMatched = allTableOrders.some(
          (o) => o.status === 'CANCELLED' && o.orderCode.toUpperCase() === orderCode
        );
        if (cancelledMatched) {
          throw new Error('This order was cancelled. No payment is required for this table.');
        }
        throw new Error('Order not found for this table.');
      }
      rbId = resolveOrderRbId(state, matched).toUpperCase();
    } else if (!rbId) {
      rbId = findOpenRbForTable(state, table.restaurantId, table.id).toUpperCase();
    }

    const billOrders = tableOrders.filter((o) => resolveOrderRbId(state, o).toUpperCase() === rbId);
    if (billOrders.length === 0) {
      const cancelledBill = allTableOrders.some(
        (o) => o.status === 'CANCELLED' && resolveOrderRbId(state, o).toUpperCase() === rbId
      );
      throw new Error(
        cancelledBill
          ? 'This order was cancelled. No payment is required for this table.'
          : 'Running bill not found for this table.'
      );
    }

    const orderIds = billOrders.map((o) => o.id);
    const anchorOrder = billOrders[billOrders.length - 1];
    const billPayments = getPaymentsForRb(state, table.restaurantId, rbId, orderIds);
    const paidPaise = billPayments.filter((p) => p.status === 'PAID').reduce((s, p) => s + toPaise(p.amount), 0);
    const grandPaise = billOrders.reduce((s, o) => s + toPaise(o.grandTotal), 0);
    const remainingPaise = Math.max(0, grandPaise - paidPaise);
    if (remainingPaise <= 0) {
      throw new Error('This running bill is already fully paid and verified.');
    }

    const existingPending = billPayments.find((p) => p.status === 'PENDING');
    if (existingPending) {
      return {
        duplicatePrevented: true,
        status: 'PENDING',
        method: existingPending.method,
        runningBillId: rbId,
        amount: existingPending.amount,
        reference: existingPending.reference,
        message: 'A payment verification request is already awaiting staff confirmation.',
      } as unknown as T;
    }

    const maxAmount = fromPaise(remainingPaise);
    const amount =
      payload.amount !== undefined && payload.amount !== null && payload.amount !== ''
        ? roundMoney(Number(payload.amount))
        : maxAmount;
    if (!Number.isFinite(amount) || amount <= 0 || amount > maxAmount) {
      throw new Error(`Payment amount must be between 0.01 and ${maxAmount.toFixed(2)}.`);
    }

    const customerName = billOrders.reduce((acc, o) => (o.customerName && o.customerName !== 'Table Guest' ? o.customerName : acc), 'Table Guest');
    const now = nowIso();
    const payment: PaymentRecord = {
      id: genId('pay'),
      restaurantId: table.restaurantId,
      orderId: anchorOrder.id,
      orderCode: rbId,
      amount,
      method,
      reference,
      status: 'PENDING',
      idempotencyKey,
      processedByUserId: '',
      paidAt: '',
      createdAt: now,
      runningBillId: rbId,
      orderIds,
      tableNumber: table.tableNumber,
      customerName,
      rejectionReason: '',
    };
    state.payments.unshift(payment);
    if (table.status === 'OCCUPIED') {
      table.status = 'BILL_REQUESTED';
      table.updatedAt = now;
    }
    writeAudit(
      state,
      table.restaurantId,
      'CUSTOMER',
      'CUSTOMER',
      method === 'CASH' ? 'CASH_PAYMENT_REQUESTED' : 'UPI_PAYMENT_REQUESTED',
      'Payment',
      payment.id,
      `Customer requested ${method} verification of ${amount.toFixed(2)} for Running Bill ${rbId}${reference ? ` (ref: ${reference})` : ''}`
    );
    persistState();
    return {
      duplicatePrevented: false,
      status: 'PENDING',
      method,
      runningBillId: rbId,
      amount,
      reference,
      message:
        method === 'CASH'
          ? 'Please pay the cash amount to restaurant staff. Your payment will be confirmed after staff verification.'
          : 'Payment verification request submitted. Staff will verify your UPI transaction and mark the bill PAID.',
    } as unknown as T;
  }

  // Protected routes
  const { user, restaurantId } = requireSandboxAuth(state, token);

  switch (action) {
    case 'auth.logout': {
      delete state.sessions[token];
      writeAudit(state, restaurantId, user.id, user.role, 'LOGOUT', 'User', user.id, 'User signed out');
      persistState();
      return { signedOut: true } as unknown as T;
    }
    case 'auth.me': {
      const restaurant = state.restaurants.find((r) => r.id === restaurantId)!;
      return { user: stripPassword(user), restaurant } as unknown as T;
    }
    case 'staff.list': {
      requireRole(user, ['OWNER', 'MANAGER']);
      return state.staff.filter((s) => s.restaurantId === restaurantId) as unknown as T;
    }
    case 'staff.create': {
      requireRole(user, ['OWNER', 'MANAGER']);
      const email = String(payload.email || '').trim().toLowerCase();
      const fullName = String(payload.fullName || '').trim();
      const password = String(payload.password || '');
      const role = String(payload.role || 'STAFF').toUpperCase() as UserRole;
      if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new Error('Valid staff email required.');
      if (fullName.length < 2) throw new Error('Staff full name required.');
      if (password.length < 8) throw new Error('Temporary password must be at least 8 characters.');
      if (role === 'OWNER' || role === 'SUPER_ADMIN') throw new Error('Cannot assign Owner/Super Admin role.');
      if (role === 'MANAGER' && user.role !== 'OWNER' && user.role !== 'SUPER_ADMIN') {
        throw new Error('Only the restaurant Owner can assign the Manager role.');
      }
      if (state.users.some((u) => u.email.toLowerCase() === email)) throw new Error('Email already in use.');

      const now = nowIso();
      const userId = genId('usr');
      const salt = genId('slt');
      state.users.push({
        id: userId,
        restaurantId,
        email,
        passwordSalt: salt,
        passwordHash: hashPasswordSalted(password, salt),
        fullName,
        role,
        isActive: true,
        lastLoginAt: '',
        createdAt: now,
        updatedAt: now,
      });
      const member: StaffMember = {
        id: genId('stf'),
        restaurantId,
        userId,
        fullName,
        email,
        role,
        shift: String(payload.shift || 'DAY'),
        phone: String(payload.phone || ''),
        isActive: true,
        createdAt: now,
        updatedAt: now,
      };
      state.staff.push(member);
      writeAudit(state, restaurantId, user.id, user.role, 'STAFF_CREATED', 'Staff', member.id, `Created staff ${fullName} (${role})`);
      persistState();
      return member as unknown as T;
    }
    case 'staff.update': {
      requireRole(user, ['OWNER', 'MANAGER']);
      const id = String(payload.id || '');
      const member = state.staff.find((s) => s.id === id);
      if (!member) throw new Error('Staff member not found.');
      requireTenant(user, member.restaurantId);
      if (member.role === 'OWNER' && user.role !== 'OWNER' && user.role !== 'SUPER_ADMIN') {
        throw new Error('Cannot modify restaurant owner.');
      }
      if (member.role === 'MANAGER' && user.role !== 'OWNER' && user.role !== 'SUPER_ADMIN') {
        throw new Error('Only the restaurant Owner can modify Manager accounts.');
      }
      const nextRole = payload.role ? (String(payload.role).toUpperCase() as UserRole) : member.role;
      if (nextRole === 'SUPER_ADMIN' || (nextRole === 'OWNER' && member.role !== 'OWNER')) {
        throw new Error('Ownership cannot be elevated via staff update.');
      }
      if (nextRole === 'MANAGER' && user.role !== 'OWNER' && user.role !== 'SUPER_ADMIN') {
        throw new Error('Only the restaurant Owner can assign the Manager role.');
      }
      const nextActive = payload.isActive !== undefined ? Boolean(payload.isActive) : member.isActive;
      if (member.userId === user.id) {
        if (!nextActive) throw new Error('You cannot deactivate your own account.');
        if (nextRole !== member.role) throw new Error('You cannot change your own role.');
      }
      member.isActive = nextActive;
      member.role = nextRole;
      if (payload.shift !== undefined) member.shift = String(payload.shift);
      member.updatedAt = nowIso();
      const linkedUser = state.users.find((u) => u.id === member.userId);
      if (linkedUser) {
        linkedUser.isActive = member.isActive;
        linkedUser.role = member.role;
      }
      writeAudit(state, restaurantId, user.id, user.role, 'STAFF_UPDATED', 'Staff', member.id, `Updated staff ${member.fullName}`);
      persistState();
      return member as unknown as T;
    }
    case 'categories.list': {
      return state.categories
        .filter((c) => c.restaurantId === restaurantId)
        .sort((a, b) => a.sortOrder - b.sortOrder) as unknown as T;
    }
    case 'categories.create': {
      requireRole(user, ['OWNER', 'MANAGER']);
      const name = String(payload.name || '').trim();
      if (name.length < 2) throw new Error('Category name must be at least 2 characters.');
      const now = nowIso();
      const cat: Category = {
        id: genId('cat'),
        restaurantId,
        name,
        description: String(payload.description || '').trim(),
        sortOrder: Number(payload.sortOrder ?? state.categories.length + 1),
        isActive: true,
        createdAt: now,
        updatedAt: now,
      };
      state.categories.push(cat);
      writeAudit(state, restaurantId, user.id, user.role, 'CATEGORY_CREATED', 'Category', cat.id, `Created category ${name}`);
      persistState();
      return cat as unknown as T;
    }
    case 'categories.delete': {
      requireRole(user, ['OWNER', 'MANAGER']);
      const id = String(payload.id || '');
      const cat = state.categories.find((c) => c.id === id);
      if (!cat) throw new Error('Category not found.');
      requireTenant(user, cat.restaurantId);
      if (state.menuItems.some((m) => m.categoryId === id && m.restaurantId === restaurantId)) {
        throw new Error('Cannot delete a category that still contains menu items.');
      }
      state.categories = state.categories.filter((c) => c.id !== id);
      writeAudit(state, restaurantId, user.id, user.role, 'CATEGORY_DELETED', 'Category', id, `Deleted category ${cat.name}`);
      persistState();
      return { deleted: true, id } as unknown as T;
    }
    case 'menu.list': {
      return state.menuItems.filter((m) => m.restaurantId === restaurantId) as unknown as T;
    }
    case 'menu.create': {
      requireRole(user, ['OWNER', 'MANAGER']);
      const name = String(payload.name || '').trim();
      const price = Number(payload.price);
      const categoryId = String(payload.categoryId || '');
      if (name.length < 2) throw new Error('Menu item name must be at least 2 characters.');
      if (!Number.isFinite(price) || price <= 0) throw new Error('Price must be greater than zero.');
      const cat = state.categories.find((c) => c.id === categoryId && c.restaurantId === restaurantId);
      if (!cat) throw new Error('Please choose a valid category.');
      const now = nowIso();
      const item: MenuItem = {
        id: genId('itm'),
        restaurantId,
        categoryId,
        name,
        description: String(payload.description || '').trim(),
        price: roundMoney(price),
        prepTimeMinutes: Math.max(1, Number(payload.prepTimeMinutes || 12)),
        dietaryTag: String(payload.dietaryTag || '').trim(),
        imageUrl: String(payload.imageUrl || '').trim(),
        driveFileId: String(payload.driveFileId || '').trim(),
        inventoryItemId: String(payload.inventoryItemId || '').trim(),
        inventoryUsagePerUnit: Math.max(0, Number(payload.inventoryUsagePerUnit || 0)),
        isAvailable: payload.isAvailable !== false,
        createdAt: now,
        updatedAt: now,
      };
      state.menuItems.unshift(item);
      const activeSet = state.settings.find((s) => s.restaurantId === restaurantId);
      const activeSym = resolveCurrencySymbol(activeSet?.currencySymbol);
      writeAudit(state, restaurantId, user.id, user.role, 'MENU_ITEM_CREATED', 'MenuItem', item.id, `Created menu item ${name} (${formatCurrency(item.price, activeSym)})`);
      persistState();
      return item as unknown as T;
    }
    case 'menu.update': {
      requireRole(user, ['OWNER', 'MANAGER', 'KITCHEN']);
      const id = String(payload.id || '');
      const item = state.menuItems.find((m) => m.id === id);
      if (!item) throw new Error('Menu item not found.');
      requireTenant(user, item.restaurantId);
      if (user.role === 'KITCHEN') {
        if (payload.isAvailable !== undefined) item.isAvailable = Boolean(payload.isAvailable);
      } else {
        if (payload.name !== undefined) {
          const n = String(payload.name).trim();
          if (n.length < 2) throw new Error('Item name must be at least 2 characters.');
          item.name = n;
        }
        if (payload.price !== undefined) {
          const p = Number(payload.price);
          if (!Number.isFinite(p) || p <= 0) throw new Error('Price must be greater than zero.');
          item.price = roundMoney(p);
        }
        if (payload.description !== undefined) item.description = String(payload.description).trim();
        if (payload.categoryId !== undefined) {
          const nextCat = state.categories.find((c) => c.id === String(payload.categoryId) && c.restaurantId === restaurantId);
          if (!nextCat) throw new Error('Selected category not found.');
          item.categoryId = nextCat.id;
        }
        if (payload.prepTimeMinutes !== undefined) item.prepTimeMinutes = Math.max(1, Number(payload.prepTimeMinutes));
        if (payload.dietaryTag !== undefined) item.dietaryTag = String(payload.dietaryTag).trim();
        if (payload.imageUrl !== undefined) item.imageUrl = String(payload.imageUrl).trim();
        if (payload.driveFileId !== undefined) item.driveFileId = String(payload.driveFileId).trim();
        if (payload.inventoryItemId !== undefined) {
          const nextInvId = String(payload.inventoryItemId || '').trim();
          if (nextInvId && !state.inventory.some((i) => i.id === nextInvId && i.restaurantId === restaurantId)) {
            throw new Error('Linked inventory item not found.');
          }
          item.inventoryItemId = nextInvId;
        }
        if (payload.inventoryUsagePerUnit !== undefined) {
          item.inventoryUsagePerUnit = item.inventoryItemId ? Math.max(0, Number(payload.inventoryUsagePerUnit || 0)) : 0;
        }
        if (payload.isAvailable !== undefined) item.isAvailable = Boolean(payload.isAvailable);
      }
      item.updatedAt = nowIso();
      writeAudit(state, restaurantId, user.id, user.role, 'MENU_ITEM_UPDATED', 'MenuItem', id, `Updated ${item.name}`);
      persistState();
      return item as unknown as T;
    }
    case 'menu.delete': {
      requireRole(user, ['OWNER', 'MANAGER']);
      const id = String(payload.id || '');
      const item = state.menuItems.find((m) => m.id === id);
      if (!item) throw new Error('Menu item not found.');
      requireTenant(user, item.restaurantId);
      state.menuItems = state.menuItems.filter((m) => m.id !== id);
      writeAudit(state, restaurantId, user.id, user.role, 'MENU_ITEM_DELETED', 'MenuItem', id, `Deleted menu item ${item.name}`);
      persistState();
      return { deleted: true, id } as unknown as T;
    }
    case 'tables.list': {
      const isQrAdmin = user.role === 'OWNER' || user.role === 'MANAGER' || user.role === 'SUPER_ADMIN';
      return state.tables
        .filter((t) => t.restaurantId === restaurantId)
        .map((t) => (isQrAdmin ? t : { ...t, qrToken: '' })) as unknown as T;
    }
    case 'tables.create': {
      requireRole(user, ['OWNER', 'MANAGER']);
      const tableNumber = String(payload.tableNumber || '').trim();
      if (!tableNumber) throw new Error('Table number is required.');
      if (state.tables.some((t) => t.restaurantId === restaurantId && t.tableNumber.toLowerCase() === tableNumber.toLowerCase())) {
        throw new Error(`Table ${tableNumber} already exists.`);
      }
      const now = nowIso();
      const tbl: RestaurantTable = {
        id: genId('tbl'),
        restaurantId,
        tableNumber,
        label: String(payload.label || `Table ${tableNumber}`).trim(),
        capacity: Math.max(1, Number(payload.capacity || 4)),
        zone: String(payload.zone || 'Main Dining').trim(),
        qrToken: `qsqr_${restaurantId.slice(-6)}_${Math.random().toString(36).slice(2, 10)}`,
        status: 'AVAILABLE',
        isActive: true,
        createdAt: now,
        updatedAt: now,
      };
      state.tables.push(tbl);
      writeAudit(state, restaurantId, user.id, user.role, 'TABLE_CREATED', 'Table', tbl.id, `Created table ${tableNumber}`);
      persistState();
      return tbl as unknown as T;
    }
    case 'tables.update': {
      requireRole(user, ['OWNER', 'MANAGER', 'CASHIER', 'STAFF']);
      const id = String(payload.id || '');
      const tbl = state.tables.find((t) => t.id === id);
      if (!tbl) throw new Error('Table not found.');
      requireTenant(user, tbl.restaurantId);
      const isQrAdmin = user.role === 'OWNER' || user.role === 'MANAGER' || user.role === 'SUPER_ADMIN';
      if (payload.status) tbl.status = String(payload.status).toUpperCase() as TableStatus;
      if (isQrAdmin) {
        if (payload.label !== undefined) tbl.label = String(payload.label).trim();
        if (payload.capacity !== undefined) tbl.capacity = Math.max(1, Number(payload.capacity));
        if (payload.zone !== undefined) tbl.zone = String(payload.zone).trim();
      }
      tbl.updatedAt = nowIso();
      writeAudit(state, restaurantId, user.id, user.role, 'TABLE_UPDATED', 'Table', tbl.id, `Updated table ${tbl.tableNumber} (${tbl.status})`);
      persistState();
      return (isQrAdmin ? tbl : { ...tbl, qrToken: '' }) as unknown as T;
    }
    case 'tables.regenerateQr': {
      requireRole(user, ['OWNER', 'MANAGER']);
      const id = String(payload.id || '');
      const tbl = state.tables.find((t) => t.id === id);
      if (!tbl) throw new Error('Table not found.');
      requireTenant(user, tbl.restaurantId);
      tbl.qrToken = `qsqr_${restaurantId.slice(-6)}_${Math.random().toString(36).slice(2, 10)}`;
      tbl.updatedAt = nowIso();
      writeAudit(state, restaurantId, user.id, user.role, 'TABLE_QR_REGENERATED', 'Table', tbl.id, `Regenerated QR token for ${tbl.tableNumber}`);
      persistState();
      return tbl as unknown as T;
    }
    case 'tables.delete': {
      requireRole(user, ['OWNER', 'MANAGER']);
      const id = String(payload.id || '');
      const tbl = state.tables.find((t) => t.id === id);
      if (!tbl) throw new Error('Table not found.');
      requireTenant(user, tbl.restaurantId);
      const openForTable = state.orders.filter(
        (o) => o.restaurantId === restaurantId && o.tableId === id && o.paymentStatus !== 'PAID' && o.status !== 'CANCELLED'
      );
      if (openForTable.length > 0) {
        throw new Error(`Cannot delete Table ${tbl.tableNumber} while it has ${openForTable.length} open unpaid order(s).`);
      }
      state.tables = state.tables.filter((t) => t.id !== id);
      writeAudit(state, restaurantId, user.id, user.role, 'TABLE_DELETED', 'Table', id, `Deleted table ${tbl.tableNumber}`);
      persistState();
      return { deleted: true, id } as unknown as T;
    }
    case 'orders.list': {
      const status = String(payload.status || 'ALL').toUpperCase();
      return state.orders
        .filter((o) => o.restaurantId === restaurantId && (status === 'ALL' || o.status === status))
        .map((o) => ({ ...o, runningBillId: resolveOrderRbId(state, o) })) as unknown as T;
    }
    case 'orders.updateStatus': {
      requireRole(user, ['OWNER', 'MANAGER', 'CASHIER', 'KITCHEN', 'STAFF']);
      const id = String(payload.id || '');
      const nextStatus = String(payload.status || '').toUpperCase() as OrderStatus;
      const order = state.orders.find((o) => o.id === id);
      if (!order) throw new Error('Order not found.');
      requireTenant(user, order.restaurantId);
      if (!canTransitionOrderStatus(order.status, nextStatus)) {
        throw new Error(`Cannot transition order from ${order.status} to ${nextStatus}.`);
      }
      if (nextStatus === 'CANCELLED' && !canRolePerformAction(user.role, ['OWNER', 'MANAGER'])) {
        throw new Error('Only Owner or Manager can cancel orders.');
      }
      if (nextStatus === 'COMPLETED') {
        if (!canRolePerformAction(user.role, ['OWNER', 'MANAGER', 'CASHIER'])) {
          throw new Error('Only Owner, Manager, or Cashier can mark an order completed.');
        }
        if (order.paymentStatus !== 'PAID') {
          throw new Error('Record full payment in Billing before marking an order completed.');
        }
      }
      const prev = order.status;
      const now = nowIso();
      order.status = nextStatus;
      order.updatedAt = now;
      if (nextStatus === 'PREPARING' && !order.kitchenStartedAt) order.kitchenStartedAt = now;
      if (nextStatus === 'READY' && !order.kitchenReadyAt) order.kitchenReadyAt = now;
      if (nextStatus === 'CANCELLED') {
        const rbId = resolveOrderRbId(state, order);
        if (rbId) {
          const remaining = state.orders.filter(
            (o) =>
              o.restaurantId === restaurantId &&
              o.id !== order.id &&
              o.status !== 'CANCELLED' &&
              resolveOrderRbId(state, o).toUpperCase() === rbId.toUpperCase()
          );
          if (remaining.length === 0) {
            const meta = ensureRbMeta(state)[rbId];
            if (meta) {
              meta.status = 'CLOSED';
              meta.closedAt = now;
            }
            const billOrderIds = meta?.orderIds || [order.id];
            getPaymentsForRb(state, restaurantId, rbId, billOrderIds)
              .filter((p) => p.status === 'PENDING')
              .forEach((p) => {
                p.status = 'REJECTED';
                p.processedByUserId = user.id;
                p.paidAt = now;
                p.rejectionReason = 'Order cancelled — payment request automatically removed.';
              });
          }
        }
        if (order.tableId) {
          const otherOpen = state.orders.filter(
            (o) =>
              o.restaurantId === restaurantId &&
              o.tableId === order.tableId &&
              o.id !== order.id &&
              o.paymentStatus !== 'PAID' &&
              o.status !== 'CANCELLED'
          );
          if (otherOpen.length === 0) {
            const tbl = state.tables.find((t) => t.id === order.tableId);
            if (tbl) {
              tbl.status = 'AVAILABLE';
              tbl.updatedAt = now;
            }
          }
        }
      }
      writeAudit(state, restaurantId, user.id, user.role, 'ORDER_STATUS_UPDATED', 'Order', id, `Order ${order.orderCode} ${prev} -> ${nextStatus}`);
      persistState();
      return order as unknown as T;
    }
    case 'kitchen.queue': {
      requireRole(user, ['OWNER', 'MANAGER', 'KITCHEN', 'STAFF']);
      const active: OrderStatus[] = ['PENDING', 'CONFIRMED', 'PREPARING', 'READY'];
      const nowMs = Date.now();
      const tickets = state.orders
        .filter((o) => o.restaurantId === restaurantId && active.includes(o.status))
        .sort((a, b) => a.createdAt.localeCompare(b.createdAt))
        .map((o) => ({
          ...o,
          runningBillId: resolveOrderRbId(state, o),
          elapsedMinutes: Math.max(0, Math.floor((nowMs - new Date(o.createdAt).getTime()) / 60000)),
        }));
      return { syncedAt: nowIso(), tickets } as unknown as T;
    }
    case 'kitchen.advance': {
      requireRole(user, ['OWNER', 'MANAGER', 'KITCHEN']);
      const id = String(payload.id || '');
      const order = state.orders.find((o) => o.id === id);
      if (!order) throw new Error('Order ticket not found.');
      const nextMap: Record<string, OrderStatus> = {
        PENDING: 'CONFIRMED',
        CONFIRMED: 'PREPARING',
        PREPARING: 'READY',
        READY: 'SERVED',
      };
      const nextStatus = (payload.nextStatus as OrderStatus) || nextMap[order.status];
      if (!nextStatus) throw new Error('Order cannot be advanced further.');
      return executeSandboxAction<T>('orders.updateStatus', { id, status: nextStatus }, token);
    }
    case 'runningBills.list': {
      requireRole(user, ['OWNER', 'MANAGER', 'CASHIER', 'KITCHEN', 'STAFF']);
      const grouped: Record<string, Order[]> = {};
      state.orders
        .filter((o) => o.restaurantId === restaurantId)
        .forEach((o) => {
          const rbId = resolveOrderRbId(state, o);
          if (!grouped[rbId]) grouped[rbId] = [];
          grouped[rbId].push(o);
        });
      const bills: RunningBill[] = [];
      Object.keys(grouped).forEach((rbId) => {
        const built = buildRunningBillObject(state, restaurantId, rbId, grouped[rbId]);
        if (built) bills.push(built);
      });
      bills.sort((a, b) => {
        if (a.status !== b.status) return a.status === 'OPEN' ? -1 : 1;
        return String(b.openedAt || '').localeCompare(String(a.openedAt || ''));
      });
      return bills as unknown as T;
    }
    case 'payments.list': {
      requireRole(user, ['OWNER', 'MANAGER', 'CASHIER']);
      const meta = ensureRbMeta(state);
      return state.payments
        .filter((p) => p.restaurantId === restaurantId)
        .map((p) => {
          const order = state.orders.find((o) => o.id === p.orderId);
          const rbId =
            p.runningBillId ||
            (String(p.orderCode || '').toUpperCase().startsWith('RB-') ? p.orderCode : '') ||
            (order ? resolveOrderRbId(state, order) : '');
          const rbMeta = rbId ? meta[rbId] : undefined;
          return {
            ...p,
            runningBillId: rbId,
            orderIds: p.orderIds?.length ? p.orderIds : rbMeta?.orderIds?.length ? rbMeta.orderIds : [p.orderId],
            tableNumber: p.tableNumber || rbMeta?.tableNumber || order?.tableNumber || '',
            customerName: p.customerName || order?.customerName || '',
            rejectionReason: p.rejectionReason || '',
            rejectedAt: p.rejectedAt || '',
          };
        }) as unknown as T;
    }
    case 'payments.record': {
      requireRole(user, ['OWNER', 'MANAGER', 'CASHIER']);
      const requestedRbId = String(payload.runningBillId || '').trim().toUpperCase();
      const rawOrderId = String(payload.orderId || '').trim();
      if (!requestedRbId && !rawOrderId) throw new Error('Order ID or Running Bill ID is required.');
      const method = String(payload.method || 'CARD').toUpperCase() as PaymentMethod;
      const idempotencyKey = String(payload.idempotencyKey || genId('payk'));
      const reference = String(payload.reference || '').trim();

      let anchorOrder = rawOrderId ? state.orders.find((o) => o.id === rawOrderId) : undefined;
      if (rawOrderId && !anchorOrder) throw new Error('Order not found.');
      if (anchorOrder) {
        requireTenant(user, anchorOrder.restaurantId);
        if (anchorOrder.status === 'CANCELLED') throw new Error('Cannot pay a cancelled order.');
      }
      const rbId = requestedRbId || (anchorOrder ? resolveOrderRbId(state, anchorOrder).toUpperCase() : '');
      const billOrders = state.orders
        .filter((o) => o.restaurantId === restaurantId && resolveOrderRbId(state, o).toUpperCase() === rbId && o.status !== 'CANCELLED')
        .sort((a, b) => String(a.createdAt || '').localeCompare(String(b.createdAt || '')));
      if (billOrders.length === 0) throw new Error('No active orders found for running bill.');
      if (!anchorOrder) anchorOrder = billOrders[billOrders.length - 1];

      const dup = state.payments.find((p) => p.restaurantId === restaurantId && p.idempotencyKey === idempotencyKey);
      if (dup) {
        const dupRb = String(dup.runningBillId || dup.orderCode || '').toUpperCase();
        if ((rawOrderId && dup.orderId !== rawOrderId) || (rbId && dupRb && dupRb !== rbId)) {
          throw new Error('This payment idempotency key was already used for a different order or running bill.');
        }
        const orderIdsDup = billOrders.map((o) => o.id);
        const paidNowPaise = getPaymentsForRb(state, restaurantId, rbId, orderIdsDup)
          .filter((p) => p.status === 'PAID')
          .reduce((s, p) => s + toPaise(p.amount), 0);
        const grandNowPaise = billOrders.reduce((s, o) => s + toPaise(o.grandTotal), 0);
        const remNow = fromPaise(Math.max(0, grandNowPaise - paidNowPaise));
        return { duplicatePrevented: true, payment: dup, runningBillId: rbId, remainingBalance: remNow, fullyPaid: remNow <= 0 } as unknown as T;
      }

      const orderIds = billOrders.map((o) => o.id);
      const paidSoFarPaise = getPaymentsForRb(state, restaurantId, rbId, orderIds)
        .filter((p) => p.status === 'PAID')
        .reduce((s, p) => s + toPaise(p.amount), 0);
      const grandPaise = billOrders.reduce((s, o) => s + toPaise(o.grandTotal), 0);
      const remaining = fromPaise(Math.max(0, grandPaise - paidSoFarPaise));
      if (remaining <= 0) throw new Error('Running bill is already fully paid.');

      const amount = payload.amount !== undefined ? roundMoney(Number(payload.amount)) : remaining;
      if (!Number.isFinite(amount) || amount <= 0 || amount > remaining) {
        throw new Error(`Payment amount must be between 0.01 and ${remaining.toFixed(2)}.`);
      }

      const now = nowIso();
      const payment: PaymentRecord = {
        id: genId('pay'),
        restaurantId,
        orderId: anchorOrder.id,
        orderCode: rbId,
        amount,
        method,
        reference,
        status: 'PAID',
        idempotencyKey,
        processedByUserId: user.id,
        paidAt: now,
        createdAt: now,
        runningBillId: rbId,
        orderIds,
        tableNumber: anchorOrder.tableNumber,
        customerName: anchorOrder.customerName || 'Table Guest',
        rejectionReason: '',
      };
      state.payments.unshift(payment);
      const alloc = allocateAndSyncRunningBill(state, restaurantId, rbId, now, user.id);
      writeAudit(state, restaurantId, user.id, user.role, 'PAYMENT_RECORDED', 'Payment', payment.id, `Recorded ${method} payment of ${amount.toFixed(2)} for Running Bill ${rbId}`);
      persistState();
      return {
        duplicatePrevented: false,
        payment,
        runningBillId: rbId,
        remainingBalance: fromPaise(alloc.balancePaise),
        fullyPaid: alloc.fullyPaid,
      } as unknown as T;
    }
    case 'payments.confirm': {
      requireRole(user, ['OWNER', 'MANAGER', 'CASHIER']);
      const paymentId = String(payload.paymentId || '');
      const reference = payload.reference !== undefined ? String(payload.reference || '').trim() : undefined;
      if (payload.confirmed !== true) {
        throw new Error('You must explicitly confirm that the payment was verified before marking PAID.');
      }
      const payment = state.payments.find((p) => p.id === paymentId);
      if (!payment) throw new Error('Payment record not found.');
      requireTenant(user, payment.restaurantId);
      if (payment.status === 'PAID') throw new Error('This payment has already been confirmed.');
      if (payment.status === 'REJECTED') throw new Error('Cannot confirm a rejected payment record.');
      if (payment.status !== 'PENDING') throw new Error('Only pending payment requests can be confirmed.');
      const order = state.orders.find((o) => o.id === payment.orderId);
      const rbId =
        payment.runningBillId ||
        (String(payment.orderCode || '').toUpperCase().startsWith('RB-') ? payment.orderCode : '') ||
        (order ? resolveOrderRbId(state, order) : '');
      if (!rbId) throw new Error('Linked running bill not found.');

      const billOrders = state.orders.filter(
        (o) => o.restaurantId === restaurantId && resolveOrderRbId(state, o).toUpperCase() === rbId.toUpperCase() && o.status !== 'CANCELLED'
      );
      if (billOrders.length === 0) throw new Error('Cannot confirm payment for a cancelled or empty running bill.');

      const paidPaise = getPaymentsForRb(state, restaurantId, rbId, billOrders.map((o) => o.id))
        .filter((p) => p.status === 'PAID')
        .reduce((s, p) => s + toPaise(p.amount), 0);
      const grandPaise = billOrders.reduce((s, o) => s + toPaise(o.grandTotal), 0);
      const payPaise = toPaise(payment.amount);
      const remainingPaise = Math.max(0, grandPaise - paidPaise);
      if (remainingPaise <= 0) {
        throw new Error('Running bill is already fully paid.');
      }
      if (payPaise <= 0 || payPaise > remainingPaise) {
        throw new Error('Pending payment amount does not match the remaining bill balance.');
      }

      const now = nowIso();
      payment.status = 'PAID';
      if (reference) payment.reference = reference;
      payment.processedByUserId = user.id;
      payment.paidAt = now;

      const alloc = allocateAndSyncRunningBill(state, restaurantId, rbId, now, user.id);
      writeAudit(state, restaurantId, user.id, user.role, 'PAYMENT_CONFIRMED', 'Payment', payment.id, `Confirmed ${payment.method} payment of ${payment.amount.toFixed(2)} for Running Bill ${rbId}`);
      persistState();
      return {
        payment,
        runningBillId: rbId,
        orderId: payment.orderId,
        orderCode: order?.orderCode || rbId,
        orderCodes: alloc.orderCodes,
        remainingBalance: fromPaise(alloc.balancePaise),
        fullyPaid: alloc.fullyPaid,
      } as unknown as T;
    }
    case 'payments.reject': {
      requireRole(user, ['OWNER', 'MANAGER', 'CASHIER']);
      const paymentId = String(payload.paymentId || '');
      const reason = String(payload.reason || 'Payment could not be verified by staff.').trim().slice(0, 160);
      const payment = state.payments.find((p) => p.id === paymentId);
      if (!payment) throw new Error('Payment record not found.');
      requireTenant(user, payment.restaurantId);
      if (payment.status !== 'PENDING') throw new Error('Only pending payment requests can be rejected.');
      const now = nowIso();
      payment.status = 'REJECTED';
      payment.processedByUserId = user.id;
      payment.paidAt = now;
      payment.rejectedAt = now;
      payment.rejectionReason = reason;
      writeAudit(state, restaurantId, user.id, user.role, 'PAYMENT_REJECTED', 'Payment', payment.id, `Rejected ${payment.method} payment of ${payment.amount.toFixed(2)} for ${payment.runningBillId || payment.orderCode}: ${reason}`);
      persistState();
      return {
        payment,
        orderId: payment.orderId,
        runningBillId: payment.runningBillId || payment.orderCode,
        rejected: true,
        reason,
      } as unknown as T;
    }
    case 'inventory.list': {
      requireRole(user, ['OWNER', 'MANAGER', 'KITCHEN']);
      return state.inventory.filter((i) => i.restaurantId === restaurantId) as unknown as T;
    }
    case 'inventory.create': {
      requireRole(user, ['OWNER', 'MANAGER']);
      const sku = String(payload.sku || '').trim().toUpperCase();
      const name = String(payload.name || '').trim();
      const unit = String(payload.unit || '').trim();
      const currentStock = Number(payload.currentStock ?? 0);
      const reorderLevel = Number(payload.reorderLevel ?? 5);
      const unitCost = roundMoney(Number(payload.unitCost ?? 0));
      if (sku.length < 2 || name.length < 2 || !unit) throw new Error('SKU, item name, and unit are required.');
      if (currentStock < 0 || reorderLevel < 0 || unitCost < 0) throw new Error('Stock values cannot be negative.');
      if (state.inventory.some((i) => i.restaurantId === restaurantId && i.sku.toUpperCase() === sku)) {
        throw new Error(`Inventory SKU ${sku} already exists.`);
      }
      const now = nowIso();
      const item: InventoryItem = {
        id: genId('inv'),
        restaurantId,
        sku,
        name,
        unit,
        currentStock,
        reorderLevel,
        unitCost,
        supplier: String(payload.supplier || '').trim(),
        isLowStock: currentStock <= reorderLevel,
        createdAt: now,
        updatedAt: now,
      };
      state.inventory.unshift(item);
      if (currentStock > 0) {
        state.stockTransactions.unshift({
          id: genId('stx'),
          restaurantId,
          inventoryId: item.id,
          itemName: item.name,
          type: 'IN',
          quantityChange: currentStock,
          previousStock: 0,
          newStock: currentStock,
          reason: 'Initial stock balance',
          referenceOrderId: '',
          performedByUserId: user.id,
          createdAt: now,
        });
      }
      writeAudit(state, restaurantId, user.id, user.role, 'INVENTORY_CREATED', 'Inventory', item.id, `Added inventory item ${name} (${sku})`);
      persistState();
      return item as unknown as T;
    }
    case 'inventory.adjust': {
      requireRole(user, ['OWNER', 'MANAGER', 'KITCHEN']);
      const inventoryId = String(payload.inventoryId || '');
      const type = String(payload.type || 'IN').toUpperCase() as StockTxType;
      const quantity = Number(payload.quantity);
      const reason = String(payload.reason || 'Manual stock update').trim();
      if (!Number.isFinite(quantity) || quantity <= 0) throw new Error('Quantity must be greater than zero.');
      const item = state.inventory.find((i) => i.id === inventoryId);
      if (!item) throw new Error('Inventory item not found.');
      requireTenant(user, item.restaurantId);
      const prev = item.currentStock;
      let delta = quantity;
      if (type === 'OUT' || type === 'WASTE') delta = -Math.abs(quantity);
      if (type === 'ADJUSTMENT') delta = roundMoney(quantity - prev);
      const next = Math.max(0, roundMoney(prev + delta));
      const now = nowIso();
      item.currentStock = next;
      item.isLowStock = next <= item.reorderLevel;
      item.updatedAt = now;
      const tx: StockTransaction = {
        id: genId('stx'),
        restaurantId,
        inventoryId,
        itemName: item.name,
        type,
        quantityChange: roundMoney(next - prev),
        previousStock: prev,
        newStock: next,
        reason,
        referenceOrderId: '',
        performedByUserId: user.id,
        createdAt: now,
      };
      state.stockTransactions.unshift(tx);
      writeAudit(state, restaurantId, user.id, user.role, 'STOCK_ADJUSTED', 'Inventory', inventoryId, `Adjusted ${item.name} (${type}) ${prev} -> ${next}`);
      persistState();
      return { item, transaction: tx } as unknown as T;
    }
    case 'inventory.transactions': {
      requireRole(user, ['OWNER', 'MANAGER', 'KITCHEN']);
      return state.stockTransactions.filter((t) => t.restaurantId === restaurantId) as unknown as T;
    }
    case 'reports.summary': {
      requireRole(user, ['OWNER', 'MANAGER']);
      const orders = state.orders.filter((o) => o.restaurantId === restaurantId);
      const nonCancelled = orders.filter((o) => o.status !== 'CANCELLED');
      const grossRevenue = roundMoney(nonCancelled.reduce((s, o) => s + o.grandTotal, 0));
      const netSales = roundMoney(nonCancelled.reduce((s, o) => s + o.subtotal, 0));
      const totalTax = roundMoney(nonCancelled.reduce((s, o) => s + o.taxAmount, 0));
      const payments = state.payments.filter((p) => p.restaurantId === restaurantId && p.status === 'PAID');
      const collectedPayments = roundMoney(payments.reduce((s, p) => s + p.amount, 0));
      const paymentMethodTotals: Record<PaymentMethod, number> = { CASH: 0, CARD: 0, UPI: 0, SPLIT: 0 };
      payments.forEach((p) => {
        paymentMethodTotals[p.method] = roundMoney((paymentMethodTotals[p.method] || 0) + p.amount);
      });
      const statusBreakdown: Record<string, number> = {};
      orders.forEach((o) => {
        statusBreakdown[o.status] = (statusBreakdown[o.status] || 0) + 1;
      });
      const itemMap: Record<string, { menuItemId: string; itemName: string; quantitySold: number; revenue: number }> = {};
      nonCancelled.forEach((o) => {
        o.items.forEach((oi) => {
          if (!itemMap[oi.menuItemId]) {
            itemMap[oi.menuItemId] = { menuItemId: oi.menuItemId, itemName: oi.itemName, quantitySold: 0, revenue: 0 };
          }
          itemMap[oi.menuItemId].quantitySold += oi.quantity;
          itemMap[oi.menuItemId].revenue = roundMoney(itemMap[oi.menuItemId].revenue + oi.lineTotal);
        });
      });
      const lowStockItems = state.inventory.filter((i) => i.restaurantId === restaurantId && i.currentStock <= i.reorderLevel);
      const report: ReportsPayload = {
        generatedAt: nowIso(),
        summary: {
          grossRevenue,
          netSales,
          totalTax,
          collectedPayments,
          orderCount: nonCancelled.length,
          cancelledCount: orders.length - nonCancelled.length,
          averageOrderValue: nonCancelled.length ? roundMoney(grossRevenue / nonCancelled.length) : 0,
        },
        statusBreakdown,
        paymentMethodTotals,
        topItems: Object.values(itemMap).sort((a, b) => b.revenue - a.revenue).slice(0, 8),
        lowStockCount: lowStockItems.length,
        lowStockItems,
      };
      return report as unknown as T;
    }
    case 'settings.get': {
      const s = state.settings.find((x) => x.restaurantId === restaurantId);
      const r = state.restaurants.find((x) => x.id === restaurantId);
      return (
        s || {
          restaurantId,
          taxRatePercent: 8.5,
          serviceChargePercent: 5,
          currencySymbol: resolveCurrencySymbol(undefined, r?.currency),
          autoConfirmOrders: false,
          kitchenAlertMinutes: 15,
          receiptFooter: 'Thank you for dining with us.',
        }
      ) as unknown as T;
    }
    case 'settings.update': {
      requireRole(user, ['OWNER', 'MANAGER']);
      let s = state.settings.find((x) => x.restaurantId === restaurantId);
      const now = nowIso();
      if (!s) {
        s = {
          id: genId('set'),
          restaurantId,
          taxRatePercent: 8.5,
          serviceChargePercent: 5,
          currencySymbol: '₹',
          autoConfirmOrders: false,
          kitchenAlertMinutes: 15,
          receiptFooter: '',
          updatedAt: now,
        };
        state.settings.push(s);
      }
      s.taxRatePercent = Math.max(0, Math.min(50, Number(payload.taxRatePercent ?? s.taxRatePercent)));
      s.serviceChargePercent = Math.max(0, Math.min(50, Number(payload.serviceChargePercent ?? s.serviceChargePercent)));
      s.currencySymbol = String(payload.currencySymbol || s.currencySymbol || '₹').slice(0, 4);
      s.autoConfirmOrders = Boolean(payload.autoConfirmOrders);
      s.kitchenAlertMinutes = Math.max(1, Number(payload.kitchenAlertMinutes ?? s.kitchenAlertMinutes));
      s.receiptFooter = String(payload.receiptFooter || '').trim();
      s.updatedAt = now;
      if (payload.currency) {
        const rest = state.restaurants.find((x) => x.id === restaurantId);
        if (rest) {
          rest.currency = String(payload.currency).trim().toUpperCase().slice(0, 6);
          rest.updatedAt = now;
        }
      }
      writeAudit(state, restaurantId, user.id, user.role, 'SETTINGS_UPDATED', 'Settings', s.id || '', 'Updated restaurant tax & kitchen settings');
      persistState();
      return s as unknown as T;
    }
    case 'audit.list': {
      requireRole(user, ['OWNER', 'MANAGER']);
      return state.auditLogs.filter((a) => a.restaurantId === restaurantId) as unknown as T;
    }
    case 'drive.uploadImage': {
      requireRole(user, ['OWNER', 'MANAGER']);
      const mimeType = String(payload.mimeType || '').toLowerCase();
      if (!['image/jpeg', 'image/png', 'image/webp'].includes(mimeType)) {
        throw new Error('Only JPEG, PNG, and WebP images are supported.');
      }
      const base64Data = String(payload.base64Data || '');
      const cleanB64 = base64Data.replace(/^data:image\/[a-zA-Z0-9+.-]+;base64,/, '');
      const dataUrl = `data:${mimeType};base64,${cleanB64}`;
      const file: DriveImageFile = {
        fileId: genId('drv'),
        fileName: String(payload.fileName || 'menu-photo.jpg'),
        mimeType,
        sizeBytes: Math.floor((cleanB64.length * 3) / 4),
        viewUrl: dataUrl,
        thumbnailUrl: dataUrl,
        createdAt: nowIso(),
      };
      if (!state.driveImages[restaurantId]) state.driveImages[restaurantId] = [];
      state.driveImages[restaurantId].unshift(file);
      writeAudit(state, restaurantId, user.id, user.role, 'DRIVE_IMAGE_UPLOADED', 'DriveFile', file.fileId, `Uploaded ${file.fileName} (Local Preview)`);
      persistState();
      return file as unknown as T;
    }
    case 'drive.listImages': {
      requireRole(user, ['OWNER', 'MANAGER']);
      return (state.driveImages[restaurantId] || []) as unknown as T;
    }
    case 'system.initDatabase': {
      requireRole(user, ['OWNER']);
      return {
        spreadsheetId: 'LOCAL_SANDBOX_SIMULATION',
        totalTables: 13,
        createdSheets: [],
        existingSheets: [
          'Users', 'Restaurants', 'Staff', 'Categories', 'MenuItems', 'Tables',
          'Orders', 'OrderItems', 'Payments', 'Inventory', 'StockTransactions', 'Settings', 'AuditLogs',
        ],
        initializedAt: nowIso(),
      } as unknown as T;
    }
    default:
      throw new Error(`Unknown action: ${action}`);
  }
}

export function getSandboxDemoCredentials() {
  return [
    { role: 'OWNER' as UserRole, email: 'owner@quickserve.local', pass: 'Owner@2026', label: 'Owner (Full Access)' },
    { role: 'KITCHEN' as UserRole, email: 'kitchen@quickserve.local', pass: 'Kitchen@2026', label: 'Kitchen Staff (KDS)' },
    { role: 'CASHIER' as UserRole, email: 'cashier@quickserve.local', pass: 'Cashier@2026', label: 'Cashier (Billing)' },
  ];
}
