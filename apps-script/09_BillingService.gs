/**
 * QUICK SERVE QR — Google Apps Script V8 Backend
 * Module 09: Billing, Payment Recording & Settlement
 */

function qsHandleListPayments_(ctx) {
  qsRequireRoles_(ctx, [QS_ROLES.OWNER, QS_ROLES.MANAGER, QS_ROLES.CASHIER]);
  const metaMap = qsRbLoadMap_(QS_RB_META_KEY_);
  const ordMap = qsRbLoadMap_(QS_RB_ORD_KEY_);
  const payMeta = qsRbLoadMap_(QS_RB_PAY_KEY_);

  const ordersById = {};
  qsFindWhere_('Orders', function (o) {
    return String(o.restaurantId) === String(ctx.restaurantId);
  }).forEach(function (o) {
    ordersById[o.id] = o;
  });

  return qsFindWhere_('Payments', function (p) {
    return String(p.restaurantId) === String(ctx.restaurantId);
  })
    .map(function (p) {
      const clean = qsStripInternal_(p);
      const pm = payMeta[p.id] || {};
      const order = ordersById[p.orderId] || null;
      const rbId = pm.runningBillId ||
        (String(p.orderCode || '').toUpperCase().indexOf('RB-') === 0 ? String(p.orderCode) : '') ||
        (order ? qsRbResolveOrderBillId_(order, ordMap, metaMap) : '');
      const rbMeta = rbId ? metaMap[rbId] : null;
      const orderIds = Array.isArray(pm.orderIds) && pm.orderIds.length > 0
        ? pm.orderIds
        : (rbMeta && Array.isArray(rbMeta.orderIds) && rbMeta.orderIds.length > 0 ? rbMeta.orderIds : (p.orderId ? [p.orderId] : []));
      return Object.assign({}, clean, {
        runningBillId: rbId,
        orderIds: orderIds,
        tableNumber: pm.tableNumber || (rbMeta ? rbMeta.tableNumber : (order ? order.tableNumber : '')),
        customerName: pm.customerName || (order ? order.customerName : ''),
        rejectionReason: pm.rejectionReason || '',
        rejectedAt: pm.rejectedAt || '',
      });
    })
    .sort(function (a, b) {
      return String(b.paidAt || b.createdAt).localeCompare(String(a.paidAt || a.createdAt));
    });
}

/**
 * Lists all Running Bills (OPEN & CLOSED) for staff dashboards.
 */
function qsHandleListRunningBills_(ctx) {
  qsRequireRoles_(ctx, [QS_ROLES.OWNER, QS_ROLES.MANAGER, QS_ROLES.CASHIER, QS_ROLES.KITCHEN, QS_ROLES.STAFF]);
  const metaMap = qsRbLoadMap_(QS_RB_META_KEY_);
  const ordMap = qsRbLoadMap_(QS_RB_ORD_KEY_);
  const payMeta = qsRbLoadMap_(QS_RB_PAY_KEY_);

  const orders = qsFindWhere_('Orders', function (o) {
    return String(o.restaurantId) === String(ctx.restaurantId);
  });
  const allItems = qsFindWhere_('OrderItems', function (oi) {
    return String(oi.restaurantId) === String(ctx.restaurantId);
  }).map(qsStripInternal_);
  const itemsByOrder = {};
  allItems.forEach(function (it) {
    if (!itemsByOrder[it.orderId]) itemsByOrder[it.orderId] = [];
    itemsByOrder[it.orderId].push(it);
  });
  const allPayments = qsFindWhere_('Payments', function (p) {
    return String(p.restaurantId) === String(ctx.restaurantId);
  });

  const grouped = {};
  orders.forEach(function (o) {
    const rbId = qsRbResolveOrderBillId_(o, ordMap, metaMap);
    if (!grouped[rbId]) grouped[rbId] = [];
    grouped[rbId].push(o);
  });

  const bills = [];
  Object.keys(grouped).forEach(function (rbId) {
    const built = qsRbBuildObject_(ctx.restaurantId, rbId, grouped[rbId], itemsByOrder, allPayments, metaMap, payMeta, false);
    if (built) bills.push(built);
  });

  bills.sort(function (a, b) {
    if (a.status !== b.status) return a.status === 'OPEN' ? -1 : 1;
    return String(b.openedAt || '').localeCompare(String(a.openedAt || ''));
  });
  return bills;
}

