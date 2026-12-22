/**
 * ============================================================================
 * QUICK SERVE QR — COMPLETE COMBINED GOOGLE APPS SCRIPT V8 DEPLOYMENT BUNDLE
 * ============================================================================
 * Includes all 14 modular backend files:
 *   - 01_Config.gs  [SYNCED]
 *   - 02_Database.gs  [UPDATED - SHEETS SYNC]
 *   - 03_Security.gs  [SYNCED]
 *   - 04_AuthService.gs  [UPDATED - SHEETS SYNC]
 *   - 05_MenuService.gs  [UPDATED - SHEETS SYNC]
 *   - 06_TableService.gs  [UPDATED - SHEETS SYNC]
 *   - 07_OrderService.gs  [UPDATED - SHEETS SYNC]
 *   - 08_KitchenService.gs  [SYNCED]
 *   - 09_BillingService.gs  [UPDATED - SHEETS SYNC]
 *   - 10_InventoryService.gs  [UPDATED - SHEETS SYNC]
 *   - 11_ReportsService.gs  [SYNCED]
 *   - 12_DriveService.gs  [SYNCED]
 *   - 13_Router.gs  [SYNCED]
 *   - 14_PublicQrPage.gs  [SYNCED]
 *
 * IMPORTANT FOR EXISTING GIP RESTAURANT DEPLOYMENT:
 *   1. If replacing individual files in Apps Script, replace the 7
 *      [UPDATED - SHEETS SYNC] files (keep your existing SPREADSHEET_ID & appsscript.json).
 *   2. If using this single Combined .gs file, put it in ONE .gs file and remove
 *      older split .gs files so there is strictly ONE doGet(e) and ONE doPost(e).
 *   3. DO NOT run initializeDatabase() on an existing spreadsheet.
 *   4. Click Deploy -> Manage deployments -> Edit -> Version: New version -> Deploy.
 * ============================================================================
 */

// >>>>> FILE: 01_Config.gs <<<<<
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

function qsRoundMoney_(value) {
  return Math.round((Number(value) + Number.EPSILON) * 100) / 100;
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

// >>>>> FILE: 02_Database.gs <<<<<
/**
 * QUICK SERVE QR — Google Apps Script V8 Backend
 * Module 02: Google Sheets Database Initialization & Generic CRUD Engine
 */

/**
 * Opens the exact existing Google Spreadsheet configured in Script Properties (SPREADSHEET_ID).
 * Never creates a new spreadsheet automatically.
 */
function qsGetSpreadsheet_() {
  const savedId = String(qsGetProp_('SPREADSHEET_ID') || '').trim();
  if (!savedId) {
    throw {
      code: 'DATABASE_NOT_CONFIGURED',
      message: 'SPREADSHEET_ID is missing in Apps Script Script Properties. Set SPREADSHEET_ID to your existing Quick Serve QR Google Spreadsheet ID.',
    };
  }
  try {
    const ss = SpreadsheetApp.openById(savedId);
    if (!ss) {
      throw new Error('Spreadsheet handle was empty.');
    }
    return ss;
  } catch (err) {
    throw {
      code: 'DATABASE_UNAVAILABLE',
      message: 'Unable to open the configured Google Spreadsheet. Verify SPREADSHEET_ID in Apps Script Script Properties and ensure this script has access.',
    };
  }
}

/**
 * Manual-only utility: run from the Apps Script Editor to verify or initialize missing sheets
 * in the existing configured spreadsheet without modifying or deleting existing records.
 */
function initializeDatabase() {
  return qsWithLock_(function () {
    const ss = qsGetSpreadsheet_();
    qsGetOrCreatePepper_();
    const createdSheets = [];
    const existingSheets = [];

    Object.keys(QS_SHEETS).forEach(function (sheetName) {
      const headers = QS_SHEETS[sheetName];
      let sheet = ss.getSheetByName(sheetName);
      if (!sheet) {
        sheet = ss.insertSheet(sheetName);
        createdSheets.push(sheetName);
      } else {
        existingSheets.push(sheetName);
      }

      const lastRow = sheet.getLastRow();
      const lastCol = Math.max(sheet.getLastColumn(), headers.length);
      const firstRow = lastRow >= 1
        ? sheet.getRange(1, 1, 1, lastCol).getValues()[0]
        : [];
      const hasHeaders = headers.every(function (h, idx) {
        return String(firstRow[idx] || '').trim() === h;
      });
      const firstRowEmpty = firstRow.every(function (cell) {
        return String(cell || '').trim() === '';
      });

      if (!hasHeaders && (lastRow === 0 || firstRowEmpty)) {
        sheet.getRange(1, 1, 1, headers.length).setValues([headers]);
        sheet.setFrozenRows(1);
        sheet.getRange(1, 1, 1, headers.length)
          .setFontWeight('bold')
          .setBackground('#0F766E')
          .setFontColor('#FFFFFF');
      }
    });

    // Remove default empty "Sheet1" only if completely untouched
    const defaultSheet = ss.getSheetByName('Sheet1');
    if (defaultSheet && ss.getSheets().length > 1 && defaultSheet.getLastRow() === 0) {
      ss.deleteSheet(defaultSheet);
    }

    const serverLogSummary = {
      spreadsheetId: ss.getId(),
      spreadsheetUrl: ss.getUrl(),
      totalTables: Object.keys(QS_SHEETS).length,
      createdSheets: createdSheets,
      existingSheets: existingSheets,
      initializedAt: qsNowIso_(),
    };
    Logger.log('Quick Serve QR Database Initialized: ' + JSON.stringify(serverLogSummary));
    return {
      initialized: true,
      totalTables: serverLogSummary.totalTables,
      createdSheets: createdSheets,
      existingSheets: existingSheets,
      initializedAt: serverLogSummary.initializedAt,
    };
  });
}

/**
 * Acquires ScriptLock to prevent concurrent writes or duplicate orders.
 */
function qsWithLock_(fn) {
  const lock = LockService.getScriptLock();
  const acquired = lock.tryLock(15000);
  if (!acquired) {
    throw new Error('Server busy processing concurrent writes. Please retry.');
  }
  try {
    return fn();
  } finally {
    lock.releaseLock();
  }
}

/**
 * Looks up an existing sheet by name. Never triggers initializeDatabase() automatically.
 */
function qsGetSheet_(sheetName) {
  if (!QS_SHEETS[sheetName]) {
    throw {
      code: 'VALIDATION_ERROR',
      message: 'Unknown sheet table: ' + sheetName,
    };
  }
  const ss = qsGetSpreadsheet_();
  const sheet = ss.getSheetByName(sheetName);
  if (!sheet) {
    throw {
      code: 'DATABASE_NOT_INITIALIZED',
      message: 'Required sheet "' + sheetName + '" is missing in the configured spreadsheet. Verify SPREADSHEET_ID or run initializeDatabase() manually from the Apps Script Editor.',
    };
  }
  return sheet;
}

const QS_HEADER_ALIASES = {
  Payments: {
    reference: ['reference', 'referenceCode'],
    processedByUserId: ['processedByUserId', 'recordedByUserId'],
  },
  StockTransactions: {
    performedByUserId: ['performedByUserId', 'actorUserId'],
  },
};

function qsSerializeCell_(value) {
  if (value === null || value === undefined) return '';
  if (typeof value === 'boolean') return value ? 'TRUE' : 'FALSE';
  if (typeof value === 'object') return JSON.stringify(value);
  if (typeof value === 'string' && value.length > 0) {
    const ch = value.charAt(0);
    // Guard against Google Sheets formula injection without altering phone numbers or negative values
    if (ch === '=' || ch === '@' || ch === '\t' || ch === '\r') {
      return "'" + value;
    }
  }
  return value;
}

function qsGetSheetHeaderLayout_(sheet, sheetName) {
  const canonical = QS_SHEETS[sheetName];
  const lastCol = Math.max(sheet.getLastColumn ? sheet.getLastColumn() : 0, canonical.length);
  const rawRow = sheet.getLastRow() >= 1
    ? sheet.getRange(1, 1, 1, lastCol).getValues()[0]
    : [];
  const actualHeaders = rawRow.map(function (cell) {
    return String(cell === null || cell === undefined ? '' : cell).trim();
  });
  const hasAnyHeader = actualHeaders.some(function (h) { return h.length > 0; });
  if (!hasAnyHeader) {
    const fallbackIdx = {};
    canonical.forEach(function (h, i) { fallbackIdx[h] = i; });
    return { headers: canonical.slice(), indexByCanonical: fallbackIdx, width: canonical.length };
  }

  // Trim trailing blank header cells while keeping interior positions exact
  let width = actualHeaders.length;
  while (width > 0 && !actualHeaders[width - 1]) {
    width -= 1;
  }
  const headers = actualHeaders.slice(0, width);
  const lowerPos = {};
  headers.forEach(function (h, i) {
    if (h) lowerPos[h.toLowerCase()] = i;
  });

  const aliases = QS_HEADER_ALIASES[sheetName] || {};
  const indexByCanonical = {};
  canonical.forEach(function (canon) {
    const candidates = aliases[canon] || [canon];
    for (let i = 0; i < candidates.length; i++) {
      const idx = lowerPos[candidates[i].toLowerCase()];
      if (idx !== undefined) {
        indexByCanonical[canon] = idx;
        return;
      }
    }
  });

  return { headers: headers, indexByCanonical: indexByCanonical, width: width };
}

function qsParseCell_(header, value) {
  if (value instanceof Date) return value.toISOString();
  if (header === 'isActive' || header === 'isAvailable' || header === 'autoConfirmOrders') {
    if (typeof value === 'boolean') return value;
    return String(value).toUpperCase() === 'TRUE';
  }
  const numericFields = [
    'sortOrder',
    'price',
    'prepTimeMinutes',
    'inventoryUsagePerUnit',
    'capacity',
    'subtotal',
    'taxRate',
    'taxAmount',
    'serviceChargeRate',
    'serviceChargeAmount',
    'discountAmount',
    'grandTotal',
    'unitPrice',
    'quantity',
    'lineTotal',
    'amount',
    'currentStock',
    'reorderLevel',
    'unitCost',
    'quantityChange',
    'previousStock',
    'newStock',
    'taxRatePercent',
    'serviceChargePercent',
    'kitchenAlertMinutes',
  ];
  if (numericFields.indexOf(header) !== -1) {
    const n = Number(value);
    return isNaN(n) || !isFinite(n) ? 0 : n;
  }
  return value === null || value === undefined ? '' : String(value);
}

/**
 * Reads all rows from a sheet as plain objects mapped by actual Row 1 column headers.
 */
function qsReadRows_(sheetName) {
  const sheet = qsGetSheet_(sheetName);
  const canonical = QS_SHEETS[sheetName];
  const lastRow = sheet.getLastRow();
  if (lastRow <= 1) return [];

  const layout = qsGetSheetHeaderLayout_(sheet, sheetName);
  const values = sheet.getRange(2, 1, lastRow - 1, layout.width).getValues();
  const idCol = layout.indexByCanonical.id !== undefined ? layout.indexByCanonical.id : 0;
  const rows = [];
  for (let i = 0; i < values.length; i++) {
    const rowArr = values[i];
    if (rowArr[idCol] === '' || rowArr[idCol] === null || rowArr[idCol] === undefined) continue;
    const obj = { _rowNumber: i + 2 };
    for (let c = 0; c < canonical.length; c++) {
      const h = canonical[c];
      const colIdx = layout.indexByCanonical[h];
      const cellVal = colIdx !== undefined ? rowArr[colIdx] : '';
      obj[h] = qsParseCell_(h, cellVal);
    }
    rows.push(obj);
  }
  return rows;
}

function qsStripInternal_(row) {
  if (!row) return null;
  const copy = Object.assign({}, row);
  delete copy._rowNumber;
  return copy;
}

function qsFindById_(sheetName, id) {
  const rows = qsReadRows_(sheetName);
  for (let i = 0; i < rows.length; i++) {
    if (String(rows[i].id) === String(id)) return rows[i];
  }
  return null;
}

function qsFindWhere_(sheetName, predicate) {
  return qsReadRows_(sheetName).filter(predicate);
}

function qsInsertRow_(sheetName, dataObj) {
  if (!dataObj || !String(dataObj.id || '').trim()) {
    throw { code: 'VALIDATION_ERROR', message: 'Cannot insert record into ' + sheetName + ' without a unique ID.' };
  }
  const sheet = qsGetSheet_(sheetName);
  const canonical = QS_SHEETS[sheetName];
  const layout = qsGetSheetHeaderLayout_(sheet, sheetName);
  const rowValues = new Array(layout.width);
  for (let i = 0; i < layout.width; i++) rowValues[i] = '';

  canonical.forEach(function (h) {
    const colIdx = layout.indexByCanonical[h];
    if (colIdx !== undefined && dataObj[h] !== undefined) {
      rowValues[colIdx] = qsSerializeCell_(dataObj[h]);
    }
  });
  sheet.appendRow(rowValues);
  return qsStripInternal_(dataObj);
}

function qsUpdateRowById_(sheetName, id, updates) {
  const sheet = qsGetSheet_(sheetName);
  const canonical = QS_SHEETS[sheetName];
  const existing = qsFindById_(sheetName, id);
  if (!existing || existing._rowNumber < 2) return null;

  const safeUpdates = Object.assign({}, updates);
  delete safeUpdates.id;
  delete safeUpdates.restaurantId;
  delete safeUpdates.createdAt;
  delete safeUpdates._rowNumber;

  const merged = Object.assign({}, existing, safeUpdates);
  const layout = qsGetSheetHeaderLayout_(sheet, sheetName);
  // Preserve any extra/custom columns already present in the live spreadsheet row
  const currentRow = sheet.getRange(existing._rowNumber, 1, 1, layout.width).getValues()[0];
  const rowValues = currentRow.slice();
  while (rowValues.length < layout.width) rowValues.push('');

  canonical.forEach(function (h) {
    const colIdx = layout.indexByCanonical[h];
    if (colIdx !== undefined) {
      rowValues[colIdx] = qsSerializeCell_(merged[h]);
    }
  });
  sheet.getRange(existing._rowNumber, 1, 1, layout.width).setValues([rowValues]);
  return qsStripInternal_(merged);
}

function qsDeleteRowById_(sheetName, id) {
  const sheet = qsGetSheet_(sheetName);
  const existing = qsFindById_(sheetName, id);
  if (!existing || existing._rowNumber < 2) return false;
  sheet.deleteRow(existing._rowNumber);
  return true;
}

// >>>>> FILE: 03_Security.gs <<<<<
/**
 * QUICK SERVE QR — Google Apps Script V8 Backend
 * Module 03: Password Hashing, Session Auth, RBAC, Restaurant Isolation & Audit Logs
 */

/**
 * Generates a cryptographically strong random hex salt.
 */
function qsGenerateSalt_() {
  const seed = Utilities.getUuid() + ':' + Date.now() + ':' + Math.random();
  return qsSha256Hex_(seed).slice(0, 32);
}

function qsSha256Hex_(input) {
  const bytes = Utilities.computeDigest(
    Utilities.DigestAlgorithm.SHA_256,
    String(input),
    Utilities.Charset.UTF_8
  );
  return bytes
    .map(function (b) {
      const v = b < 0 ? b + 256 : b;
      return ('0' + v.toString(16)).slice(-2);
    })
    .join('');
}

/**
 * Iterated salted SHA-256 with server-only ScriptProperties pepper.
 * Never stores plaintext passwords.
 */
function qsHashPassword_(plainPassword, salt) {
  const pepper = qsGetOrCreatePepper_();
  let digest = String(plainPassword) + ':' + String(salt) + ':' + pepper;
  for (let i = 0; i < 64; i++) {
    digest = qsSha256Hex_(digest + ':' + salt + ':' + i);
  }
  return digest;
}

function qsConstantTimeEqual_(a, b) {
  const strA = String(a || '');
  const strB = String(b || '');
  if (strA.length !== strB.length) return false;
  let diff = 0;
  for (let i = 0; i < strA.length; i++) {
    diff |= strA.charCodeAt(i) ^ strB.charCodeAt(i);
  }
  return diff === 0;
}

function qsVerifyPassword_(plainPassword, storedHash, storedSalt) {
  if (!plainPassword || !storedHash || !storedSalt) return false;
  const computed = qsHashPassword_(plainPassword, storedSalt);
  return qsConstantTimeEqual_(computed, storedHash);
}

/**
 * Opportunistically removes expired SESSION_* entries from ScriptProperties
 * so long-running deployments never exhaust the 500 KB property quota.
 */
function qsPruneExpiredSessions_() {
  try {
    const store = PropertiesService.getScriptProperties();
    if (!store.getProperties) return;
    const all = store.getProperties() || {};
    const now = Date.now();
    Object.keys(all).forEach(function (k) {
      if (k.indexOf('SESSION_') !== 0) return;
      try {
        const parsed = JSON.parse(all[k]);
        if (!parsed || now > Number(parsed.expiresAt || 0)) {
          store.deleteProperty(k);
        }
      } catch (e) {
        store.deleteProperty(k);
      }
    });
  } catch (err) {
    Logger.log('Session prune warning: ' + err);
  }
}

/**
 * Creates a server-side session token stored in ScriptCache with ScriptProperties backup.
 */
function qsCreateSession_(user) {
  qsPruneExpiredSessions_();
  const token = 'qst_' + qsSha256Hex_(Utilities.getUuid() + ':' + Date.now() + ':' + user.id);
  const expiresAt = Date.now() + QS_SESSION_TTL_SECONDS * 1000;
  const sessionRecord = {
    userId: user.id,
    restaurantId: user.restaurantId,
    role: user.role,
    email: user.email,
    expiresAt: expiresAt,
  };
  const key = 'SESSION_' + token;
  const serialized = JSON.stringify(sessionRecord);
  CacheService.getScriptCache().put(key, serialized, Math.min(QS_SESSION_TTL_SECONDS, 21600));
  PropertiesService.getScriptProperties().setProperty(key, serialized);
  return { token: token, expiresAt: new Date(expiresAt).toISOString() };
}

function qsRevokeSession_(token) {
  if (!token) return;
  const key = 'SESSION_' + token;
  CacheService.getScriptCache().remove(key);
  PropertiesService.getScriptProperties().deleteProperty(key);
}

/**
 * Per-email login failure throttle using ScriptCache (max 10 failures per 10 minutes).
 */
function qsCheckLoginRateLimit_(email) {
  try {
    const key = 'LOGIN_FAIL_' + qsSha256Hex_(String(email || '').toLowerCase()).slice(0, 24);
    const count = Number(CacheService.getScriptCache().get(key) || '0');
    if (count >= 10) {
      throw {
        code: 'TOO_MANY_REQUESTS',
        message: 'Too many failed sign-in attempts. Please wait 10 minutes and try again.',
      };
    }
  } catch (err) {
    if (err && err.code === 'TOO_MANY_REQUESTS') throw err;
  }
}

function qsRecordFailedLogin_(email) {
  try {
    const key = 'LOGIN_FAIL_' + qsSha256Hex_(String(email || '').toLowerCase()).slice(0, 24);
    const cache = CacheService.getScriptCache();
    const count = Number(cache.get(key) || '0') + 1;
    cache.put(key, String(count), 600);
  } catch (err) {
    Logger.log('Login rate limit record warning: ' + err);
  }
}

function qsClearLoginRateLimit_(email) {
  try {
    const key = 'LOGIN_FAIL_' + qsSha256Hex_(String(email || '').toLowerCase()).slice(0, 24);
    CacheService.getScriptCache().remove(key);
  } catch (err) {
    Logger.log('Login rate limit clear warning: ' + err);
  }
}

/**
 * Verifies session token and reloads authoritative user role & restaurantId from Users sheet.
 * CRITICAL: Never trusts role or restaurantId supplied by the frontend!
 */
function qsRequireAuth_(token) {
  if (!token || typeof token !== 'string' || token.indexOf('qst_') !== 0) {
    throw { code: 'UNAUTHORIZED', message: 'Authentication required. Please sign in.' };
  }
  const key = 'SESSION_' + token;
  let raw = CacheService.getScriptCache().get(key);
  if (!raw) {
    raw = PropertiesService.getScriptProperties().getProperty(key);
  }
  if (!raw) {
    throw { code: 'UNAUTHORIZED', message: 'Session expired or invalid. Please sign in again.' };
  }

  let parsed;
  try {
    parsed = JSON.parse(raw);
  } catch (parseErr) {
    qsRevokeSession_(token);
    throw { code: 'UNAUTHORIZED', message: 'Session record invalid. Please sign in again.' };
  }

  if (!parsed || Date.now() > Number(parsed.expiresAt || 0)) {
    qsRevokeSession_(token);
    throw { code: 'UNAUTHORIZED', message: 'Session expired. Please sign in again.' };
  }

  // Always reload authoritative user record from Google Sheets
  const user = qsFindById_('Users', parsed.userId);
  if (!user || !user.isActive) {
    qsRevokeSession_(token);
    throw { code: 'UNAUTHORIZED', message: 'Account inactive or not found.' };
  }

  return {
    token: token,
    userId: user.id,
    restaurantId: user.restaurantId,
    role: user.role,
    email: user.email,
    fullName: user.fullName,
  };
}

function qsRequireRoles_(ctx, allowedRoles) {
  if (ctx.role === QS_ROLES.SUPER_ADMIN) return;
  if (allowedRoles.indexOf(ctx.role) === -1) {
    throw {
      code: 'FORBIDDEN',
      message: 'Insufficient permissions for role ' + ctx.role + '.',
    };
  }
}

/**
 * Enforces strict restaurant-level tenant isolation on every read/write.
 */
function qsAssertRestaurantAccess_(ctx, entityRestaurantId) {
  if (ctx.role === QS_ROLES.SUPER_ADMIN) return;
  if (!entityRestaurantId || String(entityRestaurantId) !== String(ctx.restaurantId)) {
    throw {
      code: 'FORBIDDEN',
      message: 'Access denied: resource belongs to another restaurant.',
    };
  }
}

/**
 * Input validation helpers.
 */
function qsRequireString_(val, fieldName, minLen, maxLen) {
  const s = String(val === undefined || val === null ? '' : val).trim();
  const min = minLen || 1;
  const max = maxLen || 300;
  if (s.length < min || s.length > max) {
    throw {
      code: 'VALIDATION_ERROR',
      message: fieldName + ' must be between ' + min + ' and ' + max + ' characters.',
    };
  }
  return s;
}

function qsRequireEmail_(val) {
  const email = qsRequireString_(val, 'Email', 5, 160).toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw { code: 'VALIDATION_ERROR', message: 'Invalid email address format.' };
  }
  return email;
}

