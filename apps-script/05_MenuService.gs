/**
 * QUICK SERVE QR — Google Apps Script V8 Backend
 * Module 05: Menu Categories, Menu Items CRUD & Public QR Menu API
 */

function qsHandleListCategories_(ctx) {
  return qsFindWhere_('Categories', function (c) {
    return String(c.restaurantId) === String(ctx.restaurantId);
  })
    .map(qsStripInternal_)
    .sort(function (a, b) {
      return a.sortOrder - b.sortOrder;
    });
}

function qsHandleCreateCategory_(ctx, payload) {
  qsRequireRoles_(ctx, [QS_ROLES.OWNER, QS_ROLES.MANAGER]);
  return qsWithLock_(function () {
    const name = qsRequireString_(payload.name, 'Category name', 2, 80);
    const dupCat = qsFindWhere_('Categories', function (c) {
      return String(c.restaurantId) === String(ctx.restaurantId) &&
        String(c.name || '').trim().toLowerCase() === name.toLowerCase();
    });
    if (dupCat.length > 0) {
      throw { code: 'CONFLICT', message: 'Category "' + name + '" already exists.' };
    }

    const sortOrder = payload.sortOrder !== undefined ? qsRequireNumber_(payload.sortOrder, 'Sort order', 0, 999) : 10;
    const now = qsNowIso_();
    const row = qsInsertRow_('Categories', {
      id: qsGenerateId_('cat'),
      restaurantId: ctx.restaurantId,
      name: name,
      description: String(payload.description || '').trim().slice(0, 240),
      sortOrder: sortOrder,
      isActive: payload.isActive !== undefined ? Boolean(payload.isActive) : true,
      createdAt: now,
      updatedAt: now,
    });
    qsLogAudit_(ctx.restaurantId, ctx.userId, ctx.role, 'CATEGORY_CREATED', 'Category', row.id,
      'Created category ' + name, {});
    return row;
  });
}

function qsHandleUpdateCategory_(ctx, payload) {
  qsRequireRoles_(ctx, [QS_ROLES.OWNER, QS_ROLES.MANAGER]);
  return qsWithLock_(function () {
    const id = qsRequireString_(payload.id, 'Category ID', 3, 60);
    const existing = qsFindById_('Categories', id);
    if (!existing) throw { code: 'NOT_FOUND', message: 'Category not found.' };
    qsAssertRestaurantAccess_(ctx, existing.restaurantId);

    const nextName = payload.name !== undefined ? qsRequireString_(payload.name, 'Category name', 2, 80) : existing.name;
    const dupCat = qsFindWhere_('Categories', function (c) {
      return String(c.restaurantId) === String(ctx.restaurantId) &&
        String(c.id) !== id &&
        String(c.name || '').trim().toLowerCase() === nextName.toLowerCase();
    });
    if (dupCat.length > 0) {
      throw { code: 'CONFLICT', message: 'Category "' + nextName + '" already exists.' };
    }

    const updated = qsUpdateRowById_('Categories', id, {
      name: nextName,
      description: payload.description !== undefined ? String(payload.description).trim().slice(0, 240) : existing.description,
      sortOrder: payload.sortOrder !== undefined ? qsRequireNumber_(payload.sortOrder, 'Sort order', 0, 999) : existing.sortOrder,
      isActive: payload.isActive !== undefined ? Boolean(payload.isActive) : existing.isActive,
      updatedAt: qsNowIso_(),
    });
    qsLogAudit_(ctx.restaurantId, ctx.userId, ctx.role, 'CATEGORY_UPDATED', 'Category', id,
      'Updated category ' + updated.name, {});
    return updated;
  });
}

