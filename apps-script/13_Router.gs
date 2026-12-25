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
      case 'public.getRunningBill':
        return qsJsonResponse_(qsOk_(qsHandleGetPublicRunningBill_(payload)));
      case 'public.submitPaymentRequest':
        return qsJsonResponse_(qsOk_(qsHandleSubmitPaymentRequest_(payload)));
      case 'public.submitUpiPaymentRequest':
        return qsJsonResponse_(qsOk_(qsHandleSubmitUpiPaymentRequest_(payload)));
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
    case 'runningBills.list':
      return qsHandleListRunningBills_(ctx);
    case 'payments.list':
      return qsHandleListPayments_(ctx);
    case 'payments.record':
      return qsHandleRecordPayment_(ctx, payload);
    case 'payments.confirm':
      return qsHandleConfirmPayment_(ctx, payload);
    case 'payments.reject':
      return qsHandleRejectPayment_(ctx, payload);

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
