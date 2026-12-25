/**
 * QUICK SERVE QR — Google Apps Script V8 Backend
 * Module 01: Configuration, 13-Sheet Schema & Domain Constants
 */

const QS_APP_VERSION = '1.0.0';
const QS_SESSION_TTL_SECONDS = 60 * 60 * 12; // 12 hours
const QS_MAX_UPLOAD_BYTES = 3 * 1024 * 1024; // 3 MB

const QS_ROLES = {
  SUPER_ADMIN: 'SUPER_ADMIN',
  OWNER: 'OWNER',
  MANAGER: 'MANAGER',
  CASHIER: 'CASHIER',
  KITCHEN: 'KITCHEN',
  STAFF: 'STAFF',
};

const QS_VALID_ROLES = Object.keys(QS_ROLES);

const QS_ORDER_STATUSES = [
  'PENDING',
  'CONFIRMED',
  'PREPARING',
  'READY',
  'SERVED',
  'COMPLETED',
  'CANCELLED',
];

const QS_ORDER_TRANSITIONS = {
  PENDING: ['CONFIRMED', 'PREPARING', 'CANCELLED'],
  CONFIRMED: ['PREPARING', 'CANCELLED'],
  PREPARING: ['READY', 'CANCELLED'],
  READY: ['SERVED', 'COMPLETED'],
  SERVED: ['COMPLETED'],
  COMPLETED: [],
  CANCELLED: [],
};

const QS_PAYMENT_METHODS = ['CASH', 'CARD', 'UPI', 'SPLIT'];
const QS_TABLE_STATUSES = ['AVAILABLE', 'OCCUPIED', 'RESERVED', 'BILL_REQUESTED'];
const QS_STOCK_TX_TYPES = ['IN', 'OUT', 'WASTE', 'ADJUSTMENT'];

/**
 * Exact 13 Google Sheets tables and ordered column headers.
 */
const QS_SHEETS = {
  Users: [
    'id',
    'restaurantId',
    'email',
    'passwordHash',
    'passwordSalt',
    'fullName',
    'role',
    'isActive',
    'lastLoginAt',
    'createdAt',
    'updatedAt',
  ],
  Restaurants: [
    'id',
    'name',
    'slug',
    'address',
    'phone',
    'currency',
    'timezone',
    'ownerUserId',
    'isActive',
    'createdAt',
    'updatedAt',
  ],
  Staff: [
    'id',
    'restaurantId',
    'userId',
    'fullName',
    'email',
    'role',
    'shift',
    'phone',
    'isActive',
    'createdAt',
    'updatedAt',
  ],
  Categories: [
    'id',
    'restaurantId',
    'name',
    'description',
    'sortOrder',
    'isActive',
    'createdAt',
    'updatedAt',
  ],
  MenuItems: [
    'id',
    'restaurantId',
    'categoryId',
    'name',
    'description',
    'price',
    'prepTimeMinutes',
    'dietaryTag',
    'imageUrl',
    'driveFileId',
    'inventoryItemId',
    'inventoryUsagePerUnit',
    'isAvailable',
    'createdAt',
    'updatedAt',
  ],
  Tables: [
    'id',
    'restaurantId',
    'tableNumber',
    'label',
    'capacity',
    'zone',
    'qrToken',
    'status',
    'isActive',
    'createdAt',
    'updatedAt',
  ],
  Orders: [
    'id',
    'restaurantId',
    'orderCode',
    'tableId',
    'tableNumber',
    'customerName',
    'customerNotes',
    'status',
    'paymentStatus',
    'subtotal',
    'taxRate',
    'taxAmount',
    'serviceChargeRate',
    'serviceChargeAmount',
    'discountAmount',
    'grandTotal',
    'idempotencyKey',
    'kitchenStartedAt',
    'kitchenReadyAt',
    'createdAt',
    'updatedAt',
  ],
  OrderItems: [
    'id',
    'restaurantId',
    'orderId',
    'menuItemId',
    'itemName',
    'unitPrice',
    'quantity',
    'lineTotal',
    'notes',
    'createdAt',
  ],
  Payments: [
    'id',
    'restaurantId',
    'orderId',
    'orderCode',
    'amount',
    'method',
    'reference',
    'status',
    'idempotencyKey',
    'processedByUserId',
    'paidAt',
    'createdAt',
  ],
  Inventory: [
    'id',
    'restaurantId',
    'sku',
    'name',
    'unit',
    'currentStock',
    'reorderLevel',
    'unitCost',
    'supplier',
    'updatedAt',
    'createdAt',
  ],
  StockTransactions: [
    'id',
    'restaurantId',
    'inventoryId',
    'itemName',
    'type',
    'quantityChange',
    'previousStock',
    'newStock',
    'reason',
    'referenceOrderId',
    'performedByUserId',
    'createdAt',
  ],
  Settings: [
    'id',
    'restaurantId',
    'taxRatePercent',
    'serviceChargePercent',
    'currencySymbol',
    'autoConfirmOrders',
    'kitchenAlertMinutes',
    'receiptFooter',
    'updatedAt',
  ],
  AuditLogs: [
    'id',
    'restaurantId',
    'actorUserId',
    'actorRole',
    'action',
    'entityType',
    'entityId',
    'summary',
    'metadataJson',
    'createdAt',
  ],
};

function qsGetProp_(key) {
  return PropertiesService.getScriptProperties().getProperty(key);
}

function qsSetProp_(key, value) {
  PropertiesService.getScriptProperties().setProperty(key, String(value));
}

function qsGetOrCreatePepper_() {
  let pepper = qsGetProp_('AUTH_PEPPER');
  if (!pepper) {
    pepper = Utilities.getUuid() + '-' + Utilities.getUuid();
    qsSetProp_('AUTH_PEPPER', pepper);
  }
  return pepper;
}

function qsNowIso_() {
  return new Date().toISOString();
}

function qsGenerateId_(prefix) {
  const raw = Utilities.getUuid().replace(/-/g, '').slice(0, 12);
  return prefix + '_' + raw;
}

function qsToPaise_(value) {
  const n = Number(value);
  if (!isFinite(n)) return 0;
  return Math.round((n + (n >= 0 ? Number.EPSILON : -Number.EPSILON)) * 100);
}

function qsFromPaise_(paise) {
  const v = Math.round(Number(paise) || 0) / 100;
  return v === 0 ? 0 : v;
}

function qsRoundMoney_(value) {
  return qsFromPaise_(qsToPaise_(value));
}

function qsJsonResponse_(payload) {
  return ContentService.createTextOutput(JSON.stringify(payload))
    .setMimeType(ContentService.MimeType.JSON);
}

function qsOk_(data, meta) {
  const out = { ok: true, data: data };
  if (meta) out.meta = meta;
  return out;
}

function qsErr_(message, code) {
  return {
    ok: false,
    error: String(message || 'Unexpected error'),
    code: code || 'BAD_REQUEST',
  };
}