function qsHandleDeleteCategory_(ctx, payload) {
  qsRequireRoles_(ctx, [QS_ROLES.OWNER, QS_ROLES.MANAGER]);
  return qsWithLock_(function () {
    const id = qsRequireString_(payload.id, 'Category ID', 3, 60);
    const existing = qsFindById_('Categories', id);
    if (!existing) throw { code: 'NOT_FOUND', message: 'Category not found.' };
    qsAssertRestaurantAccess_(ctx, existing.restaurantId);

    const itemsInCategory = qsFindWhere_('MenuItems', function (m) {
      return String(m.restaurantId) === String(ctx.restaurantId) && String(m.categoryId) === id;
    });
    if (itemsInCategory.length > 0) {
      throw { code: 'CONFLICT', message: 'Cannot delete category with ' + itemsInCategory.length + ' menu items.' };
    }

    qsDeleteRowById_('Categories', id);
    qsLogAudit_(ctx.restaurantId, ctx.userId, ctx.role, 'CATEGORY_DELETED', 'Category', id,
      'Deleted category ' + existing.name, {});
    return { deleted: true, id: id };
  });
}

function qsHandleListMenuItems_(ctx) {
  return qsFindWhere_('MenuItems', function (m) {
    return String(m.restaurantId) === String(ctx.restaurantId);
  }).map(qsStripInternal_);
}

function qsHandleCreateMenuItem_(ctx, payload) {
  qsRequireRoles_(ctx, [QS_ROLES.OWNER, QS_ROLES.MANAGER]);
  return qsWithLock_(function () {
    const categoryId = qsRequireString_(payload.categoryId, 'Category', 3, 60);
    const category = qsFindById_('Categories', categoryId);
    if (!category) throw { code: 'NOT_FOUND', message: 'Selected category not found.' };
    qsAssertRestaurantAccess_(ctx, category.restaurantId);

    const name = qsRequireString_(payload.name, 'Item name', 2, 120);
    const dupItem = qsFindWhere_('MenuItems', function (m) {
      return String(m.restaurantId) === String(ctx.restaurantId) &&
        String(m.categoryId) === categoryId &&
        String(m.name || '').trim().toLowerCase() === name.toLowerCase();
    });
    if (dupItem.length > 0) {
      throw { code: 'CONFLICT', message: 'Menu item "' + name + '" already exists in this category.' };
    }

    const price = qsRoundMoney_(qsRequireNumber_(payload.price, 'Price', 0.01, 100000));
    const prepTimeMinutes = payload.prepTimeMinutes !== undefined
      ? qsRequireNumber_(payload.prepTimeMinutes, 'Prep time', 1, 180)
      : 12;

    const safeImageUrl = qsValidateSafeImageUrl_(payload.imageUrl);
    const inventoryItemId = String(payload.inventoryItemId || '').trim().slice(0, 60);
    if (inventoryItemId) {
      const invItem = qsFindById_('Inventory', inventoryItemId);
      if (!invItem) throw { code: 'NOT_FOUND', message: 'Linked inventory item not found.' };
      qsAssertRestaurantAccess_(ctx, invItem.restaurantId);
    }

    const now = qsNowIso_();
    const row = qsInsertRow_('MenuItems', {
      id: qsGenerateId_('itm'),
      restaurantId: ctx.restaurantId,
      categoryId: categoryId,
      name: name,
      description: String(payload.description || '').trim().slice(0, 400),
      price: price,
      prepTimeMinutes: prepTimeMinutes,
      dietaryTag: String(payload.dietaryTag || '').trim().slice(0, 40),
      imageUrl: safeImageUrl,
      driveFileId: String(payload.driveFileId || '').trim().slice(0, 120),
      inventoryItemId: inventoryItemId,
      inventoryUsagePerUnit: inventoryItemId && payload.inventoryUsagePerUnit ? qsRequireNumber_(payload.inventoryUsagePerUnit, 'Inventory usage', 0, 1000) : 0,
      isAvailable: payload.isAvailable !== undefined ? Boolean(payload.isAvailable) : true,
      createdAt: now,
      updatedAt: now,
    });
    qsLogAudit_(ctx.restaurantId, ctx.userId, ctx.role, 'MENU_ITEM_CREATED', 'MenuItem', row.id,
      'Created menu item ' + name + ' at ' + price, { price: price });
    return row;
  });
}

