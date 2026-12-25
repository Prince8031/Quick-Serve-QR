import type { OrderStatus, UserRole } from '../types';

export const ORDER_STATUS_TRANSITIONS: Record<OrderStatus, OrderStatus[]> = {
  PENDING: ['CONFIRMED', 'PREPARING', 'CANCELLED'],
  CONFIRMED: ['PREPARING', 'CANCELLED'],
  PREPARING: ['READY', 'CANCELLED'],
  READY: ['SERVED', 'COMPLETED'],
  SERVED: ['COMPLETED'],
  COMPLETED: [],
  CANCELLED: [],
};

export function toPaise(value: number): number {
  const n = Number(value);
  if (!Number.isFinite(n)) return 0;
  return Math.round((n + (n >= 0 ? Number.EPSILON : -Number.EPSILON)) * 100);
}

export function fromPaise(paise: number): number {
  const n = Math.round(Number(paise) || 0) / 100;
  return Object.is(n, -0) ? 0 : n;
}

export function roundMoney(value: number): number {
  return fromPaise(toPaise(value));
}

export function addMoney(a: number, b: number): number {
  return fromPaise(toPaise(a) + toPaise(b));
}

export function subMoney(a: number, b: number): number {
  return fromPaise(toPaise(a) - toPaise(b));
}

export function mulMoney(unitPrice: number, quantity: number): number {
  return fromPaise(Math.round(toPaise(unitPrice) * Number(quantity || 0)));
}

export interface AuthoritativeOrderLine {
  menuItemId: string;
  itemName: string;
  unitPrice: number;
  quantity: number;
  lineTotal: number;
}

export interface OrderPricingResult {
  lines: AuthoritativeOrderLine[];
  subtotal: number;
  taxAmount: number;
  serviceChargeAmount: number;
  grandTotal: number;
}

/**
 * Pure server-authoritative order pricing calculator using integer-paise arithmetic.
 * Ignores any client-sent unit prices and computes totals strictly from catalog prices.
 */
export function computeAuthoritativeOrderTotals(
  requestedItems: Array<{ menuItemId: string; quantity: number }>,
  catalogById: Record<string, { id: string; name: string; price: number; isAvailable: boolean }>,
  taxRatePercent: number,
  serviceChargePercent: number
): OrderPricingResult {
  if (!requestedItems.length) {
    throw new Error('Order must contain at least one menu item.');
  }

  const lines: AuthoritativeOrderLine[] = [];
  let subtotalPaise = 0;

  for (const req of requestedItems) {
    const rawQty = Number(req.quantity);
    if (!Number.isFinite(rawQty) || Math.floor(rawQty) !== rawQty || rawQty < 1 || rawQty > 50) {
      throw new Error(`Invalid quantity for item ${req.menuItemId}.`);
    }
    const qty = rawQty;
    const item = catalogById[req.menuItemId];
    if (!item) {
      throw new Error(`Menu item not found: ${req.menuItemId}`);
    }
    if (!item.isAvailable) {
      throw new Error(`Menu item is currently unavailable: ${item.name}`);
    }
    const unitPricePaise = toPaise(item.price);
    if (unitPricePaise <= 0) {
      throw new Error(`Invalid price for item: ${item.name}`);
    }
    const lineTotalPaise = unitPricePaise * qty;
    subtotalPaise += lineTotalPaise;
    lines.push({
      menuItemId: item.id,
      itemName: item.name,
      unitPrice: fromPaise(unitPricePaise),
      quantity: qty,
      lineTotal: fromPaise(lineTotalPaise),
    });
  }

  const safeTaxRate = Number.isFinite(Number(taxRatePercent)) ? Math.max(0, Math.min(50, Number(taxRatePercent))) : 0;
  const safeSvcRate = Number.isFinite(Number(serviceChargePercent)) ? Math.max(0, Math.min(50, Number(serviceChargePercent))) : 0;
  const taxPaise = Math.round(subtotalPaise * (safeTaxRate / 100));
  const svcPaise = Math.round(subtotalPaise * (safeSvcRate / 100));
  const grandTotalPaise = subtotalPaise + taxPaise + svcPaise;

  return {
    lines,
    subtotal: fromPaise(subtotalPaise),
    taxAmount: fromPaise(taxPaise),
    serviceChargeAmount: fromPaise(svcPaise),
    grandTotal: fromPaise(grandTotalPaise),
  };
}

