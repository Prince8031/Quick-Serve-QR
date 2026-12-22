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
