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

function qsSerializeCell_(value) {
  if (value === null || value === undefined) return '';
  if (typeof value === 'boolean') return value ? 'TRUE' : 'FALSE';
  if (typeof value === 'object') return JSON.stringify(value);
  return value;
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
    return isNaN(n) ? 0 : n;
  }
  return value === null || value === undefined ? '' : String(value);
}

/**
 * Reads all rows from a sheet as plain objects.
 */
function qsReadRows_(sheetName) {
  const sheet = qsGetSheet_(sheetName);
  const headers = QS_SHEETS[sheetName];
  const lastRow = sheet.getLastRow();
  if (lastRow <= 1) return [];

  const values = sheet.getRange(2, 1, lastRow - 1, headers.length).getValues();
  const rows = [];
  for (let i = 0; i < values.length; i++) {
    const rowArr = values[i];
    if (!rowArr[0]) continue; // skip blank rows
    const obj = { _rowNumber: i + 2 };
    for (let c = 0; c < headers.length; c++) {
      obj[headers[c]] = qsParseCell_(headers[c], rowArr[c]);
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
  const sheet = qsGetSheet_(sheetName);
  const headers = QS_SHEETS[sheetName];
  const rowValues = headers.map(function (h) {
    return qsSerializeCell_(dataObj[h]);
  });
  sheet.appendRow(rowValues);
  return qsStripInternal_(dataObj);
}

function qsUpdateRowById_(sheetName, id, updates) {
  const sheet = qsGetSheet_(sheetName);
  const headers = QS_SHEETS[sheetName];
  const existing = qsFindById_(sheetName, id);
  if (!existing) return null;

  const merged = Object.assign({}, existing, updates);
  const rowValues = headers.map(function (h) {
    return qsSerializeCell_(merged[h]);
  });
  sheet.getRange(existing._rowNumber, 1, 1, headers.length).setValues([rowValues]);
  return qsStripInternal_(merged);
}

function qsDeleteRowById_(sheetName, id) {
  const sheet = qsGetSheet_(sheetName);
  const existing = qsFindById_(sheetName, id);
  if (!existing) return false;
  sheet.deleteRow(existing._rowNumber);
  return true;
}