export function canTransitionOrderStatus(from: OrderStatus, to: OrderStatus): boolean {
  return (ORDER_STATUS_TRANSITIONS[from] || []).includes(to);
}

export function canRolePerformAction(role: UserRole, allowedRoles: UserRole[]): boolean {
  if (role === 'SUPER_ADMIN') return true;
  return allowedRoles.includes(role);
}

export function assertSameRestaurant(
  actorRole: UserRole,
  actorRestaurantId: string,
  entityRestaurantId: string
): boolean {
  if (actorRole === 'SUPER_ADMIN') return true;
  return Boolean(actorRestaurantId && entityRestaurantId && actorRestaurantId === entityRestaurantId);
}

/**
 * Validates that a configured Google Apps Script Web App URL uses HTTPS and Google's Apps Script domain.
 */
export function isValidAppsScriptUrl(url: string): boolean {
  const trimmed = url.trim();
  if (!trimmed) return false;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:') return false;
    const hostOk =
      parsed.hostname === 'script.google.com' ||
      parsed.hostname === 'script.googleusercontent.com';
    return hostOk && parsed.pathname.includes('/macros/s/') && parsed.pathname.endsWith('/exec');
  } catch {
    return false;
  }
}

/**
 * Detects private AI Studio dev/preview hosts or loopback addresses that trigger
 * Google Error 403 or are unreachable on external customer mobile devices.
 */
export function isPrivatePreviewHost(hostname: string): boolean {
  const h = String(hostname || '').trim().toLowerCase();
  if (!h) return true;
  if (h === 'localhost' || h === '127.0.0.1' || h === '0.0.0.0' || h.endsWith('.local')) return true;
  if (/^ais-(dev|pre)-[a-z0-9.-]+\.run\.app$/i.test(h)) return true;
  if (h.endsWith('.aistudio.google.com') || h === 'aistudio.google.com') return true;
  return false;
}

export function isValidPublicBaseUrl(url: string): boolean {
  const trimmed = String(url || '').trim();
  if (!trimmed) return false;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:') return false;
    if (isPrivatePreviewHost(parsed.hostname)) return false;
    return true;
  } catch {
    return false;
  }
}

export type CustomerQrLinkMode = 'APPS_SCRIPT_PUBLIC' | 'CUSTOM_PUBLIC' | 'PRIVATE_PREVIEW_ONLY';

export interface CustomerQrLinkResult {
  url: string;
  mode: CustomerQrLinkMode;
  isPublicMobileSafe: boolean;
}

/**
 * Builds the scannable table QR URL.
 * Priority:
 * 1. Explicit custom public HTTPS URL (if provided and not a private AI Studio host)
 * 2. Deployed Google Apps Script Web App (/exec?qr=<token>) — public mobile-safe,
 *    requires zero Google AI Studio sign-in while keeping Google Sheets private.
 * 3. Public non-preview origin fallback (if frontend itself is publicly hosted)
 * 4. Private preview fallback (flagged isPublicMobileSafe: false so UI warns staff)
 */