/**
 * Helper: allocates cumulative PAID paise across a running bill's non-cancelled orders (oldest first).
 * Closes the running bill metadata & frees table ONLY when balanceDuePaise === 0.
 */
function qsRbAllocateAndSync_(restaurantId, rbId, metaMap, ordMap, payMeta, now, actorUserId) {
  const allOrders = qsFindWhere_('Orders', function (o) {
    return String(o.restaurantId) === String(restaurantId);
  });
  const billOrders = allOrders.filter(function (o) {
    return qsRbResolveOrderBillId_(o, ordMap, metaMap).toUpperCase() === String(rbId).toUpperCase() &&
      String(o.status) !== 'CANCELLED';
  }).sort(function (a, b) {
    return String(a.createdAt || '').localeCompare(String(b.createdAt || ''));
  });

  if (billOrders.length === 0) {
    return { paidPaise: 0, grandTotalPaise: 0, balancePaise: 0, fullyPaid: false, orderIds: [], orderCodes: [] };
  }

  const orderIds = billOrders.map(function (o) { return o.id; });
  const orderCodes = billOrders.map(function (o) { return String(o.orderCode); });
  const allPayments = qsFindWhere_('Payments', function (p) {
    return String(p.restaurantId) === String(restaurantId);
  });
  const billPayments = qsRbGetPaymentsForBill_(restaurantId, rbId, orderIds, allPayments, payMeta);
  const paidPayments = billPayments.filter(function (p) { return String(p.status) === 'PAID'; });

  const paidPaise = paidPayments.reduce(function (sum, p) { return sum + qsToPaise_(p.amount); }, 0);
  const grandTotalPaise = billOrders.reduce(function (sum, o) { return sum + qsToPaise_(o.grandTotal); }, 0);
  const balancePaise = Math.max(0, grandTotalPaise - paidPaise);
  const fullyPaid = grandTotalPaise > 0 && balancePaise === 0;

  let remainingToAllocate = paidPaise;
  billOrders.forEach(function (o) {
    const oGrandPaise = qsToPaise_(o.grandTotal);
    const allocatedPaise = Math.min(oGrandPaise, Math.max(0, remainingToAllocate));
    remainingToAllocate = Math.max(0, remainingToAllocate - allocatedPaise);

    const oPaid = fullyPaid || (oGrandPaise > 0 && allocatedPaise >= oGrandPaise);
    const nextPayStatus = oPaid ? 'PAID' : (allocatedPaise > 0 ? 'PARTIAL' : 'UNPAID');
    const updates = {};
    if (String(o.paymentStatus) !== nextPayStatus) {
      updates.paymentStatus = nextPayStatus;
    }
    if (oPaid && ['READY', 'SERVED', 'CONFIRMED', 'PENDING', 'PREPARING'].indexOf(String(o.status)) !== -1) {
      updates.status = 'COMPLETED';
    }
    if (Object.keys(updates).length > 0) {
      updates.updatedAt = now;
      qsUpdateRowById_('Orders', o.id, updates);
    }
  });

  const firstOrder = billOrders[0];
  const methodsSet = [];
  paidPayments.forEach(function (p) {
    const m = String(p.method || '').toUpperCase();
    if (m && methodsSet.indexOf(m) === -1) methodsSet.push(m);
  });

  if (!metaMap[rbId]) {
    metaMap[rbId] = {
      id: rbId,
      restaurantId: restaurantId,
      tableId: firstOrder.tableId,
      tableNumber: firstOrder.tableNumber,
      status: fullyPaid ? 'CLOSED' : 'OPEN',
      orderIds: orderIds,
      openedAt: firstOrder.createdAt || now,
      closedAt: fullyPaid ? now : '',
      receiptNumber: 'RCP-' + rbId,
      paidAt: fullyPaid ? now : '',
      paymentMethod: methodsSet.join(' + '),
      confirmedByUserId: fullyPaid ? (actorUserId || '') : '',
    };
  } else {
    metaMap[rbId].orderIds = orderIds;
    metaMap[rbId].paymentMethod = methodsSet.join(' + ');
    if (fullyPaid) {
      metaMap[rbId].status = 'CLOSED';
      metaMap[rbId].closedAt = metaMap[rbId].closedAt || now;
      metaMap[rbId].paidAt = metaMap[rbId].paidAt || now;
      metaMap[rbId].confirmedByUserId = actorUserId || metaMap[rbId].confirmedByUserId || '';
    } else {
      metaMap[rbId].status = 'OPEN';
    }
  }
  qsRbSaveMap_(QS_RB_META_KEY_, metaMap);

  if (fullyPaid && firstOrder.tableId) {
    const otherOpen = qsFindWhere_('Orders', function (o) {
      return String(o.restaurantId) === String(restaurantId) &&
        String(o.tableId) === String(firstOrder.tableId) &&
        orderIds.indexOf(o.id) === -1 &&
        String(o.paymentStatus) !== 'PAID' &&
        String(o.status) !== 'CANCELLED';
    });
    if (otherOpen.length === 0) {
      qsUpdateRowById_('Tables', firstOrder.tableId, { status: 'AVAILABLE', updatedAt: now });
    }
  }

  return {
    paidPaise: paidPaise,
    grandTotalPaise: grandTotalPaise,
    balancePaise: balancePaise,
    fullyPaid: fullyPaid,
    orderIds: orderIds,
    orderCodes: orderCodes,
  };
}