function qsHandleUpdateMenuItem_(ctx, payload) {
  qsRequireRoles_(ctx, [QS_ROLES.OWNER, QS_ROLES.MANAGER, QS_ROLES.KITCHEN]);
  return qsWithLock_(function () {
    const id = qsRequireString_(payload.id, 'Menu item ID', 3, 60);
    const existing = qsFindById_('MenuItems', id);
    if (!existing) throw { code: 'NOT_FOUND', message: 'Menu item not found.' };
    qsAssertRestaurantAccess_(ctx, existing.restaurantId);

    // Kitchen role can ONLY toggle availability
    if (ctx.role === QS_ROLES.KITCHEN) {
      const updatedAvail = qsUpdateRowById_('MenuItems', id, {
        isAvailable: payload.isAvailable !== undefined ? Boolean(payload.isAvailable) : existing.isAvailable,
        updatedAt: qsNowIso_(),
      });
      qsLogAudit_(ctx.restaurantId, ctx.userId, ctx.role, 'MENU_AVAILABILITY_UPDATED', 'MenuItem', id,
        'Kitchen set availability of ' + existing.name + ' to ' + updatedAvail.isAvailable, {});
      return updatedAvail;
    }

    let nextCategoryId = existing.categoryId;
    if (payload.categoryId !== undefined) {
      nextCategoryId = qsRequireString_(payload.categoryId, 'Category', 3, 60);
      const targetCat = qsFindById_('Categories', nextCategoryId);
      if (!targetCat) throw { code: 'NOT_FOUND', message: 'Selected category not found.' };
      qsAssertRestaurantAccess_(ctx, targetCat.restaurantId);
    }

    let nextInventoryId = existing.inventoryItemId;
    if (payload.inventoryItemId !== undefined) {
      nextInventoryId = String(payload.inventoryItemId || '').trim().slice(0, 60);
      if (nextInventoryId) {
        const targetInv = qsFindById_('Inventory', nextInventoryId);
        if (!targetInv) throw { code: 'NOT_FOUND', message: 'Linked inventory item not found.' };
        qsAssertRestaurantAccess_(ctx, targetInv.restaurantId);
      }
    }

    const nextName = payload.name !== undefined ? qsRequireString_(payload.name, 'Item name', 2, 120) : existing.name;
    const dupItem = qsFindWhere_('MenuItems', function (m) {
      return String(m.restaurantId) === String(ctx.restaurantId) &&
        String(m.id) !== id &&
        String(m.categoryId) === nextCategoryId &&
        String(m.name || '').trim().toLowerCase() === nextName.toLowerCase();
    });
    if (dupItem.length > 0) {
      throw { code: 'CONFLICT', message: 'Menu item "' + nextName + '" already exists in this category.' };
    }

    const updated = qsUpdateRowById_('MenuItems', id, {
      categoryId: nextCategoryId,
      name: nextName,
      description: payload.description !== undefined ? String(payload.description).trim().slice(0, 400) : existing.description,
      price: payload.price !== undefined ? qsRoundMoney_(qsRequireNumber_(payload.price, 'Price', 0.01, 100000)) : existing.price,
      prepTimeMinutes: payload.prepTimeMinutes !== undefined ? qsRequireNumber_(payload.prepTimeMinutes, 'Prep time', 1, 180) : existing.prepTimeMinutes,
      dietaryTag: payload.dietaryTag !== undefined ? String(payload.dietaryTag).trim().slice(0, 40) : existing.dietaryTag,
      imageUrl: payload.imageUrl !== undefined ? qsValidateSafeImageUrl_(payload.imageUrl) : existing.imageUrl,
      driveFileId: payload.driveFileId !== undefined ? String(payload.driveFileId).trim().slice(0, 120) : existing.driveFileId,
      inventoryItemId: nextInventoryId,
      inventoryUsagePerUnit: nextInventoryId
        ? (payload.inventoryUsagePerUnit !== undefined ? qsRequireNumber_(payload.inventoryUsagePerUnit, 'Inventory usage', 0, 1000) : existing.inventoryUsagePerUnit)
        : 0,
      isAvailable: payload.isAvailable !== undefined ? Boolean(payload.isAvailable) : existing.isAvailable,
      updatedAt: qsNowIso_(),
    });
    qsLogAudit_(ctx.restaurantId, ctx.userId, ctx.role, 'MENU_ITEM_UPDATED', 'MenuItem', id,
      'Updated menu item ' + updated.name, { price: updated.price });
    return updated;
  });
}

