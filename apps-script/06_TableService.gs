/**
 * QUICK SERVE QR — Google Apps Script V8 Backend
 * Module 06: Table Management & Unique Table QR Code Tokens
 */

function qsBuildQrToken_(restaurantId, tableNumber) {
  const shortRest = String(restaurantId).replace(/[^a-zA-Z0-9]/g, '').slice(-6);
  const rand = qsSha256Hex_(Utilities.getUuid() + ':' + Date.now() + ':' + tableNumber).slice(0, 12);
  return 'qsqr_' + shortRest + '_' + rand;
}

function qsBuildUniqueQrToken_(restaurantId, tableNumber) {
  const existingTokens = {};
  qsReadRows_('Tables').forEach(function (t) {
    if (t.qrToken) existingTokens[String(t.qrToken)] = true;
  });
  let candidate = qsBuildQrToken_(restaurantId, tableNumber);
  for (let i = 0; i < 8 && existingTokens[candidate]; i++) {
    candidate = qsBuildQrToken_(restaurantId, tableNumber + '_' + i);
  }
  return candidate;
}

function qsIsTableQrAdmin_(ctx) {
  return (
    ctx.role === QS_ROLES.OWNER ||
    ctx.role === QS_ROLES.MANAGER ||
    ctx.role === QS_ROLES.SUPER_ADMIN
  );
}

function qsFormatTableForRole_(ctx, row) {
  const clean = qsStripInternal_(row);
  if (!qsIsTableQrAdmin_(ctx)) {
    clean.qrToken = '';
  }
  return clean;
}

function qsHandleListTables_(ctx) {
  return qsFindWhere_('Tables', function (t) {
    return String(t.restaurantId) === String(ctx.restaurantId);
  })
    .map(function (t) {
      return qsFormatTableForRole_(ctx, t);
    })
    .sort(function (a, b) {
      return String(a.tableNumber).localeCompare(String(b.tableNumber), undefined, { numeric: true });
    });
}

function qsHandleCreateTable_(ctx, payload) {
  qsRequireRoles_(ctx, [QS_ROLES.OWNER, QS_ROLES.MANAGER]);
  return qsWithLock_(function () {
    const tableNumber = qsRequireString_(payload.tableNumber, 'Table number', 1, 20);
    const label = String(payload.label || 'Table ' + tableNumber).trim().slice(0, 60);
    const capacity = qsRequireNumber_(payload.capacity || 4, 'Capacity', 1, 40);
    const zone = String(payload.zone || 'Main Dining').trim().slice(0, 60);

    const dup = qsFindWhere_('Tables', function (t) {
      return String(t.restaurantId) === String(ctx.restaurantId) &&
        String(t.tableNumber).toLowerCase() === tableNumber.toLowerCase();
    });
    if (dup.length > 0) {
      throw { code: 'CONFLICT', message: 'Table ' + tableNumber + ' already exists.' };
    }

    const now = qsNowIso_();
    const row = qsInsertRow_('Tables', {
      id: qsGenerateId_('tbl'),
      restaurantId: ctx.restaurantId,
      tableNumber: tableNumber,
      label: label,
      capacity: capacity,
      zone: zone,
      qrToken: qsBuildUniqueQrToken_(ctx.restaurantId, tableNumber),
      status: 'AVAILABLE',
      isActive: true,
      createdAt: now,
      updatedAt: now,
    });

    qsLogAudit_(ctx.restaurantId, ctx.userId, ctx.role, 'TABLE_CREATED', 'Table', row.id,
      'Created table ' + tableNumber + ' with unique QR token', { zone: zone, capacity: capacity });
    return row;
  });
}