/**
 * Customer submits a PENDING payment verification request (UPI or CASH) for their table's Running Bill.
 * SECURITY:
 * - Strictly validates qrToken belongs to the active table & restaurant.
 * - Creates a Payments row with status='PENDING' ONLY. NEVER marks a bill/order as PAID.
 * - Uses integer-paise arithmetic and idempotency checks to prevent duplicate requests.
 */
function qsHandleSubmitPaymentRequest_(payload) {
  return qsWithLock_(function () {
    const qrToken = qsRequireString_(payload.qrToken, 'QR token', 6, 120);
    const methodRaw = String(payload.method || 'UPI').trim().toUpperCase();
    if (methodRaw !== 'UPI' && methodRaw !== 'CASH') {
      throw { code: 'VALIDATION_ERROR', message: 'Customer payment method must be UPI or CASH.' };
    }
    const method = methodRaw;
    const reference = String(payload.reference || '').trim().slice(0, 80);
    const requestedRbId = payload.runningBillId ? String(payload.runningBillId).trim().toUpperCase() : '';
    const requestedOrderCode = payload.orderCode ? String(payload.orderCode).trim().toUpperCase() : '';
    const idempotencyKey = qsRequireString_(
      payload.idempotencyKey && String(payload.idempotencyKey).trim()
        ? String(payload.idempotencyKey).trim()
        : qsGenerateId_('payreq'),
      'Idempotency key',
      4,
      120
    );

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

    const allTableOrders = qsFindWhere_('Orders', function (o) {
      return String(o.restaurantId) === String(table.restaurantId) &&
        String(o.tableId) === String(table.id);
    }).sort(function (a, b) {
      return String(a.createdAt || '').localeCompare(String(b.createdAt || ''));
    });

    const tableOrders = allTableOrders.filter(function (o) {
      return String(o.status) !== 'CANCELLED';
    });

    if (tableOrders.length === 0) {
      const hasCancelledMatch = allTableOrders.some(function (o) {
        if (String(o.status) !== 'CANCELLED') return false;
        if (requestedRbId && qsRbResolveOrderBillId_(o, ordMap, metaMap).toUpperCase() === requestedRbId) return true;
        if (requestedOrderCode && String(o.orderCode).toUpperCase() === requestedOrderCode) return true;
        return !requestedRbId && !requestedOrderCode;
      });
      if (hasCancelledMatch) {
        throw { code: 'NOT_FOUND', message: 'This order was cancelled. No payment is required for this table.' };
      }
      throw { code: 'NOT_FOUND', message: 'No active orders found for this table.' };
    }

    let rbId = '';
    if (requestedRbId) {
      rbId = requestedRbId;
    } else if (requestedOrderCode) {
      const matched = tableOrders.filter(function (o) {
        return String(o.orderCode).toUpperCase() === requestedOrderCode;
      });
      if (matched.length === 0) {
        const cancelledMatched = allTableOrders.some(function (o) {
          return String(o.status) === 'CANCELLED' && String(o.orderCode).toUpperCase() === requestedOrderCode;
        });
        if (cancelledMatched) {
          throw { code: 'NOT_FOUND', message: 'This order was cancelled. No payment is required for this table.' };
        }
        throw { code: 'NOT_FOUND', message: 'Order not found for this table.' };
      }
      rbId = qsRbResolveOrderBillId_(matched[0], ordMap, metaMap).toUpperCase();
    } else {
      rbId = String(qsRbFindOpenForTable_(table.restaurantId, table.id, metaMap, ordMap) || '').toUpperCase();
    }

    const billOrders = tableOrders.filter(function (o) {
      return qsRbResolveOrderBillId_(o, ordMap, metaMap).toUpperCase() === rbId;
    });
    if (billOrders.length === 0) {
      const cancelledBill = allTableOrders.some(function (o) {
        return String(o.status) === 'CANCELLED' && qsRbResolveOrderBillId_(o, ordMap, metaMap).toUpperCase() === rbId;
      });
      throw {
        code: 'NOT_FOUND',
        message: cancelledBill
          ? 'This order was cancelled. No payment is required for this table.'
          : 'No active orders found for this running bill.',
      };
    }

    const orderIds = billOrders.map(function (o) { return o.id; });
    const anchorOrder = billOrders[billOrders.length - 1];
    const allPayments = qsFindWhere_('Payments', function (p) {
      return String(p.restaurantId) === String(table.restaurantId);
    });
    const billPayments = qsRbGetPaymentsForBill_(table.restaurantId, rbId, orderIds, allPayments, payMeta);
    const paidPaise = billPayments
      .filter(function (p) { return String(p.status) === 'PAID'; })
      .reduce(function (sum, p) { return sum + qsToPaise_(p.amount); }, 0);
    const grandPaise = billOrders.reduce(function (sum, o) { return sum + qsToPaise_(o.grandTotal); }, 0);
    const remainingPaise = Math.max(0, grandPaise - paidPaise);

    if (remainingPaise <= 0) {
      throw { code: 'CONFLICT', message: 'This running bill is already fully paid and verified.' };
    }

    const existingPending = billPayments.filter(function (p) { return String(p.status) === 'PENDING'; });
    if (existingPending.length > 0) {
      return {
        duplicatePrevented: true,
        status: 'PENDING',
        method: String(existingPending[0].method || method).toUpperCase(),
        runningBillId: rbId,
        amount: qsFromPaise_(qsToPaise_(existingPending[0].amount)),
        reference: String(existingPending[0].reference || ''),
        message: 'A payment verification request is already awaiting staff confirmation.',
      };
    }

    const idemStoreKey = 'PAY_REQ_' + qsSha256Hex_(String(table.restaurantId) + ':' + idempotencyKey).slice(0, 32);
    const cachedReq = CacheService.getScriptCache().get(idemStoreKey);
    if (cachedReq) {
      return {
        duplicatePrevented: true,
        status: 'PENDING',
        method: method,
        runningBillId: rbId,
        amount: qsFromPaise_(remainingPaise),
        reference: reference,
        message: 'Payment verification request was already submitted.',
      };
    }

    const maxAmount = qsFromPaise_(remainingPaise);
    const amount = payload.amount !== undefined && payload.amount !== null && payload.amount !== ''
      ? qsRoundMoney_(qsRequireNumber_(payload.amount, 'Payment amount', 0.01, maxAmount))
      : maxAmount;

    const now = qsNowIso_();
    const customerName = billOrders.reduce(function (acc, o) {
      const n = String(o.customerName || '').trim();
      return n && n !== 'Table Guest' ? n : acc;
    }, 'Table Guest');

    const payment = qsInsertRow_('Payments', {
      id: qsGenerateId_('pay'),
      restaurantId: table.restaurantId,
      orderId: anchorOrder.id,
      orderCode: rbId,
      amount: amount,
      method: method,
      reference: reference,
      status: 'PENDING',
      idempotencyKey: idempotencyKey,
      processedByUserId: '',
      paidAt: '',
      createdAt: now,
    });

    payMeta[payment.id] = {
      runningBillId: rbId,
      orderIds: orderIds,
      tableNumber: table.tableNumber,
      customerName: customerName,
      rejectionReason: '',
      rejectedByUserId: '',
      rejectedAt: '',
    };
    qsRbSaveMap_(QS_RB_PAY_KEY_, payMeta);

    try {
      CacheService.getScriptCache().put(idemStoreKey, payment.id, 21600);
    } catch (e) {
      Logger.log('Payment request idempotency cache warning: ' + e);
    }

    if (table.id && String(table.status) === 'OCCUPIED') {
      qsUpdateRowById_('Tables', table.id, { status: 'BILL_REQUESTED', updatedAt: now });
    }

    const msg = method === 'CASH'
      ? 'Please pay the cash amount to restaurant staff. Your payment will be confirmed after staff verification.'
      : 'Payment verification request submitted. Staff will verify your UPI transaction and mark the bill PAID.';

    qsLogAudit_(table.restaurantId, 'CUSTOMER', 'CUSTOMER',
      method === 'CASH' ? 'CASH_PAYMENT_REQUESTED' : 'UPI_PAYMENT_REQUESTED',
      'Payment', payment.id,
      'Customer requested ' + method + ' verification of ' + amount + ' for Running Bill ' + rbId +
        (reference ? ' (ref: ' + reference + ')' : ''),
      { runningBillId: rbId, orderIds: orderIds, tableNumber: table.tableNumber, amount: amount, method: method });

    return {
      duplicatePrevented: false,
      status: 'PENDING',
      method: method,
      runningBillId: rbId,
      amount: amount,
      reference: reference,
      message: msg,
    };
  });
}

