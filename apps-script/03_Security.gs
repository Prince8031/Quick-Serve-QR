/**
 * QUICK SERVE QR — Google Apps Script V8 Backend
 * Module 03: Password Hashing, Session Auth, RBAC, Restaurant Isolation & Audit Logs
 */

/**
 * Generates a cryptographically strong random hex salt.
 */
function qsGenerateSalt_() {
  const seed = Utilities.getUuid() + ':' + Date.now() + ':' + Math.random();
  return qsSha256Hex_(seed).slice(0, 32);
}

function qsSha256Hex_(input) {
  const bytes = Utilities.computeDigest(
    Utilities.DigestAlgorithm.SHA_256,
    String(input),
    Utilities.Charset.UTF_8
  );
  return bytes
    .map(function (b) {
      const v = b < 0 ? b + 256 : b;
      return ('0' + v.toString(16)).slice(-2);
    })
    .join('');
}

/**
 * Iterated salted SHA-256 with server-only ScriptProperties pepper.
 * Never stores plaintext passwords.
 */
function qsHashPassword_(plainPassword, salt) {
  const pepper = qsGetOrCreatePepper_();
  let digest = String(plainPassword) + ':' + String(salt) + ':' + pepper;
  for (let i = 0; i < 64; i++) {
    digest = qsSha256Hex_(digest + ':' + salt + ':' + i);
  }
  return digest;
}

function qsConstantTimeEqual_(a, b) {
  const strA = String(a || '');
  const strB = String(b || '');
  if (strA.length !== strB.length) return false;
  let diff = 0;
  for (let i = 0; i < strA.length; i++) {
    diff |= strA.charCodeAt(i) ^ strB.charCodeAt(i);
  }
  return diff === 0;
}

function qsVerifyPassword_(plainPassword, storedHash, storedSalt) {
  if (!plainPassword || !storedHash || !storedSalt) return false;
  const computed = qsHashPassword_(plainPassword, storedSalt);
  return qsConstantTimeEqual_(computed, storedHash);
}

/**
 * Opportunistically removes expired SESSION_* entries from ScriptProperties
 * so long-running deployments never exhaust the 500 KB property quota.
 */
function qsPruneExpiredSessions_() {
  try {
    const store = PropertiesService.getScriptProperties();
    if (!store.getProperties) return;
    const all = store.getProperties() || {};
    const now = Date.now();
    Object.keys(all).forEach(function (k) {
      if (k.indexOf('SESSION_') !== 0) return;
      try {
        const parsed = JSON.parse(all[k]);
        if (!parsed || now > Number(parsed.expiresAt || 0)) {
          store.deleteProperty(k);
        }
      } catch (e) {
        store.deleteProperty(k);
      }
    });
  } catch (err) {
    Logger.log('Session prune warning: ' + err);
  }
}

/**
 * Creates a server-side session token stored in ScriptCache with ScriptProperties backup.
 */
function qsCreateSession_(user) {
  qsPruneExpiredSessions_();
  const token = 'qst_' + qsSha256Hex_(Utilities.getUuid() + ':' + Date.now() + ':' + user.id);
  const expiresAt = Date.now() + QS_SESSION_TTL_SECONDS * 1000;
  const sessionRecord = {
    userId: user.id,
    restaurantId: user.restaurantId,
    role: user.role,
    email: user.email,
    expiresAt: expiresAt,
  };
  const key = 'SESSION_' + token;
  const serialized = JSON.stringify(sessionRecord);
  CacheService.getScriptCache().put(key, serialized, Math.min(QS_SESSION_TTL_SECONDS, 21600));
  PropertiesService.getScriptProperties().setProperty(key, serialized);
  return { token: token, expiresAt: new Date(expiresAt).toISOString() };
}

function qsRevokeSession_(token) {
  if (!token) return;
  const key = 'SESSION_' + token;
  CacheService.getScriptCache().remove(key);
  PropertiesService.getScriptProperties().deleteProperty(key);
}

/**
 * Per-email login failure throttle using ScriptCache (max 10 failures per 10 minutes).
 */
function qsCheckLoginRateLimit_(email) {
  try {
    const key = 'LOGIN_FAIL_' + qsSha256Hex_(String(email || '').toLowerCase()).slice(0, 24);
    const count = Number(CacheService.getScriptCache().get(key) || '0');
    if (count >= 10) {
      throw {
        code: 'TOO_MANY_REQUESTS',
        message: 'Too many failed sign-in attempts. Please wait 10 minutes and try again.',
      };
    }
  } catch (err) {
    if (err && err.code === 'TOO_MANY_REQUESTS') throw err;
  }
}

function qsRecordFailedLogin_(email) {
  try {
    const key = 'LOGIN_FAIL_' + qsSha256Hex_(String(email || '').toLowerCase()).slice(0, 24);
    const cache = CacheService.getScriptCache();
    const count = Number(cache.get(key) || '0') + 1;
    cache.put(key, String(count), 600);
  } catch (err) {
    Logger.log('Login rate limit record warning: ' + err);
  }
}

function qsClearLoginRateLimit_(email) {
  try {
    const key = 'LOGIN_FAIL_' + qsSha256Hex_(String(email || '').toLowerCase()).slice(0, 24);
    CacheService.getScriptCache().remove(key);
  } catch (err) {
    Logger.log('Login rate limit clear warning: ' + err);
  }
}

