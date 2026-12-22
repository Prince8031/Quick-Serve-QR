/**
 * QUICK SERVE QR — Google Apps Script V8 Backend
 * Module 04: Authentication, Owner Registration & Staff RBAC Management
 */

function qsHandleRegisterOwner_(payload) {
  return qsWithLock_(function () {
    const email = qsRequireEmail_(payload.email);
    const password = qsRequireString_(payload.password, 'Password', 8, 128);
    const fullName = qsRequireString_(payload.fullName, 'Full name', 2, 100);
    const restaurantName = qsRequireString_(payload.restaurantName, 'Restaurant name', 2, 120);
    const currency = String(payload.currency || 'INR').trim().toUpperCase().slice(0, 6);

    const existing = qsFindWhere_('Users', function (u) {
      return String(u.email).toLowerCase() === email;
    });
    if (existing.length > 0) {
      throw { code: 'CONFLICT', message: 'An account with this email already exists.' };
    }

    const now = qsNowIso_();
    const userId = qsGenerateId_('usr');
    const restaurantId = qsGenerateId_('rst');
    const slug = restaurantName
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '') + '-' + restaurantId.slice(-4);

    const salt = qsGenerateSalt_();
    const passwordHash = qsHashPassword_(password, salt);

    const restaurant = qsInsertRow_('Restaurants', {
      id: restaurantId,
      name: restaurantName,
      slug: slug,
      address: String(payload.address || '').trim().slice(0, 240),
      phone: String(payload.phone || '').trim().slice(0, 40),
      currency: currency,
      timezone: String(payload.timezone || 'UTC').trim().slice(0, 60),
      ownerUserId: userId,
      isActive: true,
      createdAt: now,
      updatedAt: now,
    });

    const user = qsInsertRow_('Users', {
      id: userId,
      restaurantId: restaurantId,
      email: email,
      passwordHash: passwordHash,
      passwordSalt: salt,
      fullName: fullName,
      role: QS_ROLES.OWNER,
      isActive: true,
      lastLoginAt: now,
      createdAt: now,
      updatedAt: now,
    });

    qsInsertRow_('Staff', {
      id: qsGenerateId_('stf'),
      restaurantId: restaurantId,
      userId: userId,
      fullName: fullName,
      email: email,
      role: QS_ROLES.OWNER,
      shift: 'ALL_DAY',
      phone: String(payload.phone || '').trim().slice(0, 40),
      isActive: true,
      createdAt: now,
      updatedAt: now,
    });

    qsInsertRow_('Settings', {
      id: qsGenerateId_('set'),
      restaurantId: restaurantId,
      taxRatePercent: 8.5,
      serviceChargePercent: 5,
      currencySymbol: currency === 'INR' ? '₹' : currency === 'EUR' ? '€' : currency === 'GBP' ? '£' : '$',
      autoConfirmOrders: false,
      kitchenAlertMinutes: 15,
      receiptFooter: 'Thank you for dining with ' + restaurantName + '.',
      updatedAt: now,
    });

    const session = qsCreateSession_(user);
    qsLogAudit_(restaurantId, userId, QS_ROLES.OWNER, 'OWNER_REGISTERED', 'Restaurant', restaurantId,
      'Registered restaurant ' + restaurantName + ' and owner ' + email, { email: email });

    return {
      token: session.token,
      expiresAt: session.expiresAt,
      user: qsSanitizeUser_(user),
      restaurant: restaurant,
    };
  });
}