function qsRequireNumber_(val, fieldName, minVal, maxVal) {
  const n = Number(val);
  if (isNaN(n) || !isFinite(n)) {
    throw { code: 'VALIDATION_ERROR', message: fieldName + ' must be a valid number.' };
  }
  if (minVal !== undefined && n < minVal) {
    throw { code: 'VALIDATION_ERROR', message: fieldName + ' must be at least ' + minVal + '.' };
  }
  if (maxVal !== undefined && n > maxVal) {
    throw { code: 'VALIDATION_ERROR', message: fieldName + ' must be at most ' + maxVal + '.' };
  }
  return n;
}

function qsValidateSafeImageUrl_(val) {
  const s = String(val === undefined || val === null ? '' : val).trim().slice(0, 500);
  if (!s) return '';
  if (/^https:\/\//i.test(s) || s.indexOf('/src/assets/images/') === 0) {
    return s;
  }
  throw {
    code: 'VALIDATION_ERROR',
    message: 'Image URL must use HTTPS (such as a Google Drive uploaded image URL).',
  };
}

function qsSanitizeUser_(user) {
  const clean = qsStripInternal_(user);
  delete clean.passwordHash;
  delete clean.passwordSalt;
  return clean;
}

/**
 * Writes an immutable audit log entry to the AuditLogs sheet.
 */
function qsLogAudit_(restaurantId, actorUserId, actorRole, action, entityType, entityId, summary, metadata) {
  try {
    qsInsertRow_('AuditLogs', {
      id: qsGenerateId_('aud'),
      restaurantId: restaurantId || '',
      actorUserId: actorUserId || 'CUSTOMER',
      actorRole: actorRole || 'CUSTOMER',
      action: String(action || ''),
      entityType: String(entityType || ''),
      entityId: String(entityId || ''),
      summary: String(summary || ''),
      metadataJson: metadata ? JSON.stringify(metadata) : '{}',
      createdAt: qsNowIso_(),
    });
  } catch (err) {
    Logger.log('Audit log write warning: ' + err);
  }
}

// >>>>> FILE: 04_AuthService.gs <<<<<
/**
 * QUICK SERVE QR — Google Apps Script V8 Backend
 * Module 04: Authentication, Owner Registration & Staff RBAC Management
 */

function qsHandleRegisterOwner_(payload) {
  return qsWithLock_(function () {
    const email = qsRequireEmail_(payload.email);
    const password = qsRequireString_(payload.password, 'Password', 8, 128);
    const fullName = qsRequireString_(payload.fullName, 'Full name', 2, 100);
    const restaurantName = qsRequireString_(payload.restaurantName, 'Restaurant name', 2, 120);
    const currency = String(payload.currency || 'INR').trim().toUpperCase().slice(0, 6);

    const existing = qsFindWhere_('Users', function (u) {
      return String(u.email).toLowerCase() === email;
    });
    if (existing.length > 0) {
      throw { code: 'CONFLICT', message: 'An account with this email already exists.' };
    }

    const now = qsNowIso_();
    const userId = qsGenerateId_('usr');
    const restaurantId = qsGenerateId_('rst');
    const slug = restaurantName
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '') + '-' + restaurantId.slice(-4);

    const salt = qsGenerateSalt_();
    const passwordHash = qsHashPassword_(password, salt);

    const restaurant = qsInsertRow_('Restaurants', {
      id: restaurantId,
      name: restaurantName,
      slug: slug,
      address: String(payload.address || '').trim().slice(0, 240),
      phone: String(payload.phone || '').trim().slice(0, 40),
      currency: currency,
      timezone: String(payload.timezone || 'UTC').trim().slice(0, 60),
      ownerUserId: userId,
      isActive: true,
      createdAt: now,
      updatedAt: now,
    });

    const user = qsInsertRow_('Users', {
      id: userId,
      restaurantId: restaurantId,
      email: email,
      passwordHash: passwordHash,
      passwordSalt: salt,
      fullName: fullName,
      role: QS_ROLES.OWNER,
      isActive: true,
      lastLoginAt: now,
      createdAt: now,
      updatedAt: now,
    });

    qsInsertRow_('Staff', {
      id: qsGenerateId_('stf'),
      restaurantId: restaurantId,
      userId: userId,
      fullName: fullName,
      email: email,
      role: QS_ROLES.OWNER,
      shift: 'ALL_DAY',
      phone: String(payload.phone || '').trim().slice(0, 40),
      isActive: true,
      createdAt: now,
      updatedAt: now,
    });

    qsInsertRow_('Settings', {
      id: qsGenerateId_('set'),
      restaurantId: restaurantId,
      taxRatePercent: 8.5,
      serviceChargePercent: 5,
      currencySymbol: currency === 'INR' ? '₹' : currency === 'EUR' ? '€' : currency === 'GBP' ? '£' : '$',
      autoConfirmOrders: false,
      kitchenAlertMinutes: 15,
      receiptFooter: 'Thank you for dining with ' + restaurantName + '.',
      updatedAt: now,
    });

    const session = qsCreateSession_(user);
    qsLogAudit_(restaurantId, userId, QS_ROLES.OWNER, 'OWNER_REGISTERED', 'Restaurant', restaurantId,
      'Registered restaurant ' + restaurantName + ' and owner ' + email, { email: email });

    return {
      token: session.token,
      expiresAt: session.expiresAt,
      user: qsSanitizeUser_(user),
      restaurant: restaurant,
    };
  });
}

function qsHandleLogin_(payload) {
  const email = qsRequireEmail_(payload.email);
  const password = qsRequireString_(payload.password, 'Password', 1, 128);
  qsCheckLoginRateLimit_(email);

  const matches = qsFindWhere_('Users', function (u) {
    return String(u.email).toLowerCase() === email;
  });
  if (matches.length === 0) {
    qsRecordFailedLogin_(email);
    throw { code: 'UNAUTHORIZED', message: 'Invalid email or password.' };
  }

  const user = matches[0];
  if (!user.isActive) {
    throw { code: 'FORBIDDEN', message: 'Your account has been deactivated.' };
  }

  if (!qsVerifyPassword_(password, user.passwordHash, user.passwordSalt)) {
    qsRecordFailedLogin_(email);
    qsLogAudit_(user.restaurantId, user.id, user.role, 'LOGIN_FAILED', 'User', user.id,
      'Failed login attempt for ' + email, {});
    throw { code: 'UNAUTHORIZED', message: 'Invalid email or password.' };
  }

  qsClearLoginRateLimit_(email);
  const now = qsNowIso_();
  qsWithLock_(function () {
    qsUpdateRowById_('Users', user.id, { lastLoginAt: now, updatedAt: now });
  });
  const restaurant = qsFindById_('Restaurants', user.restaurantId);
  const session = qsCreateSession_(user);

  qsLogAudit_(user.restaurantId, user.id, user.role, 'LOGIN_SUCCESS', 'User', user.id,
    'Signed in as ' + user.role, { email: email });

  return {
    token: session.token,
    expiresAt: session.expiresAt,
    user: qsSanitizeUser_(user),
    restaurant: qsStripInternal_(restaurant),
  };
}

function qsHandleLogout_(ctx) {
  qsRevokeSession_(ctx.token);
  qsLogAudit_(ctx.restaurantId, ctx.userId, ctx.role, 'LOGOUT', 'User', ctx.userId, 'User signed out', {});
  return { signedOut: true };
}

function qsHandleGetMe_(ctx) {
  const user = qsFindById_('Users', ctx.userId);
  const restaurant = qsFindById_('Restaurants', ctx.restaurantId);
  return {
    user: qsSanitizeUser_(user),
    restaurant: qsStripInternal_(restaurant),
  };
}

function qsHandleListStaff_(ctx) {
  qsRequireRoles_(ctx, [QS_ROLES.OWNER, QS_ROLES.MANAGER]);
  return qsFindWhere_('Staff', function (s) {
    return String(s.restaurantId) === String(ctx.restaurantId);
  }).map(qsStripInternal_);
}

function qsHandleCreateStaff_(ctx, payload) {
  qsRequireRoles_(ctx, [QS_ROLES.OWNER, QS_ROLES.MANAGER]);
  return qsWithLock_(function () {
    const email = qsRequireEmail_(payload.email);
    const password = qsRequireString_(payload.password, 'Temporary password', 8, 128);
    const fullName = qsRequireString_(payload.fullName, 'Full name', 2, 100);
    const requestedRole = String(payload.role || QS_ROLES.STAFF).toUpperCase();

    const assignableRoles = ctx.role === QS_ROLES.OWNER
      ? [QS_ROLES.MANAGER, QS_ROLES.CASHIER, QS_ROLES.KITCHEN, QS_ROLES.STAFF]
      : [QS_ROLES.CASHIER, QS_ROLES.KITCHEN, QS_ROLES.STAFF];

    if (assignableRoles.indexOf(requestedRole) === -1) {
      throw { code: 'FORBIDDEN', message: 'You cannot assign role ' + requestedRole + '.' };
    }

    const dup = qsFindWhere_('Users', function (u) {
      return String(u.email).toLowerCase() === email;
    });
    if (dup.length > 0) {
      throw { code: 'CONFLICT', message: 'A user with this email already exists.' };
    }

    const now = qsNowIso_();
    const userId = qsGenerateId_('usr');
    const salt = qsGenerateSalt_();
    const hash = qsHashPassword_(password, salt);

    qsInsertRow_('Users', {
      id: userId,
      restaurantId: ctx.restaurantId,
      email: email,
      passwordHash: hash,
      passwordSalt: salt,
      fullName: fullName,
      role: requestedRole,
      isActive: true,
      lastLoginAt: '',
      createdAt: now,
      updatedAt: now,
    });

    const staff = qsInsertRow_('Staff', {
      id: qsGenerateId_('stf'),
      restaurantId: ctx.restaurantId,
      userId: userId,
      fullName: fullName,
      email: email,
      role: requestedRole,
      shift: String(payload.shift || 'DAY').trim().slice(0, 40),
      phone: String(payload.phone || '').trim().slice(0, 40),
      isActive: true,
      createdAt: now,
      updatedAt: now,
    });

    qsLogAudit_(ctx.restaurantId, ctx.userId, ctx.role, 'STAFF_CREATED', 'Staff', staff.id,
      'Created staff member ' + fullName + ' (' + requestedRole + ')', { email: email, role: requestedRole });
    return staff;
  });
}

function qsHandleUpdateStaff_(ctx, payload) {
  qsRequireRoles_(ctx, [QS_ROLES.OWNER, QS_ROLES.MANAGER]);
  return qsWithLock_(function () {
    const staffId = qsRequireString_(payload.id, 'Staff ID', 3, 60);
    const existing = qsFindById_('Staff', staffId);
    if (!existing) throw { code: 'NOT_FOUND', message: 'Staff member not found.' };
    qsAssertRestaurantAccess_(ctx, existing.restaurantId);

    if (existing.role === QS_ROLES.OWNER && ctx.role !== QS_ROLES.OWNER && ctx.role !== QS_ROLES.SUPER_ADMIN) {
      throw { code: 'FORBIDDEN', message: 'Cannot modify restaurant owner.' };
    }
    if (existing.role === QS_ROLES.MANAGER && ctx.role !== QS_ROLES.OWNER && ctx.role !== QS_ROLES.SUPER_ADMIN) {
      throw { code: 'FORBIDDEN', message: 'Only the restaurant Owner can modify Manager accounts.' };
    }

    const nextRole = payload.role ? String(payload.role).toUpperCase() : existing.role;
    if (QS_VALID_ROLES.indexOf(nextRole) === -1 || nextRole === QS_ROLES.SUPER_ADMIN) {
      throw { code: 'VALIDATION_ERROR', message: 'Invalid staff role.' };
    }
    if (nextRole === QS_ROLES.OWNER && existing.role !== QS_ROLES.OWNER) {
      throw { code: 'FORBIDDEN', message: 'Ownership cannot be elevated via staff update.' };
    }
    if (nextRole === QS_ROLES.MANAGER && ctx.role !== QS_ROLES.OWNER && ctx.role !== QS_ROLES.SUPER_ADMIN) {
      throw { code: 'FORBIDDEN', message: 'Only the restaurant Owner can assign the Manager role.' };
    }

    const now = qsNowIso_();
    const isActive = payload.isActive !== undefined ? Boolean(payload.isActive) : existing.isActive;
    if (String(existing.userId) === String(ctx.userId)) {
      if (!isActive) {
        throw { code: 'FORBIDDEN', message: 'You cannot deactivate your own account.' };
      }
      if (nextRole !== existing.role) {
        throw { code: 'FORBIDDEN', message: 'You cannot change your own role.' };
      }
    }
    const updated = qsUpdateRowById_('Staff', staffId, {
      fullName: payload.fullName !== undefined ? qsRequireString_(payload.fullName, 'Full name', 2, 100) : existing.fullName,
      role: nextRole,
      shift: payload.shift !== undefined ? String(payload.shift).trim().slice(0, 40) : existing.shift,
      phone: payload.phone !== undefined ? String(payload.phone).trim().slice(0, 40) : existing.phone,
      isActive: isActive,
      updatedAt: now,
    });

    if (existing.userId) {
      qsUpdateRowById_('Users', existing.userId, {
        fullName: updated.fullName,
        role: nextRole,
        isActive: isActive,
        updatedAt: now,
      });
    }

    qsLogAudit_(ctx.restaurantId, ctx.userId, ctx.role, 'STAFF_UPDATED', 'Staff', staffId,
      'Updated staff ' + updated.fullName + ' (active=' + isActive + ', role=' + nextRole + ')', {});
    return updated;
  });
}

// >>>>> FILE: 05_MenuService.gs <<<<<
/**
 * QUICK SERVE QR — Google Apps Script V8 Backend
 * Module 05: Menu Categories, Menu Items CRUD & Public QR Menu API
 */

function qsHandleListCategories_(ctx) {
  return qsFindWhere_('Categories', function (c) {
    return String(c.restaurantId) === String(ctx.restaurantId);
  })
    .map(qsStripInternal_)
    .sort(function (a, b) {
      return a.sortOrder - b.sortOrder;
    });
}

