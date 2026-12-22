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