function qsHandleLogin_(payload) {
  const email = qsRequireEmail_(payload.email);
  const password = qsRequireString_(payload.password, 'Password', 1, 128);
  qsCheckLoginRateLimit_(email);

  const matches = qsFindWhere_('Users', function (u) {
    return String(u.email).toLowerCase() === email;
  });
  if (matches.length === 0) {
    qsRecordFailedLogin_(email);
    throw { code: 'UNAUTHORIZED', message: 'Invalid email or password.' };
  }

  const user = matches[0];
  if (!user.isActive) {
    throw { code: 'FORBIDDEN', message: 'Your account has been deactivated.' };
  }

  if (!qsVerifyPassword_(password, user.passwordHash, user.passwordSalt)) {
    qsRecordFailedLogin_(email);
    qsLogAudit_(user.restaurantId, user.id, user.role, 'LOGIN_FAILED', 'User', user.id,
      'Failed login attempt for ' + email, {});
    throw { code: 'UNAUTHORIZED', message: 'Invalid email or password.' };
  }

  qsClearLoginRateLimit_(email);
  const now = qsNowIso_();
  qsWithLock_(function () {
    qsUpdateRowById_('Users', user.id, { lastLoginAt: now, updatedAt: now });
  });
  const restaurant = qsFindById_('Restaurants', user.restaurantId);
  const session = qsCreateSession_(user);

  qsLogAudit_(user.restaurantId, user.id, user.role, 'LOGIN_SUCCESS', 'User', user.id,
    'Signed in as ' + user.role, { email: email });

  return {
    token: session.token,
    expiresAt: session.expiresAt,
    user: qsSanitizeUser_(user),
    restaurant: qsStripInternal_(restaurant),
  };
}

function qsHandleLogout_(ctx) {
  qsRevokeSession_(ctx.token);
  qsLogAudit_(ctx.restaurantId, ctx.userId, ctx.role, 'LOGOUT', 'User', ctx.userId, 'User signed out', {});
  return { signedOut: true };
}

function qsHandleGetMe_(ctx) {
  const user = qsFindById_('Users', ctx.userId);
  const restaurant = qsFindById_('Restaurants', ctx.restaurantId);
  return {
    user: qsSanitizeUser_(user),
    restaurant: qsStripInternal_(restaurant),
  };
}

function qsHandleListStaff_(ctx) {
  qsRequireRoles_(ctx, [QS_ROLES.OWNER, QS_ROLES.MANAGER]);
  return qsFindWhere_('Staff', function (s) {
    return String(s.restaurantId) === String(ctx.restaurantId);
  }).map(qsStripInternal_);
}

function qsHandleCreateStaff_(ctx, payload) {
  qsRequireRoles_(ctx, [QS_ROLES.OWNER, QS_ROLES.MANAGER]);
  return qsWithLock_(function () {
    const email = qsRequireEmail_(payload.email);
    const password = qsRequireString_(payload.password, 'Temporary password', 8, 128);
    const fullName = qsRequireString_(payload.fullName, 'Full name', 2, 100);
    const requestedRole = String(payload.role || QS_ROLES.STAFF).toUpperCase();

    const assignableRoles = ctx.role === QS_ROLES.OWNER
      ? [QS_ROLES.MANAGER, QS_ROLES.CASHIER, QS_ROLES.KITCHEN, QS_ROLES.STAFF]
      : [QS_ROLES.CASHIER, QS_ROLES.KITCHEN, QS_ROLES.STAFF];

    if (assignableRoles.indexOf(requestedRole) === -1) {
      throw { code: 'FORBIDDEN', message: 'You cannot assign role ' + requestedRole + '.' };
    }

    const dup = qsFindWhere_('Users', function (u) {
      return String(u.email).toLowerCase() === email;
    });
    if (dup.length > 0) {
      throw { code: 'CONFLICT', message: 'A user with this email already exists.' };
    }

    const now = qsNowIso_();
    const userId = qsGenerateId_('usr');
    const salt = qsGenerateSalt_();
    const hash = qsHashPassword_(password, salt);

    qsInsertRow_('Users', {
      id: userId,
      restaurantId: ctx.restaurantId,
      email: email,
      passwordHash: hash,
      passwordSalt: salt,
      fullName: fullName,
      role: requestedRole,
      isActive: true,
      lastLoginAt: '',
      createdAt: now,
      updatedAt: now,
    });

    const staff = qsInsertRow_('Staff', {
      id: qsGenerateId_('stf'),
      restaurantId: ctx.restaurantId,
      userId: userId,
      fullName: fullName,
      email: email,
      role: requestedRole,
      shift: String(payload.shift || 'DAY').trim().slice(0, 40),
      phone: String(payload.phone || '').trim().slice(0, 40),
      isActive: true,
      createdAt: now,
      updatedAt: now,
    });

    qsLogAudit_(ctx.restaurantId, ctx.userId, ctx.role, 'STAFF_CREATED', 'Staff', staff.id,
      'Created staff member ' + fullName + ' (' + requestedRole + ')', { email: email, role: requestedRole });
    return staff;
  });
}

