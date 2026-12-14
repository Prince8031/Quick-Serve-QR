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