function qsHandleCreateCategory_(ctx, payload) {
  qsRequireRoles_(ctx, [QS_ROLES.OWNER, QS_ROLES.MANAGER]);
  return qsWithLock_(function () {
    const name = qsRequireString_(payload.name, 'Category name', 2, 80);
    const dupCat = qsFindWhere_('Categories', function (c) {
      return String(c.restaurantId) === String(ctx.restaurantId) &&
        String(c.name || '').trim().toLowerCase() === name.toLowerCase();
    });
    if (dupCat.length > 0) {
      throw { code: 'CONFLICT', message: 'Category "' + name + '" already exists.' };
    }

    const sortOrder = payload.sortOrder !== undefined ? qsRequireNumber_(payload.sortOrder, 'Sort order', 0, 999) : 10;
    const now = qsNowIso_();
    const row = qsInsertRow_('Categories', {
      id: qsGenerateId_('cat'),
      restaurantId: ctx.restaurantId,
      name: name,
      description: String(payload.description || '').trim().slice(0, 240),
      sortOrder: sortOrder,
      isActive: payload.isActive !== undefined ? Boolean(payload.isActive) : true,
      createdAt: now,
      updatedAt: now,
    });
    qsLogAudit_(ctx.restaurantId, ctx.userId, ctx.role, 'CATEGORY_CREATED', 'Category', row.id,
      'Created category ' + name, {});
    return row;
  });
}

function qsHandleUpdateCategory_(ctx, payload) {
  qsRequireRoles_(ctx, [QS_ROLES.OWNER, QS_ROLES.MANAGER]);
  return qsWithLock_(function () {
    const id = qsRequireString_(payload.id, 'Category ID', 3, 60);
    const existing = qsFindById_('Categories', id);
    if (!existing) throw { code: 'NOT_FOUND', message: 'Category not found.' };
    qsAssertRestaurantAccess_(ctx, existing.restaurantId);

    const nextName = payload.name !== undefined ? qsRequireString_(payload.name, 'Category name', 2, 80) : existing.name;
    const dupCat = qsFindWhere_('Categories', function (c) {
      return String(c.restaurantId) === String(ctx.restaurantId) &&
        String(c.id) !== id &&
        String(c.name || '').trim().toLowerCase() === nextName.toLowerCase();
    });
    if (dupCat.length > 0) {
      throw { code: 'CONFLICT', message: 'Category "' + nextName + '" already exists.' };
    }

    const updated = qsUpdateRowById_('Categories', id, {
      name: nextName,
      description: payload.description !== undefined ? String(payload.description).trim().slice(0, 240) : existing.description,
      sortOrder: payload.sortOrder !== undefined ? qsRequireNumber_(payload.sortOrder, 'Sort order', 0, 999) : existing.sortOrder,
      isActive: payload.isActive !== undefined ? Boolean(payload.isActive) : existing.isActive,
      updatedAt: qsNowIso_(),
    });
    qsLogAudit_(ctx.restaurantId, ctx.userId, ctx.role, 'CATEGORY_UPDATED', 'Category', id,
      'Updated category ' + updated.name, {});
    return updated;
  });
}

function qsHandleDeleteCategory_(ctx, payload) {
  qsRequireRoles_(ctx, [QS_ROLES.OWNER, QS_ROLES.MANAGER]);
  return qsWithLock_(function () {
    const id = qsRequireString_(payload.id, 'Category ID', 3, 60);
    const existing = qsFindById_('Categories', id);
    if (!existing) throw { code: 'NOT_FOUND', message: 'Category not found.' };
    qsAssertRestaurantAccess_(ctx, existing.restaurantId);

    const itemsInCategory = qsFindWhere_('MenuItems', function (m) {
      return String(m.restaurantId) === String(ctx.restaurantId) && String(m.categoryId) === id;
    });
    if (itemsInCategory.length > 0) {
      throw { code: 'CONFLICT', message: 'Cannot delete category with ' + itemsInCategory.length + ' menu items.' };
    }

    qsDeleteRowById_('Categories', id);
    qsLogAudit_(ctx.restaurantId, ctx.userId, ctx.role, 'CATEGORY_DELETED', 'Category', id,
      'Deleted category ' + existing.name, {});
    return { deleted: true, id: id };
  });
}

function qsHandleListMenuItems_(ctx) {
  return qsFindWhere_('MenuItems', function (m) {
    return String(m.restaurantId) === String(ctx.restaurantId);
  }).map(qsStripInternal_);
}

function qsHandleCreateMenuItem_(ctx, payload) {
  qsRequireRoles_(ctx, [QS_ROLES.OWNER, QS_ROLES.MANAGER]);
  return qsWithLock_(function () {
    const categoryId = qsRequireString_(payload.categoryId, 'Category', 3, 60);
    const category = qsFindById_('Categories', categoryId);
    if (!category) throw { code: 'NOT_FOUND', message: 'Selected category not found.' };
    qsAssertRestaurantAccess_(ctx, category.restaurantId);

    const name = qsRequireString_(payload.name, 'Item name', 2, 120);
    const dupItem = qsFindWhere_('MenuItems', function (m) {
      return String(m.restaurantId) === String(ctx.restaurantId) &&
        String(m.categoryId) === categoryId &&
        String(m.name || '').trim().toLowerCase() === name.toLowerCase();
    });
    if (dupItem.length > 0) {
      throw { code: 'CONFLICT', message: 'Menu item "' + name + '" already exists in this category.' };
    }

    const price = qsRoundMoney_(qsRequireNumber_(payload.price, 'Price', 0.01, 100000));
    const prepTimeMinutes = payload.prepTimeMinutes !== undefined
      ? qsRequireNumber_(payload.prepTimeMinutes, 'Prep time', 1, 180)
      : 12;

    const safeImageUrl = qsValidateSafeImageUrl_(payload.imageUrl);
    const inventoryItemId = String(payload.inventoryItemId || '').trim().slice(0, 60);
    if (inventoryItemId) {
      const invItem = qsFindById_('Inventory', inventoryItemId);
      if (!invItem) throw { code: 'NOT_FOUND', message: 'Linked inventory item not found.' };
      qsAssertRestaurantAccess_(ctx, invItem.restaurantId);
    }

    const now = qsNowIso_();
    const row = qsInsertRow_('MenuItems', {
      id: qsGenerateId_('itm'),
      restaurantId: ctx.restaurantId,
      categoryId: categoryId,
      name: name,
      description: String(payload.description || '').trim().slice(0, 400),
      price: price,
      prepTimeMinutes: prepTimeMinutes,
      dietaryTag: String(payload.dietaryTag || '').trim().slice(0, 40),
      imageUrl: safeImageUrl,
      driveFileId: String(payload.driveFileId || '').trim().slice(0, 120),
      inventoryItemId: inventoryItemId,
      inventoryUsagePerUnit: inventoryItemId && payload.inventoryUsagePerUnit ? qsRequireNumber_(payload.inventoryUsagePerUnit, 'Inventory usage', 0, 1000) : 0,
      isAvailable: payload.isAvailable !== undefined ? Boolean(payload.isAvailable) : true,
      createdAt: now,
      updatedAt: now,
    });
    qsLogAudit_(ctx.restaurantId, ctx.userId, ctx.role, 'MENU_ITEM_CREATED', 'MenuItem', row.id,
      'Created menu item ' + name + ' at ' + price, { price: price });
    return row;
  });
}

function qsHandleUpdateMenuItem_(ctx, payload) {
  qsRequireRoles_(ctx, [QS_ROLES.OWNER, QS_ROLES.MANAGER, QS_ROLES.KITCHEN]);
  return qsWithLock_(function () {
    const id = qsRequireString_(payload.id, 'Menu item ID', 3, 60);
    const existing = qsFindById_('MenuItems', id);
    if (!existing) throw { code: 'NOT_FOUND', message: 'Menu item not found.' };
    qsAssertRestaurantAccess_(ctx, existing.restaurantId);

    // Kitchen role can ONLY toggle availability
    if (ctx.role === QS_ROLES.KITCHEN) {
      const updatedAvail = qsUpdateRowById_('MenuItems', id, {
        isAvailable: payload.isAvailable !== undefined ? Boolean(payload.isAvailable) : existing.isAvailable,
        updatedAt: qsNowIso_(),
      });
      qsLogAudit_(ctx.restaurantId, ctx.userId, ctx.role, 'MENU_AVAILABILITY_UPDATED', 'MenuItem', id,
        'Kitchen set availability of ' + existing.name + ' to ' + updatedAvail.isAvailable, {});
      return updatedAvail;
    }

    let nextCategoryId = existing.categoryId;
    if (payload.categoryId !== undefined) {
      nextCategoryId = qsRequireString_(payload.categoryId, 'Category', 3, 60);
      const targetCat = qsFindById_('Categories', nextCategoryId);
      if (!targetCat) throw { code: 'NOT_FOUND', message: 'Selected category not found.' };
      qsAssertRestaurantAccess_(ctx, targetCat.restaurantId);
    }

    let nextInventoryId = existing.inventoryItemId;
    if (payload.inventoryItemId !== undefined) {
      nextInventoryId = String(payload.inventoryItemId || '').trim().slice(0, 60);
      if (nextInventoryId) {
        const targetInv = qsFindById_('Inventory', nextInventoryId);
        if (!targetInv) throw { code: 'NOT_FOUND', message: 'Linked inventory item not found.' };
        qsAssertRestaurantAccess_(ctx, targetInv.restaurantId);
      }
    }

    const nextName = payload.name !== undefined ? qsRequireString_(payload.name, 'Item name', 2, 120) : existing.name;
    const dupItem = qsFindWhere_('MenuItems', function (m) {
      return String(m.restaurantId) === String(ctx.restaurantId) &&
        String(m.id) !== id &&
        String(m.categoryId) === nextCategoryId &&
        String(m.name || '').trim().toLowerCase() === nextName.toLowerCase();
    });
    if (dupItem.length > 0) {
      throw { code: 'CONFLICT', message: 'Menu item "' + nextName + '" already exists in this category.' };
    }

    const updated = qsUpdateRowById_('MenuItems', id, {
      categoryId: nextCategoryId,
      name: nextName,
      description: payload.description !== undefined ? String(payload.description).trim().slice(0, 400) : existing.description,
      price: payload.price !== undefined ? qsRoundMoney_(qsRequireNumber_(payload.price, 'Price', 0.01, 100000)) : existing.price,
      prepTimeMinutes: payload.prepTimeMinutes !== undefined ? qsRequireNumber_(payload.prepTimeMinutes, 'Prep time', 1, 180) : existing.prepTimeMinutes,
      dietaryTag: payload.dietaryTag !== undefined ? String(payload.dietaryTag).trim().slice(0, 40) : existing.dietaryTag,
      imageUrl: payload.imageUrl !== undefined ? qsValidateSafeImageUrl_(payload.imageUrl) : existing.imageUrl,
      driveFileId: payload.driveFileId !== undefined ? String(payload.driveFileId).trim().slice(0, 120) : existing.driveFileId,
      inventoryItemId: nextInventoryId,
      inventoryUsagePerUnit: nextInventoryId
        ? (payload.inventoryUsagePerUnit !== undefined ? qsRequireNumber_(payload.inventoryUsagePerUnit, 'Inventory usage', 0, 1000) : existing.inventoryUsagePerUnit)
        : 0,
      isAvailable: payload.isAvailable !== undefined ? Boolean(payload.isAvailable) : existing.isAvailable,
      updatedAt: qsNowIso_(),
    });
    qsLogAudit_(ctx.restaurantId, ctx.userId, ctx.role, 'MENU_ITEM_UPDATED', 'MenuItem', id,
      'Updated menu item ' + updated.name, { price: updated.price });
    return updated;
  });
}

function qsHandleDeleteMenuItem_(ctx, payload) {
  qsRequireRoles_(ctx, [QS_ROLES.OWNER, QS_ROLES.MANAGER]);
  return qsWithLock_(function () {
    const id = qsRequireString_(payload.id, 'Menu item ID', 3, 60);
    const existing = qsFindById_('MenuItems', id);
    if (!existing) throw { code: 'NOT_FOUND', message: 'Menu item not found.' };
    qsAssertRestaurantAccess_(ctx, existing.restaurantId);

    qsDeleteRowById_('MenuItems', id);
    qsLogAudit_(ctx.restaurantId, ctx.userId, ctx.role, 'MENU_ITEM_DELETED', 'MenuItem', id,
      'Deleted menu item ' + existing.name, {});
    return { deleted: true, id: id };
  });
}

/**
 * Public endpoint for guests scanning a table QR code.
 * Exposes ONLY restaurant public info, table label, active categories, and available menu items.
 */
function qsHandleGetPublicMenuByQr_(payload) {
  const qrToken = qsRequireString_(payload.qrToken, 'QR token', 6, 120);
  const tables = qsFindWhere_('Tables', function (t) {
    return String(t.qrToken) === qrToken && t.isActive;
  });
  if (tables.length === 0) {
    throw { code: 'NOT_FOUND', message: 'Invalid or inactive table QR code.' };
  }
  const table = tables[0];
  const restaurant = qsFindById_('Restaurants', table.restaurantId);
  if (!restaurant || !restaurant.isActive) {
    throw { code: 'NOT_FOUND', message: 'Restaurant is currently inactive.' };
  }

  const settingsArr = qsFindWhere_('Settings', function (s) {
    return String(s.restaurantId) === String(restaurant.id);
  });
  const codeSymbolMap = { INR: '₹', USD: '$', EUR: '€', GBP: '£' };
  const fallbackSymbol = codeSymbolMap[String(restaurant.currency || 'INR').toUpperCase()] || '₹';
  const settings = settingsArr.length > 0 ? qsStripInternal_(settingsArr[0]) : {
    taxRatePercent: 0,
    serviceChargePercent: 0,
    currencySymbol: fallbackSymbol,
  };

  const categories = qsFindWhere_('Categories', function (c) {
    return String(c.restaurantId) === String(restaurant.id) && c.isActive;
  })
    .map(qsStripInternal_)
    .sort(function (a, b) {
      return a.sortOrder - b.sortOrder;
    });

  const activeCategoryIds = {};
  categories.forEach(function (c) {
    activeCategoryIds[c.id] = true;
  });

  const menuItems = qsFindWhere_('MenuItems', function (m) {
    return String(m.restaurantId) === String(restaurant.id) &&
      Boolean(activeCategoryIds[m.categoryId]);
  }).map(qsStripInternal_);

  return {
    restaurant: {
      id: restaurant.id,
      name: restaurant.name,
      address: restaurant.address,
      currency: restaurant.currency || 'INR',
      currencySymbol: settings.currencySymbol || fallbackSymbol,
      taxRatePercent: settings.taxRatePercent || 0,
      serviceChargePercent: settings.serviceChargePercent || 0,
    },
    table: {
      id: table.id,
      tableNumber: table.tableNumber,
      label: table.label,
      zone: table.zone,
      qrToken: table.qrToken,
    },
    categories: categories,
    menuItems: menuItems,
  };
}

// >>>>> FILE: 06_TableService.gs <<<<<
/**
 * QUICK SERVE QR — Google Apps Script V8 Backend
 * Module 06: Table Management & Unique Table QR Code Tokens
 */

function qsBuildQrToken_(restaurantId, tableNumber) {
  const shortRest = String(restaurantId).replace(/[^a-zA-Z0-9]/g, '').slice(-6);
  const rand = qsSha256Hex_(Utilities.getUuid() + ':' + Date.now() + ':' + tableNumber).slice(0, 12);
  return 'qsqr_' + shortRest + '_' + rand;
}

function qsBuildUniqueQrToken_(restaurantId, tableNumber) {
  const existingTokens = {};
  qsReadRows_('Tables').forEach(function (t) {
    if (t.qrToken) existingTokens[String(t.qrToken)] = true;
  });
  let candidate = qsBuildQrToken_(restaurantId, tableNumber);
  for (let i = 0; i < 8 && existingTokens[candidate]; i++) {
    candidate = qsBuildQrToken_(restaurantId, tableNumber + '_' + i);
  }
  return candidate;
}

function qsIsTableQrAdmin_(ctx) {
  return (
    ctx.role === QS_ROLES.OWNER ||
    ctx.role === QS_ROLES.MANAGER ||
    ctx.role === QS_ROLES.SUPER_ADMIN
  );
}

function qsFormatTableForRole_(ctx, row) {
  const clean = qsStripInternal_(row);
  if (!qsIsTableQrAdmin_(ctx)) {
    clean.qrToken = '';
  }
  return clean;
}

function qsHandleListTables_(ctx) {
  return qsFindWhere_('Tables', function (t) {
    return String(t.restaurantId) === String(ctx.restaurantId);
  })
    .map(function (t) {
      return qsFormatTableForRole_(ctx, t);
    })
    .sort(function (a, b) {
      return String(a.tableNumber).localeCompare(String(b.tableNumber), undefined, { numeric: true });
    });
}

function qsHandleCreateTable_(ctx, payload) {
  qsRequireRoles_(ctx, [QS_ROLES.OWNER, QS_ROLES.MANAGER]);
  return qsWithLock_(function () {
    const tableNumber = qsRequireString_(payload.tableNumber, 'Table number', 1, 20);
    const label = String(payload.label || 'Table ' + tableNumber).trim().slice(0, 60);
    const capacity = qsRequireNumber_(payload.capacity || 4, 'Capacity', 1, 40);
    const zone = String(payload.zone || 'Main Dining').trim().slice(0, 60);

    const dup = qsFindWhere_('Tables', function (t) {
      return String(t.restaurantId) === String(ctx.restaurantId) &&
        String(t.tableNumber).toLowerCase() === tableNumber.toLowerCase();
    });
    if (dup.length > 0) {
      throw { code: 'CONFLICT', message: 'Table ' + tableNumber + ' already exists.' };
    }

    const now = qsNowIso_();
    const row = qsInsertRow_('Tables', {
      id: qsGenerateId_('tbl'),
      restaurantId: ctx.restaurantId,
      tableNumber: tableNumber,
      label: label,
      capacity: capacity,
      zone: zone,
      qrToken: qsBuildUniqueQrToken_(ctx.restaurantId, tableNumber),
      status: 'AVAILABLE',
      isActive: true,
      createdAt: now,
      updatedAt: now,
    });

    qsLogAudit_(ctx.restaurantId, ctx.userId, ctx.role, 'TABLE_CREATED', 'Table', row.id,
      'Created table ' + tableNumber + ' with unique QR token', { zone: zone, capacity: capacity });
    return row;
  });
}