function qsHandleUpdateStaff_(ctx, payload) {
  qsRequireRoles_(ctx, [QS_ROLES.OWNER, QS_ROLES.MANAGER]);
  return qsWithLock_(function () {
    const staffId = qsRequireString_(payload.id, 'Staff ID', 3, 60);
    const existing = qsFindById_('Staff', staffId);
    if (!existing) throw { code: 'NOT_FOUND', message: 'Staff member not found.' };
    qsAssertRestaurantAccess_(ctx, existing.restaurantId);

    if (existing.role === QS_ROLES.OWNER && ctx.role !== QS_ROLES.OWNER && ctx.role !== QS_ROLES.SUPER_ADMIN) {
      throw { code: 'FORBIDDEN', message: 'Cannot modify restaurant owner.' };
    }
    if (existing.role === QS_ROLES.MANAGER && ctx.role !== QS_ROLES.OWNER && ctx.role !== QS_ROLES.SUPER_ADMIN) {
      throw { code: 'FORBIDDEN', message: 'Only the restaurant Owner can modify Manager accounts.' };
    }

    const nextRole = payload.role ? String(payload.role).toUpperCase() : existing.role;
    if (QS_VALID_ROLES.indexOf(nextRole) === -1 || nextRole === QS_ROLES.SUPER_ADMIN) {
      throw { code: 'VALIDATION_ERROR', message: 'Invalid staff role.' };
    }
    if (nextRole === QS_ROLES.OWNER && existing.role !== QS_ROLES.OWNER) {
      throw { code: 'FORBIDDEN', message: 'Ownership cannot be elevated via staff update.' };
    }
    if (nextRole === QS_ROLES.MANAGER && ctx.role !== QS_ROLES.OWNER && ctx.role !== QS_ROLES.SUPER_ADMIN) {
      throw { code: 'FORBIDDEN', message: 'Only the restaurant Owner can assign the Manager role.' };
    }

    const now = qsNowIso_();
    const isActive = payload.isActive !== undefined ? Boolean(payload.isActive) : existing.isActive;
    if (String(existing.userId) === String(ctx.userId)) {
      if (!isActive) {
        throw { code: 'FORBIDDEN', message: 'You cannot deactivate your own account.' };
      }
      if (nextRole !== existing.role) {
        throw { code: 'FORBIDDEN', message: 'You cannot change your own role.' };
      }
    }
    const updated = qsUpdateRowById_('Staff', staffId, {
      fullName: payload.fullName !== undefined ? qsRequireString_(payload.fullName, 'Full name', 2, 100) : existing.fullName,
      role: nextRole,
      shift: payload.shift !== undefined ? String(payload.shift).trim().slice(0, 40) : existing.shift,
      phone: payload.phone !== undefined ? String(payload.phone).trim().slice(0, 40) : existing.phone,
      isActive: isActive,
      updatedAt: now,
    });

    if (existing.userId) {
      qsUpdateRowById_('Users', existing.userId, {
        fullName: updated.fullName,
        role: nextRole,
        isActive: isActive,
        updatedAt: now,
      });
    }

    qsLogAudit_(ctx.restaurantId, ctx.userId, ctx.role, 'STAFF_UPDATED', 'Staff', staffId,
      'Updated staff ' + updated.fullName + ' (active=' + isActive + ', role=' + nextRole + ')', {});
    return updated;
  });
}