/**
 * Backward-compatible alias for legacy UPI-only callers.
 */
function qsHandleSubmitUpiPaymentRequest_(payload) {
  return qsHandleSubmitPaymentRequest_(Object.assign({}, payload || {}, { method: 'UPI' }));
}

/**
 * Staff verifies and confirms a pending payment record (UPI or CASH).
 * Allocates paise safely across the running bill's orders and closes the bill ONLY when balance reaches zero.
 */
function qsHandleConfirmPayment_(ctx, payload) {
  qsRequireRoles_(ctx, [QS_ROLES.OWNER, QS_ROLES.MANAGER, QS_ROLES.CASHIER]);
  return qsWithLock_(function () {
    const paymentId = qsRequireString_(payload.paymentId, 'Payment ID', 3, 60);
    const reference = payload.reference !== undefined ? String(payload.reference || '').trim().slice(0, 120) : undefined;
    if (payload.confirmed !== true) {
      throw {
        code: 'VALIDATION_ERROR',
        message: 'You must explicitly confirm that the payment was verified before marking PAID.',
      };
    }

    const payment = qsFindById_('Payments', paymentId);
    if (!payment) throw { code: 'NOT_FOUND', message: 'Payment record not found.' };
    qsAssertRestaurantAccess_(ctx, payment.restaurantId);

    if (String(payment.status) === 'PAID') {
      throw { code: 'CONFLICT', message: 'This payment has already been confirmed.' };
    }
    if (String(payment.status) === 'REJECTED') {
      throw { code: 'CONFLICT', message: 'Cannot confirm a rejected payment record.' };
    }
    if (String(payment.status) !== 'PENDING') {
      throw { code: 'CONFLICT', message: 'Only pending payment requests can be confirmed.' };
    }

    const metaMap = qsRbLoadMap_(QS_RB_META_KEY_);
    const ordMap = qsRbLoadMap_(QS_RB_ORD_KEY_);
    const payMeta = qsRbLoadMap_(QS_RB_PAY_KEY_);
    const pm = payMeta[paymentId] || {};

    const order = qsFindById_('Orders', payment.orderId);
    const rbId = pm.runningBillId ||
      (String(payment.orderCode || '').toUpperCase().indexOf('RB-') === 0 ? String(payment.orderCode) : '') ||
      (order ? qsRbResolveOrderBillId_(order, ordMap, metaMap) : '');

    if (!rbId) {
      throw { code: 'NOT_FOUND', message: 'Linked running bill or order not found.' };
    }

    const allOrders = qsFindWhere_('Orders', function (o) {
      return String(o.restaurantId) === String(ctx.restaurantId);
    });
    const billOrders = allOrders.filter(function (o) {
      return qsRbResolveOrderBillId_(o, ordMap, metaMap).toUpperCase() === String(rbId).toUpperCase() &&
        String(o.status) !== 'CANCELLED';
    });
    if (billOrders.length === 0) {
      throw { code: 'CONFLICT', message: 'Cannot confirm payment for a cancelled or empty running bill.' };
    }

    const allPayments = qsFindWhere_('Payments', function (p) {
      return String(p.restaurantId) === String(ctx.restaurantId);
    });
    const existingPaidPaise = qsRbGetPaymentsForBill_(ctx.restaurantId, rbId, billOrders.map(function (o) { return o.id; }), allPayments, payMeta)
      .filter(function (p) { return String(p.status) === 'PAID'; })
      .reduce(function (sum, p) { return sum + qsToPaise_(p.amount); }, 0);

    const grandPaise = billOrders.reduce(function (sum, o) { return sum + qsToPaise_(o.grandTotal); }, 0);
    const remainingPaise = Math.max(0, grandPaise - existingPaidPaise);
    const payPaise = qsToPaise_(payment.amount);

    if (remainingPaise <= 0) {
      throw { code: 'CONFLICT', message: 'Running bill is already fully paid.' };
    }
    if (payPaise <= 0 || payPaise > remainingPaise) {
      throw { code: 'CONFLICT', message: 'Pending payment amount does not match the remaining bill balance.' };
    }

    const now = qsNowIso_();
    const updatedPayment = qsUpdateRowById_('Payments', paymentId, {
      status: 'PAID',
      reference: reference !== undefined && reference ? reference : String(payment.reference || ''),
      processedByUserId: ctx.userId,
      paidAt: now,
    });

    const alloc = qsRbAllocateAndSync_(ctx.restaurantId, rbId, metaMap, ordMap, payMeta, now, ctx.userId);

    qsLogAudit_(ctx.restaurantId, ctx.userId, ctx.role, 'PAYMENT_CONFIRMED', 'Payment', paymentId,
      'Confirmed ' + payment.method + ' payment of ' + qsFromPaise_(payPaise) + ' for Running Bill ' + rbId,
      { runningBillId: rbId, orderIds: alloc.orderIds, reference: updatedPayment.reference, fullyPaid: alloc.fullyPaid });

    return {
      payment: Object.assign({}, updatedPayment, { runningBillId: rbId, orderIds: alloc.orderIds }),
      runningBillId: rbId,
      orderId: payment.orderId,
      orderCode: order ? order.orderCode : rbId,
      orderCodes: alloc.orderCodes,
      remainingBalance: qsFromPaise_(alloc.balancePaise),
      fullyPaid: alloc.fullyPaid,
    };
  });
}