function qsHandleUpdateTable_(ctx, payload) {
  qsRequireRoles_(ctx, [QS_ROLES.OWNER, QS_ROLES.MANAGER, QS_ROLES.CASHIER, QS_ROLES.STAFF]);
  return qsWithLock_(function () {
    const id = qsRequireString_(payload.id, 'Table ID', 3, 60);
    const existing = qsFindById_('Tables', id);
    if (!existing) throw { code: 'NOT_FOUND', message: 'Table not found.' };
    qsAssertRestaurantAccess_(ctx, existing.restaurantId);

    const status = payload.status ? String(payload.status).toUpperCase() : existing.status;
    if (QS_TABLE_STATUSES.indexOf(status) === -1) {
      throw { code: 'VALIDATION_ERROR', message: 'Invalid table status: ' + status };
    }

    const canEditStructure = ctx.role === QS_ROLES.OWNER || ctx.role === QS_ROLES.MANAGER || ctx.role === QS_ROLES.SUPER_ADMIN;
    const updates = {
      status: status,
      updatedAt: qsNowIso_(),
    };

    if (canEditStructure) {
      if (payload.tableNumber !== undefined) {
        const nextNum = qsRequireString_(payload.tableNumber, 'Table number', 1, 20);
        const dupNum = qsFindWhere_('Tables', function (t) {
          return String(t.restaurantId) === String(ctx.restaurantId) &&
            String(t.id) !== id &&
            String(t.tableNumber).toLowerCase() === nextNum.toLowerCase();
        });
        if (dupNum.length > 0) {
          throw { code: 'CONFLICT', message: 'Table ' + nextNum + ' already exists.' };
        }
        updates.tableNumber = nextNum;
      }
      if (payload.label !== undefined) updates.label = qsRequireString_(payload.label, 'Label', 1, 60);
      if (payload.capacity !== undefined) updates.capacity = qsRequireNumber_(payload.capacity, 'Capacity', 1, 40);
      if (payload.zone !== undefined) updates.zone = String(payload.zone).trim().slice(0, 60);
      if (payload.isActive !== undefined) updates.isActive = Boolean(payload.isActive);
    }

    const updated = qsUpdateRowById_('Tables', id, updates);
    qsLogAudit_(ctx.restaurantId, ctx.userId, ctx.role, 'TABLE_UPDATED', 'Table', id,
      'Updated table ' + updated.tableNumber + ' status=' + updated.status, {});
    return qsFormatTableForRole_(ctx, updated);
  });
}

function qsHandleRegenerateTableQr_(ctx, payload) {
  qsRequireRoles_(ctx, [QS_ROLES.OWNER, QS_ROLES.MANAGER]);
  return qsWithLock_(function () {
    const id = qsRequireString_(payload.id, 'Table ID', 3, 60);
    const existing = qsFindById_('Tables', id);
    if (!existing) throw { code: 'NOT_FOUND', message: 'Table not found.' };
    qsAssertRestaurantAccess_(ctx, existing.restaurantId);

    const nextToken = qsBuildUniqueQrToken_(ctx.restaurantId, existing.tableNumber);
    const updated = qsUpdateRowById_('Tables', id, {
      qrToken: nextToken,
      updatedAt: qsNowIso_(),
    });
    qsLogAudit_(ctx.restaurantId, ctx.userId, ctx.role, 'TABLE_QR_REGENERATED', 'Table', id,
      'Regenerated QR token for table ' + existing.tableNumber, {});
    return updated;
  });
}

function qsHandleDeleteTable_(ctx, payload) {
  qsRequireRoles_(ctx, [QS_ROLES.OWNER, QS_ROLES.MANAGER]);
  return qsWithLock_(function () {
    const id = qsRequireString_(payload.id, 'Table ID', 3, 60);
    const existing = qsFindById_('Tables', id);
    if (!existing) throw { code: 'NOT_FOUND', message: 'Table not found.' };
    qsAssertRestaurantAccess_(ctx, existing.restaurantId);

    const openOrders = qsFindWhere_('Orders', function (o) {
      return String(o.restaurantId) === String(ctx.restaurantId) &&
        String(o.tableId) === id &&
        String(o.paymentStatus) !== 'PAID' &&
        String(o.status) !== 'CANCELLED';
    });
    if (openOrders.length > 0) {
      throw {
        code: 'CONFLICT',
        message: 'Cannot delete Table ' + existing.tableNumber + ' while it has ' + openOrders.length + ' open unpaid order(s).',
      };
    }

    qsDeleteRowById_('Tables', id);
    qsLogAudit_(ctx.restaurantId, ctx.userId, ctx.role, 'TABLE_DELETED', 'Table', id,
      'Deleted table ' + existing.tableNumber, {});
    return { deleted: true, id: id };
  });
}

// >>>>> FILE: 07_OrderService.gs <<<<<
/**
 * QUICK SERVE QR — Google Apps Script V8 Backend
 * Module 07: Customer Order Placement, Server-Side Price Validation, Idempotency & Order Status
 */

function qsBuildOrderCode_() {
  const num = Math.floor(1000 + Math.random() * 9000);
  const ts = String(Date.now()).slice(-3);
  return 'QS-' + num + ts.slice(0, 1);
}

function qsAttachItemsToOrders_(restaurantId, orders) {
  const allItems = qsFindWhere_('OrderItems', function (oi) {
    return String(oi.restaurantId) === String(restaurantId);
  }).map(qsStripInternal_);

  const grouped = {};
  allItems.forEach(function (item) {
    if (!grouped[item.orderId]) grouped[item.orderId] = [];
    grouped[item.orderId].push(item);
  });

  return orders.map(function (o) {
    const copy = Object.assign({}, qsStripInternal_(o));
    copy.items = grouped[o.id] || [];
    return copy;
  });
}

/**
 * Customer places order via table QR token.
 * SECURITY:
 * - Prevents duplicate submissions using idempotencyKey inside ScriptLock.
 * - Looks up every item price directly from MenuItems sheet (NEVER trusts client prices or totals).
 * - Calculates subtotal, tax, service charge, and grand total on the server from Settings.
 * - Auto-deducts linked inventory and logs StockTransactions + AuditLogs.
 */
function qsHandlePlaceCustomerOrder_(payload) {
  return qsWithLock_(function () {
    const qrToken = qsRequireString_(payload.qrToken, 'QR token', 6, 120);
    const idempotencyKey = qsRequireString_(payload.idempotencyKey, 'Idempotency key', 8, 120);
    const customerName = String(payload.customerName || 'Table Guest').trim().slice(0, 80);
    const customerNotes = String(payload.customerNotes || '').trim().slice(0, 300);
    const requestedItems = payload.items;

    if (!Array.isArray(requestedItems) || requestedItems.length === 0) {
      throw { code: 'VALIDATION_ERROR', message: 'Order must contain at least one menu item.' };
    }
    if (requestedItems.length > 50) {
      throw { code: 'VALIDATION_ERROR', message: 'An order can contain at most 50 line items.' };
    }

    const tables = qsFindWhere_('Tables', function (t) {
      return String(t.qrToken) === qrToken && t.isActive;
    });
    if (tables.length === 0) {
      throw { code: 'NOT_FOUND', message: 'Invalid or inactive table QR code.' };
    }
    const table = tables[0];
    const restaurantId = table.restaurantId;
    const restaurant = qsFindById_('Restaurants', restaurantId);
    if (!restaurant || !restaurant.isActive) {
      throw { code: 'NOT_FOUND', message: 'Restaurant is currently inactive.' };
    }

    // Duplicate order prevention via idempotencyKey scoped to restaurant
    const existingDup = qsFindWhere_('Orders', function (o) {
      return String(o.restaurantId) === String(restaurantId) &&
        String(o.idempotencyKey) === idempotencyKey;
    });
    if (existingDup.length > 0) {
      return {
        duplicatePrevented: true,
        order: qsAttachItemsToOrders_(restaurantId, [existingDup[0]])[0],
      };
    }

    const menuItems = qsFindWhere_('MenuItems', function (m) {
      return String(m.restaurantId) === String(restaurantId);
    });
    const menuById = {};
    menuItems.forEach(function (m) {
      menuById[m.id] = m;
    });

    const categoriesById = {};
    qsFindWhere_('Categories', function (c) {
      return String(c.restaurantId) === String(restaurantId);
    }).forEach(function (c) {
      categoriesById[c.id] = c;
    });

    const validatedLines = [];
    let subtotal = 0;

    for (let i = 0; i < requestedItems.length; i++) {
      const req = requestedItems[i];
      const menuItemId = qsRequireString_(req.menuItemId, 'Menu item ID', 3, 60);
      const rawQty = qsRequireNumber_(req.quantity, 'Quantity', 1, 50);
      if (Math.floor(rawQty) !== rawQty) {
        throw { code: 'VALIDATION_ERROR', message: 'Quantity must be a whole number.' };
      }
      const quantity = rawQty;
      const item = menuById[menuItemId];

      if (!item) {
        throw { code: 'NOT_FOUND', message: 'Menu item not found: ' + menuItemId };
      }
      if (!item.isAvailable) {
        throw { code: 'CONFLICT', message: 'Menu item is currently unavailable: ' + item.name };
      }
      const parentCat = categoriesById[item.categoryId];
      if (parentCat && !parentCat.isActive) {
        throw { code: 'CONFLICT', message: 'Category is currently unavailable for: ' + item.name };
      }

      // Authoritative server-side pricing
      const unitPrice = qsRoundMoney_(item.price);
      const lineTotal = qsRoundMoney_(unitPrice * quantity);
      subtotal = qsRoundMoney_(subtotal + lineTotal);

      validatedLines.push({
        menuItem: item,
        quantity: quantity,
        unitPrice: unitPrice,
        lineTotal: lineTotal,
        notes: String(req.notes || '').trim().slice(0, 160),
      });
    }

    const settingsArr = qsFindWhere_('Settings', function (s) {
      return String(s.restaurantId) === String(restaurantId);
    });
    const settings = settingsArr.length > 0 ? settingsArr[0] : {
      taxRatePercent: 0,
      serviceChargePercent: 0,
      autoConfirmOrders: false,
    };

    const rawTax = Number(settings.taxRatePercent || 0);
    const rawSvc = Number(settings.serviceChargePercent || 0);
    const taxRate = isNaN(rawTax) ? 0 : Math.max(0, Math.min(50, rawTax));
    const serviceChargeRate = isNaN(rawSvc) ? 0 : Math.max(0, Math.min(50, rawSvc));
    const taxAmount = qsRoundMoney_(subtotal * (taxRate / 100));
    const serviceChargeAmount = qsRoundMoney_(subtotal * (serviceChargeRate / 100));
    const grandTotal = qsRoundMoney_(subtotal + taxAmount + serviceChargeAmount);

    const now = qsNowIso_();
    const orderId = qsGenerateId_('ord');
    const existingCodes = {};
    qsFindWhere_('Orders', function (o) {
      return String(o.restaurantId) === String(restaurantId);
    }).forEach(function (o) {
      existingCodes[String(o.orderCode).toUpperCase()] = true;
    });
    let orderCode = qsBuildOrderCode_();
    for (let attempt = 0; attempt < 10 && existingCodes[orderCode.toUpperCase()]; attempt++) {
      orderCode = qsBuildOrderCode_();
    }
    const initialStatus = settings.autoConfirmOrders ? 'CONFIRMED' : 'PENDING';

    const orderRow = qsInsertRow_('Orders', {
      id: orderId,
      restaurantId: restaurantId,
      orderCode: orderCode,
      tableId: table.id,
      tableNumber: table.tableNumber,
      customerName: customerName,
      customerNotes: customerNotes,
      status: initialStatus,
      paymentStatus: 'UNPAID',
      subtotal: subtotal,
      taxRate: taxRate,
      taxAmount: taxAmount,
      serviceChargeRate: serviceChargeRate,
      serviceChargeAmount: serviceChargeAmount,
      discountAmount: 0,
      grandTotal: grandTotal,
      idempotencyKey: idempotencyKey,
      kitchenStartedAt: '',
      kitchenReadyAt: '',
      createdAt: now,
      updatedAt: now,
    });

    const createdItems = [];
    validatedLines.forEach(function (line) {
      const oi = qsInsertRow_('OrderItems', {
        id: qsGenerateId_('oit'),
        restaurantId: restaurantId,
        orderId: orderId,
        menuItemId: line.menuItem.id,
        itemName: line.menuItem.name,
        unitPrice: line.unitPrice,
        quantity: line.quantity,
        lineTotal: line.lineTotal,
        notes: line.notes,
        createdAt: now,
      });
      createdItems.push(oi);

      // Deduct linked inventory if configured
      if (line.menuItem.inventoryItemId && Number(line.menuItem.inventoryUsagePerUnit) > 0) {
        qsDeductInventoryForOrder_(
          restaurantId,
          line.menuItem.inventoryItemId,
          line.quantity * Number(line.menuItem.inventoryUsagePerUnit),
          orderId,
          'ORDER_CUSTOMER'
        );
      }
    });

    qsUpdateRowById_('Tables', table.id, { status: 'OCCUPIED', updatedAt: now });
    qsLogAudit_(restaurantId, 'CUSTOMER', 'CUSTOMER', 'ORDER_PLACED', 'Order', orderId,
      'Order ' + orderCode + ' placed for Table ' + table.tableNumber + ' total=' + grandTotal,
      { itemCount: createdItems.length, grandTotal: grandTotal });

    orderRow.items = createdItems;
    return { duplicatePrevented: false, order: orderRow };
  });
}

/**
 * Customer polls order status using orderCode + qrToken (no cross-table leakage).
 */
function qsHandleGetCustomerOrderStatus_(payload) {
  const qrToken = qsRequireString_(payload.qrToken, 'QR token', 6, 120);
  const orderCode = qsRequireString_(payload.orderCode, 'Order code', 3, 40).toUpperCase();

  const tables = qsFindWhere_('Tables', function (t) {
    return String(t.qrToken) === qrToken && t.isActive;
  });
  if (tables.length === 0) {
    throw { code: 'NOT_FOUND', message: 'Invalid or inactive table QR token.' };
  }
  const table = tables[0];
  const restaurant = qsFindById_('Restaurants', table.restaurantId);
  if (!restaurant || !restaurant.isActive) {
    throw { code: 'NOT_FOUND', message: 'Restaurant is currently inactive.' };
  }

  const orders = qsFindWhere_('Orders', function (o) {
    return String(o.restaurantId) === String(table.restaurantId) &&
      String(o.tableId) === String(table.id) &&
      String(o.orderCode).toUpperCase() === orderCode;
  });
  if (orders.length === 0) {
    throw { code: 'NOT_FOUND', message: 'Order not found for this table.' };
  }

  return {
    order: qsAttachItemsToOrders_(table.restaurantId, [orders[0]])[0],
    polledAt: qsNowIso_(),
  };
}

function qsHandleListOrders_(ctx, payload) {
  const statusFilter = payload && payload.status ? String(payload.status).toUpperCase() : '';
  const orders = qsFindWhere_('Orders', function (o) {
    if (String(o.restaurantId) !== String(ctx.restaurantId)) return false;
    if (statusFilter && statusFilter !== 'ALL' && String(o.status) !== statusFilter) return false;
    return true;
  }).sort(function (a, b) {
    return String(b.createdAt).localeCompare(String(a.createdAt));
  });

  return qsAttachItemsToOrders_(ctx.restaurantId, orders);
}

function qsHandleUpdateOrderStatus_(ctx, payload) {
  qsRequireRoles_(ctx, [QS_ROLES.OWNER, QS_ROLES.MANAGER, QS_ROLES.CASHIER, QS_ROLES.KITCHEN, QS_ROLES.STAFF]);
  return qsWithLock_(function () {
    const orderId = qsRequireString_(payload.id, 'Order ID', 3, 60);
    const nextStatus = qsRequireString_(payload.status, 'Order status', 3, 30).toUpperCase();

    if (QS_ORDER_STATUSES.indexOf(nextStatus) === -1) {
      throw { code: 'VALIDATION_ERROR', message: 'Invalid order status: ' + nextStatus };
    }

    const existing = qsFindById_('Orders', orderId);
    if (!existing) throw { code: 'NOT_FOUND', message: 'Order not found.' };
    qsAssertRestaurantAccess_(ctx, existing.restaurantId);

    const allowedNext = QS_ORDER_TRANSITIONS[existing.status] || [];
    if (allowedNext.indexOf(nextStatus) === -1) {
      throw {
        code: 'INVALID_TRANSITION',
        message: 'Cannot transition order from ' + existing.status + ' to ' + nextStatus + '.',
      };
    }

    if (nextStatus === 'CANCELLED') {
      if ([QS_ROLES.OWNER, QS_ROLES.MANAGER, QS_ROLES.SUPER_ADMIN].indexOf(ctx.role) === -1) {
        throw { code: 'FORBIDDEN', message: 'Only Owner or Manager can cancel orders.' };
      }
      if (String(existing.paymentStatus) === 'PAID') {
        throw { code: 'CONFLICT', message: 'Cannot cancel a paid order without processing a refund first.' };
      }
    }
    if (nextStatus === 'COMPLETED') {
      if ([QS_ROLES.OWNER, QS_ROLES.MANAGER, QS_ROLES.CASHIER, QS_ROLES.SUPER_ADMIN].indexOf(ctx.role) === -1) {
        throw { code: 'FORBIDDEN', message: 'Only Owner, Manager, or Cashier can mark an order completed.' };
      }
      if (String(existing.paymentStatus) !== 'PAID') {
        throw { code: 'CONFLICT', message: 'Record full payment in Billing before marking an order completed.' };
      }
    }

    const now = qsNowIso_();
    const updates = { status: nextStatus, updatedAt: now };
    if (nextStatus === 'PREPARING' && !existing.kitchenStartedAt) updates.kitchenStartedAt = now;
    if (nextStatus === 'READY' && !existing.kitchenReadyAt) updates.kitchenReadyAt = now;

    const updated = qsUpdateRowById_('Orders', orderId, updates);

    // Free table if cancelling leaves no other active unpaid orders at the table
    if (nextStatus === 'CANCELLED' && existing.tableId) {
      const otherOpen = qsFindWhere_('Orders', function (o) {
        return String(o.restaurantId) === String(ctx.restaurantId) &&
          String(o.tableId) === String(existing.tableId) &&
          String(o.id) !== orderId &&
          String(o.paymentStatus) !== 'PAID' &&
          String(o.status) !== 'CANCELLED';
      });
      if (otherOpen.length === 0) {
        qsUpdateRowById_('Tables', existing.tableId, { status: 'AVAILABLE', updatedAt: now });
      }
    }

    qsLogAudit_(ctx.restaurantId, ctx.userId, ctx.role, 'ORDER_STATUS_UPDATED', 'Order', orderId,
      'Order ' + existing.orderCode + ' moved ' + existing.status + ' -> ' + nextStatus,
      { from: existing.status, to: nextStatus });

    return qsAttachItemsToOrders_(ctx.restaurantId, [updated])[0];
  });
}