/**
 * Verifies session token and reloads authoritative user role & restaurantId from Users sheet.
 * CRITICAL: Never trusts role or restaurantId supplied by the frontend!
 */
function qsRequireAuth_(token) {
  if (!token || typeof token !== 'string' || token.indexOf('qst_') !== 0) {
    throw { code: 'UNAUTHORIZED', message: 'Authentication required. Please sign in.' };
  }
  const key = 'SESSION_' + token;
  let raw = CacheService.getScriptCache().get(key);
  if (!raw) {
    raw = PropertiesService.getScriptProperties().getProperty(key);
  }
  if (!raw) {
    throw { code: 'UNAUTHORIZED', message: 'Session expired or invalid. Please sign in again.' };
  }

  let parsed;
  try {
    parsed = JSON.parse(raw);
  } catch (parseErr) {
    qsRevokeSession_(token);
    throw { code: 'UNAUTHORIZED', message: 'Session record invalid. Please sign in again.' };
  }

  if (!parsed || Date.now() > Number(parsed.expiresAt || 0)) {
    qsRevokeSession_(token);
    throw { code: 'UNAUTHORIZED', message: 'Session expired. Please sign in again.' };
  }

  // Always reload authoritative user record from Google Sheets
  const user = qsFindById_('Users', parsed.userId);
  if (!user || !user.isActive) {
    qsRevokeSession_(token);
    throw { code: 'UNAUTHORIZED', message: 'Account inactive or not found.' };
  }

  return {
    token: token,
    userId: user.id,
    restaurantId: user.restaurantId,
    role: user.role,
    email: user.email,
    fullName: user.fullName,
  };
}

function qsRequireRoles_(ctx, allowedRoles) {
  if (ctx.role === QS_ROLES.SUPER_ADMIN) return;
  if (allowedRoles.indexOf(ctx.role) === -1) {
    throw {
      code: 'FORBIDDEN',
      message: 'Insufficient permissions for role ' + ctx.role + '.',
    };
  }
}

/**
 * Enforces strict restaurant-level tenant isolation on every read/write.
 */
function qsAssertRestaurantAccess_(ctx, entityRestaurantId) {
  if (ctx.role === QS_ROLES.SUPER_ADMIN) return;
  if (!entityRestaurantId || String(entityRestaurantId) !== String(ctx.restaurantId)) {
    throw {
      code: 'FORBIDDEN',
      message: 'Access denied: resource belongs to another restaurant.',
    };
  }
}

/**
 * Input validation helpers.
 */
function qsRequireString_(val, fieldName, minLen, maxLen) {
  const s = String(val === undefined || val === null ? '' : val).trim();
  const min = minLen || 1;
  const max = maxLen || 300;
  if (s.length < min || s.length > max) {
    throw {
      code: 'VALIDATION_ERROR',
      message: fieldName + ' must be between ' + min + ' and ' + max + ' characters.',
    };
  }
  return s;
}

function qsRequireEmail_(val) {
  const email = qsRequireString_(val, 'Email', 5, 160).toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw { code: 'VALIDATION_ERROR', message: 'Invalid email address format.' };
  }
  return email;
}

function qsRequireNumber_(val, fieldName, minVal, maxVal) {
  const n = Number(val);
  if (isNaN(n) || !isFinite(n)) {
    throw { code: 'VALIDATION_ERROR', message: fieldName + ' must be a valid number.' };
  }
  if (minVal !== undefined && n < minVal) {
    throw { code: 'VALIDATION_ERROR', message: fieldName + ' must be at least ' + minVal + '.' };
  }
  if (maxVal !== undefined && n > maxVal) {
    throw { code: 'VALIDATION_ERROR', message: fieldName + ' must be at most ' + maxVal + '.' };
  }
  return n;
}

function qsValidateSafeImageUrl_(val) {
  const s = String(val === undefined || val === null ? '' : val).trim().slice(0, 500);
  if (!s) return '';
  if (/^https:\/\//i.test(s) || s.indexOf('/src/assets/images/') === 0) {
    return s;
  }
  throw {
    code: 'VALIDATION_ERROR',
    message: 'Image URL must use HTTPS (such as a Google Drive uploaded image URL).',
  };
}

function qsSanitizeUser_(user) {
  const clean = qsStripInternal_(user);
  delete clean.passwordHash;
  delete clean.passwordSalt;
  return clean;
}

/**
 * Writes an immutable audit log entry to the AuditLogs sheet.
 */
function qsLogAudit_(restaurantId, actorUserId, actorRole, action, entityType, entityId, summary, metadata) {
  try {
    qsInsertRow_('AuditLogs', {
      id: qsGenerateId_('aud'),
      restaurantId: restaurantId || '',
      actorUserId: actorUserId || 'CUSTOMER',
      actorRole: actorRole || 'CUSTOMER',
      action: String(action || ''),
      entityType: String(entityType || ''),
      entityId: String(entityId || ''),
      summary: String(summary || ''),
      metadataJson: metadata ? JSON.stringify(metadata) : '{}',
      createdAt: qsNowIso_(),
    });
  } catch (err) {
    Logger.log('Audit log write warning: ' + err);
  }
}