export function buildCustomerQrLink(
  qrToken: string,
  options: {
    appsScriptUrl?: string;
    publicBaseUrl?: string;
    currentOriginUrl?: string;
  } = {}
): CustomerQrLinkResult {
  const token = String(qrToken || '').trim();
  const encoded = encodeURIComponent(token);

  const customBase = String(options.publicBaseUrl || '').trim();
  if (customBase && isValidPublicBaseUrl(customBase)) {
    const clean = customBase.split('?')[0].split('#')[0];
    return {
      url: `${clean}?qr=${encoded}`,
      mode: 'CUSTOM_PUBLIC',
      isPublicMobileSafe: true,
    };
  }

  const gasUrl = String(options.appsScriptUrl || '').trim();
  if (gasUrl && isValidAppsScriptUrl(gasUrl)) {
    const cleanGas = gasUrl.split('?')[0].split('#')[0];
    return {
      url: `${cleanGas}?qr=${encoded}`,
      mode: 'APPS_SCRIPT_PUBLIC',
      isPublicMobileSafe: true,
    };
  }

  const currentUrl = String(options.currentOriginUrl || '').trim();
  if (currentUrl) {
    try {
      const parsed = new URL(currentUrl);
      const cleanCurrent = `${parsed.origin}${parsed.pathname}`;
      if (parsed.protocol === 'https:' && !isPrivatePreviewHost(parsed.hostname)) {
        return {
          url: `${cleanCurrent}?qr=${encoded}`,
          mode: 'CUSTOM_PUBLIC',
          isPublicMobileSafe: true,
        };
      }
      return {
        url: `${cleanCurrent}?qr=${encoded}`,
        mode: 'PRIVATE_PREVIEW_ONLY',
        isPublicMobileSafe: false,
      };
    } catch {
      // Fall through to safe placeholder
    }
  }

  return {
    url: `https://script.google.com/macros/s/YOUR_DEPLOYMENT_ID/exec?qr=${encoded}`,
    mode: 'PRIVATE_PREVIEW_ONLY',
    isPublicMobileSafe: false,
  };
}

/**
 * Validates safe image URLs to prevent javascript: or untrusted schemes.
 */