// >>>>> FILE: 08_KitchenService.gs <<<<<
/**
 * QUICK SERVE QR — Google Apps Script V8 Backend
 * Module 08: Kitchen Display System (KDS) Operations
 */

function qsHandleGetKitchenQueue_(ctx) {
  qsRequireRoles_(ctx, [QS_ROLES.OWNER, QS_ROLES.MANAGER, QS_ROLES.KITCHEN, QS_ROLES.STAFF]);
  const activeStatuses = ['PENDING', 'CONFIRMED', 'PREPARING', 'READY'];
  const orders = qsFindWhere_('Orders', function (o) {
    return String(o.restaurantId) === String(ctx.restaurantId) &&
      activeStatuses.indexOf(String(o.status)) !== -1;
  }).sort(function (a, b) {
    // Oldest active ticket first for FIFO kitchen fulfillment
    return String(a.createdAt).localeCompare(String(b.createdAt));
  });

  const enriched = qsAttachItemsToOrders_(ctx.restaurantId, orders);
  const nowMs = Date.now();
  return {
    syncedAt: qsNowIso_(),
    tickets: enriched.map(function (order) {
      const createdMs = new Date(order.createdAt).getTime();
      const elapsedMinutes = isNaN(createdMs) ? 0 : Math.max(0, Math.floor((nowMs - createdMs) / 60000));
      return Object.assign({}, order, { elapsedMinutes: elapsedMinutes });
    }),
  };
}

function qsHandleKitchenAdvanceOrder_(ctx, payload) {
  qsRequireRoles_(ctx, [QS_ROLES.OWNER, QS_ROLES.MANAGER, QS_ROLES.KITCHEN]);
  const orderId = qsRequireString_(payload.id, 'Order ID', 3, 60);
  const existing = qsFindById_('Orders', orderId);
  if (!existing) throw { code: 'NOT_FOUND', message: 'Order ticket not found.' };
  qsAssertRestaurantAccess_(ctx, existing.restaurantId);

  const nextMap = {
    PENDING: 'CONFIRMED',
    CONFIRMED: 'PREPARING',
    PREPARING: 'READY',
    READY: 'SERVED',
  };
  const nextStatus = payload.nextStatus
    ? String(payload.nextStatus).toUpperCase()
    : nextMap[existing.status];

  if (!nextStatus) {
    throw { code: 'INVALID_TRANSITION', message: 'Ticket is already in terminal kitchen state: ' + existing.status };
  }
  return qsHandleUpdateOrderStatus_(ctx, { id: orderId, status: nextStatus });
}

// >>>>> FILE: 09_BillingService.gs <<<<<
/**
 * QUICK SERVE QR — Google Apps Script V8 Backend
 * Module 09: Billing, Payment Recording & Settlement
 */

function qsHandleListPayments_(ctx) {
  qsRequireRoles_(ctx, [QS_ROLES.OWNER, QS_ROLES.MANAGER, QS_ROLES.CASHIER]);
  return qsFindWhere_('Payments', function (p) {
    return String(p.restaurantId) === String(ctx.restaurantId);
  })
    .map(qsStripInternal_)
    .sort(function (a, b) {
      return String(b.paidAt || b.createdAt).localeCompare(String(a.paidAt || a.createdAt));
    });
}

function qsHandleRecordPayment_(ctx, payload) {
  qsRequireRoles_(ctx, [QS_ROLES.OWNER, QS_ROLES.MANAGER, QS_ROLES.CASHIER]);
  return qsWithLock_(function () {
    const orderId = qsRequireString_(payload.orderId, 'Order ID', 3, 60);
    const method = qsRequireString_(payload.method, 'Payment method', 2, 20).toUpperCase();
    const idempotencyKey = qsRequireString_(
      payload.idempotencyKey !== undefined && String(payload.idempotencyKey).trim()
        ? String(payload.idempotencyKey).trim()
        : qsGenerateId_('payk'),
      'Idempotency key',
      4,
      120
    );
    const reference = String(payload.reference || '').trim().slice(0, 120);

    if (QS_PAYMENT_METHODS.indexOf(method) === -1) {
      throw { code: 'VALIDATION_ERROR', message: 'Invalid payment method: ' + method };
    }
    if (payload.confirmed === false) {
      throw {
        code: 'VALIDATION_ERROR',
        message: 'Confirm payment receipt before marking this order as paid.',
      };
    }

    const order = qsFindById_('Orders', orderId);
    if (!order) throw { code: 'NOT_FOUND', message: 'Order not found.' };
    qsAssertRestaurantAccess_(ctx, order.restaurantId);

    if (order.status === 'CANCELLED') {
      throw { code: 'CONFLICT', message: 'Cannot record payment for a cancelled order.' };
    }

    // Prevent duplicate payment submission (supports both canonical Payments.idempotencyKey column
    // and legacy live Payments sheets missing that column without modifying existing columns)
    const idemStoreKey = 'PAY_IDEM_' + qsSha256Hex_(String(ctx.restaurantId) + ':' + idempotencyKey).slice(0, 32);
    let storedIdem = null;
    try {
      const rawIdem = CacheService.getScriptCache().get(idemStoreKey) ||
        PropertiesService.getScriptProperties().getProperty(idemStoreKey);
      if (rawIdem) storedIdem = JSON.parse(rawIdem);
    } catch (e) {
      storedIdem = null;
    }

    const dupPay = qsFindWhere_('Payments', function (p) {
      return String(p.restaurantId) === String(ctx.restaurantId) &&
        String(p.idempotencyKey) === idempotencyKey;
    });
    const matchedPayment = dupPay.length > 0
      ? dupPay[0]
      : (storedIdem && storedIdem.paymentId ? qsFindById_('Payments', storedIdem.paymentId) : null);
    const matchedOrderId = matchedPayment
      ? String(matchedPayment.orderId)
      : (storedIdem && storedIdem.orderId ? String(storedIdem.orderId) : '');

    if (matchedPayment || matchedOrderId) {
      if (matchedOrderId !== orderId) {
        throw { code: 'CONFLICT', message: 'Payment idempotency key was already used for another order.' };
      }
      const paidNow = qsFindWhere_('Payments', function (p) {
        return String(p.restaurantId) === String(ctx.restaurantId) &&
          String(p.orderId) === orderId &&
          String(p.status) === 'PAID';
      }).reduce(function (sum, p) {
        return qsRoundMoney_(sum + Number(p.amount || 0));
      }, 0);
      const remNow = Math.max(0, qsRoundMoney_(Number(order.grandTotal) - paidNow));
      return {
        duplicatePrevented: true,
        payment: qsStripInternal_(matchedPayment || {}),
        remainingBalance: remNow,
        fullyPaid: remNow <= 0,
      };
    }

    const existingPayments = qsFindWhere_('Payments', function (p) {
      return String(p.restaurantId) === String(ctx.restaurantId) &&
        String(p.orderId) === orderId &&
        String(p.status) === 'PAID';
    });
    const alreadyPaid = existingPayments.reduce(function (sum, p) {
      return qsRoundMoney_(sum + Number(p.amount || 0));
    }, 0);

    const remainingBalance = qsRoundMoney_(Number(order.grandTotal) - alreadyPaid);
    if (remainingBalance <= 0) {
      throw { code: 'CONFLICT', message: 'Order is already fully paid.' };
    }

    // Server validates amount against remaining balance
    const amount = payload.amount !== undefined
      ? qsRoundMoney_(qsRequireNumber_(payload.amount, 'Payment amount', 0.01, remainingBalance))
      : remainingBalance;

    const now = qsNowIso_();
    const payment = qsInsertRow_('Payments', {
      id: qsGenerateId_('pay'),
      restaurantId: ctx.restaurantId,
      orderId: orderId,
      orderCode: order.orderCode,
      amount: amount,
      method: method,
      reference: reference,
      status: 'PAID',
      idempotencyKey: idempotencyKey,
      processedByUserId: ctx.userId,
      paidAt: now,
      createdAt: now,
    });

    try {
      const idemVal = JSON.stringify({ paymentId: payment.id, orderId: orderId, createdAt: now });
      CacheService.getScriptCache().put(idemStoreKey, idemVal, 21600);
      PropertiesService.getScriptProperties().setProperty(idemStoreKey, idemVal);
    } catch (e) {
      Logger.log('Payment idempotency store warning: ' + e);
    }

    const newPaidTotal = qsRoundMoney_(alreadyPaid + amount);
    const isFullyPaid = newPaidTotal >= qsRoundMoney_(Number(order.grandTotal));

    const orderUpdates = {
      paymentStatus: isFullyPaid ? 'PAID' : 'PARTIAL',
      updatedAt: now,
    };
    if (isFullyPaid && ['READY', 'SERVED', 'CONFIRMED', 'PENDING', 'PREPARING'].indexOf(order.status) !== -1) {
      orderUpdates.status = 'COMPLETED';
    }
    qsUpdateRowById_('Orders', orderId, orderUpdates);

    // Free table if no other active unpaid orders remain at this table
    if (isFullyPaid && order.tableId) {
      const otherOpen = qsFindWhere_('Orders', function (o) {
        return String(o.restaurantId) === String(ctx.restaurantId) &&
          String(o.tableId) === String(order.tableId) &&
          String(o.id) !== orderId &&
          String(o.paymentStatus) !== 'PAID' &&
          String(o.status) !== 'CANCELLED';
      });
      if (otherOpen.length === 0) {
        qsUpdateRowById_('Tables', order.tableId, { status: 'AVAILABLE', updatedAt: now });
      }
    }

    qsLogAudit_(ctx.restaurantId, ctx.userId, ctx.role, 'PAYMENT_RECORDED', 'Payment', payment.id,
      'Recorded ' + method + ' payment of ' + amount + ' for order ' + order.orderCode,
      { orderId: orderId, method: method, amount: amount, fullyPaid: isFullyPaid });

    return {
      duplicatePrevented: false,
      payment: payment,
      remainingBalance: qsRoundMoney_(Number(order.grandTotal) - newPaidTotal),
      fullyPaid: isFullyPaid,
    };
  });
}

// >>>>> FILE: 10_InventoryService.gs <<<<<
/**
 * QUICK SERVE QR — Google Apps Script V8 Backend
 * Module 10: Inventory Management & Stock Transactions Ledger
 */

function qsHandleListInventory_(ctx) {
  qsRequireRoles_(ctx, [QS_ROLES.OWNER, QS_ROLES.MANAGER, QS_ROLES.KITCHEN]);
  return qsFindWhere_('Inventory', function (inv) {
    return String(inv.restaurantId) === String(ctx.restaurantId);
  }).map(function (inv) {
    const clean = qsStripInternal_(inv);
    clean.isLowStock = Number(clean.currentStock) <= Number(clean.reorderLevel);
    return clean;
  });
}

function qsHandleCreateInventoryItem_(ctx, payload) {
  qsRequireRoles_(ctx, [QS_ROLES.OWNER, QS_ROLES.MANAGER]);
  return qsWithLock_(function () {
    const sku = qsRequireString_(payload.sku, 'SKU', 2, 40).toUpperCase();
    const name = qsRequireString_(payload.name, 'Item name', 2, 120);
    const unit = qsRequireString_(payload.unit, 'Unit', 1, 24);
    const currentStock = qsRequireNumber_(payload.currentStock !== undefined ? payload.currentStock : 0, 'Initial stock', 0, 1000000);
    const reorderLevel = qsRequireNumber_(payload.reorderLevel !== undefined ? payload.reorderLevel : 5, 'Reorder level', 0, 1000000);
    const unitCost = qsRoundMoney_(qsRequireNumber_(payload.unitCost !== undefined ? payload.unitCost : 0, 'Unit cost', 0, 100000));

    const dupSku = qsFindWhere_('Inventory', function (inv) {
      return String(inv.restaurantId) === String(ctx.restaurantId) &&
        String(inv.sku).toUpperCase() === sku;
    });
    if (dupSku.length > 0) {
      throw { code: 'CONFLICT', message: 'Inventory SKU ' + sku + ' already exists.' };
    }

    const now = qsNowIso_();
    const item = qsInsertRow_('Inventory', {
      id: qsGenerateId_('inv'),
      restaurantId: ctx.restaurantId,
      sku: sku,
      name: name,
      unit: unit,
      currentStock: currentStock,
      reorderLevel: reorderLevel,
      unitCost: unitCost,
      supplier: String(payload.supplier || '').trim().slice(0, 120),
      updatedAt: now,
      createdAt: now,
    });

    if (currentStock > 0) {
      qsInsertRow_('StockTransactions', {
        id: qsGenerateId_('stx'),
        restaurantId: ctx.restaurantId,
        inventoryId: item.id,
        itemName: item.name,
        type: 'IN',
        quantityChange: currentStock,
        previousStock: 0,
        newStock: currentStock,
        reason: 'Initial stock balance',
        referenceOrderId: '',
        performedByUserId: ctx.userId,
        createdAt: now,
      });
    }

    qsLogAudit_(ctx.restaurantId, ctx.userId, ctx.role, 'INVENTORY_CREATED', 'Inventory', item.id,
      'Added inventory item ' + name + ' (' + sku + ')', { currentStock: currentStock });
    return Object.assign({}, item, { isLowStock: currentStock <= reorderLevel });
  });
}

function qsHandleAdjustStock_(ctx, payload) {
  qsRequireRoles_(ctx, [QS_ROLES.OWNER, QS_ROLES.MANAGER, QS_ROLES.KITCHEN]);
  return qsWithLock_(function () {
    const inventoryId = qsRequireString_(payload.inventoryId, 'Inventory ID', 3, 60);
    const type = qsRequireString_(payload.type, 'Transaction type', 2, 20).toUpperCase();
    const quantity = qsRequireNumber_(payload.quantity, 'Quantity', 0.01, 100000);
    const reason = qsRequireString_(payload.reason || 'Manual stock update', 'Reason', 2, 200);

    if (QS_STOCK_TX_TYPES.indexOf(type) === -1) {
      throw { code: 'VALIDATION_ERROR', message: 'Invalid stock transaction type: ' + type };
    }

    const existing = qsFindById_('Inventory', inventoryId);
    if (!existing) throw { code: 'NOT_FOUND', message: 'Inventory item not found.' };
    qsAssertRestaurantAccess_(ctx, existing.restaurantId);

    const prev = Number(existing.currentStock || 0);
    let delta = quantity;
    if (type === 'OUT' || type === 'WASTE') {
      delta = -Math.abs(quantity);
    } else if (type === 'ADJUSTMENT') {
      delta = qsRoundMoney_(quantity - prev);
    }
    const next = Math.max(0, qsRoundMoney_(prev + delta));
    const now = qsNowIso_();

    const updated = qsUpdateRowById_('Inventory', inventoryId, {
      currentStock: next,
      updatedAt: now,
    });

    const tx = qsInsertRow_('StockTransactions', {
      id: qsGenerateId_('stx'),
      restaurantId: ctx.restaurantId,
      inventoryId: inventoryId,
      itemName: existing.name,
      type: type,
      quantityChange: qsRoundMoney_(next - prev),
      previousStock: prev,
      newStock: next,
      reason: reason,
      referenceOrderId: '',
      performedByUserId: ctx.userId,
      createdAt: now,
    });

    qsLogAudit_(ctx.restaurantId, ctx.userId, ctx.role, 'STOCK_ADJUSTED', 'Inventory', inventoryId,
      'Adjusted ' + existing.name + ' (' + type + ') ' + prev + ' -> ' + next, { reason: reason });

    return {
      item: Object.assign({}, updated, { isLowStock: next <= Number(updated.reorderLevel) }),
      transaction: tx,
    };
  });
}

function qsDeductInventoryForOrder_(restaurantId, inventoryId, qtyUsed, orderId, actorId) {
  const existing = qsFindById_('Inventory', inventoryId);
  if (!existing || String(existing.restaurantId) !== String(restaurantId)) return;
  const prev = Number(existing.currentStock || 0);
  const next = Math.max(0, qsRoundMoney_(prev - qtyUsed));
  const now = qsNowIso_();

  qsUpdateRowById_('Inventory', inventoryId, { currentStock: next, updatedAt: now });
  qsInsertRow_('StockTransactions', {
    id: qsGenerateId_('stx'),
    restaurantId: restaurantId,
    inventoryId: inventoryId,
    itemName: existing.name,
    type: 'OUT',
    quantityChange: qsRoundMoney_(next - prev),
    previousStock: prev,
    newStock: next,
    reason: 'Order consumption',
    referenceOrderId: orderId,
    performedByUserId: actorId || 'SYSTEM',
    createdAt: now,
  });
}

function qsHandleListStockTransactions_(ctx) {
  qsRequireRoles_(ctx, [QS_ROLES.OWNER, QS_ROLES.MANAGER, QS_ROLES.KITCHEN]);
  return qsFindWhere_('StockTransactions', function (t) {
    return String(t.restaurantId) === String(ctx.restaurantId);
  })
    .map(qsStripInternal_)
    .sort(function (a, b) {
      return String(b.createdAt).localeCompare(String(a.createdAt));
    })
    .slice(0, 150);
}

// >>>>> FILE: 11_ReportsService.gs <<<<<
/**
 * QUICK SERVE QR — Google Apps Script V8 Backend
 * Module 11: Reports, Analytics, Settings & AuditLogs Queries
 */

