/**
 * QUICK SERVE QR — Google Apps Script V8 Backend
 * Module 10: Inventory Management & Stock Transactions Ledger
 */

function qsHandleListInventory_(ctx) {
  qsRequireRoles_(ctx, [QS_ROLES.OWNER, QS_ROLES.MANAGER, QS_ROLES.KITCHEN]);
  return qsFindWhere_('Inventory', function (inv) {
    return String(inv.restaurantId) === String(ctx.restaurantId);
  }).map(function (inv) {
    const clean = qsStripInternal_(inv);
    clean.isLowStock = Number(clean.currentStock) <= Number(clean.reorderLevel);
    return clean;
  });
}

function qsHandleCreateInventoryItem_(ctx, payload) {
  qsRequireRoles_(ctx, [QS_ROLES.OWNER, QS_ROLES.MANAGER]);
  return qsWithLock_(function () {
    const sku = qsRequireString_(payload.sku, 'SKU', 2, 40).toUpperCase();
    const name = qsRequireString_(payload.name, 'Item name', 2, 120);
    const unit = qsRequireString_(payload.unit, 'Unit', 1, 24);
    const currentStock = qsRequireNumber_(payload.currentStock !== undefined ? payload.currentStock : 0, 'Initial stock', 0, 1000000);
    const reorderLevel = qsRequireNumber_(payload.reorderLevel !== undefined ? payload.reorderLevel : 5, 'Reorder level', 0, 1000000);
    const unitCost = qsRoundMoney_(qsRequireNumber_(payload.unitCost !== undefined ? payload.unitCost : 0, 'Unit cost', 0, 100000));

    const dupSku = qsFindWhere_('Inventory', function (inv) {
      return String(inv.restaurantId) === String(ctx.restaurantId) &&
        String(inv.sku).toUpperCase() === sku;
    });
    if (dupSku.length > 0) {
      throw { code: 'CONFLICT', message: 'Inventory SKU ' + sku + ' already exists.' };
    }

    const now = qsNowIso_();
    const item = qsInsertRow_('Inventory', {
      id: qsGenerateId_('inv'),
      restaurantId: ctx.restaurantId,
      sku: sku,
      name: name,
      unit: unit,
      currentStock: currentStock,
      reorderLevel: reorderLevel,
      unitCost: unitCost,
      supplier: String(payload.supplier || '').trim().slice(0, 120),
      updatedAt: now,
      createdAt: now,
    });

    if (currentStock > 0) {
      qsInsertRow_('StockTransactions', {
        id: qsGenerateId_('stx'),
        restaurantId: ctx.restaurantId,
        inventoryId: item.id,
        itemName: item.name,
        type: 'IN',
        quantityChange: currentStock,
        previousStock: 0,
        newStock: currentStock,
        reason: 'Initial stock balance',
        referenceOrderId: '',
        performedByUserId: ctx.userId,
        createdAt: now,
      });
    }

    qsLogAudit_(ctx.restaurantId, ctx.userId, ctx.role, 'INVENTORY_CREATED', 'Inventory', item.id,
      'Added inventory item ' + name + ' (' + sku + ')', { currentStock: currentStock });
    return Object.assign({}, item, { isLowStock: currentStock <= reorderLevel });
  });
}

function qsHandleAdjustStock_(ctx, payload) {
  qsRequireRoles_(ctx, [QS_ROLES.OWNER, QS_ROLES.MANAGER, QS_ROLES.KITCHEN]);
  return qsWithLock_(function () {
    const inventoryId = qsRequireString_(payload.inventoryId, 'Inventory ID', 3, 60);
    const type = qsRequireString_(payload.type, 'Transaction type', 2, 20).toUpperCase();
    const quantity = qsRequireNumber_(payload.quantity, 'Quantity', 0.01, 100000);
    const reason = qsRequireString_(payload.reason || 'Manual stock update', 'Reason', 2, 200);

    if (QS_STOCK_TX_TYPES.indexOf(type) === -1) {
      throw { code: 'VALIDATION_ERROR', message: 'Invalid stock transaction type: ' + type };
    }

    const existing = qsFindById_('Inventory', inventoryId);
    if (!existing) throw { code: 'NOT_FOUND', message: 'Inventory item not found.' };
    qsAssertRestaurantAccess_(ctx, existing.restaurantId);

    const prev = Number(existing.currentStock || 0);
    let delta = quantity;
    if (type === 'OUT' || type === 'WASTE') {
      delta = -Math.abs(quantity);
    } else if (type === 'ADJUSTMENT') {
      delta = qsRoundMoney_(quantity - prev);
    }
    const next = Math.max(0, qsRoundMoney_(prev + delta));
    const now = qsNowIso_();

    const updated = qsUpdateRowById_('Inventory', inventoryId, {
      currentStock: next,
      updatedAt: now,
    });

    const tx = qsInsertRow_('StockTransactions', {
      id: qsGenerateId_('stx'),
      restaurantId: ctx.restaurantId,
      inventoryId: inventoryId,
      itemName: existing.name,
      type: type,
      quantityChange: qsRoundMoney_(next - prev),
      previousStock: prev,
      newStock: next,
      reason: reason,
      referenceOrderId: '',
      performedByUserId: ctx.userId,
      createdAt: now,
    });

    qsLogAudit_(ctx.restaurantId, ctx.userId, ctx.role, 'STOCK_ADJUSTED', 'Inventory', inventoryId,
      'Adjusted ' + existing.name + ' (' + type + ') ' + prev + ' -> ' + next, { reason: reason });

    return {
      item: Object.assign({}, updated, { isLowStock: next <= Number(updated.reorderLevel) }),
      transaction: tx,
    };
  });
}

function qsDeductInventoryForOrder_(restaurantId, inventoryId, qtyUsed, orderId, actorId) {
  const existing = qsFindById_('Inventory', inventoryId);
  if (!existing || String(existing.restaurantId) !== String(restaurantId)) return;
  const prev = Number(existing.currentStock || 0);
  const next = Math.max(0, qsRoundMoney_(prev - qtyUsed));
  const now = qsNowIso_();

  qsUpdateRowById_('Inventory', inventoryId, { currentStock: next, updatedAt: now });
  qsInsertRow_('StockTransactions', {
    id: qsGenerateId_('stx'),
    restaurantId: restaurantId,
    inventoryId: inventoryId,
    itemName: existing.name,
    type: 'OUT',
    quantityChange: qsRoundMoney_(next - prev),
    previousStock: prev,
    newStock: next,
    reason: 'Order consumption',
    referenceOrderId: orderId,
    performedByUserId: actorId || 'SYSTEM',
    createdAt: now,
  });
}

function qsHandleListStockTransactions_(ctx) {
  qsRequireRoles_(ctx, [QS_ROLES.OWNER, QS_ROLES.MANAGER, QS_ROLES.KITCHEN]);
  return qsFindWhere_('StockTransactions', function (t) {
    return String(t.restaurantId) === String(ctx.restaurantId);
  })
    .map(qsStripInternal_)
    .sort(function (a, b) {
      return String(b.createdAt).localeCompare(String(a.createdAt));
    })
    .slice(0, 150);
}
