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

function qsPublicThrowError_(err) {
  const msg = (err && err.message) ? String(err.message) : (typeof err === 'string' ? err : 'Request failed. Please refresh and try again.');
  throw new Error(msg);
}

/**
 * Public google.script.run entrypoint: reload validated menu JSON for a table QR token.
 */
function qsPublicGetMenuData(qrToken) {
  try {
    return qsHandleGetPublicMenuByQr_({ qrToken: qrToken });
  } catch (err) {
    qsPublicThrowError_(err);
  }
}

/**
 * Public google.script.run entrypoint: place customer order with server-side pricing
 * and idempotency protection.
 */
function qsPublicPlaceOrder(payload) {
  try {
    return qsHandlePlaceCustomerOrder_(payload || {});
  } catch (err) {
    qsPublicThrowError_(err);
  }
}

/**
 * Public google.script.run entrypoint: poll order status strictly scoped to qrToken + orderCode.
 */
function qsPublicGetOrderStatus(qrToken, orderCode) {
  try {
    return qsHandleGetCustomerOrderStatus_({
      qrToken: qrToken,
      orderCode: orderCode,
    });
  } catch (err) {
    qsPublicThrowError_(err);
  }
}

/**
 * Public google.script.run entrypoint: fetch the table's active or closed Running Bill.
 */
function qsPublicGetRunningBill(qrToken, runningBillId) {
  try {
    return qsHandleGetPublicRunningBill_({
      qrToken: qrToken,
      runningBillId: runningBillId || '',
    });
  } catch (err) {
    qsPublicThrowError_(err);
  }
}

/**
 * Public google.script.run entrypoint: submit a PENDING UPI or CASH payment verification request
 * (never marks a bill as PAID — staff must verify and confirm).
 */
function qsPublicSubmitPaymentRequest(payload) {
  try {
    return qsHandleSubmitPaymentRequest_(payload || {});
  } catch (err) {
    qsPublicThrowError_(err);
  }
}

/**
 * Public google.script.run entrypoint: backward-compatible UPI-only wrapper.
 */