function qsHandleUpdateTable_(ctx, payload) {
  qsRequireRoles_(ctx, [QS_ROLES.OWNER, QS_ROLES.MANAGER, QS_ROLES.CASHIER, QS_ROLES.STAFF]);
  return qsWithLock_(function () {
    const id = qsRequireString_(payload.id, 'Table ID', 3, 60);
    const existing = qsFindById_('Tables', id);
    if (!existing) throw { code: 'NOT_FOUND', message: 'Table not found.' };
    qsAssertRestaurantAccess_(ctx, existing.restaurantId);

    const status = payload.status ? String(payload.status).toUpperCase() : existing.status;
    if (QS_TABLE_STATUSES.indexOf(status) === -1) {
      throw { code: 'VALIDATION_ERROR', message: 'Invalid table status: ' + status };
    }

    const canEditStructure = ctx.role === QS_ROLES.OWNER || ctx.role === QS_ROLES.MANAGER || ctx.role === QS_ROLES.SUPER_ADMIN;
    const updates = {
      status: status,
      updatedAt: qsNowIso_(),
    };

    if (canEditStructure) {
      if (payload.tableNumber !== undefined) {
        const nextNum = qsRequireString_(payload.tableNumber, 'Table number', 1, 20);
        const dupNum = qsFindWhere_('Tables', function (t) {
          return String(t.restaurantId) === String(ctx.restaurantId) &&
            String(t.id) !== id &&
            String(t.tableNumber).toLowerCase() === nextNum.toLowerCase();
        });
        if (dupNum.length > 0) {
          throw { code: 'CONFLICT', message: 'Table ' + nextNum + ' already exists.' };
        }
        updates.tableNumber = nextNum;
      }
      if (payload.label !== undefined) updates.label = qsRequireString_(payload.label, 'Label', 1, 60);
      if (payload.capacity !== undefined) updates.capacity = qsRequireNumber_(payload.capacity, 'Capacity', 1, 40);
      if (payload.zone !== undefined) updates.zone = String(payload.zone).trim().slice(0, 60);
      if (payload.isActive !== undefined) updates.isActive = Boolean(payload.isActive);
    }

    const updated = qsUpdateRowById_('Tables', id, updates);
    qsLogAudit_(ctx.restaurantId, ctx.userId, ctx.role, 'TABLE_UPDATED', 'Table', id,
      'Updated table ' + updated.tableNumber + ' status=' + updated.status, {});
    return qsFormatTableForRole_(ctx, updated);
  });
}

function qsHandleRegenerateTableQr_(ctx, payload) {
  qsRequireRoles_(ctx, [QS_ROLES.OWNER, QS_ROLES.MANAGER]);
  return qsWithLock_(function () {
    const id = qsRequireString_(payload.id, 'Table ID', 3, 60);
    const existing = qsFindById_('Tables', id);
    if (!existing) throw { code: 'NOT_FOUND', message: 'Table not found.' };
    qsAssertRestaurantAccess_(ctx, existing.restaurantId);

    const nextToken = qsBuildUniqueQrToken_(ctx.restaurantId, existing.tableNumber);
    const updated = qsUpdateRowById_('Tables', id, {
      qrToken: nextToken,
      updatedAt: qsNowIso_(),
    });
    qsLogAudit_(ctx.restaurantId, ctx.userId, ctx.role, 'TABLE_QR_REGENERATED', 'Table', id,
      'Regenerated QR token for table ' + existing.tableNumber, {});
    return updated;
  });
}

function qsHandleDeleteTable_(ctx, payload) {
  qsRequireRoles_(ctx, [QS_ROLES.OWNER, QS_ROLES.MANAGER]);
  return qsWithLock_(function () {
    const id = qsRequireString_(payload.id, 'Table ID', 3, 60);
    const existing = qsFindById_('Tables', id);
    if (!existing) throw { code: 'NOT_FOUND', message: 'Table not found.' };
    qsAssertRestaurantAccess_(ctx, existing.restaurantId);

    const openOrders = qsFindWhere_('Orders', function (o) {
      return String(o.restaurantId) === String(ctx.restaurantId) &&
        String(o.tableId) === id &&
        String(o.paymentStatus) !== 'PAID' &&
        String(o.status) !== 'CANCELLED';
    });
    if (openOrders.length > 0) {
      throw {
        code: 'CONFLICT',
        message: 'Cannot delete Table ' + existing.tableNumber + ' while it has ' + openOrders.length + ' open unpaid order(s).',
      };
    }

    qsDeleteRowById_('Tables', id);
    qsLogAudit_(ctx.restaurantId, ctx.userId, ctx.role, 'TABLE_DELETED', 'Table', id,
      'Deleted table ' + existing.tableNumber, {});
    return { deleted: true, id: id };
  });
}