function qsHandleGetReports_(ctx, payload) {
  qsRequireRoles_(ctx, [QS_ROLES.OWNER, QS_ROLES.MANAGER]);
  const fromIso = payload && payload.fromDate ? String(payload.fromDate) : '';
  const toIso = payload && payload.toDate ? String(payload.toDate) : '';

  const orders = qsFindWhere_('Orders', function (o) {
    if (String(o.restaurantId) !== String(ctx.restaurantId)) return false;
    if (fromIso && String(o.createdAt) < fromIso) return false;
    if (toIso && String(o.createdAt) > toIso) return false;
    return true;
  });

  const nonCancelled = orders.filter(function (o) {
    return String(o.status) !== 'CANCELLED';
  });

  const grossRevenue = qsRoundMoney_(nonCancelled.reduce(function (s, o) {
    return s + Number(o.grandTotal || 0);
  }, 0));
  const totalTax = qsRoundMoney_(nonCancelled.reduce(function (s, o) {
    return s + Number(o.taxAmount || 0);
  }, 0));
  const netSales = qsRoundMoney_(nonCancelled.reduce(function (s, o) {
    return s + Number(o.subtotal || 0);
  }, 0));

  const orderCount = nonCancelled.length;
  const averageOrderValue = orderCount > 0 ? qsRoundMoney_(grossRevenue / orderCount) : 0;

  const statusBreakdown = {};
  orders.forEach(function (o) {
    statusBreakdown[o.status] = (statusBreakdown[o.status] || 0) + 1;
  });

  const payments = qsFindWhere_('Payments', function (p) {
    if (String(p.restaurantId) !== String(ctx.restaurantId)) return false;
    if (String(p.status) !== 'PAID') return false;
    if (fromIso && String(p.paidAt) < fromIso) return false;
    if (toIso && String(p.paidAt) > toIso) return false;
    return true;
  });

  const paymentMethodTotals = { CASH: 0, CARD: 0, UPI: 0, SPLIT: 0 };
  let collectedTotal = 0;
  payments.forEach(function (p) {
    const amt = Number(p.amount || 0);
    collectedTotal = qsRoundMoney_(collectedTotal + amt);
    paymentMethodTotals[p.method] = qsRoundMoney_((paymentMethodTotals[p.method] || 0) + amt);
  });

  const validOrderIds = {};
  nonCancelled.forEach(function (o) {
    validOrderIds[o.id] = true;
  });

  const orderItems = qsFindWhere_('OrderItems', function (oi) {
    return String(oi.restaurantId) === String(ctx.restaurantId) && Boolean(validOrderIds[oi.orderId]);
  });

  const itemAgg = {};
  orderItems.forEach(function (oi) {
    if (!itemAgg[oi.menuItemId]) {
      itemAgg[oi.menuItemId] = {
        menuItemId: oi.menuItemId,
        itemName: oi.itemName,
        quantitySold: 0,
        revenue: 0,
      };
    }
    itemAgg[oi.menuItemId].quantitySold += Number(oi.quantity || 0);
    itemAgg[oi.menuItemId].revenue = qsRoundMoney_(itemAgg[oi.menuItemId].revenue + Number(oi.lineTotal || 0));
  });

  const topItems = Object.keys(itemAgg)
    .map(function (k) { return itemAgg[k]; })
    .sort(function (a, b) { return b.revenue - a.revenue; })
    .slice(0, 8);

  const lowStockItems = qsFindWhere_('Inventory', function (inv) {
    return String(inv.restaurantId) === String(ctx.restaurantId) &&
      Number(inv.currentStock) <= Number(inv.reorderLevel);
  }).map(qsStripInternal_);

  return {
    generatedAt: qsNowIso_(),
    summary: {
      grossRevenue: grossRevenue,
      netSales: netSales,
      totalTax: totalTax,
      collectedPayments: collectedTotal,
      orderCount: orderCount,
      cancelledCount: orders.length - nonCancelled.length,
      averageOrderValue: averageOrderValue,
    },
    statusBreakdown: statusBreakdown,
    paymentMethodTotals: paymentMethodTotals,
    topItems: topItems,
    lowStockCount: lowStockItems.length,
    lowStockItems: lowStockItems,
  };
}

function qsHandleGetSettings_(ctx) {
  const arr = qsFindWhere_('Settings', function (s) {
    return String(s.restaurantId) === String(ctx.restaurantId);
  });
  if (arr.length > 0) return qsStripInternal_(arr[0]);
  const restaurant = qsFindById_('Restaurants', ctx.restaurantId);
  const codeSymbolMap = { INR: '₹', USD: '$', EUR: '€', GBP: '£' };
  const fallbackSymbol = codeSymbolMap[String((restaurant && restaurant.currency) || 'INR').toUpperCase()] || '₹';
  return {
    restaurantId: ctx.restaurantId,
    taxRatePercent: 8.5,
    serviceChargePercent: 5,
    currencySymbol: fallbackSymbol,
    autoConfirmOrders: false,
    kitchenAlertMinutes: 15,
    receiptFooter: 'Thank you for dining with us.',
  };
}

function qsHandleUpdateSettings_(ctx, payload) {
  qsRequireRoles_(ctx, [QS_ROLES.OWNER, QS_ROLES.MANAGER]);
  return qsWithLock_(function () {
    const arr = qsFindWhere_('Settings', function (s) {
      return String(s.restaurantId) === String(ctx.restaurantId);
    });
    const now = qsNowIso_();
    const updates = {
      taxRatePercent: qsRequireNumber_(payload.taxRatePercent, 'Tax rate %', 0, 50),
      serviceChargePercent: qsRequireNumber_(payload.serviceChargePercent, 'Service charge %', 0, 50),
      currencySymbol: qsRequireString_(payload.currencySymbol || '₹', 'Currency symbol', 1, 5),
      autoConfirmOrders: Boolean(payload.autoConfirmOrders),
      kitchenAlertMinutes: qsRequireNumber_(payload.kitchenAlertMinutes || 15, 'Kitchen alert minutes', 1, 120),
      receiptFooter: String(payload.receiptFooter || '').trim().slice(0, 240),
      updatedAt: now,
    };

    let result;
    if (arr.length > 0) {
      result = qsUpdateRowById_('Settings', arr[0].id, updates);
    } else {
      result = qsInsertRow_('Settings', Object.assign({
        id: qsGenerateId_('set'),
        restaurantId: ctx.restaurantId,
      }, updates));
    }

    if (payload.currency) {
      const nextCode = String(payload.currency).trim().toUpperCase().slice(0, 6);
      if (nextCode) {
        qsUpdateRowById_('Restaurants', ctx.restaurantId, { currency: nextCode, updatedAt: now });
      }
    }

    qsLogAudit_(ctx.restaurantId, ctx.userId, ctx.role, 'SETTINGS_UPDATED', 'Settings', result.id,
      'Updated tax/service/kitchen settings', updates);
    return result;
  });
}

function qsHandleListAuditLogs_(ctx) {
  qsRequireRoles_(ctx, [QS_ROLES.OWNER, QS_ROLES.MANAGER]);
  return qsFindWhere_('AuditLogs', function (a) {
    return String(a.restaurantId) === String(ctx.restaurantId);
  })
    .map(qsStripInternal_)
    .sort(function (a, b) {
      return String(b.createdAt).localeCompare(String(a.createdAt));
    })
    .slice(0, 200);
}

// >>>>> FILE: 12_DriveService.gs <<<<<
/**
 * QUICK SERVE QR — Google Apps Script V8 Backend
 * Module 12: Google Drive Image Upload & Retrieval
 */

function qsGetOrCreateRestaurantDriveFolder_(restaurantId) {
  const rootName = 'QuickServeQR_Uploads';
  let rootFolder;
  const savedRootId = qsGetProp_('DRIVE_FOLDER_ID');
  if (savedRootId) {
    try {
      rootFolder = DriveApp.getFolderById(savedRootId);
    } catch (e) {
      rootFolder = null;
    }
  }
  if (!rootFolder) {
    const it = DriveApp.getFoldersByName(rootName);
    rootFolder = it.hasNext() ? it.next() : DriveApp.createFolder(rootName);
    qsSetProp_('DRIVE_FOLDER_ID', rootFolder.getId());
  }

  const subName = 'restaurant_' + String(restaurantId).replace(/[^a-zA-Z0-9_-]/g, '');
  const subIt = rootFolder.getFoldersByName(subName);
  return subIt.hasNext() ? subIt.next() : rootFolder.createFolder(subName);
}

/**
 * Uploads a base64-encoded image to the restaurant's isolated Google Drive folder.
 * Enforces strict MIME allowlist and 3MB size limit.
 */
function qsHandleUploadDriveImage_(ctx, payload) {
  qsRequireRoles_(ctx, [QS_ROLES.OWNER, QS_ROLES.MANAGER]);
  const allowedMimes = ['image/jpeg', 'image/png', 'image/webp'];
  const mimeType = qsRequireString_(payload.mimeType, 'MIME type', 5, 40).toLowerCase();
  if (allowedMimes.indexOf(mimeType) === -1) {
    throw { code: 'VALIDATION_ERROR', message: 'Only JPEG, PNG, and WebP images are permitted.' };
  }

  const rawBase64 = String(payload.base64Data || '').replace(/^data:image\/[a-zA-Z0-9+.-]+;base64,/, '');
  if (!rawBase64 || rawBase64.length < 32) {
    throw { code: 'VALIDATION_ERROR', message: 'Image payload is empty or invalid.' };
  }

  const decodedBytes = Utilities.base64Decode(rawBase64);
  if (decodedBytes.length > QS_MAX_UPLOAD_BYTES) {
    throw { code: 'VALIDATION_ERROR', message: 'Image exceeds 3 MB upload limit.' };
  }

  const ext = mimeType === 'image/png' ? 'png' : mimeType === 'image/webp' ? 'webp' : 'jpg';
  const safeBase = String(payload.fileName || 'menu-item')
    .replace(/\.[^/.]+$/, '')
    .replace(/[^a-zA-Z0-9_-]/g, '_')
    .slice(0, 40);
  const finalName = safeBase + '_' + Date.now() + '.' + ext;

  const folder = qsGetOrCreateRestaurantDriveFolder_(ctx.restaurantId);
  const blob = Utilities.newBlob(decodedBytes, mimeType, finalName);
  const file = folder.createFile(blob);
  file.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW);

  const fileId = file.getId();
  const viewUrl = 'https://lh3.googleusercontent.com/d/' + fileId + '=w1000';
  const thumbnailUrl = 'https://drive.google.com/thumbnail?id=' + fileId + '&sz=w600';

  qsLogAudit_(ctx.restaurantId, ctx.userId, ctx.role, 'DRIVE_IMAGE_UPLOADED', 'DriveFile', fileId,
    'Uploaded menu image ' + finalName, { mimeType: mimeType, bytes: decodedBytes.length });

  return {
    fileId: fileId,
    fileName: finalName,
    mimeType: mimeType,
    sizeBytes: decodedBytes.length,
    viewUrl: viewUrl,
    thumbnailUrl: thumbnailUrl,
  };
}

function qsHandleListDriveImages_(ctx) {
  qsRequireRoles_(ctx, [QS_ROLES.OWNER, QS_ROLES.MANAGER]);
  const folder = qsGetOrCreateRestaurantDriveFolder_(ctx.restaurantId);
  const files = folder.getFiles();
  const list = [];
  while (files.hasNext()) {
    const f = files.next();
    if (f.isTrashed()) continue;
    const id = f.getId();
    list.push({
      fileId: id,
      fileName: f.getName(),
      mimeType: f.getMimeType(),
      sizeBytes: f.getSize(),
      viewUrl: 'https://lh3.googleusercontent.com/d/' + id + '=w1000',
      thumbnailUrl: 'https://drive.google.com/thumbnail?id=' + id + '&sz=w600',
      createdAt: f.getDateCreated().toISOString(),
    });
  }
  return list;
}

function qsHandleDeleteDriveImage_(ctx, payload) {
  qsRequireRoles_(ctx, [QS_ROLES.OWNER, QS_ROLES.MANAGER]);
  const fileId = qsRequireString_(payload.fileId, 'Drive file ID', 10, 120);
  const folder = qsGetOrCreateRestaurantDriveFolder_(ctx.restaurantId);

  // Verify the file belongs to this restaurant's folder before trashing
  const file = DriveApp.getFileById(fileId);
  const parents = file.getParents();
  let belongsToRestaurant = false;
  while (parents.hasNext()) {
    if (parents.next().getId() === folder.getId()) {
      belongsToRestaurant = true;
      break;
    }
  }
  if (!belongsToRestaurant) {
    throw { code: 'FORBIDDEN', message: 'Cannot delete a Drive image outside your restaurant folder.' };
  }

  file.setTrashed(true);
  qsLogAudit_(ctx.restaurantId, ctx.userId, ctx.role, 'DRIVE_IMAGE_DELETED', 'DriveFile', fileId,
    'Trashed menu image ' + file.getName(), {});
  return { deleted: true, fileId: fileId };
}

// >>>>> FILE: 13_Router.gs <<<<<
/**
 * QUICK SERVE QR — Google Apps Script V8 Backend
 * Module 13: Web App Entrypoints (doGet & doPost) and Action Router
 */

/**
 * GET endpoint:
 * - ?qr=<TABLE_QR_TOKEN> routes to qsPublicGetMenu(e) and returns HtmlOutput
 *   (public mobile-first Customer QR Ordering Menu).
 * - ?action=public.getMenu&qrToken=<TOKEN> returns JSON for external API callers.
 * - Requests without a QR parameter return the existing safe health-check JSON.
 */
function doGet(e) {
  const params = (e && e.parameter) || {};
  const action = String(params.action || '').trim();
  const qrParam = String(
    params.qr !== undefined && params.qr !== null
      ? params.qr
      : (e && e.parameters && Array.isArray(e.parameters.qr) && e.parameters.qr.length > 0
          ? e.parameters.qr[0]
          : '')
  ).trim();

  try {
    // 1. Public Customer QR Menu HTML route: /exec?qr=TABLE_TOKEN
    if (qrParam && action !== 'public.getMenu') {
      return qsPublicGetMenu(e);
    }

    // 2. Explicit JSON API menu lookup: /exec?action=public.getMenu&qrToken=TABLE_TOKEN
    if (action === 'public.getMenu' && (params.qrToken || qrParam)) {
      return qsJsonResponse_(qsOk_(qsHandleGetPublicMenuByQr_({ qrToken: params.qrToken || qrParam })));
    }

    // 3. Health-check JSON for requests without a QR parameter
    const effectiveAction = action || 'health';
    if (effectiveAction === 'health') {
      const ss = qsGetSpreadsheet_();
      const existingSheetNames = ss.getSheets().map(function (s) { return s.getName(); });
      const requiredSheets = Object.keys(QS_SHEETS);
      const missingSheets = requiredSheets.filter(function (name) {
        return existingSheetNames.indexOf(name) === -1;
      });
      return qsJsonResponse_(qsOk_({
        service: 'Quick Serve QR Apps Script Backend',
        version: QS_APP_VERSION,
        runtime: 'Google Apps Script V8',
        spreadsheetReady: missingSheets.length === 0,
        requiredTables: requiredSheets.length,
        missingTables: missingSheets,
        publicQrMenuReady: true,
        serverTime: qsNowIso_(),
      }));
    }

    return qsJsonResponse_(qsErr_('Unsupported GET action. Use ?qr=<table_token> for Customer QR Menu or POST with JSON body.', 'METHOD_NOT_ALLOWED'));
  } catch (err) {
    if (qrParam && action !== 'public.getMenu') {
      return qsRenderPublicQrErrorHtml_('Unable to load the table menu right now. Please ask your server for assistance.');
    }
    return qsJsonResponse_(qsFormatError_(err));
  }
}

/**
 * POST endpoint handling all Quick Serve QR RPC actions.
 * Frontend sends Content-Type: text/plain;charset=utf-8 to bypass browser CORS preflight.
 */
function doPost(e) {
  try {
    const rawBody = e && e.postData && e.postData.contents ? e.postData.contents : '{}';
    let body;
    try {
      body = JSON.parse(rawBody);
    } catch (parseErr) {
      return qsJsonResponse_(qsErr_('Malformed JSON request payload.', 'INVALID_JSON'));
    }

    const action = String(body.action || '').trim();
    const token = body.token ? String(body.token) : '';
    const payload = body.payload && typeof body.payload === 'object' ? body.payload : {};

    if (!action) {
      return qsJsonResponse_(qsErr_('Missing required "action" field.', 'VALIDATION_ERROR'));
    }

    // Public unauthenticated endpoints
    switch (action) {
      case 'system.health':
        return qsJsonResponse_(qsOk_({
          service: 'Quick Serve QR Apps Script Backend',
          version: QS_APP_VERSION,
          serverTime: qsNowIso_(),
          tablesCount: Object.keys(QS_SHEETS).length,
        }));
      case 'auth.registerOwner':
        return qsJsonResponse_(qsOk_(qsHandleRegisterOwner_(payload)));
      case 'auth.login':
        return qsJsonResponse_(qsOk_(qsHandleLogin_(payload)));
      case 'public.getMenu':
        return qsJsonResponse_(qsOk_(qsHandleGetPublicMenuByQr_(payload)));
      case 'public.placeOrder':
        return qsJsonResponse_(qsOk_(qsHandlePlaceCustomerOrder_(payload)));
      case 'public.getOrderStatus':
        return qsJsonResponse_(qsOk_(qsHandleGetCustomerOrderStatus_(payload)));
    }

    // All remaining endpoints require a valid server-verified session token
    const ctx = qsRequireAuth_(token);
    const data = qsDispatchProtectedAction_(ctx, action, payload);
    return qsJsonResponse_(qsOk_(data));
  } catch (err) {
    return qsJsonResponse_(qsFormatError_(err));
  }
}