function qsPublicSubmitUpiPaymentRequest(payload) {
  try {
    return qsHandleSubmitUpiPaymentRequest_(payload || {});
  } catch (err) {
    qsPublicThrowError_(err);
  }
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
    '.upi-box{margin-top:14px;padding:14px;border-radius:10px;border:1px solid #99f6e4;background:#f0fdfa}',
    '.upi-title{font-size:13px;font-weight:700;color:#115e59;margin:0 0 4px}',
    '.upi-amt{font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:20px;font-weight:700;color:#134e4a;margin:4px 0 6px}',
    '.upi-inst{font-size:12px;color:#44403c;line-height:1.45;margin:0 0 10px}',
    '.status-pill{display:inline-block;padding:3px 9px;border-radius:6px;font-size:11px;font-weight:700;text-transform:uppercase;letter-spacing:0.03em}',
    '.status-pill.paid,.status-pill.ready,.status-pill.completed{background:#dcfce7;color:#166534;border:1px solid #86efac}',
    '.status-pill.confirmed,.status-pill.preparing{background:#ccfbf1;color:#115e59;border:1px solid #5eead4}',
    '.status-pill.served{background:#e0f2fe;color:#075985;border:1px solid #7dd3fc}',
    '.status-pill.pending{background:#fef3c7;color:#92400e;border:1px solid #fcd34d}',
    '.status-pill.rejected{background:#fee2e2;color:#991b1b;border:1px solid #fca5a5}',
    '.status-pill.unpaid{background:#f5f5f4;color:#44403c;border:1px solid #d6d3d1}',
    '.ord-card{background:#fafaf9;border:1px solid #e7e5e4;border-radius:10px;padding:12px;margin-top:8px}',
    '.ord-head{display:flex;align-items:flex-start;justify-content:space-between;gap:8px}',
    '.ord-msg{font-size:12px;color:#44403c;margin:6px 0 0;line-height:1.4}',
    '.ord-items{margin-top:8px;padding-top:8px;border-top:1px dashed #e7e5e4;font-size:12px;color:#57534e}',
    '.ord-item-row{display:flex;justify-content:space-between;gap:8px;padding:2px 0}',
    '.ok-banner{padding:11px 13px;border-radius:9px;font-size:13px;font-weight:600;background:#ecfdf5;color:#065f46;border:1px solid #6ee7b7;margin-top:10px}',
    '.rcp-box{margin-top:14px;padding:16px;border:1px solid #000;border-radius:8px;background:#fff;color:#000}',
    '.rcp-hdr{text-align:center;border-bottom:2px solid #000;padding-bottom:10px;margin-bottom:10px}',
    '.rcp-row{display:flex;justify-content:space-between;gap:8px;font-size:12px;margin:4px 0}',
    '.rcp-table{width:100%;border-collapse:collapse;margin:8px 0;font-size:12px}',
    '.rcp-table th,.rcp-table td{padding:4px 2px;border-bottom:1px solid #e5e5e5;text-align:left}',
    '.rcp-table th.r,.rcp-table td.r{text-align:right;white-space:nowrap}',
    '.rcp-grand{display:flex;justify-content:space-between;font-size:15px;font-weight:700;border-top:2px solid #000;border-bottom:1px dashed #000;padding:7px 0;margin:8px 0}',
    '.rcp-actions{display:flex;flex-wrap:wrap;gap:8px;margin-top:12px}',
    '@media print{body{background:#fff;padding:0!important}header,.cats,#menu-grid,#cart-panel,#error-slot,.mobile-bar,.no-print{display:none!important}.wrap{display:block!important;padding:0!important;max-width:100%!important}.tracker{border:none!important;padding:0!important;margin:0!important}.rcp-box{border:none!important;margin:0!important;padding:0!important;width:100%!important}.rcp-actions{display:none!important}}',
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
    '  var CART_KEY = "qsqr_cart_" + String(INITIAL_DATA.table.qrToken || "tbl");',
    '  var ORDER_KEY = "qsqr_order_" + String(INITIAL_DATA.table.qrToken || "tbl");',
    '  var RB_KEY = "qsqr_rb_" + String(INITIAL_DATA.table.qrToken || "tbl");',
    '  function loadSaved(k, fallback) { try { var r = localStorage.getItem(k); return r ? JSON.parse(r) : fallback; } catch(e) { return fallback; } }',
    '  function saveVal(k, v) { try { if (v === null) localStorage.removeItem(k); else localStorage.setItem(k, JSON.stringify(v)); } catch(e) {} }',
    '  var state = {',
    '    data: INITIAL_DATA,',
    '    activeCat: "ALL",',
    '    cart: loadSaved(CART_KEY, []),',
    '    customerName: "",',
    '    customerNotes: "",',
    '    upiRef: "",',
    '    paySubmitting: "",',
    '    payNotice: "",',
    '    orderNotice: "",',
    '    submitting: false,',
    '    error: "",',
    '    runningBill: null,',
    '    receiptNumber: "",',
    '    restaurantInfo: null,',
    '    lastPolledAt: "",',
    '    polling: false,',
    '    idempotencyKey: "qr_" + Date.now() + "_" + Math.random().toString(36).slice(2, 9),',
    '    payKey: "pay_" + Date.now() + "_" + Math.random().toString(36).slice(2, 9)',
    '  };',
    '  var ORDER_STEPS = ["PENDING","CONFIRMED","PREPARING","READY","SERVED"];',
    '  var STEP_LABELS = { PENDING: "Received", CONFIRMED: "Confirmed", PREPARING: "Preparing", READY: "Ready", SERVED: "Served" };',
    '  var STEP_MSGS = {',
    '    PENDING: "Order received — waiting for kitchen confirmation.",',
    '    CONFIRMED: "Order Confirmed! The kitchen has accepted your order.",',
    '    PREPARING: "Your dishes are being prepared in the kitchen now.",',
    '    READY: "Your order is Ready! Staff will serve it shortly.",',
    '    SERVED: "Served at your table. Enjoy your meal!",',
    '    COMPLETED: "Order completed and settled.",',
    '    CANCELLED: "This order was cancelled."',
    '  };',
    '  var inrFmt = new Intl.NumberFormat("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });',
    '  var codeMap = { INR: "₹", USD: "$", EUR: "€", GBP: "£" };',
    '  function getSym() {',
    '    var r = state.restaurantInfo || state.data.restaurant || {};',
    '    var raw = String(r.currencySymbol || "").trim();',
    '    if (raw) return codeMap[raw.toUpperCase()] || raw;',
    '    var code = String(r.currency || "INR").trim().toUpperCase();',
    '    return codeMap[code] || "₹";',
    '  }',
    '  function toPaise(v) { var n = Number(v || 0); return isFinite(n) ? Math.round((n + (n >= 0 ? Number.EPSILON : -Number.EPSILON)) * 100) : 0; }',
    '  function fromPaise(p) { var v = Math.round(Number(p || 0)) / 100; return v === 0 ? 0 : v; }',
    '  function roundMoney(v) { return fromPaise(toPaise(v)); }',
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
    '    saveVal(CART_KEY, state.cart);',
    '    render();',
    '  }',
    '  function updateQty(itemId, delta) {',
    '    state.cart = state.cart.map(function(c){ return c.menuItemId === itemId ? { menuItemId: c.menuItemId, name: c.name, price: c.price, quantity: c.quantity + delta } : c; }).filter(function(c){ return c.quantity > 0; });',
    '    saveVal(CART_KEY, state.cart);',
    '    render();',
    '  }',
    '  function removeFromCart(itemId) {',
    '    state.cart = state.cart.filter(function(c){ return c.menuItemId !== itemId; });',
    '    saveVal(CART_KEY, state.cart);',
    '    render();',
    '  }',
    '  function fmtErr(err, fallback) {',
    '    if (err && typeof err === "object" && err.message && String(err.message) !== "[object Object]") return String(err.message);',
    '    if (typeof err === "string" && err.trim() && err !== "[object Object]") return err;',
    '    return fallback || "Request failed. Please refresh and try again.";',
    '  }',
    '  function pollRunningBill(overrideRbId) {',
    '    if (state.polling) return;',
    '    var rbId = overrideRbId !== undefined ? overrideRbId : (state.runningBill ? state.runningBill.id : loadSaved(RB_KEY, ""));',
    '    state.polling = true;',
    '    renderTracker();',
    '    google.script.run',
    '      .withSuccessHandler(function(res){',
    '        state.polling = false;',
    '        if (res) {',
    '          state.restaurantInfo = res.restaurantInfo || state.restaurantInfo;',
    '          state.lastPolledAt = res.polledAt || new Date().toISOString();',
    '          if (res.runningBill) {',
    '            state.runningBill = res.runningBill;',
    '            state.receiptNumber = res.receiptNumber || res.runningBill.receiptNumber || ("RCP-" + res.runningBill.id);',
    '            saveVal(RB_KEY, res.runningBill.id);',
    '          } else {',
    '            var hadBill = Boolean(state.runningBill || rbId);',
    '            state.runningBill = null;',
    '            state.receiptNumber = "";',
    '            state.upiRef = "";',
    '            state.payNotice = "";',
    '            state.orderNotice = "";',
    '            saveVal(RB_KEY, null);',
    '            if (res.cancelled && hadBill) {',
    '              state.error = "Your order was cancelled. The running bill has been automatically removed.";',
    '            }',
    '          }',
    '        }',
    '        renderError();',
    '        renderTracker();',
    '      })',
    '      .withFailureHandler(function(){',
    '        state.polling = false;',
    '        renderTracker();',
    '      })',
    '      .qsPublicGetRunningBill(state.data.table.qrToken, rbId || "");',
    '  }',
    '  function submitPaymentRequest(method) {',
    '    if (!state.runningBill || state.paySubmitting) return;',
    '    state.error = "";',
    '    state.payNotice = "";',
    '    state.paySubmitting = method;',
    '    renderTracker();',
    '    google.script.run',
    '      .withSuccessHandler(function(res){',
    '        state.paySubmitting = "";',
    '        state.payNotice = (res && res.message) ? res.message : "Payment verification request sent to staff.";',
    '        state.payKey = "pay_" + Date.now() + "_" + Math.random().toString(36).slice(2, 9);',
    '        pollRunningBill(state.runningBill.id);',
    '      })',
    '      .withFailureHandler(function(err){',
    '        state.paySubmitting = "";',
    '        state.error = fmtErr(err, "Could not submit payment request.");',
    '        pollRunningBill();',
    '        render();',
    '      })',
    '      .qsPublicSubmitPaymentRequest({ qrToken: state.data.table.qrToken, runningBillId: state.runningBill.id, method: method, reference: method === "UPI" ? state.upiRef : "", idempotencyKey: state.payKey });',
    '  }',
    '  function submitOrder(e) {',
    '    e.preventDefault();',
    '    if (state.submitting || state.cart.length === 0) return;',
    '    state.error = "";',
    '    state.payNotice = "";',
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
    '        state.cart = [];',
    '        state.customerNotes = "";',
    '        saveVal(CART_KEY, []);',
    '        var rbId = (res && (res.runningBillId || (res.order && res.order.runningBillId))) || "";',
    '        var oc = (res && res.order && res.order.orderCode) ? String(res.order.orderCode) : "";',
    '        var os = (res && res.order && res.order.status) ? String(res.order.status).toUpperCase() : "PENDING";',
    '        if (rbId) saveVal(RB_KEY, rbId);',
    '        if (oc) saveVal(ORDER_KEY, oc);',
    '        state.orderNotice = oc ? ("Order " + oc + (os === "CONFIRMED" ? " Confirmed! Sent to kitchen." : " received! Waiting for kitchen confirmation.")) : "Order placed successfully!";',
    '        state.idempotencyKey = "qr_" + Date.now() + "_" + Math.random().toString(36).slice(2, 9);',
    '        render();',
    '        pollRunningBill(rbId);',
    '        window.scrollTo({ top: 0, behavior: "smooth" });',
    '      })',
    '      .withFailureHandler(function(err){',
    '        state.submitting = false;',
    '        state.error = fmtErr(err, "Could not submit order. Please try again.");',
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
    '    var rb = state.runningBill;',
    '    if (!rb) { slot.innerHTML = ""; return; }',
    '    if (Array.isArray(rb.orders) && rb.orders.length > 0 && rb.orders.every(function(o){ return String(o.status || "").toUpperCase() === "CANCELLED"; })) {',
    '      saveVal(RB_KEY, null); state.runningBill = null; state.receiptNumber = ""; state.upiRef = ""; state.payNotice = ""; state.orderNotice = ""; slot.innerHTML = ""; return;',
    '    }',
    '    var ps = rb.paymentSummary || { status: rb.paymentStatus || "UNPAID", pendingVerification: false, lastRejected: false, method: "", paidAmount: rb.paidAmount || 0, balanceDue: rb.balanceDue || rb.grandTotal, confirmedAt: "" };',
    '    var isPaid = rb.paymentStatus === "PAID" || ps.status === "PAID";',
    '    var timeTxt = state.lastPolledAt ? new Date(state.lastPolledAt).toLocaleTimeString() : "—";',
    '    var pillCls = isPaid ? "paid" : (ps.pendingVerification ? "pending" : (ps.lastRejected ? "rejected" : "unpaid"));',
    '    var pillTxt = isPaid ? "PAID" : (ps.pendingVerification ? ("AWAITING " + (ps.pendingMethod || "PAYMENT") + " VERIFICATION") : (ps.lastRejected ? "PAYMENT NOT VERIFIED" : "PAYMENT PENDING"));',
    '    var rInfo = state.restaurantInfo || state.data.restaurant || {};',
    '    var ordersHtml = (rb.orders || []).map(function(o){',
    '      var st = String(o.status || "PENDING").toUpperCase();',
    '      var isCanc = st === "CANCELLED";',
    '      var stIdx = st === "COMPLETED" ? ORDER_STEPS.length - 1 : ORDER_STEPS.indexOf(st);',
    '      var stCls = st === "READY" ? "ready" : (st === "COMPLETED" ? "completed" : (st === "CONFIRMED" ? "confirmed" : (st === "PREPARING" ? "preparing" : (st === "SERVED" ? "served" : (isCanc ? "rejected" : "pending")))));',
    '      var stepsHtml = isCanc ? "" : "<div class=\\"steps\\">" + ORDER_STEPS.map(function(step, idx){',
    '        var on = stIdx >= idx;',
    '        return "<div><div class=\\"step-bar" + (on ? " on" : "") + "\\"></div><div class=\\"step-lbl" + (on ? " on" : "") + "\\">" + esc(STEP_LABELS[step] || step) + "</div></div>";',
    '      }).join("") + "</div>";',
    '      var itemsList = (o.items || []).map(function(it){',
    '        return "<div class=\\"ord-item-row\\"><span><strong class=\\"mono\\">" + esc(it.quantity) + "×</strong> " + esc(it.itemName) + "</span><span class=\\"mono\\">" + esc(fmtMoney(it.lineTotal)) + "</span></div>";',
    '      }).join("");',
    '      return "<div class=\\"ord-card\\">"',
    '        + "<div class=\\"ord-head\\"><div><span class=\\"mono\\" style=\\"font-weight:700;font-size:13px\\">" + esc(o.orderCode) + "</span>"',
    '        + "<div class=\\"trk-sub\\">" + esc(fmtMoney(o.grandTotal)) + "</div></div>"',
    '        + "<span class=\\"status-pill " + stCls + "\\">" + esc(st) + "</span></div>"',
    '        + "<p class=\\"ord-msg\\">" + esc(STEP_MSGS[st] || ("Order status: " + st)) + "</p>"',
    '        + stepsHtml',
    '        + (itemsList ? "<div class=\\"ord-items\\">" + itemsList + "</div>" : "")',
    '        + "</div>";',
    '    }).join("");',
    '    var latestOrd = (rb.orders && rb.orders.length > 0) ? rb.orders[rb.orders.length - 1] : null;',
    '    var latestSt = latestOrd ? String(latestOrd.status || "PENDING").toUpperCase() : "PENDING";',
    '    var latestOrdCls = latestSt === "READY" ? "ready" : (latestSt === "COMPLETED" ? "completed" : (latestSt === "CONFIRMED" ? "confirmed" : (latestSt === "PREPARING" ? "preparing" : (latestSt === "SERVED" ? "served" : (latestSt === "CANCELLED" ? "rejected" : "pending")))));',
    '    var latestOrdLbl = latestSt === "PENDING" ? "ORDER RECEIVED" : (latestSt === "CONFIRMED" ? "ORDER CONFIRMED" : ("ORDER " + latestSt));',
    '    var paymentBlock = "";',
    '    if (isPaid) {',
    '      var itemRows = (rb.items || []).map(function(i){ return "<tr><td>" + esc(i.itemName) + "</td><td class=\\"r mono\\">" + i.quantity + "</td><td class=\\"r mono\\">" + esc(fmtMoney(i.unitPrice)) + "</td><td class=\\"r mono\\">" + esc(fmtMoney(i.lineTotal)) + "</td></tr>"; }).join("");',
    '      var confTime = rb.confirmedAt ? new Date(rb.confirmedAt).toLocaleString("en-IN") : new Date(rb.closedAt || rb.openedAt).toLocaleString("en-IN");',
    '      paymentBlock = "<div class=\\"rcp-box\\">"',
    '        + "<div class=\\"rcp-hdr\\"><div style=\\"font-size:11px;font-weight:700;letter-spacing:0.06em\\">QUICK SERVE QR</div><div style=\\"font-size:18px;font-weight:700;margin-top:2px\\">" + esc(rInfo.name || "") + "</div>"',
    '        + (rInfo.address ? "<div style=\\"font-size:11px;margin-top:2px\\">" + esc(rInfo.address) + "</div>" : "")',
    '        + (rInfo.phone ? "<div style=\\"font-size:11px\\">Tel: " + esc(rInfo.phone) + "</div>" : "")',
    '        + "<div style=\\"font-size:11px;font-weight:700;letter-spacing:0.08em;margin-top:6px\\">DIGITAL PAYMENT RECEIPT</div></div>"',
    '        + "<div class=\\"rcp-row\\"><strong>Receipt ID:</strong><span class=\\"mono\\">" + esc(rb.receiptNumber) + "</span></div>"',
    '        + "<div class=\\"rcp-row\\"><strong>Running Bill ID:</strong><span class=\\"mono\\">" + esc(rb.id) + "</span></div>"',
    '        + "<div class=\\"rcp-row\\"><strong>Order IDs:</strong><span class=\\"mono\\">" + esc((rb.orderCodes || []).join(", ")) + "</span></div>"',
    '        + "<div class=\\"rcp-row\\"><strong>Table:</strong><span>Table " + esc(rb.tableNumber) + "</span></div>"',
    '        + "<div class=\\"rcp-row\\"><strong>Opened At:</strong><span class=\\"mono\\">" + esc(new Date(rb.openedAt).toLocaleString("en-IN")) + "</span></div>"',
    '        + "<table class=\\"rcp-table\\"><thead><tr><th>Item</th><th class=\\"r\\">Qty</th><th class=\\"r\\">Rate</th><th class=\\"r\\">Total</th></tr></thead><tbody>" + itemRows + "</tbody></table>"',
    '        + "<div class=\\"rcp-row\\"><span>Subtotal</span><span class=\\"mono\\">" + esc(fmtMoney(rb.subtotal)) + "</span></div>"',
    '        + (Number(rb.serviceChargeAmount || 0) > 0 ? "<div class=\\"rcp-row\\"><span>Service Charge</span><span class=\\"mono\\">" + esc(fmtMoney(rb.serviceChargeAmount)) + "</span></div>" : "")',
    '        + (Number(rb.taxAmount || 0) > 0 ? "<div class=\\"rcp-row\\"><span>Additional Charge</span><span class=\\"mono\\">" + esc(fmtMoney(rb.taxAmount)) + "</span></div>" : "")',
    '        + "<div class=\\"rcp-grand\\"><span>Amount Paid</span><span class=\\"mono\\">" + esc(fmtMoney(rb.paidAmount || rb.grandTotal)) + "</span></div>"',
    '        + "<div class=\\"rcp-row\\"><strong>Payment Method:</strong><span>" + esc(rb.paymentMethodLabel || "UPI") + "</span></div>"',
    '        + "<div class=\\"rcp-row\\"><strong>Payment Status:</strong><strong>PAID</strong></div>"',
    '        + "<div class=\\"rcp-row\\"><strong>Confirmed At:</strong><span class=\\"mono\\">" + esc(confTime) + "</span></div>"',
    '        + (rb.paymentReference ? "<div class=\\"rcp-row\\"><strong>Transaction Ref:</strong><span class=\\"mono\\">" + esc(rb.paymentReference) + "</span></div>" : "")',
    '        + "<div style=\\"text-align:center;font-size:12px;margin-top:10px;padding-top:8px;border-top:1px dashed #000\\">" + esc(rInfo.receiptFooter || "Thank you for dining with us!") + "</div>"',
    '        + "<div class=\\"rcp-actions\\"><button type=\\"button\\" class=\\"btn-primary\\" style=\\"margin:0;width:auto\\" id=\\"btn-print-rcp\\">Print / Download Receipt (PDF)</button><button type=\\"button\\" class=\\"btn-sec\\" id=\\"btn-new-session\\">Start New Order</button></div>"',
    '        + "</div>";',
    '    } else if (ps.pendingVerification) {',
    '      var isCashPend = String(ps.pendingMethod || "").toUpperCase() === "CASH";',
    '      paymentBlock = "<div class=\\"upi-box no-print\\" style=\\"background:#fffbeb;border-color:#fcd34d\\"><div class=\\"upi-title\\" style=\\"color:#92400e\\">" + (isCashPend ? "Cash Payment Awaiting Staff Verification" : "UPI Payment Awaiting Staff Verification") + "</div>"',
    '        + "<div class=\\"upi-amt\\" style=\\"color:#78350f\\">" + esc(fmtMoney(ps.pendingAmount || rb.balanceDue)) + "</div>"',
    '        + "<p class=\\"upi-inst\\">" + (isCashPend ? "Please pay the cash amount to restaurant staff. Your payment will be confirmed after staff verification." : ("We received your UPI verification request" + (ps.pendingReference ? " (Ref: <strong>" + esc(ps.pendingReference) + "</strong>)" : "") + ". Staff will verify it against the restaurant UPI statement.")) + " This page updates automatically to <strong>PAID</strong> once confirmed.</p></div>";',
    '    } else {',
    '      paymentBlock = (ps.lastRejected ? "<div class=\\"alert no-print\\" style=\\"margin-top:12px;margin-bottom:0\\">Previous " + esc(ps.rejectedMethod || "") + " payment request could not be verified. " + esc(ps.rejectedReason || "Please try again.") + "</div>" : "")',
    '        + (state.payNotice ? "<div class=\\"no-print\\" style=\\"font-size:12px;color:#047857;font-weight:600;margin-top:10px\\">" + esc(state.payNotice) + "</div>" : "")',
    '        + "<div class=\\"upi-box no-print\\"><div class=\\"upi-title\\">Option A · Pay via Common Restaurant UPI QR</div>"',
    '        + "<div class=\\"upi-amt\\">" + esc(fmtMoney(rb.balanceDue)) + "</div>"',
    '        + "<p class=\\"upi-inst\\">Scan the restaurant\'s common UPI QR code and pay the exact displayed balance above. Your bill will be marked <strong>PAID</strong> only after staff confirms the transaction.</p>"',
    '        + "<form id=\\"upi-form\\"><div class=\\"field\\" style=\\"margin-top:0\\"><label for=\\"upi-ref\\">UPI Transaction Ref / UTR (optional)</label><input id=\\"upi-ref\\" type=\\"text\\" placeholder=\\"e.g. 435612345678\\" value=\\"" + esc(state.upiRef) + "\\"></div>"',
    '        + "<button type=\\"submit\\" class=\\"btn-primary\\" " + (state.paySubmitting ? "disabled" : "") + ">" + (state.paySubmitting === "UPI" ? "Sending UPI Request..." : "Request UPI Verification") + "</button></form></div>"',
    '        + "<div class=\\"upi-box no-print\\" style=\\"background:#fafaf9;border-color:#d6d3d1\\"><div class=\\"upi-title\\" style=\\"color:#1c1917\\">Option B · Pay by Cash</div>"',
    '        + "<div class=\\"upi-amt\\" style=\\"color:#1c1917\\">" + esc(fmtMoney(rb.balanceDue)) + "</div>"',
    '        + "<p class=\\"upi-inst\\">Please pay the cash amount to restaurant staff. Your payment will be confirmed after staff verification.</p>"',
    '        + "<button type=\\"button\\" class=\\"btn-sec\\" style=\\"width:100%;min-height:44px;font-size:13px\\" id=\\"btn-cash-req\\" " + (state.paySubmitting ? "disabled" : "") + ">" + (state.paySubmitting === "CASH" ? "Sending Cash Request..." : "Pay by Cash — Request Staff Verification") + "</button></div>";',
    '    }',
    '    slot.innerHTML = "<div class=\\"tracker\\">"',
    '      + "<div class=\\"trk-top no-print\\"><div>"',
    '      + "<div class=\\"trk-ok\\">Running Bill " + esc(rb.id) + " · " + esc((rb.orderCodes || []).length) + " order(s)</div>"',
    '      + "<div style=\\"margin-top:6px;display:flex;flex-wrap:wrap;gap:6px\\"><span class=\\"status-pill " + latestOrdCls + "\\">" + esc(latestOrdLbl) + "</span><span class=\\"status-pill " + pillCls + "\\">" + esc(pillTxt) + "</span></div>"',
    '      + "<div class=\\"trk-sub\\" style=\\"margin-top:6px\\">Combined Total: <strong class=\\"mono\\">" + esc(fmtMoney(rb.grandTotal)) + "</strong> · Balance Due: <strong class=\\"mono\\">" + esc(fmtMoney(rb.balanceDue)) + "</strong></div>"',
    '      + "<div class=\\"trk-sub\\">Live order &amp; payment status auto-checks every 10s · Last checked <span class=\\"mono\\">" + esc(timeTxt) + "</span></div>"',
    '      + "</div><button type=\\"button\\" class=\\"btn-sec\\" id=\\"btn-poll\\">" + (state.polling ? "Checking..." : "Refresh Status") + "</button></div>"',
    '      + (state.orderNotice ? "<div class=\\"ok-banner no-print\\">" + esc(state.orderNotice) + "</div>" : "")',
    '      + "<div class=\\"no-print\\" style=\\"margin-top:10px\\"><div style=\\"font-size:11px;font-weight:700;text-transform:uppercase;letter-spacing:0.04em;color:#57534e;margin-bottom:4px\\">Live Order Status</div>" + ordersHtml + "</div>"',
    '      + paymentBlock',
    '      + "</div>";',
    '    var btn = document.getElementById("btn-poll"); if (btn) btn.addEventListener("click", function(){ pollRunningBill(); });',
    '    var prBtn = document.getElementById("btn-print-rcp"); if (prBtn) prBtn.addEventListener("click", function(){ window.print(); });',
    '    var nsBtn = document.getElementById("btn-new-session"); if (nsBtn) nsBtn.addEventListener("click", function(){ saveVal(RB_KEY, null); state.runningBill = null; state.receiptNumber = ""; state.upiRef = ""; state.payNotice = ""; state.orderNotice = ""; renderTracker(); });',
    '    var upiForm = document.getElementById("upi-form"); if (upiForm) upiForm.addEventListener("submit", function(e){ e.preventDefault(); submitPaymentRequest("UPI"); });',
    '    var cashBtn = document.getElementById("btn-cash-req"); if (cashBtn) cashBtn.addEventListener("click", function(){ submitPaymentRequest("CASH"); });',
    '    var upiInput = document.getElementById("upi-ref"); if (upiInput) upiInput.addEventListener("input", function(e){ state.upiRef = e.target.value; });',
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
    '    var subtotalPaise = state.cart.reduce(function(s,c){ return s + toPaise(c.price) * c.quantity; }, 0);',
    '    var taxPct = Number(state.data.restaurant.taxRatePercent || 0);',
    '    var svcPct = Number(state.data.restaurant.serviceChargePercent || 0);',
    '    var taxPaise = Math.round(subtotalPaise * (taxPct / 100));',
    '    var svcPaise = Math.round(subtotalPaise * (svcPct / 100));',
    '    var subtotal = fromPaise(subtotalPaise);',
    '    var taxAmt = fromPaise(taxPaise);',
    '    var svcAmt = fromPaise(svcPaise);',
    '    var grand = fromPaise(subtotalPaise + taxPaise + svcPaise);',
    '    var mb = document.getElementById("mobile-bar");',
    '    if (totalCount > 0) {',
    '      mb.classList.remove("hidden");',
    '      document.getElementById("mb-count").textContent = totalCount + (totalCount === 1 ? " item in order" : " items in order");',
    '      document.getElementById("mb-total").textContent = fmtMoney(grand);',
    '    } else {',
    '      mb.classList.add("hidden");',
    '    }',
    '    if (state.cart.length === 0) {',
    '      panel.innerHTML = "<div class=\\"cart-hdr\\"><h2 class=\\"cart-title\\">My Order</h2><span class=\\"cart-cnt\\">0 items</span></div>"',
    '        + "<p style=\\"margin:8px 0;font-size:13px;color:#57534e;line-height:1.5\\">Select dishes from the menu to send your order directly to the kitchen for Table " + esc(state.data.table.tableNumber) + ".</p>";',
    '      return;',
    '    }',
    '    var linesHtml = state.cart.map(function(c){',
    '      return "<div class=\\"cart-line\\"><div class=\\"cart-line-top\\"><div style=\\"min-width:0;flex:1\\"><div style=\\"font-weight:600\\">" + esc(c.name) + "</div><div class=\\"cart-sub\\">" + c.quantity + " × " + esc(fmtMoney(c.price)) + "</div></div>"',
    '        + "<div class=\\"mono\\" style=\\"font-weight:700;white-space:nowrap\\">" + esc(fmtMoney(fromPaise(toPaise(c.price) * c.quantity))) + "</div></div>"',
    '        + "<div class=\\"cart-line-ctl\\"><div class=\\"stepper-ctl\\"><button type=\\"button\\" class=\\"qty-btn\\" data-cart-dec=\\"" + esc(c.menuItemId) + "\\" aria-label=\\"Decrease " + esc(c.name) + "\\">−</button><span class=\\"qty-val\\">" + c.quantity + "</span><button type=\\"button\\" class=\\"qty-btn plus\\" data-cart-inc=\\"" + esc(c.menuItemId) + "\\" aria-label=\\"Increase " + esc(c.name) + "\\">+</button></div>"',
    '        + "<button type=\\"button\\" class=\\"btn-rem\\" data-cart-rem=\\"" + esc(c.menuItemId) + "\\" aria-label=\\"Remove " + esc(c.name) + "\\">Remove</button></div></div>";',
    '    }).join("");',
    '    panel.innerHTML = "<div class=\\"cart-hdr\\"><h2 class=\\"cart-title\\">My Order · Summary</h2><span class=\\"cart-cnt\\">" + totalCount + (totalCount === 1 ? " item" : " items") + "</span></div>"',
    '      + "<form id=\\"order-form\\">" + linesHtml',
    '      + "<div class=\\"totals\\">"',
    '      + "<div class=\\"tot-row\\"><span>Subtotal</span><span class=\\"mono\\">" + esc(fmtMoney(subtotal)) + "</span></div>"',
    '      + (svcAmt > 0 ? "<div class=\\"tot-row\\"><span>Service Charge (" + esc(svcPct) + "%)</span><span class=\\"mono\\">" + esc(fmtMoney(svcAmt)) + "</span></div>" : "")',
    '      + (taxAmt > 0 ? "<div class=\\"tot-row\\"><span>Additional Charge</span><span class=\\"mono\\">" + esc(fmtMoney(taxAmt)) + "</span></div>" : "")',
    '      + "<div class=\\"tot-grand\\"><span>Final Payable</span><span class=\\"mono\\">" + esc(fmtMoney(grand)) + "</span></div>"',
    '      + "<p class=\\"note-small\\">Final payable amount is verified directly by the restaurant server.</p></div>"',
    '      + "<div class=\\"field\\"><label for=\\"g-name\\">Your Name (optional)</label><input id=\\"g-name\\" type=\\"text\\" placeholder=\\"Table Guest\\" value=\\"" + esc(state.customerName) + "\\"></div>"',
    '      + "<div class=\\"field\\"><label for=\\"g-notes\\">Kitchen Notes (allergies, timing)</label><input id=\\"g-notes\\" type=\\"text\\" placeholder=\\"e.g. Less spicy, serve drinks first\\" value=\\"" + esc(state.customerNotes) + "\\"></div>"',
    '      + "<button type=\\"submit\\" class=\\"btn-primary\\" " + (state.submitting ? "disabled" : "") + ">" + (state.submitting ? "Submitting Order..." : "Place Order · " + esc(fmtMoney(grand))) + "</button>"',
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
    '    if (state.runningBill && state.runningBill.status === "OPEN") {',
    '      pollRunningBill(state.runningBill.id);',
    '    }',
    '  }, 10000);',
    '  render();',
    '  pollRunningBill();',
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
