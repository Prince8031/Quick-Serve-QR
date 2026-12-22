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