/**
 * Staff rejects a pending UPI or CASH payment request.
 * Running bill remains OPEN and unpaid so the customer can submit a fresh payment request.
 */
function qsHandleRejectPayment_(ctx, payload) {
  qsRequireRoles_(ctx, [QS_ROLES.OWNER, QS_ROLES.MANAGER, QS_ROLES.CASHIER]);
  return qsWithLock_(function () {
    const paymentId = qsRequireString_(payload.paymentId, 'Payment ID', 3, 60);
    const reason = String(payload.reason || 'Payment could not be verified by staff.').trim().slice(0, 160);

    const payment = qsFindById_('Payments', paymentId);
    if (!payment) throw { code: 'NOT_FOUND', message: 'Payment record not found.' };
    qsAssertRestaurantAccess_(ctx, payment.restaurantId);

    if (String(payment.status) !== 'PENDING') {
      throw { code: 'CONFLICT', message: 'Only pending payment requests can be rejected.' };
    }

    const payMeta = qsRbLoadMap_(QS_RB_PAY_KEY_);
    const now = qsNowIso_();
    const updatedPayment = qsUpdateRowById_('Payments', paymentId, {
      status: 'REJECTED',
      processedByUserId: ctx.userId,
      paidAt: now,
    });

    const existingPm = payMeta[paymentId] || {};
    payMeta[paymentId] = Object.assign({}, existingPm, {
      rejectionReason: reason,
      rejectedByUserId: ctx.userId,
      rejectedAt: now,
    });
    qsRbSaveMap_(QS_RB_PAY_KEY_, payMeta);

    qsLogAudit_(ctx.restaurantId, ctx.userId, ctx.role, 'PAYMENT_REJECTED', 'Payment', paymentId,
      'Rejected ' + payment.method + ' payment of ' + payment.amount + ' for ' + (existingPm.runningBillId || payment.orderCode) + ': ' + reason,
      { orderId: payment.orderId, runningBillId: existingPm.runningBillId || '', reason: reason });

    return {
      payment: Object.assign({}, updatedPayment, {
        runningBillId: existingPm.runningBillId || payment.orderCode,
        rejectionReason: reason,
      }),
      orderId: payment.orderId,
      runningBillId: existingPm.runningBillId || payment.orderCode,
      rejected: true,
      reason: reason,
    };
  });
}