function qsDispatchProtectedAction_(ctx, action, payload) {
  switch (action) {
    // Auth & Staff
    case 'auth.logout':
      return qsHandleLogout_(ctx);
    case 'auth.me':
      return qsHandleGetMe_(ctx);
    case 'staff.list':
      return qsHandleListStaff_(ctx);
    case 'staff.create':
      return qsHandleCreateStaff_(ctx, payload);
    case 'staff.update':
      return qsHandleUpdateStaff_(ctx, payload);

    // Categories & Menu Items
    case 'categories.list':
      return qsHandleListCategories_(ctx);
    case 'categories.create':
      return qsHandleCreateCategory_(ctx, payload);
    case 'categories.update':
      return qsHandleUpdateCategory_(ctx, payload);
    case 'categories.delete':
      return qsHandleDeleteCategory_(ctx, payload);
    case 'menu.list':
      return qsHandleListMenuItems_(ctx);
    case 'menu.create':
      return qsHandleCreateMenuItem_(ctx, payload);
    case 'menu.update':
      return qsHandleUpdateMenuItem_(ctx, payload);
    case 'menu.delete':
      return qsHandleDeleteMenuItem_(ctx, payload);

    // Tables & QR
    case 'tables.list':
      return qsHandleListTables_(ctx);
    case 'tables.create':
      return qsHandleCreateTable_(ctx, payload);
    case 'tables.update':
      return qsHandleUpdateTable_(ctx, payload);
    case 'tables.regenerateQr':
      return qsHandleRegenerateTableQr_(ctx, payload);
    case 'tables.delete':
      return qsHandleDeleteTable_(ctx, payload);

    // Orders & Kitchen
    case 'orders.list':
      return qsHandleListOrders_(ctx, payload);
    case 'orders.updateStatus':
      return qsHandleUpdateOrderStatus_(ctx, payload);
    case 'kitchen.queue':
      return qsHandleGetKitchenQueue_(ctx);
    case 'kitchen.advance':
      return qsHandleKitchenAdvanceOrder_(ctx, payload);

    // Billing & Payments
    case 'payments.list':
      return qsHandleListPayments_(ctx);
    case 'payments.record':
      return qsHandleRecordPayment_(ctx, payload);

    // Inventory & Stock Transactions
    case 'inventory.list':
      return qsHandleListInventory_(ctx);
    case 'inventory.create':
      return qsHandleCreateInventoryItem_(ctx, payload);
    case 'inventory.adjust':
      return qsHandleAdjustStock_(ctx, payload);
    case 'inventory.transactions':
      return qsHandleListStockTransactions_(ctx);

    // Reports, Settings & AuditLogs
    case 'reports.summary':
      return qsHandleGetReports_(ctx, payload);
    case 'settings.get':
      return qsHandleGetSettings_(ctx);
    case 'settings.update':
      return qsHandleUpdateSettings_(ctx, payload);
    case 'audit.list':
      return qsHandleListAuditLogs_(ctx);

    // Google Drive Images
    case 'drive.uploadImage':
      return qsHandleUploadDriveImage_(ctx, payload);
    case 'drive.listImages':
      return qsHandleListDriveImages_(ctx);
    case 'drive.deleteImage':
      return qsHandleDeleteDriveImage_(ctx, payload);

    // Admin Database Verification
    case 'system.initDatabase':
      qsRequireRoles_(ctx, [QS_ROLES.OWNER]);
      return initializeDatabase();

    default:
      throw { code: 'NOT_FOUND', message: 'Unknown action: ' + action };
  }
}

function qsFormatError_(err) {
  if (err && typeof err === 'object' && err.code && err.message) {
    return qsErr_(err.message, err.code);
  }
  const msg = err && err.message ? err.message : String(err || 'Internal server error');
  return qsErr_(msg, 'INTERNAL_ERROR');
}

// >>>>> FILE: 14_PublicQrPage.gs <<<<<
/**
 * QUICK SERVE QR — Google Apps Script V8 Backend
 * Module 14: Public Mobile-First Customer QR Menu Portal (HtmlService)
 *
 * SECURITY BOUNDARY:
 * - Served directly from the Apps Script Web App URL (?qr=<TABLE_QR_TOKEN>)
 *   so customers can scan and order on mobile WITHOUT signing into Google AI Studio.
 * - Google Sheets remains 100% PRIVATE (Restricted to the deploying owner).
 * - Owner and Staff login / dashboard are NEVER rendered or exposed here.
 * - Every public entrypoint strictly validates the table QR token against the
 *   active Tables and Restaurants sheets on the server.
 */

/**
 * Public Web App HTML entrypoint routed from doGet(e) when ?qr=TABLE_TOKEN is present.
 * Validates the QR token against active Tables and Restaurants records before returning HtmlOutput.
 */
function qsPublicGetMenu(e) {
  let rawQrToken = '';
  if (typeof e === 'string') {
    rawQrToken = e.trim();
  } else if (e && e.parameter && e.parameter.qr !== undefined && e.parameter.qr !== null) {
    rawQrToken = String(e.parameter.qr).trim();
  } else if (e && e.parameters && Array.isArray(e.parameters.qr) && e.parameters.qr.length > 0) {
    rawQrToken = String(e.parameters.qr[0]).trim();
  }

  if (!rawQrToken) {
    return qsRenderPublicQrErrorHtml_('Missing table QR token.');
  }

  return qsRenderPublicCustomerQrPage_(rawQrToken);
}

/**
 * Public google.script.run entrypoint: reload validated menu JSON for a table QR token.
 */
function qsPublicGetMenuData(qrToken) {
  return qsHandleGetPublicMenuByQr_({ qrToken: qrToken });
}

/**
 * Public google.script.run entrypoint: place customer order with server-side pricing
 * and idempotency protection.
 */
function qsPublicPlaceOrder(payload) {
  return qsHandlePlaceCustomerOrder_(payload || {});
}

/**
 * Public google.script.run entrypoint: poll order status strictly scoped to qrToken + orderCode.
 */
function qsPublicGetOrderStatus(qrToken, orderCode) {
  return qsHandleGetCustomerOrderStatus_({
    qrToken: qrToken,
    orderCode: orderCode,
  });
}

