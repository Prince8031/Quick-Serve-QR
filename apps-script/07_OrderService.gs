/**
 * QUICK SERVE QR — Google Apps Script V8 Backend
 * Module 07: Customer Order Placement, Server-Side Price Validation, Idempotency & Order Status
 */

function qsBuildOrderCode_() {
  const num = Math.floor(1000 + Math.random() * 9000);
  const ts = String(Date.now()).slice(-3);
  return 'QS-' + num + ts.slice(0, 1);
}

var QS_RB_META_KEY_ = 'QS_RB_META_V1';
var QS_RB_ORD_KEY_ = 'QS_RB_ORD_V1';
var QS_RB_PAY_KEY_ = 'QS_RB_PAY_V1';

function qsRbLoadMap_(key) {
  try {
    const raw = PropertiesService.getScriptProperties().getProperty(key);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch (e) {
    Logger.log('RunningBill map read warning (' + key + '): ' + e);
    return {};
  }
}

function qsRbSaveMap_(key, map) {
  try {
    PropertiesService.getScriptProperties().setProperty(key, JSON.stringify(map || {}));
  } catch (e) {
    Logger.log('RunningBill map save warning (' + key + '): ' + e);
  }
}

function qsRbBuildId_(tableNumber, existingMeta) {
  const tbl = String(tableNumber || 'T').toUpperCase().replace(/[^A-Z0-9]+/g, '') || 'T';
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  for (let attempt = 0; attempt < 20; attempt++) {
    let suffix = '';
    for (let i = 0; i < 4; i++) {
      suffix += chars.charAt(Math.floor(Math.random() * chars.length));
    }
    const candidate = 'RB-' + tbl + '-' + suffix;
    if (!existingMeta[candidate]) return candidate;
  }
  return 'RB-' + tbl + '-' + String(Date.now()).slice(-5);
}

function qsRbLegacyIdForOrder_(order) {
  const tbl = String(order.tableNumber || 'T').toUpperCase().replace(/[^A-Z0-9]+/g, '') || 'T';
  const code = String(order.orderCode || order.id || 'ORD').toUpperCase().replace(/[^A-Z0-9]+/g, '').slice(-6);
  return 'RB-' + tbl + '-' + code;
}

/**
 * Resolves the runningBillId for an order using QS_RB_ORD_V1 or a deterministic legacy fallback.
 */
function qsRbResolveOrderBillId_(order, ordMap, metaMap) {
  if (!order) return '';
  if (ordMap[order.id]) return String(ordMap[order.id]);
  // Check if any meta record explicitly includes this orderId
  const metaKeys = Object.keys(metaMap);
  for (let i = 0; i < metaKeys.length; i++) {
    const m = metaMap[metaKeys[i]];
    if (m && Array.isArray(m.orderIds) && m.orderIds.indexOf(order.id) !== -1) {
      return metaKeys[i];
    }
  }
  return qsRbLegacyIdForOrder_(order);
}

/**
 * Finds the active OPEN runningBillId for a table, if one exists.
 */
function qsRbFindOpenForTable_(restaurantId, tableId, metaMap, ordMap) {
  const keys = Object.keys(metaMap);
  for (let i = 0; i < keys.length; i++) {
    const m = metaMap[keys[i]];
    if (m &&
        String(m.restaurantId) === String(restaurantId) &&
        String(m.tableId) === String(tableId) &&
        String(m.status) === 'OPEN') {
      return m.id;
    }
  }
  // Legacy fallback: check unpaid non-cancelled orders at this table not linked to a CLOSED bill
  const openOrders = qsFindWhere_('Orders', function (o) {
    return String(o.restaurantId) === String(restaurantId) &&
      String(o.tableId) === String(tableId) &&
      String(o.status) !== 'CANCELLED' &&
      String(o.paymentStatus) !== 'PAID';
  }).sort(function (a, b) {
    return String(a.createdAt || '').localeCompare(String(b.createdAt || ''));
  });
  for (let j = 0; j < openOrders.length; j++) {
    const existingRbId = qsRbResolveOrderBillId_(openOrders[j], ordMap, metaMap);
    const meta = metaMap[existingRbId];
    if (!meta || String(meta.status) === 'OPEN') {
      return existingRbId;
    }
  }
  return '';
}

/**
 * Links a newly placed order to an existing OPEN running bill for the table,
 * or creates a new OPEN running bill session if none exists.
 */
function qsRbAttachOrder_(restaurantId, table, order) {
  const metaMap = qsRbLoadMap_(QS_RB_META_KEY_);
  const ordMap = qsRbLoadMap_(QS_RB_ORD_KEY_);
  const existingRbId = qsRbFindOpenForTable_(restaurantId, table.id, metaMap, ordMap);
  const rbId = existingRbId || qsRbBuildId_(table.tableNumber, metaMap);
  const now = order.createdAt || qsNowIso_();

  if (!metaMap[rbId]) {
    metaMap[rbId] = {
      id: rbId,
      restaurantId: restaurantId,
      tableId: table.id,
      tableNumber: table.tableNumber,
      status: 'OPEN',
      orderIds: [order.id],
      openedAt: now,
      closedAt: '',
      receiptNumber: 'RCP-' + rbId,
      paidAt: '',
      paymentMethod: '',
      confirmedByUserId: '',
    };
  } else {
    if (!Array.isArray(metaMap[rbId].orderIds)) metaMap[rbId].orderIds = [];
    if (metaMap[rbId].orderIds.indexOf(order.id) === -1) {
      metaMap[rbId].orderIds.push(order.id);
    }
  }

  // Ensure any legacy unpaid orders sharing this fallback rbId are captured too
  if (existingRbId && metaMap[rbId].orderIds.length === 1) {
    qsFindWhere_('Orders', function (o) {
      return String(o.restaurantId) === String(restaurantId) &&
        String(o.tableId) === String(table.id) &&
        String(o.status) !== 'CANCELLED' &&
        String(o.paymentStatus) !== 'PAID' &&
        String(o.id) !== String(order.id);
    }).forEach(function (legacy) {
      const lId = qsRbResolveOrderBillId_(legacy, ordMap, metaMap);
      if (lId === rbId && metaMap[rbId].orderIds.indexOf(legacy.id) === -1) {
        metaMap[rbId].orderIds.push(legacy.id);
        ordMap[legacy.id] = rbId;
      }
    });
  }

  ordMap[order.id] = rbId;
  qsRbSaveMap_(QS_RB_META_KEY_, metaMap);
  qsRbSaveMap_(QS_RB_ORD_KEY_, ordMap);
  return rbId;
}

/**
 * Collects all payments linked to a running bill (by orderCode === runningBillId,
 * QS_RB_PAY_V1 metadata, or legacy payment.orderId inside bill orderIds),
 * deduplicated strictly by payment.id so nothing is ever double-counted.
 */
function qsRbGetPaymentsForBill_(restaurantId, rbId, orderIds, allPayments, payMeta) {
  const seen = {};
  const idSet = {};
  orderIds.forEach(function (id) { idSet[String(id)] = true; });
  const result = [];
  allPayments.forEach(function (p) {
    if (String(p.restaurantId) !== String(restaurantId)) return;
    if (seen[p.id]) return;
    const pm = payMeta[p.id] || {};
    const matchesRb = (pm.runningBillId && String(pm.runningBillId) === String(rbId)) ||
      String(p.orderCode || '').toUpperCase() === String(rbId).toUpperCase() ||
      Boolean(idSet[String(p.orderId)]);
    if (matchesRb) {
      seen[p.id] = true;
      result.push(p);
    }
  });
  result.sort(function (a, b) {
    return String(a.createdAt || '').localeCompare(String(b.createdAt || ''));
  });
  return result;
}

/**
 * Builds a complete RunningBill object strictly from live sheets + ScriptProperties metadata.
 * All monetary math uses integer paise.
 */
function qsRbBuildObject_(restaurantId, rbId, ordersForBill, allItemsByOrder, allPayments, metaMap, payMeta, includeInternal) {
  const nonCancelled = ordersForBill.filter(function (o) {
    return String(o.status) !== 'CANCELLED';
  }).sort(function (a, b) {
    return String(a.createdAt || '').localeCompare(String(b.createdAt || ''));
  });
  // When every order in a running bill is cancelled, remove the bill automatically
  if (nonCancelled.length === 0) return null;
  const activeOrders = nonCancelled;

  const meta = metaMap[rbId] || null;
  const orderIds = activeOrders.map(function (o) { return o.id; });
  const orderCodes = activeOrders.map(function (o) { return String(o.orderCode); });
  const firstOrder = activeOrders[0];
  const lastOrder = activeOrders[activeOrders.length - 1];

  let subtotalPaise = 0;
  let discountPaise = 0;
  let taxPaise = 0;
  let serviceChargePaise = 0;
  let grandTotalPaise = 0;
  const combinedItems = [];
  const orderSummaries = [];
  let customerName = 'Table Guest';

  activeOrders.forEach(function (o) {
    const oItems = (allItemsByOrder[o.id] || []).map(function (it) {
      const clean = includeInternal ? Object.assign({}, it) : qsStripInternal_(it);
      return clean;
    });
    if (o.customerName && String(o.customerName).trim() && String(o.customerName).trim() !== 'Table Guest') {
      customerName = String(o.customerName).trim();
    }
    subtotalPaise += qsToPaise_(o.subtotal);
    discountPaise += qsToPaise_(o.discountAmount);
    taxPaise += qsToPaise_(o.taxAmount);
    serviceChargePaise += qsToPaise_(o.serviceChargeAmount);
    grandTotalPaise += qsToPaise_(o.grandTotal);

    oItems.forEach(function (it) {
      combinedItems.push(Object.assign({}, it, { orderCode: String(o.orderCode) }));
    });

    orderSummaries.push({
      id: o.id,
      orderCode: String(o.orderCode),
      status: String(o.status),
      paymentStatus: String(o.paymentStatus),
      customerName: String(o.customerName || 'Table Guest'),
      customerNotes: String(o.customerNotes || ''),
      subtotal: qsFromPaise_(qsToPaise_(o.subtotal)),
      taxAmount: qsFromPaise_(qsToPaise_(o.taxAmount)),
      serviceChargeAmount: qsFromPaise_(qsToPaise_(o.serviceChargeAmount)),
      discountAmount: qsFromPaise_(qsToPaise_(o.discountAmount)),
      grandTotal: qsFromPaise_(qsToPaise_(o.grandTotal)),
      createdAt: String(o.createdAt || ''),
      updatedAt: String(o.updatedAt || ''),
      items: oItems,
    });
  });

  const billPayments = qsRbGetPaymentsForBill_(restaurantId, rbId, orderIds, allPayments, payMeta);
  const paidPayments = billPayments.filter(function (p) { return String(p.status) === 'PAID'; });
  const pendingPayments = billPayments.filter(function (p) { return String(p.status) === 'PENDING'; });
  const rejectedPayments = billPayments.filter(function (p) { return String(p.status) === 'REJECTED'; });

  const paidPaise = paidPayments.reduce(function (sum, p) { return sum + qsToPaise_(p.amount); }, 0);
  const balancePaise = Math.max(0, grandTotalPaise - paidPaise);

  const allOrdersPaid = activeOrders.every(function (o) {
    return String(o.paymentStatus) === 'PAID' || String(o.status) === 'CANCELLED';
  });
  const isPaid = nonCancelled.length > 0 && ((grandTotalPaise > 0 && balancePaise === 0) || allOrdersPaid);
  const isClosed = Boolean((meta && String(meta.status) === 'CLOSED') || isPaid);
  const paymentStatus = isPaid ? 'PAID' : (paidPaise > 0 ? 'PARTIAL' : 'UNPAID');

  const methodsSet = [];
  paidPayments.forEach(function (p) {
    const m = String(p.method || '').toUpperCase();
    if (m && methodsSet.indexOf(m) === -1) methodsSet.push(m);
  });

  const latestPending = pendingPayments.length > 0 ? pendingPayments[pendingPayments.length - 1] : null;
  const latestRejected = rejectedPayments.length > 0 ? rejectedPayments[rejectedPayments.length - 1] : null;
  const latestPaid = paidPayments.length > 0 ? paidPayments[paidPayments.length - 1] : null;
  const rejectedMeta = latestRejected ? (payMeta[latestRejected.id] || {}) : {};
  const showRejected = Boolean(latestRejected && !latestPending && !isPaid &&
    (!latestPaid || String(latestRejected.createdAt || '') >= String(latestPaid.createdAt || '')));

  const confirmedAt = isPaid
    ? String((meta && meta.paidAt) || (latestPaid && (latestPaid.paidAt || latestPaid.createdAt)) || lastOrder.updatedAt || '')
    : '';

  const receiptNumber = 'RCP-' + rbId;
  const paymentMethodLabel = methodsSet.length > 0
    ? methodsSet.join(' + ')
    : (latestPending ? (String(latestPending.method || 'UPI') + ' (Pending)') : 'Unpaid');

  return {
    id: rbId,
    restaurantId: restaurantId,
    tableId: String(firstOrder.tableId),
    tableNumber: String(firstOrder.tableNumber),
    customerName: customerName,
    status: isClosed ? 'CLOSED' : 'OPEN',
    paymentStatus: paymentStatus,
    receiptNumber: receiptNumber,
    orderIds: orderIds,
    orderCodes: orderCodes,
    orders: orderSummaries,
    items: combinedItems,
    subtotal: qsFromPaise_(subtotalPaise),
    discountAmount: qsFromPaise_(discountPaise),
    taxAmount: qsFromPaise_(taxPaise),
    serviceChargeAmount: qsFromPaise_(serviceChargePaise),
    grandTotal: qsFromPaise_(grandTotalPaise),
    paidAmount: qsFromPaise_(paidPaise),
    balanceDue: qsFromPaise_(balancePaise),
    paymentMethods: methodsSet,
    paymentMethodLabel: paymentMethodLabel,
    paymentReference: paidPayments.map(function (p) { return String(p.reference || '').trim(); }).filter(Boolean).join(', '),
    openedAt: String((meta && meta.openedAt) || firstOrder.createdAt || ''),
    latestOrderAt: String(lastOrder.createdAt || lastOrder.updatedAt || ''),
    itemCount: combinedItems.reduce(function (sum, it) { return sum + Number(it.quantity || 0); }, 0),
    closedAt: isClosed ? String((meta && meta.closedAt) || confirmedAt || lastOrder.updatedAt || '') : '',
    confirmedAt: confirmedAt,
    paymentSummary: {
      status: paymentStatus,
      pendingVerification: Boolean(latestPending && balancePaise > 0),
      pendingAmount: latestPending ? qsFromPaise_(qsToPaise_(latestPending.amount)) : 0,
      pendingMethod: latestPending ? String(latestPending.method || 'UPI').toUpperCase() : '',
      pendingReference: latestPending ? String(latestPending.reference || '') : '',
      pendingSubmittedAt: latestPending ? String(latestPending.createdAt || '') : '',
      lastRejected: showRejected,
      rejectedMethod: showRejected && latestRejected ? String(latestRejected.method || '').toUpperCase() : '',
      rejectedReference: showRejected && latestRejected ? String(latestRejected.reference || '') : '',
      rejectedReason: showRejected ? String(rejectedMeta.rejectionReason || 'Payment could not be verified by staff.') : '',
      method: methodsSet.length > 0 ? methodsSet.join(' + ') : (latestPending ? String(latestPending.method || 'UPI') : ''),
      reference: paidPayments.map(function (p) { return String(p.reference || '').trim(); }).filter(Boolean).join(', '),
      paidAmount: qsFromPaise_(paidPaise),
      balanceDue: qsFromPaise_(balancePaise),
      confirmedAt: confirmedAt,
      runningBillId: rbId,
    },
  };
}

function qsRbGetRestaurantInfo_(restaurant) {
  const settingsArr = qsFindWhere_('Settings', function (s) {
    return String(s.restaurantId) === String(restaurant.id);
  });
  const codeSymbolMap = { INR: '₹', USD: '$', EUR: '€', GBP: '£' };
  const fallbackSymbol = codeSymbolMap[String(restaurant.currency || 'INR').toUpperCase()] || '₹';
  const settings = settingsArr.length > 0 ? qsStripInternal_(settingsArr[0]) : {};
  return {
    name: String(restaurant.name || 'Quick Serve QR'),
    address: String(restaurant.address || ''),
    phone: String(restaurant.phone || ''),
    currency: String(restaurant.currency || 'INR'),
    currencySymbol: String(settings.currencySymbol || fallbackSymbol),
    receiptFooter: String(settings.receiptFooter || ('Thank you for dining at ' + (restaurant.name || 'our restaurant') + '.')),
  };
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

  const ordMap = qsRbLoadMap_(QS_RB_ORD_KEY_);
  const metaMap = qsRbLoadMap_(QS_RB_META_KEY_);

  return orders.map(function (o) {
    const copy = Object.assign({}, qsStripInternal_(o));
    copy.items = grouped[o.id] || [];
    copy.runningBillId = qsRbResolveOrderBillId_(o, ordMap, metaMap);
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
      const dupOrder = qsAttachItemsToOrders_(restaurantId, [existingDup[0]])[0];
      return {
        duplicatePrevented: true,
        runningBillId: dupOrder.runningBillId || '',
        order: dupOrder,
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
    let subtotalPaise = 0;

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

      // Authoritative server-side pricing in integer paise
      const unitPricePaise = qsToPaise_(item.price);
      if (unitPricePaise <= 0) {
        throw { code: 'VALIDATION_ERROR', message: 'Invalid menu price for: ' + item.name };
      }
      const lineTotalPaise = unitPricePaise * quantity;
      subtotalPaise += lineTotalPaise;

      validatedLines.push({
        menuItem: item,
        quantity: quantity,
        unitPrice: qsFromPaise_(unitPricePaise),
        lineTotal: qsFromPaise_(lineTotalPaise),
        notes: String(req.notes || '').trim().slice(0, 160),
      });
    }

    const subtotal = qsFromPaise_(subtotalPaise);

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
    const taxPaise = Math.round(subtotalPaise * (taxRate / 100));
    const serviceChargePaise = Math.round(subtotalPaise * (serviceChargeRate / 100));
    const taxAmount = qsFromPaise_(taxPaise);
    const serviceChargeAmount = qsFromPaise_(serviceChargePaise);
    const grandTotal = qsFromPaise_(subtotalPaise + taxPaise + serviceChargePaise);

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

    const runningBillId = qsRbAttachOrder_(restaurantId, table, orderRow);
    orderRow.runningBillId = runningBillId;

    qsUpdateRowById_('Tables', table.id, { status: 'OCCUPIED', updatedAt: now });
    qsLogAudit_(restaurantId, 'CUSTOMER', 'CUSTOMER', 'ORDER_PLACED', 'Order', orderId,
      'Order ' + orderCode + ' placed for Table ' + table.tableNumber + ' (Bill ' + runningBillId + ') total=' + grandTotal,
      { itemCount: createdItems.length, grandTotal: grandTotal, runningBillId: runningBillId });

    orderRow.items = createdItems;
    return { duplicatePrevented: false, runningBillId: runningBillId, order: orderRow };
  });
}

/**
 * Public endpoint: returns the active OPEN running bill for the table matching qrToken,
 * or a specific CLOSED running bill belonging strictly to that table when runningBillId is supplied.
 * Never exposes staff IDs, idempotency keys, or other tables' data.
 */
function qsHandleGetPublicRunningBill_(payload) {
  const qrToken = qsRequireString_(payload.qrToken, 'QR token', 6, 120);
  const requestedRbId = payload.runningBillId ? String(payload.runningBillId).trim().toUpperCase() : '';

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

  const metaMap = qsRbLoadMap_(QS_RB_META_KEY_);
  const ordMap = qsRbLoadMap_(QS_RB_ORD_KEY_);
  const payMeta = qsRbLoadMap_(QS_RB_PAY_KEY_);

  const tableOrders = qsFindWhere_('Orders', function (o) {
    return String(o.restaurantId) === String(table.restaurantId) &&
      String(o.tableId) === String(table.id);
  });

  const grouped = {};
  tableOrders.forEach(function (o) {
    const rbId = qsRbResolveOrderBillId_(o, ordMap, metaMap).toUpperCase();
    if (!grouped[rbId]) grouped[rbId] = [];
    grouped[rbId].push(o);
  });

  let targetRbId = '';
  if (requestedRbId) {
    if (!grouped[requestedRbId]) {
      // Strictly scope to this table — do not leak other tables' bills
      return {
        runningBill: null,
        receiptNumber: '',
        restaurantInfo: qsRbGetRestaurantInfo_(restaurant),
        polledAt: qsNowIso_(),
      };
    }
    targetRbId = requestedRbId;
  } else {
    targetRbId = String(qsRbFindOpenForTable_(table.restaurantId, table.id, metaMap, ordMap) || '').toUpperCase();
  }

  if (!targetRbId || !grouped[targetRbId]) {
    return {
      runningBill: null,
      receiptNumber: '',
      restaurantInfo: qsRbGetRestaurantInfo_(restaurant),
      polledAt: qsNowIso_(),
    };
  }

  const allItems = qsFindWhere_('OrderItems', function (oi) {
    return String(oi.restaurantId) === String(table.restaurantId);
  }).map(qsStripInternal_);
  const itemsByOrder = {};
  allItems.forEach(function (it) {
    if (!itemsByOrder[it.orderId]) itemsByOrder[it.orderId] = [];
    itemsByOrder[it.orderId].push(it);
  });

  const allPayments = qsFindWhere_('Payments', function (p) {
    return String(p.restaurantId) === String(table.restaurantId);
  });

  const bill = qsRbBuildObject_(table.restaurantId, targetRbId, grouped[targetRbId], itemsByOrder, allPayments, metaMap, payMeta, false);
  const allCancelled = !bill && grouped[targetRbId].length > 0 && grouped[targetRbId].every(function (o) {
    return String(o.status) === 'CANCELLED';
  });
  return {
    runningBill: bill,
    cancelled: allCancelled,
    receiptNumber: bill ? bill.receiptNumber : '',
    restaurantInfo: qsRbGetRestaurantInfo_(restaurant),
    polledAt: qsNowIso_(),
  };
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

  const order = orders[0];
  const metaMap = qsRbLoadMap_(QS_RB_META_KEY_);
  const ordMap = qsRbLoadMap_(QS_RB_ORD_KEY_);
  const payMeta = qsRbLoadMap_(QS_RB_PAY_KEY_);
  const rbId = qsRbResolveOrderBillId_(order, ordMap, metaMap);
  const allPayments = qsFindWhere_('Payments', function (p) {
    return String(p.restaurantId) === String(table.restaurantId);
  });
  const billOrderIds = (metaMap[rbId] && Array.isArray(metaMap[rbId].orderIds))
    ? metaMap[rbId].orderIds
    : [order.id];
  const orderPayments = qsRbGetPaymentsForBill_(table.restaurantId, rbId, billOrderIds, allPayments, payMeta);

  const paidPayments = orderPayments.filter(function (p) { return String(p.status) === 'PAID'; });
  const pendingPayments = orderPayments.filter(function (p) { return String(p.status) === 'PENDING'; });
  const rejectedPayments = orderPayments.filter(function (p) { return String(p.status) === 'REJECTED'; });

  const paidPaise = paidPayments.reduce(function (sum, p) { return sum + qsToPaise_(p.amount); }, 0);
  const grandPaise = qsToPaise_(order.grandTotal);
  const balancePaise = Math.max(0, grandPaise - paidPaise);
  const latestPending = pendingPayments.length > 0 ? pendingPayments[pendingPayments.length - 1] : null;
  const latestRejected = rejectedPayments.length > 0 ? rejectedPayments[rejectedPayments.length - 1] : null;
  const latestPaid = paidPayments.length > 0 ? paidPayments[paidPayments.length - 1] : null;
  const latestRejectedMeta = latestRejected ? (payMeta[latestRejected.id] || {}) : {};
  const methodsSet = [];
  paidPayments.forEach(function (p) {
    const m = String(p.method || '').toUpperCase();
    if (m && methodsSet.indexOf(m) === -1) methodsSet.push(m);
  });

  const safeOrder = qsAttachItemsToOrders_(table.restaurantId, [order])[0];
  delete safeOrder.idempotencyKey;

  const cleanedCode = String(order.orderCode || order.id || '').trim().toUpperCase().replace(/[^A-Z0-9-]+/g, '');
  const receiptNumber = cleanedCode.indexOf('RCP-') === 0 ? cleanedCode : 'RCP-' + (cleanedCode || 'ORDER');

  // Show rejection notice only when no newer pending or paid attempt exists
  const showRejected = Boolean(latestRejected && !latestPending && String(order.paymentStatus) !== 'PAID' &&
    (!latestPaid || String(latestRejected.createdAt || '') >= String(latestPaid.createdAt || '')));

  return {
    order: safeOrder,
    receiptNumber: receiptNumber,
    paymentSummary: {
      status: String(order.paymentStatus || 'UNPAID'),
      pendingVerification: Boolean(latestPending && balancePaise > 0),
      pendingAmount: latestPending ? qsFromPaise_(qsToPaise_(latestPending.amount)) : 0,
      pendingMethod: latestPending ? String(latestPending.method || 'UPI').toUpperCase() : '',
      pendingReference: latestPending ? String(latestPending.reference || '') : '',
      pendingSubmittedAt: latestPending ? String(latestPending.createdAt || '') : '',
      lastRejected: showRejected,
      rejectedMethod: showRejected && latestRejected ? String(latestRejected.method || '').toUpperCase() : '',
      rejectedReference: showRejected && latestRejected ? String(latestRejected.reference || '') : '',
      rejectedReason: showRejected ? String(latestRejectedMeta.rejectionReason || '') : '',
      method: methodsSet.length > 0 ? methodsSet.join(' + ') : (latestPending ? String(latestPending.method || 'UPI') : ''),
      reference: paidPayments.map(function (p) { return String(p.reference || '').trim(); }).filter(Boolean).join(', '),
      paidAmount: qsFromPaise_(paidPaise),
      balanceDue: qsFromPaise_(balancePaise),
      confirmedAt: latestPaid ? String(latestPaid.paidAt || latestPaid.createdAt || '') : '',
      runningBillId: rbId,
    },
    restaurantInfo: qsRbGetRestaurantInfo_(restaurant),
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

    // Auto-close running bill & reject pending payment requests when cancelling leaves zero active orders in the bill
    if (nextStatus === 'CANCELLED') {
      const metaMap = qsRbLoadMap_(QS_RB_META_KEY_);
      const ordMap = qsRbLoadMap_(QS_RB_ORD_KEY_);
      const payMeta = qsRbLoadMap_(QS_RB_PAY_KEY_);
      const rbId = qsRbResolveOrderBillId_(existing, ordMap, metaMap);
      if (rbId) {
        const remainingInBill = qsFindWhere_('Orders', function (o) {
          return String(o.restaurantId) === String(ctx.restaurantId) &&
            String(o.id) !== orderId &&
            String(o.status) !== 'CANCELLED' &&
            qsRbResolveOrderBillId_(o, ordMap, metaMap).toUpperCase() === String(rbId).toUpperCase();
        });
        if (remainingInBill.length === 0) {
          if (metaMap[rbId]) {
            metaMap[rbId].status = 'CLOSED';
            metaMap[rbId].closedAt = now;
            qsRbSaveMap_(QS_RB_META_KEY_, metaMap);
          }
          // Auto-reject any lingering PENDING payment requests so staff cannot confirm a cancelled bill
          const billOrderIds = (metaMap[rbId] && Array.isArray(metaMap[rbId].orderIds))
            ? metaMap[rbId].orderIds
            : [orderId];
          const allPayments = qsFindWhere_('Payments', function (p) {
            return String(p.restaurantId) === String(ctx.restaurantId);
          });
          const pendingForBill = qsRbGetPaymentsForBill_(ctx.restaurantId, rbId, billOrderIds, allPayments, payMeta)
            .filter(function (p) { return String(p.status) === 'PENDING'; });
          if (pendingForBill.length > 0) {
            pendingForBill.forEach(function (p) {
              qsUpdateRowById_('Payments', p.id, {
                status: 'REJECTED',
                processedByUserId: ctx.userId,
                paidAt: now,
              });
              payMeta[p.id] = Object.assign({}, payMeta[p.id] || {}, {
                rejectionReason: 'Order cancelled — payment request automatically removed.',
                rejectedByUserId: ctx.userId,
                rejectedAt: now,
              });
            });
            qsRbSaveMap_(QS_RB_PAY_KEY_, payMeta);
          }
        }
      }
      if (existing.tableId) {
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
    }

    qsLogAudit_(ctx.restaurantId, ctx.userId, ctx.role, 'ORDER_STATUS_UPDATED', 'Order', orderId,
      'Order ' + existing.orderCode + ' moved ' + existing.status + ' -> ' + nextStatus,
      { from: existing.status, to: nextStatus });

    return qsAttachItemsToOrders_(ctx.restaurantId, [updated])[0];
  });
}
