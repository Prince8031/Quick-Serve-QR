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
      return Object.assign({}, order, {
        elapsedMinutes: elapsedMinutes,
        runningBillId: order.runningBillId || '',
      });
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