function qsEscapeHtml_(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function qsSafeJsonForScript_(obj) {
  return JSON.stringify(obj)
    .replace(/</g, '\\u003c')
    .replace(/>/g, '\\u003e')
    .replace(/&/g, '\\u0026')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029');
}

function qsRenderPublicQrErrorHtml_(message) {
  const safeMsg = qsEscapeHtml_(message || 'This table QR link is invalid or no longer active.');
  const html = [
    '<!doctype html>',
    '<html lang="en">',
    '<head>',
    '<meta charset="utf-8">',
    '<meta name="viewport" content="width=device-width, initial-scale=1">',
    '<title>Table Menu Unavailable · Quick Serve QR</title>',
    '<style>',
    '*{box-sizing:border-box}body{margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;padding:24px;background:#fafaf9;color:#1c1917;font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif}',
    '.card{max-width:420px;width:100%;background:#fff;border:1px solid #e7e5e4;border-radius:16px;padding:32px 24px;text-align:center}',
    '.badge{display:inline-block;font-size:12px;font-weight:600;color:#b45309;background:#fffbeb;border:1px solid #fde68a;border-radius:999px;padding:4px 12px;margin-bottom:14px}',
    'h1{margin:0 0 10px;font-size:20px;line-height:1.3;color:#1c1917}',
    'p{margin:0;font-size:14px;line-height:1.5;color:#57534e}',
    '</style>',
    '</head>',
    '<body>',
    '<main class="card">',
    '<div class="badge">QR Token Validation</div>',
    '<h1>Table Menu Unavailable</h1>',
    '<p>' + safeMsg + '</p>',
    '<p style="margin-top:12px;font-size:13px;color:#78716c">Please scan the active QR code at your table or ask your server for assistance.</p>',
    '</main>',
    '</body>',
    '</html>',
  ].join('');

  return HtmlService.createHtmlOutput(html)
    .setTitle('Table Menu Unavailable · Quick Serve QR')
    .addMetaTag('viewport', 'width=device-width, initial-scale=1')
    .setXFrameOptionsMode(HtmlService.XFrameOptionsMode.DEFAULT);
}

/**
 * Validates the QR token on the backend and renders the standalone, public,
 * mobile-first Customer QR Ordering Web App via HtmlService.
 */
function qsRenderPublicCustomerQrPage_(rawQrToken) {
  let menuData;
  try {
    menuData = qsHandleGetPublicMenuByQr_({ qrToken: rawQrToken });
  } catch (err) {
    const msg = err && err.message ? err.message : 'Invalid or inactive table QR code.';
    return qsRenderPublicQrErrorHtml_(msg);
  }

  const pageTitle = menuData.restaurant.name + ' · Table ' + menuData.table.tableNumber;
  const bootstrapJson = qsSafeJsonForScript_(menuData);

  const html = [
    '<!doctype html>',
    '<html lang="en">',
    '<head>',
    '<meta charset="utf-8">',
    '<meta name="viewport" content="width=device-width, initial-scale=1">',
    '<title>' + qsEscapeHtml_(pageTitle) + '</title>',
    '<style>',
    ':root{--bg:#fafaf9;--surface:#ffffff;--border:#e7e5e4;--text:#1c1917;--muted:#57534e;--soft:#78716c;--brand:#115e59;--brand-dark:#134e4a;--brand-soft:#f0fdfa;--ok:#047857;--danger:#b91c1c;--danger-bg:#fef2f2;--danger-bd:#fecaca}',
    '*{box-sizing:border-box}',
    'body{margin:0;background:var(--bg);color:var(--text);font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,Helvetica,Arial,sans-serif;-webkit-font-smoothing:antialiased;padding-bottom:84px}',
    'header{position:sticky;top:0;z-index:20;background:var(--surface);border-bottom:1px solid var(--border)}',
    '.hdr-in{max-width:1040px;margin:0 auto;padding:12px 16px;display:flex;align-items:center;justify-content:space-between;gap:12px}',
    '.rest-name{font-size:17px;font-weight:700;letter-spacing:-0.01em;color:var(--text);line-height:1.25}',
    '.table-meta{font-size:12px;color:var(--muted);margin-top:2px}',
    '.table-pill{font-size:12px;font-weight:600;color:var(--brand);background:var(--brand-soft);border:1px solid #ccfbf1;padding:6px 10px;border-radius:8px;white-space:nowrap;flex-shrink:0}',
    '.wrap{max-width:1040px;margin:0 auto;padding:18px 14px;display:grid;grid-template-columns:1fr;gap:20px;align-items:start}',
    '@media(min-width:900px){.wrap{grid-template-columns:minmax(0,1fr) 340px;padding:24px 20px}body{padding-bottom:32px}.mobile-bar{display:none!important}.qty-btn{width:32px;height:32px}}',
    '.cats{display:flex;gap:8px;overflow-x:auto;padding-bottom:6px;-webkit-overflow-scrolling:touch;scrollbar-width:none;scroll-snap-type:x proximity}',
    '.cats::-webkit-scrollbar{display:none}',
    '.cat-btn{border:1px solid var(--border);background:var(--surface);color:#44403c;min-height:42px;padding:10px 16px;border-radius:10px;font-size:13px;font-weight:600;white-space:nowrap;cursor:pointer;flex-shrink:0;scroll-snap-align:start;touch-action:manipulation}',
    '.cat-btn.active{background:var(--brand);border-color:var(--brand);color:#fff}',
    '.grid{display:grid;grid-template-columns:1fr;gap:14px}',
    '@media(min-width:600px){.grid{grid-template-columns:repeat(2,minmax(0,1fr))}}',
    '.card{background:var(--surface);border:1px solid var(--border);border-radius:12px;overflow:hidden;display:flex;flex-direction:column;justify-content:space-between}',
    '.img-box{aspect-ratio:4/3;background:#f5f5f4;overflow:hidden;position:relative}',
    '.img-box img{width:100%;height:100%;object-fit:cover;display:block}',
    '.img-fallback{width:100%;height:100%;padding:18px;display:flex;flex-direction:column;justify-content:space-between;background:linear-gradient(135deg,#f5f5f4 0%,#fafaf9 55%,#f0fdfa 100%)}',
    '.fb-tag{font-size:11px;font-weight:600;color:var(--brand);letter-spacing:0.02em}',
    '.fb-title{font-size:18px;font-weight:700;color:#292524;line-height:1.25}',
    '.fb-sub{font-size:12px;color:var(--soft);margin-top:4px}',
    '.card-body{padding:14px 14px 10px}',
    '.card-top{display:flex;align-items:flex-start;justify-content:space-between;gap:10px}',
    '.dish-name{margin:0;font-size:15px;font-weight:700;color:var(--text);line-height:1.3}',
    '.price{font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:14px;font-weight:700;color:var(--text);white-space:nowrap}',
    '.dish-meta{font-size:12px;color:var(--soft);margin-top:4px}',
    '.dish-desc{font-size:13px;color:var(--muted);line-height:1.45;margin:8px 0 0}',
    '.card-foot{padding:10px 14px 14px;border-top:1px solid #f5f5f4}',
    '.btn-add{width:100%;min-height:44px;border:0;background:var(--brand-soft);color:var(--brand-dark);font-size:14px;font-weight:600;padding:10px 12px;border-radius:9px;cursor:pointer;touch-action:manipulation}',
    '.btn-add:active{background:#ccfbf1}',
    '.stepper{display:flex;align-items:center;justify-content:space-between;gap:8px}',
    '.stepper-lbl{font-size:12px;font-weight:600;color:var(--brand)}',
    '.stepper-ctl{display:inline-flex;align-items:center;gap:8px}',
    '.qty-btn{width:40px;height:40px;border-radius:8px;border:1px solid #d6d3d1;background:#fff;color:var(--text);font-size:18px;font-weight:700;cursor:pointer;touch-action:manipulation;display:inline-flex;align-items:center;justify-content:center}',
    '.qty-btn.plus{background:var(--brand);border-color:var(--brand);color:#fff}',
    '.btn-rem{border:0;background:transparent;color:#78716c;font-size:12px;font-weight:600;min-height:36px;padding:4px 8px;border-radius:6px;cursor:pointer;touch-action:manipulation}',
    '.btn-rem:hover{color:#b91c1c;background:#fef2f2}',
    '.qty-val{font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:14px;font-weight:700;min-width:22px;text-align:center}',
    '.sold-out{font-size:12px;font-weight:600;color:#a8a29e;padding:6px 0}',
    '.panel{background:var(--surface);border:1px solid var(--border);border-radius:12px;padding:16px}',
    '.cart-hdr{display:flex;align-items:center;justify-content:space-between;padding-bottom:12px;border-bottom:1px solid var(--border);margin-bottom:12px}',
    '.cart-title{margin:0;font-size:16px;font-weight:700}',
    '.cart-cnt{font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:12px;color:var(--soft)}',
    '.cart-line{padding:10px 0;border-bottom:1px solid #f5f5f4;font-size:13px}',
    '.cart-line-top{display:flex;justify-content:space-between;align-items:flex-start;gap:10px}',
    '.cart-line-ctl{display:flex;justify-content:space-between;align-items:center;gap:8px;margin-top:8px}',
    '.cart-sub{font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:11px;color:var(--soft);margin-top:2px}',
    '.totals{margin-top:12px;padding-top:10px;border-top:1px solid var(--border);font-size:13px;color:var(--muted)}',
    '.tot-row{display:flex;justify-content:space-between;margin-bottom:6px}',
    '.tot-grand{display:flex;justify-content:space-between;padding-top:8px;margin-top:8px;border-top:1px solid var(--border);font-size:15px;font-weight:700;color:var(--text)}',
    '.mono{font-family:ui-monospace,SFMono-Regular,Menlo,monospace}',
    '.field{margin-top:12px}',
    '.field label{display:block;font-size:12px;font-weight:600;color:#44403c;margin-bottom:4px}',
    '.field input{width:100%;padding:10px 12px;font-size:16px;border:1px solid #d6d3d1;border-radius:8px;background:#fff;color:var(--text)}',
    '.btn-primary{width:100%;min-height:46px;margin-top:14px;border:0;background:var(--brand);color:#fff;font-size:14px;font-weight:600;padding:12px 14px;border-radius:9px;cursor:pointer;touch-action:manipulation}',
    '.btn-primary:disabled{opacity:0.6;cursor:not-allowed}',
    '.alert{padding:12px 14px;border-radius:10px;font-size:13px;background:var(--danger-bg);color:var(--danger);border:1px solid var(--danger-bd);margin-bottom:14px}',
    '.tracker{background:var(--surface);border:1px solid #5eead4;border-radius:12px;padding:16px;margin-bottom:16px}',
    '.trk-top{display:flex;flex-wrap:wrap;align-items:flex-start;justify-content:space-between;gap:10px}',
    '.trk-ok{font-size:12px;font-weight:700;color:var(--ok)}',
    '.trk-code{font-size:18px;font-weight:700;margin:4px 0 2px}',
    '.trk-sub{font-size:12px;color:var(--soft)}',
    '.btn-sec{border:1px solid #d6d3d1;background:#fff;color:#44403c;font-size:12px;font-weight:600;min-height:38px;padding:7px 12px;border-radius:8px;cursor:pointer;touch-action:manipulation}',
    '.steps{display:grid;grid-template-columns:repeat(5,1fr);gap:6px;margin-top:14px}',
    '.step-bar{height:5px;border-radius:999px;background:#e7e5e4}',
    '.step-bar.on{background:var(--brand)}',
    '.step-lbl{font-size:10px;margin-top:4px;color:#a8a29e;font-weight:600;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}',
    '.step-lbl.on{color:var(--text)}',
    '.trk-foot{margin-top:12px;padding-top:10px;border-top:1px solid var(--border);display:flex;justify-content:space-between;gap:10px;font-size:13px}',
    '.mobile-bar{position:fixed;left:0;right:0;bottom:0;z-index:30;background:var(--surface);border-top:1px solid var(--border);padding:10px 14px calc(10px + env(safe-area-inset-bottom));display:flex;align-items:center;justify-content:space-between;gap:10px;box-shadow:0 -4px 18px rgba(0,0,0,0.06)}',
    '.mobile-bar.hidden{display:none}',
    '.note-small{font-size:11px;color:#78716c;margin:8px 0 0;line-height:1.4}',
    '</style>',
    '</head>',
    '<body>',
    '<header>',
    '<div class="hdr-in">',
    '<div>',
    '<div class="rest-name" id="hdr-rest"></div>',
    '<div class="table-meta" id="hdr-table"></div>',
    '</div>',
    '<div class="table-pill" id="hdr-pill"></div>',
    '</div>',
    '</header>',
    '<main class="wrap">',
    '<section>',
    '<div id="tracker-slot"></div>',
    '<div id="error-slot"></div>',
    '<div class="cats" id="cats-bar"></div>',
    '<div class="grid" id="menu-grid" style="margin-top:14px"></div>',
    '</section>',
    '<aside class="panel" id="cart-panel"></aside>',
    '</main>',
    '<div class="mobile-bar hidden" id="mobile-bar">',
    '<div><div style="font-size:12px;color:#57534e" id="mb-count"></div><div class="mono" style="font-size:15px;font-weight:700" id="mb-total"></div></div>',
    '<button type="button" class="btn-primary" style="width:auto;margin:0;padding:10px 16px" id="mb-jump">Review &amp; Order</button>',
    '</div>',
    '<script>',
    'var INITIAL_DATA = ' + bootstrapJson + ';',
    '(function(){',
    '  var state = {',
    '    data: INITIAL_DATA,',
    '    activeCat: "ALL",',
    '    cart: [],',
    '    customerName: "",',
    '    customerNotes: "",',
    '    submitting: false,',
    '    error: "",',
    '    trackedOrder: null,',
    '    lastPolledAt: "",',
    '    polling: false,',
    '    idempotencyKey: "qr_" + Date.now() + "_" + Math.random().toString(36).slice(2, 9)',
    '  };',
    '  var ORDER_STEPS = ["PENDING","CONFIRMED","PREPARING","READY","SERVED"];',
    '  var inrFmt = new Intl.NumberFormat("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });',
    '  var codeMap = { INR: "₹", USD: "$", EUR: "€", GBP: "£" };',
    '  function getSym() {',
    '    var r = state.data.restaurant || {};',
    '    var raw = String(r.currencySymbol || "").trim();',
    '    if (raw) return codeMap[raw.toUpperCase()] || raw;',
    '    var code = String(r.currency || "INR").trim().toUpperCase();',
    '    return codeMap[code] || "₹";',
    '  }',
    '  function roundMoney(v) { return Math.round((Number(v || 0) + Number.EPSILON) * 100) / 100; }',
    '  function fmtMoney(v) {',
    '    var n = roundMoney(v);',
    '    if (!isFinite(n)) n = 0;',
    '    var neg = n < 0;',
    '    return (neg ? "-" : "") + getSym() + inrFmt.format(Math.abs(n));',
    '  }',
    '  function esc(s) {',
    '    return String(s || "").replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;").replace(/"/g,"&quot;").replace(/\'/g,"&#39;");',
    '  }',
    '  function isSafeHttps(u) { return /^https:\\/\\//i.test(String(u || "").trim()); }',
    '  function addToCart(itemId) {',
    '    var item = (state.data.menuItems || []).find(function(m){ return m.id === itemId; });',
    '    if (!item || !item.isAvailable) return;',
    '    var found = state.cart.find(function(c){ return c.menuItemId === itemId; });',
    '    if (found) { found.quantity += 1; } else { state.cart.push({ menuItemId: item.id, name: item.name, price: Number(item.price), quantity: 1 }); }',
    '    render();',
    '  }',
    '  function updateQty(itemId, delta) {',
    '    state.cart = state.cart.map(function(c){ return c.menuItemId === itemId ? { menuItemId: c.menuItemId, name: c.name, price: c.price, quantity: c.quantity + delta } : c; }).filter(function(c){ return c.quantity > 0; });',
    '    render();',
    '  }',
    '  function removeFromCart(itemId) {',
    '    state.cart = state.cart.filter(function(c){ return c.menuItemId !== itemId; });',
    '    render();',
    '  }',
    '  function pollOrder() {',
    '    if (!state.trackedOrder || state.polling) return;',
    '    state.polling = true;',
    '    renderTracker();',
    '    google.script.run',
    '      .withSuccessHandler(function(res){',
    '        state.polling = false;',
    '        if (res && res.order) { state.trackedOrder = res.order; state.lastPolledAt = res.polledAt || new Date().toISOString(); }',
    '        renderTracker();',
    '      })',
    '      .withFailureHandler(function(){',
    '        state.polling = false;',
    '        renderTracker();',
    '      })',
    '      .qsPublicGetOrderStatus(state.data.table.qrToken, state.trackedOrder.orderCode);',
    '  }',
    '  function submitOrder(e) {',
    '    e.preventDefault();',
    '    if (state.submitting || state.cart.length === 0) return;',
    '    state.error = "";',
    '    state.submitting = true;',
    '    render();',
    '    var payload = {',
    '      qrToken: state.data.table.qrToken,',
    '      idempotencyKey: state.idempotencyKey,',
    '      customerName: (state.customerName || "").trim() || "Table Guest",',
    '      customerNotes: (state.customerNotes || "").trim(),',
    '      items: state.cart.map(function(c){ return { menuItemId: c.menuItemId, quantity: c.quantity }; })',
    '    };',
    '    google.script.run',
    '      .withSuccessHandler(function(res){',
    '        state.submitting = false;',
    '        state.trackedOrder = res.order;',
    '        state.lastPolledAt = new Date().toISOString();',
    '        state.cart = [];',
    '        state.customerNotes = "";',
    '        state.idempotencyKey = "qr_" + Date.now() + "_" + Math.random().toString(36).slice(2, 9);',
    '        render();',
    '        window.scrollTo({ top: 0, behavior: "smooth" });',
    '      })',
    '      .withFailureHandler(function(err){',
    '        state.submitting = false;',
    '        state.error = (err && err.message) ? err.message : "Could not submit order. Please try again.";',
    '        render();',
    '      })',
    '      .qsPublicPlaceOrder(payload);',
    '  }',
    '  function renderHeader() {',
    '    document.getElementById("hdr-rest").textContent = state.data.restaurant.name;',
    '    document.getElementById("hdr-table").textContent = "Table " + state.data.table.tableNumber + " · " + state.data.table.zone;',
    '    document.getElementById("hdr-pill").textContent = "Table " + state.data.table.tableNumber;',
    '  }',
    '  function renderTracker() {',
    '    var slot = document.getElementById("tracker-slot");',
    '    var o = state.trackedOrder;',
    '    if (!o) { slot.innerHTML = ""; return; }',
    '    var curIdx = ORDER_STEPS.indexOf(o.status);',
    '    var stepsHtml = ORDER_STEPS.map(function(st, idx){',
    '      var on = curIdx >= idx || o.status === "COMPLETED";',
    '      var lbl = st.charAt(0) + st.slice(1).toLowerCase();',
    '      return "<div><div class=\\"step-bar" + (on ? " on" : "") + "\\"></div><div class=\\"step-lbl" + (on ? " on" : "") + "\\">" + lbl + "</div></div>";',
    '    }).join("");',
    '    var itemTxt = (o.items || []).map(function(i){ return i.quantity + "x " + i.itemName; }).join(", ");',
    '    var timeTxt = state.lastPolledAt ? new Date(state.lastPolledAt).toLocaleTimeString() : "—";',
    '    slot.innerHTML = "<div class=\\"tracker\\">"',
    '      + "<div class=\\"trk-top\\"><div>"',
    '      + "<div class=\\"trk-ok\\">Order Submitted to Kitchen</div>"',
    '      + "<div class=\\"trk-code\\">Order " + esc(o.orderCode) + " · " + esc(o.status) + (o.paymentStatus ? " · " + esc(o.paymentStatus) : "") + "</div>"',
    '      + "<div class=\\"trk-sub\\">Auto-checks every 10s · Last checked <span class=\\"mono\\">" + esc(timeTxt) + "</span></div>"',
    '      + "</div><button type=\\"button\\" class=\\"btn-sec\\" id=\\"btn-poll\\">" + (state.polling ? "Checking..." : "Refresh Status") + "</button></div>"',
    '      + "<div class=\\"steps\\">" + stepsHtml + "</div>"',
    '      + "<div class=\\"trk-foot\\"><span>" + esc(itemTxt) + "</span><strong class=\\"mono\\">" + esc(fmtMoney(o.grandTotal)) + "</strong></div>"',
    '      + "</div>";',
    '    var btn = document.getElementById("btn-poll");',
    '    if (btn) btn.addEventListener("click", pollOrder);',
    '  }',
    '  function renderError() {',
    '    var slot = document.getElementById("error-slot");',
    '    slot.innerHTML = state.error ? "<div class=\\"alert\\" role=\\"alert\\">" + esc(state.error) + "</div>" : "";',
    '  }',
    '  function renderCategories() {',
    '    var bar = document.getElementById("cats-bar");',
    '    var cats = [{ id: "ALL", name: "All Dishes" }].concat(state.data.categories || []);',
    '    bar.innerHTML = cats.map(function(c){',
    '      return "<button type=\\"button\\" class=\\"cat-btn" + (state.activeCat === c.id ? " active" : "") + "\\" data-cat=\\"" + esc(c.id) + "\\">" + esc(c.name) + "</button>";',
    '    }).join("");',
    '    bar.querySelectorAll("button").forEach(function(b){',
    '      b.addEventListener("click", function(){ state.activeCat = b.getAttribute("data-cat"); render(); });',
    '    });',
    '  }',
    '  function renderMenu() {',
    '    var grid = document.getElementById("menu-grid");',
    '    var items = (state.data.menuItems || []).filter(function(m){ return state.activeCat === "ALL" || m.categoryId === state.activeCat; });',
    '    if (items.length === 0) {',
    '      grid.innerHTML = "<div class=\\"panel\\" style=\\"grid-column:1/-1;text-align:center;color:#78716c;font-size:14px\\">No dishes available in this category yet.</div>";',
    '      return;',
    '    }',
    '    grid.innerHTML = items.map(function(item){',
    '      var inCart = state.cart.find(function(c){ return c.menuItemId === item.id; });',
    '      var imgHtml = isSafeHttps(item.imageUrl)',
    '        ? "<img src=\\"" + esc(item.imageUrl) + "\\" alt=\\"" + esc(item.name) + "\\" loading=\\"lazy\\" referrerpolicy=\\"no-referrer\\" onerror=\\"this.style.display=\'none\';this.nextElementSibling.style.display=\'flex\'\\"><div class=\\"img-fallback\\" style=\\"display:none\\"><span class=\\"fb-tag\\">Kitchen Special</span><div><div class=\\"fb-title\\">" + esc(item.name) + "</div><div class=\\"fb-sub\\">Prepared fresh · " + esc(item.prepTimeMinutes) + " min</div></div></div>"',
    '        : "<div class=\\"img-fallback\\"><span class=\\"fb-tag\\">Kitchen Special</span><div><div class=\\"fb-title\\">" + esc(item.name) + "</div><div class=\\"fb-sub\\">Prepared fresh · " + esc(item.prepTimeMinutes) + " min</div></div></div>";',
    '      var footHtml = !item.isAvailable',
    '        ? "<div class=\\"sold-out\\">Currently Sold Out</div>"',
    '        : inCart',
    '          ? "<div class=\\"stepper\\"><span class=\\"stepper-lbl\\">In your order</span><div class=\\"stepper-ctl\\"><button type=\\"button\\" class=\\"qty-btn\\" data-dec=\\"" + esc(item.id) + "\\">−</button><span class=\\"qty-val\\">" + inCart.quantity + "</span><button type=\\"button\\" class=\\"qty-btn plus\\" data-inc=\\"" + esc(item.id) + "\\">+</button></div></div>"',
    '          : "<button type=\\"button\\" class=\\"btn-add\\" data-add=\\"" + esc(item.id) + "\\">Add to Order</button>";',
    '      return "<article class=\\"card\\"><div><div class=\\"img-box\\">" + imgHtml + "</div>"',
    '        + "<div class=\\"card-body\\"><div class=\\"card-top\\"><h3 class=\\"dish-name\\">" + esc(item.name) + "</h3><span class=\\"price\\">" + esc(fmtMoney(item.price)) + "</span></div>"',
    '        + "<div class=\\"dish-meta\\">" + esc(item.prepTimeMinutes) + " min" + (item.dietaryTag ? " · " + esc(item.dietaryTag) : "") + "</div>"',
    '        + (item.description ? "<p class=\\"dish-desc\\">" + esc(item.description) + "</p>" : "")',
    '        + "</div></div><div class=\\"card-foot\\">" + footHtml + "</div></article>";',
    '    }).join("");',
    '    grid.querySelectorAll("[data-add]").forEach(function(b){ b.addEventListener("click", function(){ addToCart(b.getAttribute("data-add")); }); });',
    '    grid.querySelectorAll("[data-inc]").forEach(function(b){ b.addEventListener("click", function(){ updateQty(b.getAttribute("data-inc"), 1); }); });',
    '    grid.querySelectorAll("[data-dec]").forEach(function(b){ b.addEventListener("click", function(){ updateQty(b.getAttribute("data-dec"), -1); }); });',
    '  }',
    '  function renderCart() {',
    '    var panel = document.getElementById("cart-panel");',
    '    var totalCount = state.cart.reduce(function(s,c){ return s + c.quantity; }, 0);',
    '    var subtotal = roundMoney(state.cart.reduce(function(s,c){ return s + c.price * c.quantity; }, 0));',
    '    var taxPct = Number(state.data.restaurant.taxRatePercent || 0);',
    '    var svcPct = Number(state.data.restaurant.serviceChargePercent || 0);',
    '    var taxAmt = roundMoney(subtotal * (taxPct / 100));',
    '    var svcAmt = roundMoney(subtotal * (svcPct / 100));',
    '    var grand = roundMoney(subtotal + taxAmt + svcAmt);',
    '    var mb = document.getElementById("mobile-bar");',
    '    if (totalCount > 0) {',
    '      mb.classList.remove("hidden");',
    '      document.getElementById("mb-count").textContent = totalCount + (totalCount === 1 ? " item in order" : " items in order");',
    '      document.getElementById("mb-total").textContent = fmtMoney(grand);',
    '    } else {',
    '      mb.classList.add("hidden");',
    '    }',
    '    if (state.cart.length === 0) {',
    '      panel.innerHTML = "<div class=\\"cart-hdr\\"><h2 class=\\"cart-title\\">Your Table Order</h2><span class=\\"cart-cnt\\">0 items</span></div>"',
    '        + "<p style=\\"margin:8px 0;font-size:13px;color:#57534e;line-height:1.5\\">Select dishes from the menu to send your order directly to the kitchen for Table " + esc(state.data.table.tableNumber) + ".</p>";',
    '      return;',
    '    }',
    '    var linesHtml = state.cart.map(function(c){',
    '      return "<div class=\\"cart-line\\"><div class=\\"cart-line-top\\"><div style=\\"min-width:0;flex:1\\"><div style=\\"font-weight:600\\">" + esc(c.name) + "</div><div class=\\"cart-sub\\">" + c.quantity + " × " + esc(fmtMoney(c.price)) + "</div></div>"',
    '        + "<div class=\\"mono\\" style=\\"font-weight:700;white-space:nowrap\\">" + esc(fmtMoney(c.price * c.quantity)) + "</div></div>"',
    '        + "<div class=\\"cart-line-ctl\\"><div class=\\"stepper-ctl\\"><button type=\\"button\\" class=\\"qty-btn\\" data-cart-dec=\\"" + esc(c.menuItemId) + "\\" aria-label=\\"Decrease " + esc(c.name) + "\\">−</button><span class=\\"qty-val\\">" + c.quantity + "</span><button type=\\"button\\" class=\\"qty-btn plus\\" data-cart-inc=\\"" + esc(c.menuItemId) + "\\" aria-label=\\"Increase " + esc(c.name) + "\\">+</button></div>"',
    '        + "<button type=\\"button\\" class=\\"btn-rem\\" data-cart-rem=\\"" + esc(c.menuItemId) + "\\" aria-label=\\"Remove " + esc(c.name) + "\\">Remove</button></div></div>";',
    '    }).join("");',
    '    panel.innerHTML = "<div class=\\"cart-hdr\\"><h2 class=\\"cart-title\\">Your Table Order</h2><span class=\\"cart-cnt\\">" + totalCount + (totalCount === 1 ? " item" : " items") + "</span></div>"',
    '      + "<form id=\\"order-form\\">" + linesHtml',
    '      + "<div class=\\"totals\\">"',
    '      + "<div class=\\"tot-row\\"><span>Subtotal</span><span class=\\"mono\\">" + esc(fmtMoney(subtotal)) + "</span></div>"',
    '      + "<div class=\\"tot-row\\"><span>Estimated Tax (" + esc(taxPct) + "%)</span><span class=\\"mono\\">" + esc(fmtMoney(taxAmt)) + "</span></div>"',
    '      + "<div class=\\"tot-row\\"><span>Service Charge (" + esc(svcPct) + "%)</span><span class=\\"mono\\">" + esc(fmtMoney(svcAmt)) + "</span></div>"',
    '      + "<div class=\\"tot-grand\\"><span>Estimated Total</span><span class=\\"mono\\">" + esc(fmtMoney(grand)) + "</span></div>"',
    '      + "<p class=\\"note-small\\">Final totals are verified by the restaurant backend.</p></div>"',
    '      + "<div class=\\"field\\"><label for=\\"g-name\\">Your Name (optional)</label><input id=\\"g-name\\" type=\\"text\\" placeholder=\\"Table Guest\\" value=\\"" + esc(state.customerName) + "\\"></div>"',
    '      + "<div class=\\"field\\"><label for=\\"g-notes\\">Kitchen Notes (allergies, timing)</label><input id=\\"g-notes\\" type=\\"text\\" placeholder=\\"e.g. Less spicy, serve drinks first\\" value=\\"" + esc(state.customerNotes) + "\\"></div>"',
    '      + "<button type=\\"submit\\" class=\\"btn-primary\\" " + (state.submitting ? "disabled" : "") + ">" + (state.submitting ? "Submitting Order..." : "Place Order (" + esc(fmtMoney(grand)) + ")") + "</button>"',
    '      + "</form>";',
    '    panel.querySelectorAll("[data-cart-inc]").forEach(function(b){ b.addEventListener("click", function(){ updateQty(b.getAttribute("data-cart-inc"), 1); }); });',
    '    panel.querySelectorAll("[data-cart-dec]").forEach(function(b){ b.addEventListener("click", function(){ updateQty(b.getAttribute("data-cart-dec"), -1); }); });',
    '    panel.querySelectorAll("[data-cart-rem]").forEach(function(b){ b.addEventListener("click", function(){ removeFromCart(b.getAttribute("data-cart-rem")); }); });',
    '    document.getElementById("g-name").addEventListener("input", function(e){ state.customerName = e.target.value; });',
    '    document.getElementById("g-notes").addEventListener("input", function(e){ state.customerNotes = e.target.value; });',
    '    document.getElementById("order-form").addEventListener("submit", submitOrder);',
    '  }',
    '  function render() { renderHeader(); renderTracker(); renderError(); renderCategories(); renderMenu(); renderCart(); }',
    '  document.getElementById("mb-jump").addEventListener("click", function(){ document.getElementById("cart-panel").scrollIntoView({ behavior: "smooth" }); });',
    '  setInterval(function(){',
    '    if (typeof document !== "undefined" && document.hidden) return;',
    '    if (state.trackedOrder && state.trackedOrder.status !== "COMPLETED" && state.trackedOrder.status !== "CANCELLED") {',
    '      pollOrder();',
    '    }',
    '  }, 10000);',
    '  render();',
    '})();',
    '</script>',
    '</body>',
    '</html>',
  ].join('\n');

  return HtmlService.createHtmlOutput(html)
    .setTitle(pageTitle)
    .addMetaTag('viewport', 'width=device-width, initial-scale=1')
    .setXFrameOptionsMode(HtmlService.XFrameOptionsMode.DEFAULT);
}