function qsHandleDeleteMenuItem_(ctx, payload) {
  qsRequireRoles_(ctx, [QS_ROLES.OWNER, QS_ROLES.MANAGER]);
  return qsWithLock_(function () {
    const id = qsRequireString_(payload.id, 'Menu item ID', 3, 60);
    const existing = qsFindById_('MenuItems', id);
    if (!existing) throw { code: 'NOT_FOUND', message: 'Menu item not found.' };
    qsAssertRestaurantAccess_(ctx, existing.restaurantId);

    qsDeleteRowById_('MenuItems', id);
    qsLogAudit_(ctx.restaurantId, ctx.userId, ctx.role, 'MENU_ITEM_DELETED', 'MenuItem', id,
      'Deleted menu item ' + existing.name, {});
    return { deleted: true, id: id };
  });
}

/**
 * Public endpoint for guests scanning a table QR code.
 * Exposes ONLY restaurant public info, table label, active categories, and available menu items.
 */
function qsHandleGetPublicMenuByQr_(payload) {
  const qrToken = qsRequireString_(payload.qrToken, 'QR token', 6, 120);
  const tables = qsFindWhere_('Tables', function (t) {
    return String(t.qrToken) === qrToken && t.isActive;
  });
  if (tables.length === 0) {
    throw { code: 'NOT_FOUND', message: 'Invalid or inactive table QR code.' };
  }
  const table = tables[0];
  const restaurant = qsFindById_('Restaurants', table.restaurantId);
  if (!restaurant || !restaurant.isActive) {
    throw { code: 'NOT_FOUND', message: 'Restaurant is currently inactive.' };
  }

  const settingsArr = qsFindWhere_('Settings', function (s) {
    return String(s.restaurantId) === String(restaurant.id);
  });
  const codeSymbolMap = { INR: '₹', USD: '$', EUR: '€', GBP: '£' };
  const fallbackSymbol = codeSymbolMap[String(restaurant.currency || 'INR').toUpperCase()] || '₹';
  const settings = settingsArr.length > 0 ? qsStripInternal_(settingsArr[0]) : {
    taxRatePercent: 0,
    serviceChargePercent: 0,
    currencySymbol: fallbackSymbol,
  };

  const categories = qsFindWhere_('Categories', function (c) {
    return String(c.restaurantId) === String(restaurant.id) && c.isActive;
  })
    .map(qsStripInternal_)
    .sort(function (a, b) {
      return a.sortOrder - b.sortOrder;
    });

  const activeCategoryIds = {};
  categories.forEach(function (c) {
    activeCategoryIds[c.id] = true;
  });

  const menuItems = qsFindWhere_('MenuItems', function (m) {
    return String(m.restaurantId) === String(restaurant.id) &&
      Boolean(activeCategoryIds[m.categoryId]);
  }).map(qsStripInternal_);

  return {
    restaurant: {
      id: restaurant.id,
      name: restaurant.name,
      address: restaurant.address,
      phone: restaurant.phone || '',
      currency: restaurant.currency || 'INR',
      currencySymbol: settings.currencySymbol || fallbackSymbol,
      taxRatePercent: settings.taxRatePercent || 0,
      serviceChargePercent: settings.serviceChargePercent || 0,
      receiptFooter: settings.receiptFooter || '',
    },
    table: {
      id: table.id,
      tableNumber: table.tableNumber,
      label: table.label,
      zone: table.zone,
      qrToken: table.qrToken,
    },
    categories: categories,
    menuItems: menuItems,
  };
}