/**
 * Staff records a direct payment at the counter (supports single orderId OR combined runningBillId).
 * Supports partial payments while keeping the running bill OPEN until balance reaches zero.
 */
function qsHandleRecordPayment_(ctx, payload) {
  qsRequireRoles_(ctx, [QS_ROLES.OWNER, QS_ROLES.MANAGER, QS_ROLES.CASHIER]);
  return qsWithLock_(function () {
    const requestedRbId = payload.runningBillId ? String(payload.runningBillId).trim().toUpperCase() : '';
    const rawOrderId = payload.orderId ? String(payload.orderId).trim() : '';
    if (!requestedRbId && !rawOrderId) {
      throw { code: 'VALIDATION_ERROR', message: 'Order ID or Running Bill ID is required.' };
    }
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
        message: 'Confirm payment receipt before marking this bill as paid.',
      };
    }

    const metaMap = qsRbLoadMap_(QS_RB_META_KEY_);
    const ordMap = qsRbLoadMap_(QS_RB_ORD_KEY_);
    const payMeta = qsRbLoadMap_(QS_RB_PAY_KEY_);

    const allOrders = qsFindWhere_('Orders', function (o) {
      return String(o.restaurantId) === String(ctx.restaurantId);
    });

    let rbId = requestedRbId;
    let anchorOrder = null;
    if (rawOrderId) {
      anchorOrder = qsFindById_('Orders', rawOrderId);
      if (!anchorOrder) throw { code: 'NOT_FOUND', message: 'Order not found.' };
      qsAssertRestaurantAccess_(ctx, anchorOrder.restaurantId);
      if (anchorOrder.status === 'CANCELLED') {
        throw { code: 'CONFLICT', message: 'Cannot record payment for a cancelled order.' };
      }
      if (!rbId) rbId = qsRbResolveOrderBillId_(anchorOrder, ordMap, metaMap).toUpperCase();
    }

    const billOrders = allOrders.filter(function (o) {
      return qsRbResolveOrderBillId_(o, ordMap, metaMap).toUpperCase() === rbId &&
        String(o.status) !== 'CANCELLED';
    }).sort(function (a, b) {
      return String(a.createdAt || '').localeCompare(String(b.createdAt || ''));
    });
    if (billOrders.length === 0) {
      throw { code: 'NOT_FOUND', message: 'No active orders found for running bill: ' + rbId };
    }
    if (!anchorOrder) anchorOrder = billOrders[billOrders.length - 1];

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

    if (matchedPayment) {
      const matchedPm = payMeta[matchedPayment.id] || {};
      const matchedRbId = String(matchedPm.runningBillId || (storedIdem && storedIdem.runningBillId) || matchedPayment.orderCode || '').toUpperCase();
      const matchedOrderId = String(matchedPayment.orderId || (storedIdem && storedIdem.orderId) || '');
      if (
        (rawOrderId && matchedOrderId && matchedOrderId !== rawOrderId) ||
        (rbId && matchedRbId && matchedRbId !== rbId)
      ) {
        throw {
          code: 'CONFLICT',
          message: 'This payment idempotency key was already used for a different order or running bill.',
        };
      }
      const allPayNow = qsFindWhere_('Payments', function (p) {
        return String(p.restaurantId) === String(ctx.restaurantId);
      });
      const paidNowPaise = qsRbGetPaymentsForBill_(ctx.restaurantId, rbId, billOrders.map(function (o) { return o.id; }), allPayNow, payMeta)
        .filter(function (p) { return String(p.status) === 'PAID'; })
        .reduce(function (sum, p) { return sum + qsToPaise_(p.amount); }, 0);
      const grandPaiseNow = billOrders.reduce(function (sum, o) { return sum + qsToPaise_(o.grandTotal); }, 0);
      const remNow = qsFromPaise_(Math.max(0, grandPaiseNow - paidNowPaise));
      return {
        duplicatePrevented: true,
        payment: qsStripInternal_(matchedPayment || {}),
        runningBillId: rbId,
        remainingBalance: remNow,
        fullyPaid: remNow <= 0,
      };
    }

    const allPayments = qsFindWhere_('Payments', function (p) {
      return String(p.restaurantId) === String(ctx.restaurantId);
    });
    const orderIds = billOrders.map(function (o) { return o.id; });
    const alreadyPaidPaise = qsRbGetPaymentsForBill_(ctx.restaurantId, rbId, orderIds, allPayments, payMeta)
      .filter(function (p) { return String(p.status) === 'PAID'; })
      .reduce(function (sum, p) { return sum + qsToPaise_(p.amount); }, 0);

    const grandPaise = billOrders.reduce(function (sum, o) { return sum + qsToPaise_(o.grandTotal); }, 0);
    const remainingBalance = qsFromPaise_(Math.max(0, grandPaise - alreadyPaidPaise));
    if (remainingBalance <= 0) {
      throw { code: 'CONFLICT', message: 'Running bill is already fully paid.' };
    }

    const amount = payload.amount !== undefined
      ? qsRoundMoney_(qsRequireNumber_(payload.amount, 'Payment amount', 0.01, remainingBalance))
      : remainingBalance;

    const now = qsNowIso_();
    const payment = qsInsertRow_('Payments', {
      id: qsGenerateId_('pay'),
      restaurantId: ctx.restaurantId,
      orderId: anchorOrder.id,
      orderCode: rbId,
      amount: amount,
      method: method,
      reference: reference,
      status: 'PAID',
      idempotencyKey: idempotencyKey,
      processedByUserId: ctx.userId,
      paidAt: now,
      createdAt: now,
    });

    payMeta[payment.id] = {
      runningBillId: rbId,
      orderIds: orderIds,
      tableNumber: anchorOrder.tableNumber,
      customerName: anchorOrder.customerName || 'Table Guest',
      rejectionReason: '',
      rejectedByUserId: '',
      rejectedAt: '',
    };
    qsRbSaveMap_(QS_RB_PAY_KEY_, payMeta);

    try {
      const idemVal = JSON.stringify({ paymentId: payment.id, orderId: anchorOrder.id, runningBillId: rbId, createdAt: now });
      CacheService.getScriptCache().put(idemStoreKey, idemVal, 21600);
      PropertiesService.getScriptProperties().setProperty(idemStoreKey, idemVal);
    } catch (e) {
      Logger.log('Payment idempotency store warning: ' + e);
    }

    const alloc = qsRbAllocateAndSync_(ctx.restaurantId, rbId, metaMap, ordMap, payMeta, now, ctx.userId);

    qsLogAudit_(ctx.restaurantId, ctx.userId, ctx.role, 'PAYMENT_RECORDED', 'Payment', payment.id,
      'Recorded ' + method + ' payment of ' + amount + ' for Running Bill ' + rbId,
      { runningBillId: rbId, orderIds: orderIds, method: method, amount: amount, fullyPaid: alloc.fullyPaid });

    return {
      duplicatePrevented: false,
      payment: Object.assign({}, payment, { runningBillId: rbId, orderIds: orderIds }),
      runningBillId: rbId,
      remainingBalance: qsFromPaise_(alloc.balancePaise),
      fullyPaid: alloc.fullyPaid,
    };
  });
}