export function isSafeImageUrl(url: string): boolean {
  const trimmed = String(url || '').trim();
  if (!trimmed) return false;
  if (trimmed.startsWith('/src/assets/images/')) return true;
  if (/^data:image\/(jpeg|jpg|png|webp);base64,[A-Za-z0-9+/=]+$/i.test(trimmed)) return true;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

export const DEFAULT_CURRENCY_CODE = 'INR';
export const DEFAULT_CURRENCY_SYMBOL = '₹';

const CURRENCY_CODE_TO_SYMBOL: Record<string, string> = {
  INR: '₹',
  USD: '$',
  EUR: '€',
  GBP: '£',
};

const indianNumberFormatter = new Intl.NumberFormat('en-IN', {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

export function resolveCurrencySymbol(
  currencySymbol?: string | null,
  currencyCode?: string | null
): string {
  const rawSym = String(currencySymbol || '').trim();
  if (rawSym) {
    const upper = rawSym.toUpperCase();
    return CURRENCY_CODE_TO_SYMBOL[upper] || rawSym;
  }
  const code = String(currencyCode || '').trim().toUpperCase();
  if (code && CURRENCY_CODE_TO_SYMBOL[code]) {
    return CURRENCY_CODE_TO_SYMBOL[code];
  }
  return DEFAULT_CURRENCY_SYMBOL;
}

export function formatIndianNumber(amount: number): string {
  const safe = Number.isFinite(Number(amount)) ? roundMoney(Number(amount)) : 0;
  const normalized = Object.is(safe, -0) ? 0 : safe;
  return indianNumberFormatter.format(normalized);
}

export function formatCurrency(
  amount: number,
  symbolOrCode?: string | null
): string {
  const symbol = resolveCurrencySymbol(symbolOrCode);
  const safe = Number.isFinite(Number(amount)) ? roundMoney(Number(amount)) : 0;
  const normalized = Object.is(safe, -0) ? 0 : safe;
  const isNegative = normalized < 0;
  const formatted = indianNumberFormatter.format(Math.abs(normalized));
  return `${isNegative ? '-' : ''}${symbol}${formatted}`;
}

export function formatRelativeTime(isoString: string): string {
  if (!isoString) return '—';
  const date = new Date(isoString);
  if (Number.isNaN(date.getTime())) return '—';
  const diffMin = Math.max(0, Math.floor((Date.now() - date.getTime()) / 60000));
  if (diffMin < 1) return 'Just now';
  if (diffMin < 60) return `${diffMin}m ago`;
  const hrs = Math.floor(diffMin / 60);
  if (hrs < 24) return `${hrs}h ago`;
  return date.toLocaleDateString();
}

/**
 * Synchronous SHA-256 implementation for client/sandbox password hashing parity with Apps Script.
 */
export function sha256Hex(message: string): string {
  const K = [
    0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
    0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
    0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
    0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
    0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
    0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
    0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
    0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
  ];
  const bytes = new TextEncoder().encode(message);
  const bitLen = bytes.length * 8;
  const paddedLen = Math.ceil((bytes.length + 9) / 64) * 64;
  const padded = new Uint8Array(paddedLen);
  padded.set(bytes);
  padded[bytes.length] = 0x80;
  const view = new DataView(padded.buffer);
  view.setUint32(paddedLen - 8, Math.floor(bitLen / 0x100000000), false);
  view.setUint32(paddedLen - 4, bitLen >>> 0, false);

  let h0 = 0x6a09e667;
  let h1 = 0xbb67ae85;
  let h2 = 0x3c6ef372;
  let h3 = 0xa54ff53a;
  let h4 = 0x510e527f;
  let h5 = 0x9b05688c;
  let h6 = 0x1f83d9ab;
  let h7 = 0x5be0cd19;

  const w = new Uint32Array(64);
  const rotr = (n: number, x: number) => (x >>> n) | (x << (32 - n));

  for (let offset = 0; offset < paddedLen; offset += 64) {
    for (let i = 0; i < 16; i++) w[i] = view.getUint32(offset + i * 4, false);
    for (let i = 16; i < 64; i++) {
      const s0 = rotr(7, w[i - 15]) ^ rotr(18, w[i - 15]) ^ (w[i - 15] >>> 3);
      const s1 = rotr(17, w[i - 2]) ^ rotr(19, w[i - 2]) ^ (w[i - 2] >>> 10);
      w[i] = (w[i - 16] + s0 + w[i - 7] + s1) >>> 0;
    }
    let a = h0, b = h1, c = h2, d = h3, e = h4, f = h5, g = h6, h = h7;
    for (let i = 0; i < 64; i++) {
      const S1 = rotr(6, e) ^ rotr(11, e) ^ rotr(25, e);
      const ch = (e & f) ^ (~e & g);
      const temp1 = (h + S1 + ch + K[i] + w[i]) >>> 0;
      const S0 = rotr(2, a) ^ rotr(13, a) ^ rotr(22, a);
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const temp2 = (S0 + maj) >>> 0;
      h = g; g = f; f = e; e = (d + temp1) >>> 0;
      d = c; c = b; b = a; a = (temp1 + temp2) >>> 0;
    }
    h0 = (h0 + a) >>> 0; h1 = (h1 + b) >>> 0; h2 = (h2 + c) >>> 0; h3 = (h3 + d) >>> 0;
    h4 = (h4 + e) >>> 0; h5 = (h5 + f) >>> 0; h6 = (h6 + g) >>> 0; h7 = (h7 + h) >>> 0;
  }

  return [h0, h1, h2, h3, h4, h5, h6, h7]
    .map((v) => v.toString(16).padStart(8, '0'))
    .join('');
}

export function hashPasswordSalted(plain: string, salt: string): string {
  let digest = `${plain}:${salt}:qs-local-v1`;
  for (let i = 0; i < 32; i++) {
    digest = sha256Hex(`${digest}:${salt}:${i}`);
  }
  return digest;
}
