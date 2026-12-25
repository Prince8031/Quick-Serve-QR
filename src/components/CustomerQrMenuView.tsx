import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  Banknote,
  CheckCircle2,
  ChevronRight,
  Clock,
  Download,
  Minus,
  Plus,
  Printer,
  QrCode,
  Receipt,
  RefreshCw,
  Search,
  ShoppingBag,
  Smartphone,
  Trash2,
  UtensilsCrossed,
  X,
} from 'lucide-react';
import type {
  Order,
  PublicQrMenuData,
  PublicRunningBillResponse,
  RunningBill,
} from '../types';
import { callBackend } from '../lib/apiClient';
import {
  formatCurrency,
  fromPaise,
  mulMoney,
  resolveCurrencySymbol,
  toPaise,
} from '../lib/domainRules';
import {
  buildRunningBillReceiptData,
  downloadInvoicePdf,
  type InvoiceData,
} from '../lib/invoiceUtils';
import { InvoiceModal } from './InvoiceModal';
import {
  AlertBanner,
  BrandLogo,
  Button,
  Card,
  EmptyState,
  FormField,
  Input,
  SafeImage,
  StatusBadge,
} from './ui';

interface CustomerQrMenuViewProps {
  qrToken: string;
  onExitQrView: () => void;
  showStaffReturn?: boolean;
  isSignedIn?: boolean;
  forceSandboxPreview?: boolean;
  onSwitchQrToken?: (token: string) => void;
}

function extractQrTokenInput(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return '';
  try {
    if (/^https?:\/\//i.test(trimmed)) {
      const parsed = new URL(trimmed);
      const param = parsed.searchParams.get('qr');
      if (param) return param.trim();
    }
  } catch {
    // Fall back to raw token string
  }
  const match = trimmed.match(/[?&]qr=([^&#]+)/i);
  if (match?.[1]) return decodeURIComponent(match[1]).trim();
  return trimmed;
}

interface CartEntry {
  menuItemId: string;
  name: string;
  price: number;
  quantity: number;
}

function cartStorageKey(qrToken: string): string {
  return `qsqr_cart_${String(qrToken || '').trim()}`;
}

function runningBillStorageKey(qrToken: string): string {
  return `qsqr_rb_${String(qrToken || '').trim()}`;
}

function readStoredCart(qrToken: string): CartEntry[] {
  if (typeof window === 'undefined' || !qrToken) return [];
  try {
    const raw = window.localStorage.getItem(cartStorageKey(qrToken));
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (c): c is CartEntry =>
        c &&
        typeof c.menuItemId === 'string' &&
        typeof c.name === 'string' &&
        Number.isFinite(Number(c.price)) &&
        Number.isInteger(Number(c.quantity)) &&
        Number(c.quantity) > 0
    );
  } catch {
    return [];
  }
}

function readStoredRbId(qrToken: string): string {
  if (typeof window === 'undefined' || !qrToken) return '';
  try {
    return String(window.localStorage.getItem(runningBillStorageKey(qrToken)) || '').trim();
  } catch {
    return '';
  }
}

function renderDietaryDot(tag: string) {
  const lower = tag.trim().toLowerCase();
  if (!lower) return null;
  const isNonVeg = /\bnon[\s-]?veg\b|chicken|mutton|fish|prawn|beef|pork|egg/.test(lower);
  const isVeg = !isNonVeg && /\bveg(etarian|an)?\b/.test(lower);
  if (!isVeg && !isNonVeg) return null;
  return (
    <span
      className={`inline-flex items-center justify-center w-3.5 h-3.5 rounded-[3px] border shrink-0 ${
        isNonVeg ? 'border-rose-700' : 'border-emerald-700'
      }`}
      aria-label={isNonVeg ? 'Non-Vegetarian' : 'Vegetarian'}
      title={isNonVeg ? 'Non-Vegetarian' : 'Vegetarian'}
    >
      <span
        className={`w-1.5 h-1.5 rounded-full ${isNonVeg ? 'bg-rose-700' : 'bg-emerald-700'}`}
      />
    </span>
  );
}

const CASH_INSTRUCTION_TEXT =
  'Please pay the cash amount to restaurant staff. Your payment will be confirmed after staff verification.';
const HERO_BANNER_IMG = '/src/assets/images/hero_dining_room_1797245665732.jpg';

export function CustomerQrMenuView({
  qrToken,
  onExitQrView,
  showStaffReturn = false,
  isSignedIn = false,
  forceSandboxPreview = false,
  onSwitchQrToken,
}: CustomerQrMenuViewProps) {
  const [menuData, setMenuData] = useState<PublicQrMenuData | null>(null);
  const [activeCat, setActiveCat] = useState<string>('ALL');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [cart, setCart] = useState<CartEntry[]>([]);
  const [mobileCartOpen, setMobileCartOpen] = useState(false);
  const [customerName, setCustomerName] = useState('');
  const [customerNotes, setCustomerNotes] = useState('');
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [tokenInput, setTokenInput] = useState('');

  // Table-wise Running Bill tracking via honest 10s polling
  const [runningBill, setRunningBill] = useState<RunningBill | null>(null);
  const [restaurantInfo, setRestaurantInfo] = useState<PublicRunningBillResponse['restaurantInfo'] | null>(null);
  const [lastPolledAt, setLastPolledAt] = useState<string>('');
  const [polling, setPolling] = useState(false);

  // Dual payment verification request state (Option A: UPI QR, Option B: Cash)
  const [upiReference, setUpiReference] = useState('');
  const [paySubmittingMethod, setPaySubmittingMethod] = useState<'UPI' | 'CASH' | ''>('');
  const [payNotice, setPayNotice] = useState('');
  const [payIdempotencyKey, setPayIdempotencyKey] = useState(
    () => `payreq_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`
  );

  // Combined receipt preview modal (one-page no-GST digital receipt)
  const [receiptModalInvoice, setReceiptModalInvoice] = useState<InvoiceData | null>(null);
  const [receiptAutoPrint, setReceiptAutoPrint] = useState(false);

  // Per-checkout idempotency key prevents accidental double taps creating duplicate orders
  const [checkoutIdempotencyKey, setCheckoutIdempotencyKey] = useState(
    () => `qr_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`
  );

  const pollRunningBill = useCallback(
    async (explicitRbId?: string) => {
      setPolling(true);
      try {
        const res = await callBackend<PublicRunningBillResponse>(
          'public.getRunningBill',
          {
            qrToken,
            runningBillId: explicitRbId !== undefined ? explicitRbId : readStoredRbId(qrToken),
          },
          forceSandboxPreview ? { forceSandbox: true } : undefined
        );
        if (res.restaurantInfo) setRestaurantInfo(res.restaurantInfo);
        setLastPolledAt(res.polledAt);
        if (res.runningBill) {
          setRunningBill(res.runningBill);
          try {
            window.localStorage.setItem(runningBillStorageKey(qrToken), res.runningBill.id);
          } catch {
            // Ignore storage errors
          }
        } else {
          const hadBill = Boolean(explicitRbId || readStoredRbId(qrToken));
          setRunningBill(null);
          setUpiReference('');
          setPayNotice('');
          try {
            window.localStorage.removeItem(runningBillStorageKey(qrToken));
          } catch {
            // Ignore storage errors
          }
          if ((res as PublicRunningBillResponse & { cancelled?: boolean }).cancelled && hadBill) {
            setError('Your order was cancelled. The running bill has been automatically removed.');
          }
        }
      } catch {
        // Keep last known bill visible
      } finally {
        setPolling(false);
      }
    },
    [qrToken, forceSandboxPreview]
  );

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError('');
    setPayNotice('');
    setUpiReference('');
    setActiveCat('ALL');
    setSearchQuery('');
    setCart(readStoredCart(qrToken));
    setRunningBill(null);
    setRestaurantInfo(null);
    setLastPolledAt('');
    setMobileCartOpen(false);
    setCustomerNotes('');
    setReceiptModalInvoice(null);
    setReceiptAutoPrint(false);
    setCheckoutIdempotencyKey(`qr_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`);
    setPayIdempotencyKey(`payreq_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`);

    callBackend<PublicQrMenuData>(
      'public.getMenu',
      { qrToken },
      forceSandboxPreview ? { forceSandbox: true } : undefined
    )
      .then((data) => {
        if (cancelled) return;
        setMenuData(data);
        // Load active running bill for this table (or saved bill ID if reviewing receipt)
        pollRunningBill(readStoredRbId(qrToken));
      })
      .catch((err) => {
        if (!cancelled) {
          setMenuData(null);
          setError(err instanceof Error ? err.message : 'Unable to load table menu.');
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [qrToken, forceSandboxPreview, pollRunningBill]);

  // Persist cart per table QR token so tables never mix items and refreshes keep the cart
  useEffect(() => {
    if (typeof window === 'undefined' || !qrToken || loading) return;
    try {
      if (cart.length === 0) {
        window.localStorage.removeItem(cartStorageKey(qrToken));
      } else {
        window.localStorage.setItem(cartStorageKey(qrToken), JSON.stringify(cart));
      }
    } catch {
      // Ignore storage quota errors
    }
  }, [cart, qrToken, loading]);

  // Lock body scroll and allow Escape close while mobile drawer is open
  useEffect(() => {
    if (!mobileCartOpen) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMobileCartOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', onKey);
    };
  }, [mobileCartOpen]);

  // Auto-refresh active running bill every 10s without touching cart state
  useEffect(() => {
    if (!runningBill || runningBill.status === 'CLOSED') return;
    const timer = window.setInterval(() => {
      if (typeof document !== 'undefined' && document.hidden) return;
      pollRunningBill(runningBill.id);
    }, 10000);
    return () => window.clearInterval(timer);
  }, [runningBill, pollRunningBill]);

  function addToCart(item: { id: string; name: string; price: number }) {
    setCart((prev) => {
      const existing = prev.find((c) => c.menuItemId === item.id);
      if (existing) {
        return prev.map((c) =>
          c.menuItemId === item.id ? { ...c, quantity: Math.min(50, c.quantity + 1) } : c
        );
      }
      return [...prev, { menuItemId: item.id, name: item.name, price: item.price, quantity: 1 }];
    });
  }

  function updateQty(menuItemId: string, delta: number) {
    setCart((prev) =>
      prev
        .map((c) =>
          c.menuItemId === menuItemId
            ? { ...c, quantity: Math.min(50, c.quantity + delta) }
            : c
        )
        .filter((c) => c.quantity > 0)
    );
  }

  function removeFromCart(menuItemId: string) {
    setCart((prev) => prev.filter((c) => c.menuItemId !== menuItemId));
  }

  async function handlePlaceOrder(e: React.FormEvent) {
    e.preventDefault();
    if (!menuData || cart.length === 0) return;
    setError('');
    setPayNotice('');
    setSubmitting(true);
    try {
      const res = await callBackend<{ duplicatePrevented: boolean; runningBillId?: string; order: Order }>(
        'public.placeOrder',
        {
          qrToken,
          idempotencyKey: checkoutIdempotencyKey,
          customerName: customerName.trim() || 'Table Guest',
          customerNotes: customerNotes.trim(),
          items: cart.map((c) => ({ menuItemId: c.menuItemId, quantity: c.quantity })),
        },
        forceSandboxPreview ? { forceSandbox: true } : undefined
      );
      const nextRbId = res.runningBillId || res.order.runningBillId || '';
      try {
        if (nextRbId) {
          window.localStorage.setItem(runningBillStorageKey(qrToken), nextRbId);
        }
        window.localStorage.removeItem(cartStorageKey(qrToken));
      } catch {
        // Ignore storage errors
      }
      setCart([]);
      setCustomerNotes('');
      setUpiReference('');
      setMobileCartOpen(false);
      setCheckoutIdempotencyKey(`qr_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`);
      setPayIdempotencyKey(`payreq_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`);
      setPayNotice(
        `Order ${res.order.orderCode} sent to the kitchen${nextRbId ? ` and added to Running Bill ${nextRbId}` : ''}.`
      );
      await pollRunningBill(nextRbId);
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Order submission failed.');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleSubmitPaymentRequest(method: 'UPI' | 'CASH') {
    if (!runningBill || paySubmittingMethod) return;
    setError('');
    setPayNotice('');
    setPaySubmittingMethod(method);
    try {
      const res = await callBackend<{
        status: string;
        method: string;
        runningBillId: string;
        amount: number;
        message?: string;
      }>(
        'public.submitPaymentRequest',
        {
          qrToken,
          runningBillId: runningBill.id,
          method,
          amount: runningBill.balanceDue,
          reference: method === 'UPI' ? upiReference.trim() : '',
          idempotencyKey: payIdempotencyKey,
        },
        forceSandboxPreview ? { forceSandbox: true } : undefined
      );
      setPayNotice(
        res.message ||
          (method === 'CASH'
            ? CASH_INSTRUCTION_TEXT
            : 'UPI payment verification request submitted. Your bill will be marked PAID once staff confirms receipt.')
      );
      setPayIdempotencyKey(`payreq_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`);
      await pollRunningBill(runningBill.id);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to submit payment request.');
    } finally {
      setPaySubmittingMethod('');
    }
  }

  function handleStartNewOrderSession() {
    setRunningBill(null);
    setPayNotice('');
    setUpiReference('');
    setError('');
    try {
      window.localStorage.removeItem(runningBillStorageKey(qrToken));
    } catch {
      // Ignore storage errors
    }
  }

  const sym = resolveCurrencySymbol(
    restaurantInfo?.currencySymbol || menuData?.restaurant.currencySymbol,
    restaurantInfo?.currency || menuData?.restaurant.currency
  );
  const totalCartCount = cart.reduce((s, c) => s + c.quantity, 0);
  const subtotalPaise = cart.reduce((s, c) => s + toPaise(c.price) * c.quantity, 0);
  const subtotal = fromPaise(subtotalPaise);
  const estTaxPaise = menuData ? Math.round(subtotalPaise * (menuData.restaurant.taxRatePercent / 100)) : 0;
  const estServicePaise = menuData
    ? Math.round(subtotalPaise * (menuData.restaurant.serviceChargePercent / 100))
    : 0;
  const estTax = fromPaise(estTaxPaise);
  const estService = fromPaise(estServicePaise);
  const estTotal = fromPaise(subtotalPaise + estTaxPaise + estServicePaise);

  const hasOpenRunningBill = Boolean(runningBill && runningBill.status === 'OPEN' && runningBill.balanceDue > 0);
  const existingBalanceDue = hasOpenRunningBill && runningBill ? runningBill.balanceDue : 0;
  const projectedCombinedBalance = fromPaise(toPaise(existingBalanceDue) + toPaise(estTotal));

  const customerInvoice: InvoiceData | null = useMemo(() => {
    if (!runningBill) return null;
    const rest = {
      name: restaurantInfo?.name || menuData?.restaurant.name || 'GIP Restaurant',
      address: restaurantInfo?.address || menuData?.restaurant.address || '',
      phone: restaurantInfo?.phone || menuData?.restaurant.phone || '',
      currency: restaurantInfo?.currency || menuData?.restaurant.currency || 'INR',
    };
    const settings = {
      currencySymbol: sym,
      receiptFooter: restaurantInfo?.receiptFooter || menuData?.restaurant.receiptFooter || '',
    };
    return buildRunningBillReceiptData(runningBill, rest, settings);
  }, [runningBill, restaurantInfo, menuData, sym]);

  const filteredItems = useMemo(() => {
    if (!menuData) return [];
    const q = searchQuery.trim().toLowerCase();
    return menuData.menuItems.filter((m) => {
      if (activeCat !== 'ALL' && m.categoryId !== activeCat) return false;
      if (!q) return true;
      return (
        m.name.toLowerCase().includes(q) ||
        m.description.toLowerCase().includes(q) ||
        m.dietaryTag.toLowerCase().includes(q)
      );
    });
  }, [menuData, activeCat, searchQuery]);

  if (loading) {
    return (
      <div className="min-h-screen bg-slate-50">
        <div className="h-44 bg-navy-900 animate-pulse" />
        <div className="max-w-6xl mx-auto px-4 sm:px-6 py-6 space-y-6">
          <div className="h-12 bg-white border border-slate-200 rounded-xl animate-pulse" />
          <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {[1, 2, 3, 4, 5, 6].map((n) => (
              <div key={n} className="h-64 bg-white border border-slate-200 rounded-xl animate-pulse" />
            ))}
          </div>
        </div>
      </div>
    );
  }

  if (!menuData) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center p-6">
        <Card className="p-8 max-w-md w-full text-center space-y-5">
          <div className="w-12 h-12 rounded-xl bg-rose-50 text-rose-600 flex items-center justify-center mx-auto">
            <UtensilsCrossed className="w-6 h-6" />
          </div>
          <div className="space-y-1.5">
            <h1 className="font-display text-xl font-bold text-navy-900">QR Menu Unavailable</h1>
            <p className="text-sm text-slate-600">
              {error || 'This table QR token could not be found or is inactive.'}
            </p>
          </div>
          {onSwitchQrToken && (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                const parsed = extractQrTokenInput(tokenInput);
                if (parsed) {
                  setTokenInput('');
                  onSwitchQrToken(parsed);
                }
              }}
              className="space-y-2.5 text-left pt-2 border-t border-slate-200"
            >
              <label htmlFor="live-qr-recovery" className="block text-xs font-semibold text-slate-700">
                Have a Table QR link or token?
              </label>
              <div className="flex gap-2">
                <Input
                  id="live-qr-recovery"
                  type="text"
                  value={tokenInput}
                  onChange={(e) => setTokenInput(e.target.value)}
                  placeholder="Paste ?qr=... link or table token"
                  className="text-xs font-mono"
                />
                <Button type="submit" size="sm" variant="navy">
                  Open
                </Button>
              </div>
            </form>
          )}
          {showStaffReturn && (
            <Button onClick={onExitQrView} className="w-full">
              {isSignedIn ? 'Return to Staff Workspace' : 'Back to Home'}
            </Button>
          )}
        </Card>
      </div>
    );
  }

  const renderOrderSummaryPanelContent = (idPrefix: string) => (
    <div className="space-y-4">
      {/* Previously ordered items attached to active OPEN running bill */}
      {runningBill && runningBill.status === 'OPEN' && runningBill.orders.length > 0 && (
        <div className="space-y-2.5 pb-3 border-b border-dashed border-slate-200">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-bold uppercase tracking-wider text-teal-800 flex items-center gap-1.5">
              <Receipt className="w-3.5 h-3.5" />
              Previous Orders
            </span>
            <span className="font-mono text-[11px] font-semibold text-slate-600">{runningBill.id}</span>
          </div>
          <div className="space-y-2 max-h-48 overflow-y-auto pr-0.5">
            {runningBill.orders.map((ord) => (
              <div key={ord.id} className="rounded-lg bg-slate-50 border border-slate-200/80 p-2.5 space-y-1">
                <div className="flex items-center justify-between gap-2 text-[11px]">
                  <span className="font-mono font-bold text-navy-900">{ord.orderCode}</span>
                  <StatusBadge tone="teal" label={ord.status} />
                </div>
                {ord.items.map((it) => (
                  <div key={it.id} className="flex items-center justify-between gap-2 text-xs text-slate-700">
                    <span className="truncate">
                      <strong className="font-mono text-navy-900">{it.quantity}×</strong> {it.itemName}
                    </span>
                    <span className="font-mono tabular-nums font-medium shrink-0">
                      {formatCurrency(it.lineTotal, sym)}
                    </span>
                  </div>
                ))}
              </div>
            ))}
          </div>
          <div className="flex items-center justify-between text-xs font-semibold text-slate-700 pt-1">
            <span>Running Balance Due</span>
            <span className="font-mono tabular-nums text-navy-900">
              {formatCurrency(runningBill.balanceDue, sym)}
            </span>
          </div>
        </div>
      )}

      {/* Newly added cart items */}
      {cart.length === 0 ? (
        <div className="py-4 text-center space-y-1.5">
          <p className="text-sm font-medium text-navy-900">
            {hasOpenRunningBill ? 'No new items added yet' : 'Your cart is empty'}
          </p>
          <p className="text-xs text-slate-500 leading-relaxed">
            {hasOpenRunningBill
              ? 'Add more dishes anytime — they will attach to your active running bill automatically.'
              : `Add dishes from the menu to send your order directly to the kitchen for Table ${menuData.table.tableNumber}.`}
          </p>
        </div>
      ) : (
        <form onSubmit={handlePlaceOrder} className="space-y-4">
          {hasOpenRunningBill && (
            <div className="text-xs font-bold uppercase tracking-wider text-navy-900">New Items to Add</div>
          )}
          <ul className="divide-y divide-slate-100 max-h-56 overflow-y-auto pr-0.5">
            {cart.map((line) => (
              <li key={line.menuItemId} className="py-3 space-y-2 text-sm">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0 flex-1">
                    <div className="font-semibold text-navy-900 leading-snug">{line.name}</div>
                    <div className="text-xs text-slate-500 font-mono tabular-nums mt-0.5">
                      {line.quantity} × {formatCurrency(line.price, sym)}
                    </div>
                  </div>
                  <span className="font-mono tabular-nums font-bold text-navy-900 whitespace-nowrap shrink-0">
                    {formatCurrency(mulMoney(line.price, line.quantity), sym)}
                  </span>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <div className="inline-flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => updateQty(line.menuItemId, -1)}
                      aria-label={`Decrease ${line.name} in cart`}
                      className="w-10 h-10 sm:w-8 sm:h-8 rounded-lg border border-slate-300 text-slate-700 flex items-center justify-center hover:bg-slate-100 active:bg-slate-200 cursor-pointer touch-manipulation"
                    >
                      <Minus className="w-4 h-4 sm:w-3.5 sm:h-3.5" />
                    </button>
                    <span className="font-mono tabular-nums text-sm sm:text-xs font-bold w-6 text-center text-navy-900">
                      {line.quantity}
                    </span>
                    <button
                      type="button"
                      onClick={() => updateQty(line.menuItemId, 1)}
                      aria-label={`Increase ${line.name} in cart`}
                      className="w-10 h-10 sm:w-8 sm:h-8 rounded-lg bg-teal-700 text-white flex items-center justify-center hover:bg-teal-800 active:bg-teal-900 cursor-pointer touch-manipulation"
                    >
                      <Plus className="w-4 h-4 sm:w-3.5 sm:h-3.5" />
                    </button>
                  </div>
                  <button
                    type="button"
                    onClick={() => removeFromCart(line.menuItemId)}
                    aria-label={`Remove ${line.name} from order`}
                    className="inline-flex items-center gap-1 px-2.5 min-h-[38px] sm:min-h-[30px] text-xs font-medium text-slate-500 hover:text-rose-600 hover:bg-rose-50 rounded-lg transition-colors cursor-pointer touch-manipulation"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>Remove</span>
                  </button>
                </div>
              </li>
            ))}
          </ul>

          <div className="bg-slate-50 border border-slate-200/80 rounded-xl p-3.5 space-y-1.5 text-xs text-slate-600">
            <div className="flex justify-between">
              <span>{hasOpenRunningBill ? 'New Order Subtotal' : 'Subtotal'}</span>
              <span className="font-mono tabular-nums">{formatCurrency(subtotal, sym)}</span>
            </div>
            {estService > 0 && (
              <div className="flex justify-between">
                <span>Service Charge</span>
                <span className="font-mono tabular-nums">{formatCurrency(estService, sym)}</span>
              </div>
            )}
            {estTax > 0 && (
              <div className="flex justify-between">
                <span>Additional Charge</span>
                <span className="font-mono tabular-nums">{formatCurrency(estTax, sym)}</span>
              </div>
            )}
            <div className="flex justify-between font-bold text-navy-900 pt-1.5 mt-1 border-t border-slate-200">
              <span>{hasOpenRunningBill ? 'This Order Total' : 'Final Payable'}</span>
              <span className="font-mono tabular-nums text-teal-800">{formatCurrency(estTotal, sym)}</span>
            </div>
            {hasOpenRunningBill && (
              <div className="flex justify-between text-xs font-bold text-navy-900 pt-1.5 border-t border-dashed border-slate-300">
                <span>Combined Bill Total</span>
                <span className="font-mono tabular-nums text-teal-800">
                  {formatCurrency(projectedCombinedBalance, sym)}
                </span>
              </div>
            )}
          </div>

          <div className="space-y-3">
            <FormField id={`${idPrefix}-guest-name`} label="Your Name" hint="Optional">
              <Input
                id={`${idPrefix}-guest-name`}
                type="text"
                value={customerName}
                onChange={(e) => setCustomerName(e.target.value)}
                placeholder="Table Guest"
              />
            </FormField>
            <FormField id={`${idPrefix}-guest-notes`} label="Kitchen Notes" hint="Allergies or spice preference">
              <Input
                id={`${idPrefix}-guest-notes`}
                type="text"
                value={customerNotes}
                onChange={(e) => setCustomerNotes(e.target.value)}
                placeholder="e.g. Less spicy, serve drinks first"
              />
            </FormField>
          </div>

          <Button type="submit" size="lg" loading={submitting} className="w-full">
            {submitting
              ? 'Sending Order to Kitchen...'
              : hasOpenRunningBill
              ? `Add to Running Bill · ${formatCurrency(estTotal, sym)}`
              : `Place Order · ${formatCurrency(estTotal, sym)}`}
          </Button>
          <p className="text-[11px] text-slate-400 text-center">
            Only newly added items are sent to the kitchen as a separate ticket.
          </p>
        </form>
      )}
    </div>
  );

  const mobileBarCount = totalCartCount + (runningBill && runningBill.status === 'OPEN' ? runningBill.items.reduce((s, i) => s + i.quantity, 0) : 0);
  const showMobileBar = !mobileCartOpen && (totalCartCount > 0 || hasOpenRunningBill);

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col">
      {forceSandboxPreview && onSwitchQrToken && (
        <div className="bg-navy-900 border-b border-white/10 text-white px-4 py-2.5">
          <div className="max-w-6xl mx-auto flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 text-xs">
            <span className="text-slate-200">
              <strong className="text-teal-300">Interactive Menu Preview</strong> · Sample catalog shown safely without modifying your live Google Sheet.
            </span>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                const parsed = extractQrTokenInput(tokenInput);
                if (parsed) {
                  setTokenInput('');
                  onSwitchQrToken(parsed);
                }
              }}
              className="flex items-center gap-2 w-full sm:w-auto sm:shrink-0 min-w-0"
            >
              <input
                type="text"
                aria-label="Open live restaurant table QR"
                value={tokenInput}
                onChange={(e) => setTokenInput(e.target.value)}
                placeholder="Paste live Table QR link or token"
                className="px-2.5 py-2 sm:py-1.5 text-base sm:text-xs font-mono text-white placeholder:text-slate-400 bg-white/10 border border-white/20 rounded-lg focus:outline-none focus:border-teal-400 flex-1 min-w-0 sm:w-56"
              />
              <button
                type="submit"
                className="px-3 py-2 sm:py-1.5 min-h-[40px] sm:min-h-0 text-xs font-semibold bg-teal-700 hover:bg-teal-600 text-white rounded-lg cursor-pointer whitespace-nowrap shrink-0"
              >
                Open Live
              </button>
            </form>
          </div>
        </div>
      )}

      {/* Restaurant Hero Banner */}
      <header className="relative bg-navy-950 text-white overflow-hidden">
        <img
          src={HERO_BANNER_IMG}
          alt={`${menuData.restaurant.name} dining atmosphere`}
          className="absolute inset-0 w-full h-full object-cover opacity-40"
        />
        <div
          className="absolute inset-0 bg-gradient-to-t from-navy-950 via-navy-950/80 to-navy-950/45"
          aria-hidden="true"
        />
        <div className="relative z-10 max-w-6xl mx-auto px-3.5 sm:px-6 py-4 sm:py-7 space-y-3.5 sm:space-y-5">
          <div className="flex items-center justify-between gap-2.5">
            <BrandLogo variant="dark" />
            {showStaffReturn && (
              <button
                type="button"
                onClick={onExitQrView}
                className="inline-flex items-center gap-1.5 px-3 min-h-[38px] text-xs font-semibold text-white bg-white/10 hover:bg-white/20 border border-white/20 rounded-lg transition-colors cursor-pointer whitespace-nowrap shrink-0"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                <span>{isSignedIn ? 'Staff View' : 'Home'}</span>
              </button>
            )}
          </div>

          <div className="flex flex-wrap items-end justify-between gap-3 sm:gap-4">
            <div className="min-w-0 flex-1 basis-[180px]">
              <div className="text-[11px] sm:text-xs font-semibold uppercase tracking-wider text-teal-300">
                Contactless Table Menu
              </div>
              <h1 className="font-display text-xl sm:text-3xl font-bold tracking-tight text-white mt-0.5 leading-tight line-clamp-2 sm:truncate">
                {menuData.restaurant.name}
              </h1>
            </div>
            <div className="inline-flex items-center gap-2.5 px-3.5 py-2 sm:px-4 sm:py-2.5 rounded-xl bg-white/10 backdrop-blur-md border border-white/15 max-w-full shrink-0">
              <div className="min-w-0">
                <div className="text-[10px] sm:text-[11px] font-medium text-slate-300">Seated At</div>
                <div className="font-display text-sm sm:text-base font-bold text-white leading-tight truncate">
                  Table {menuData.table.tableNumber} · {menuData.table.zone}
                </div>
              </div>
            </div>
          </div>
        </div>
      </header>

      {/* Sticky Search & Category Filter Bar */}
      <div className="sticky top-0 z-20 bg-white/95 backdrop-blur-md border-b border-slate-200/90">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 py-3 space-y-2.5">
          <div className="relative">
            <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <Input
              type="search"
              aria-label="Search menu dishes"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search dishes or tags..."
              className="pl-10 py-2 bg-slate-50/80"
            />
          </div>
          <div className="flex items-center gap-2 overflow-x-auto pb-0.5 max-w-full scroll-smooth snap-x touch-pan-x no-scrollbar">
            <button
              type="button"
              onClick={() => setActiveCat('ALL')}
              aria-pressed={activeCat === 'ALL'}
              className={`px-4 py-2 min-h-[42px] sm:min-h-[36px] text-xs font-semibold rounded-xl sm:rounded-lg transition-colors cursor-pointer whitespace-nowrap shrink-0 snap-start ${
                activeCat === 'ALL'
                  ? 'bg-navy-900 text-white shadow-xs'
                  : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
              }`}
            >
              All Dishes ({menuData.menuItems.length})
            </button>
            {menuData.categories.map((cat) => (
              <button
                key={cat.id}
                type="button"
                onClick={() => setActiveCat(cat.id)}
                aria-pressed={activeCat === cat.id}
                className={`px-4 py-2 min-h-[42px] sm:min-h-[36px] text-xs font-semibold rounded-xl sm:rounded-lg transition-colors cursor-pointer whitespace-nowrap shrink-0 snap-start ${
                  activeCat === cat.id
                    ? 'bg-navy-900 text-white shadow-xs'
                    : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                }`}
              >
                {cat.name}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Main Content */}
      <main
        className={`flex-1 max-w-6xl w-full mx-auto px-3.5 sm:px-6 py-5 sm:py-6 grid lg:grid-cols-12 gap-6 items-start ${
          showMobileBar ? 'pb-28 lg:pb-8' : 'pb-8'
        }`}
      >
        <div className="lg:col-span-8 min-w-0 space-y-5">
          {/* Active Running Bill Tracker, Dual Payment (UPI QR + Cash) & Combined Digital Receipt */}
          {runningBill && (() => {
            const ps = runningBill.paymentSummary;
            const isPaid = runningBill.paymentStatus === 'PAID' && runningBill.balanceDue <= 0;
            const isPendingVerify = Boolean(ps?.pendingVerification) && !isPaid;
            const isPendingCash = isPendingVerify && String(ps?.pendingMethod || '').toUpperCase() === 'CASH';
            const isRejected = Boolean(ps?.lastRejected) && !isPaid && !isPendingVerify;
            const receiptNo = runningBill.receiptNumber || `RCP-${runningBill.id}`;

            return (
              <Card
                className={
                  isPaid ? 'border-emerald-600/50 overflow-hidden' : 'border-teal-600/40 overflow-hidden'
                }
              >
                <div
                  className={`${
                    isPaid ? 'bg-emerald-50/80 border-emerald-200/80' : 'bg-teal-50/70 border-teal-200/70'
                  } px-5 py-4 border-b flex flex-wrap items-center justify-between gap-3`}
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <span
                      className={`w-8 h-8 rounded-lg ${
                        isPaid ? 'bg-emerald-700' : 'bg-teal-700'
                      } text-white flex items-center justify-center shrink-0`}
                    >
                      <CheckCircle2 className="w-4 h-4" />
                    </span>
                    <div className="min-w-0">
                      <div className={`text-xs font-semibold ${isPaid ? 'text-emerald-900' : 'text-teal-900'}`}>
                        {isPaid
                          ? 'Payment Confirmed · Combined Receipt Ready'
                          : isPendingVerify
                          ? isPendingCash
                            ? 'Cash Request Sent · Awaiting Staff Verification'
                            : 'UPI Request Sent · Awaiting Staff Verification'
                          : `Active Running Bill · ${runningBill.orders.length} order(s)`}
                      </div>
                      <h2 className="font-display text-lg font-bold text-navy-900 truncate">
                        {runningBill.id}{' '}
                        <span className="font-mono text-xs font-medium text-slate-500">· {receiptNo}</span>
                      </h2>
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <StatusBadge
                      tone={isPaid ? 'emerald' : isPendingVerify ? 'amber' : 'teal'}
                      label={
                        isPaid
                          ? 'PAID'
                          : isPendingVerify
                          ? `PENDING ${ps?.pendingMethod || 'PAYMENT'}`
                          : runningBill.paymentStatus === 'PARTIAL'
                          ? 'PARTIAL'
                          : 'OPEN BILL'
                      }
                    />
                    <Button
                      variant="secondary"
                      size="sm"
                      onClick={() => pollRunningBill(runningBill.id)}
                      disabled={polling}
                      leftIcon={<RefreshCw className={`w-3.5 h-3.5 ${polling ? 'animate-spin' : ''}`} />}
                    >
                      Refresh
                    </Button>
                  </div>
                </div>

                <div className="p-5 space-y-4">
                  {/* Individual Kitchen Order Tickets inside this Running Bill */}
                  <div className="space-y-2">
                    <div className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                      Live Order Status · {runningBill.orders.length} order(s)
                    </div>
                    <div className={runningBill.orders.length > 1 ? 'grid sm:grid-cols-2 gap-2.5' : 'grid gap-2.5'}>
                      {runningBill.orders.map((ord) => {
                        const steps = ['PENDING', 'CONFIRMED', 'PREPARING', 'READY', 'SERVED'] as const;
                        const labels: Record<string, string> = {
                          PENDING: 'Received',
                          CONFIRMED: 'Confirmed',
                          PREPARING: 'Preparing',
                          READY: 'Ready',
                          SERVED: 'Served',
                        };
                        const messages: Record<string, string> = {
                          PENDING: 'Order received — waiting for kitchen confirmation.',
                          CONFIRMED: 'Order Confirmed! The kitchen has accepted your order.',
                          PREPARING: 'Your dishes are being prepared in the kitchen now.',
                          READY: 'Your order is Ready! Staff will serve it shortly.',
                          SERVED: 'Served at your table. Enjoy your meal!',
                          COMPLETED: 'Order completed and settled.',
                          CANCELLED: 'This order was cancelled.',
                        };
                        const st = String(ord.status || 'PENDING').toUpperCase();
                        const stIdx = st === 'COMPLETED' ? steps.length - 1 : steps.indexOf(st as (typeof steps)[number]);
                        const tone =
                          st === 'READY' || st === 'COMPLETED'
                            ? 'emerald'
                            : st === 'CANCELLED'
                            ? 'rose'
                            : st === 'PENDING'
                            ? 'amber'
                            : st === 'SERVED'
                            ? 'sky'
                            : 'teal';
                        return (
                          <div
                            key={ord.id}
                            className="p-3 rounded-xl bg-slate-50 border border-slate-200/80 text-xs space-y-2"
                          >
                            <div className="flex items-start justify-between gap-2">
                              <div className="min-w-0">
                                <span className="font-mono font-bold text-navy-900">{ord.orderCode}</span>
                                <div className="text-[11px] text-slate-500 truncate">
                                  {ord.items.reduce((s, i) => s + i.quantity, 0)} item(s) ·{' '}
                                  {formatCurrency(ord.grandTotal, sym)}
                                </div>
                              </div>
                              <StatusBadge tone={tone} label={st} />
                            </div>
                            <p className="text-[11px] text-slate-600 leading-snug">
                              {messages[st] || `Order status: ${st}`}
                            </p>
                            {st !== 'CANCELLED' && (
                              <div className="grid grid-cols-5 gap-1 pt-0.5">
                                {steps.map((step, idx) => {
                                  const on = stIdx >= idx;
                                  return (
                                    <div key={step} className="space-y-1">
                                      <div
                                        className={`h-1.5 rounded-full ${
                                          on
                                            ? st === 'READY' || st === 'COMPLETED'
                                              ? 'bg-emerald-600'
                                              : 'bg-teal-700'
                                            : 'bg-slate-200'
                                        }`}
                                      />
                                      <div
                                        className={`text-[9px] font-semibold truncate ${
                                          on ? 'text-navy-900' : 'text-slate-400'
                                        }`}
                                      >
                                        {labels[step]}
                                      </div>
                                    </div>
                                  );
                                })}
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  </div>

                  {/* Combined Running Bill Item Breakdown */}
                  <div className="pt-3 border-t border-slate-200 space-y-1.5 text-sm">
                    {runningBill.items.map((i) => (
                      <div key={i.id} className="flex items-center justify-between gap-2 text-xs sm:text-sm">
                        <span className="text-slate-700">
                          <strong className="font-mono text-navy-900">{i.quantity}×</strong> {i.itemName}
                          {runningBill.orders.length > 1 && (
                            <span className="ml-1.5 text-[10px] font-mono text-slate-400 whitespace-nowrap inline-block">[{i.orderCode}]</span>
                          )}
                        </span>
                        <span className="font-mono tabular-nums text-navy-900 font-medium whitespace-nowrap">
                          {formatCurrency(i.lineTotal, sym)}
                        </span>
                      </div>
                    ))}
                    <div className="pt-2 mt-2 border-t border-dashed border-slate-200 space-y-1 text-xs text-slate-600">
                      <div className="flex justify-between">
                        <span>Subtotal</span>
                        <span className="font-mono tabular-nums">{formatCurrency(runningBill.subtotal, sym)}</span>
                      </div>
                      {runningBill.serviceChargeAmount > 0 && (
                        <div className="flex justify-between">
                          <span>Service Charge</span>
                          <span className="font-mono tabular-nums">
                            {formatCurrency(runningBill.serviceChargeAmount, sym)}
                          </span>
                        </div>
                      )}
                      {runningBill.taxAmount > 0 && (
                        <div className="flex justify-between">
                          <span>Additional Charge</span>
                          <span className="font-mono tabular-nums">
                            {formatCurrency(runningBill.taxAmount, sym)}
                          </span>
                        </div>
                      )}
                      <div className="flex justify-between text-sm font-bold text-navy-900 pt-1">
                        <span>{isPaid ? 'Total Paid' : 'Combined Bill Total'}</span>
                        <span className="font-mono tabular-nums text-teal-800">
                          {formatCurrency(runningBill.grandTotal, sym)}
                        </span>
                      </div>
                      {runningBill.paidAmount > 0 && !isPaid && (
                        <>
                          <div className="flex justify-between text-emerald-700 font-semibold">
                            <span>Already Paid</span>
                            <span className="font-mono tabular-nums">
                              -{formatCurrency(runningBill.paidAmount, sym)}
                            </span>
                          </div>
                          <div className="flex justify-between text-sm font-bold text-amber-800 pt-0.5">
                            <span>Outstanding Balance</span>
                            <span className="font-mono tabular-nums">
                              {formatCurrency(runningBill.balanceDue, sym)}
                            </span>
                          </div>
                        </>
                      )}
                    </div>
                  </div>

                  {payNotice && (
                    <AlertBanner tone="success" message={payNotice} onDismiss={() => setPayNotice('')} />
                  )}

                  {/* STATE 1: PAID — Combined Digital Receipt */}
                  {isPaid && customerInvoice && (
                    <div className="rounded-xl bg-emerald-50 border border-emerald-200 p-4 space-y-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <div className="text-sm font-bold text-emerald-900">
                            Payment Confirmed · {formatCurrency(runningBill.grandTotal, sym)}
                          </div>
                          <div className="text-xs text-emerald-800 mt-0.5">
                            Method: <strong>{runningBill.paymentMethodLabel}</strong>
                            {runningBill.paymentReference ? ` · Ref: ${runningBill.paymentReference}` : ''}
                            {runningBill.confirmedAt
                              ? ` · ${new Date(runningBill.confirmedAt).toLocaleString('en-IN')}`
                              : ''}
                          </div>
                        </div>
                        <StatusBadge tone="emerald" label="PAID" />
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        <Button
                          variant="primary"
                          size="sm"
                          leftIcon={<Download className="w-3.5 h-3.5" />}
                          onClick={() => downloadInvoicePdf(customerInvoice, 'A4')}
                        >
                          Download Receipt (PDF)
                        </Button>
                        <Button
                          variant="secondary"
                          size="sm"
                          leftIcon={<Printer className="w-3.5 h-3.5" />}
                          onClick={() => {
                            setReceiptAutoPrint(true);
                            setReceiptModalInvoice(customerInvoice);
                          }}
                        >
                          Print Receipt
                        </Button>
                        <Button
                          variant="secondary"
                          size="sm"
                          onClick={() => {
                            setReceiptAutoPrint(false);
                            setReceiptModalInvoice(customerInvoice);
                          }}
                        >
                          View / Reprint
                        </Button>
                        <Button variant="ghost" size="sm" onClick={handleStartNewOrderSession}>
                          Start New Order
                        </Button>
                      </div>
                    </div>
                  )}

                  {/* STATE 2: Pending Staff Verification (UPI or Cash) */}
                  {!isPaid && isPendingVerify && (
                    <div className="rounded-xl bg-amber-50 border border-amber-200 p-4 space-y-1.5">
                      <div className="flex items-center gap-2 text-sm font-bold text-amber-900">
                        <Clock className="w-4 h-4 shrink-0" />
                        <span>
                          {isPendingCash
                            ? 'Cash Payment Awaiting Staff Verification'
                            : 'UPI Payment Awaiting Staff Verification'}
                        </span>
                      </div>
                      <p className="text-xs text-amber-800 leading-relaxed">
                        {isPendingCash ? (
                          <>
                            {CASH_INSTRUCTION_TEXT} Amount:{' '}
                            <strong className="font-mono">
                              {formatCurrency(ps?.pendingAmount || runningBill.balanceDue, sym)}
                            </strong>
                            .
                          </>
                        ) : (
                          <>
                            We received your UPI payment verification request for{' '}
                            <strong className="font-mono">
                              {formatCurrency(ps?.pendingAmount || runningBill.balanceDue, sym)}
                            </strong>
                            {ps?.pendingReference ? (
                              <>
                                {' '}(Ref: <span className="font-mono font-semibold">{ps.pendingReference}</span>)
                              </>
                            ) : null}
                            . Restaurant staff will verify receipt in the UPI account and confirm your bill as PAID
                            shortly.
                          </>
                        )}
                      </p>
                      <p className="text-[11px] text-amber-700">
                        Your combined digital receipt ({receiptNo}) will unlock automatically once staff confirms
                        payment.
                      </p>
                    </div>
                  )}

                  {/* STATE 3: Unpaid / Rejected — TWO PERMANENT PAYMENT OPTIONS (UPI QR + CASH) */}
                  {!isPaid && !isPendingVerify && runningBill.balanceDue > 0 && (
                    <div className="space-y-3">
                      {isRejected && (
                        <div className="flex items-start gap-2 rounded-lg bg-rose-50 border border-rose-200 p-3 text-xs text-rose-800">
                          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-rose-600" />
                          <div>
                            <strong>
                              Previous {ps?.rejectedMethod || ''} verification request was not confirmed.
                            </strong>{' '}
                            {ps?.rejectedReason || 'Please try again or choose Cash payment.'}
                          </div>
                        </div>
                      )}

                      <div className="grid md:grid-cols-2 gap-3">
                        {/* Option A: Pay via Common Restaurant UPI QR */}
                        <form
                          onSubmit={(e) => {
                            e.preventDefault();
                            handleSubmitPaymentRequest('UPI');
                          }}
                          className="rounded-xl bg-teal-50/60 border border-teal-200 p-4 flex flex-col justify-between gap-3"
                        >
                          <div className="space-y-2.5">
                            <div className="flex items-start gap-2.5">
                              <div className="w-9 h-9 rounded-lg bg-navy-900 text-teal-300 flex items-center justify-center shrink-0">
                                <QrCode className="w-4 h-4" />
                              </div>
                              <div className="min-w-0 flex-1">
                                <div className="text-xs font-bold uppercase tracking-wider text-teal-800">
                                  Option A · Online
                                </div>
                                <h3 className="text-sm font-bold text-navy-900">
                                  Pay via Common Restaurant UPI QR
                                </h3>
                              </div>
                            </div>
                            <div className="font-mono tabular-nums text-xl font-bold text-teal-900">
                              {formatCurrency(runningBill.balanceDue, sym)}
                            </div>
                            <p className="text-xs text-slate-600 leading-relaxed">
                              Scan the restaurant&apos;s common UPI QR and pay the exact outstanding amount above. Bill
                              marks <strong>PAID</strong> only after staff verification.
                            </p>
                            <FormField
                              id="customer-upi-ref"
                              label="UPI Ref / UTR"
                              hint="Optional"
                            >
                              <Input
                                id="customer-upi-ref"
                                type="text"
                                value={upiReference}
                                onChange={(e) => setUpiReference(e.target.value)}
                                placeholder="e.g. 435112345678"
                                className="font-mono h-9 text-xs"
                              />
                            </FormField>
                          </div>
                          <Button
                            type="submit"
                            variant="primary"
                            size="md"
                            loading={paySubmittingMethod === 'UPI'}
                            disabled={Boolean(paySubmittingMethod)}
                            leftIcon={<Smartphone className="w-4 h-4" />}
                            className="w-full"
                          >
                            {paySubmittingMethod === 'UPI' ? 'Submitting...' : 'Request UPI Verification'}
                          </Button>
                        </form>

                        {/* Option B: Pay by Cash */}
                        <div className="rounded-xl bg-slate-50 border border-slate-300 p-4 flex flex-col justify-between gap-3">
                          <div className="space-y-2.5">
                            <div className="flex items-start gap-2.5">
                              <div className="w-9 h-9 rounded-lg bg-slate-800 text-white flex items-center justify-center shrink-0">
                                <Banknote className="w-4 h-4" />
                              </div>
                              <div className="min-w-0 flex-1">
                                <div className="text-xs font-bold uppercase tracking-wider text-slate-600">
                                  Option B · Cash
                                </div>
                                <h3 className="text-sm font-bold text-navy-900">Pay by Cash</h3>
                              </div>
                            </div>
                            <div className="font-mono tabular-nums text-xl font-bold text-navy-900">
                              {formatCurrency(runningBill.balanceDue, sym)}
                            </div>
                            <p className="text-xs text-slate-700 leading-relaxed font-medium">
                              {CASH_INSTRUCTION_TEXT}
                            </p>
                          </div>
                          <Button
                            type="button"
                            variant="secondary"
                            size="md"
                            loading={paySubmittingMethod === 'CASH'}
                            disabled={Boolean(paySubmittingMethod)}
                            leftIcon={<Banknote className="w-4 h-4 text-emerald-700" />}
                            onClick={() => handleSubmitPaymentRequest('CASH')}
                            className="w-full border-slate-300 hover:bg-slate-100"
                          >
                            {paySubmittingMethod === 'CASH'
                              ? 'Submitting...'
                              : 'Pay by Cash — Request Staff Verification'}
                          </Button>
                        </div>
                      </div>
                      <p className="text-[11px] text-slate-500 text-center">
                        Neither Cash nor UPI automatically marks the bill PAID. Staff verification is required.
                      </p>
                    </div>
                  )}

                  <p className="text-[11px] text-slate-400">
                    Live status updates automatically every 10s · Last checked{' '}
                    <span className="font-mono tabular-nums">
                      {lastPolledAt ? new Date(lastPolledAt).toLocaleTimeString() : '—'}
                    </span>
                  </p>
                </div>
              </Card>
            );
          })()}

          {error && <AlertBanner tone="error" message={error} onDismiss={() => setError('')} />}

          {/* Dish Grid */}
          {filteredItems.length === 0 ? (
            <EmptyState
              icon={<UtensilsCrossed className="w-5 h-5" />}
              title="No matching dishes"
              description={
                searchQuery
                  ? `No dishes matched "${searchQuery}". Try another keyword or view all categories.`
                  : 'No dishes are available in this category right now.'
              }
              action={
                (searchQuery || activeCat !== 'ALL') && (
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => {
                      setSearchQuery('');
                      setActiveCat('ALL');
                    }}
                  >
                    Show All Dishes
                  </Button>
                )
              }
            />
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              {filteredItems.map((item) => {
                const inCart = cart.find((c) => c.menuItemId === item.id);
                return (
                  <article
                    key={item.id}
                    className="bg-white border border-slate-200/90 rounded-2xl overflow-hidden flex flex-col justify-between min-w-0 shadow-[0_1px_2px_rgba(15,23,42,0.04)] hover:border-teal-600/40 transition-colors"
                  >
                    <div>
                      <div className="aspect-4/3 bg-slate-100 overflow-hidden relative">
                        <SafeImage
                          src={item.imageUrl}
                          alt={item.name}
                          fallbackTitle={item.name}
                          fallbackSubtitle={`${item.prepTimeMinutes} min prep`}
                          className="w-full h-full object-cover"
                        />
                        {!item.isAvailable && (
                          <div className="absolute inset-0 bg-navy-950/60 flex items-center justify-center">
                            <span className="px-3 py-1 bg-white text-navy-900 text-xs font-bold rounded-md">
                              Sold Out
                            </span>
                          </div>
                        )}
                      </div>

                      <div className="p-4 space-y-1.5">
                        <div className="flex items-start justify-between gap-3">
                          <h3 className="font-display font-bold text-base text-navy-900 leading-snug">
                            {item.name}
                          </h3>
                          <span className="font-mono tabular-nums font-bold text-sm text-teal-800 whitespace-nowrap shrink-0">
                            {formatCurrency(item.price, sym)}
                          </span>
                        </div>
                        <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
                          {renderDietaryDot(item.dietaryTag || '')}
                          <span className="inline-flex items-center gap-1">
                            <Clock className="w-3.5 h-3.5 text-slate-400" />
                            {item.prepTimeMinutes} min
                          </span>
                          {item.dietaryTag && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span className="font-medium text-teal-800">{item.dietaryTag}</span>
                            </>
                          )}
                        </div>
                        {item.description && (
                          <p className="text-sm text-slate-600 leading-relaxed pt-0.5 line-clamp-2">
                            {item.description}
                          </p>
                        )}
                      </div>
                    </div>

                    <div className="px-4 py-3 border-t border-slate-100 bg-slate-50/40">
                      {!item.isAvailable ? (
                        <div className="text-xs font-semibold text-slate-400 py-1.5 text-center">
                          Currently Unavailable
                        </div>
                      ) : inCart ? (
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-semibold text-teal-800 truncate">
                            Added · {formatCurrency(mulMoney(inCart.price, inCart.quantity), sym)}
                          </span>
                          <div className="inline-flex items-center gap-1.5 shrink-0">
                            <button
                              type="button"
                              onClick={() => updateQty(item.id, -1)}
                              aria-label={`Remove one ${item.name}`}
                              className="w-11 h-11 sm:w-9 sm:h-9 rounded-lg border border-slate-300 bg-white text-navy-900 flex items-center justify-center hover:bg-slate-100 active:bg-slate-200 cursor-pointer touch-manipulation"
                            >
                              <Minus className="w-4 h-4" />
                            </button>
                            <span className="font-mono tabular-nums font-bold text-sm w-6 text-center text-navy-900">
                              {inCart.quantity}
                            </span>
                            <button
                              type="button"
                              onClick={() => updateQty(item.id, 1)}
                              aria-label={`Add one more ${item.name}`}
                              className="w-11 h-11 sm:w-9 sm:h-9 rounded-lg bg-teal-700 text-white flex items-center justify-center hover:bg-teal-800 active:bg-teal-900 cursor-pointer touch-manipulation"
                            >
                              <Plus className="w-4 h-4" />
                            </button>
                          </div>
                        </div>
                      ) : (
                        <Button
                          variant="subtle"
                          size="md"
                          onClick={() => addToCart(item)}
                          leftIcon={<Plus className="w-4 h-4" />}
                          className="w-full min-h-[44px] sm:min-h-0"
                        >
                          Add to Order
                        </Button>
                      )}
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </div>

        {/* Desktop Sticky Running Bill & Cart Column */}
        <aside
          id="customer-cart-panel"
          className="hidden lg:block lg:col-span-4 min-w-0 lg:sticky lg:top-32"
        >
          <Card className="p-5 space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-slate-200">
              <h2 className="font-display text-base font-bold text-navy-900 flex items-center gap-2">
                <ShoppingBag className="w-4 h-4 text-teal-700" />
                <span>My Order · Running Bill</span>
              </h2>
              <span className="font-mono tabular-nums text-xs font-semibold text-slate-500">
                {totalCartCount} new
              </span>
            </div>
            {renderOrderSummaryPanelContent('desktop')}
          </Card>
        </aside>
      </main>

      <footer
        className={`border-t border-slate-200/80 bg-white/70 py-5 px-4 text-center text-xs text-slate-500 ${
          showMobileBar ? 'pb-28 lg:pb-5' : ''
        }`}
      >
        Quick Serve QR · Developed by <span className="font-semibold text-navy-900">Prince Kumar</span>
      </footer>

      {/* Mobile Sticky Bottom Cart & Running Bill Bar */}
      {showMobileBar && (
        <div className="fixed bottom-0 inset-x-0 z-30 lg:hidden bg-navy-900 text-white border-t border-navy-800 px-3.5 sm:px-4 pt-2.5 pb-[max(0.625rem,env(safe-area-inset-bottom))] min-h-16 shadow-xl flex items-center justify-between gap-2.5">
          <div className="min-w-0">
            <div className="text-[11px] font-medium text-teal-300 truncate">
              {totalCartCount > 0
                ? `${totalCartCount} new · ${hasOpenRunningBill ? 'Running Bill ' : ''}Table ${menuData.table.tableNumber}`
                : `Running Bill · ${mobileBarCount} item(s) · Table ${menuData.table.tableNumber}`}
            </div>
            <div className="font-mono tabular-nums font-bold text-base text-white leading-tight">
              {formatCurrency(projectedCombinedBalance, sym)}
            </div>
          </div>
          <Button
            onClick={() => setMobileCartOpen(true)}
            rightIcon={<ChevronRight className="w-4 h-4" />}
            size="md"
            className="min-h-[44px] px-3.5 sm:px-4"
          >
            <span className="sm:hidden">{totalCartCount > 0 ? 'Review Order' : 'Running Bill'}</span>
            <span className="hidden sm:inline">View Order &amp; Running Bill</span>
          </Button>
        </div>
      )}

      {/* Mobile Slide-Up Running Bill & Checkout Drawer */}
      {mobileCartOpen && (
        <div
          className="fixed inset-0 z-50 lg:hidden flex items-end justify-center"
          role="dialog"
          aria-modal="true"
          aria-label="Running bill and cart drawer"
        >
          <div
            className="fixed inset-0 bg-navy-950/60 backdrop-blur-[2px]"
            onClick={() => setMobileCartOpen(false)}
            aria-hidden="true"
          />
          <div className="relative z-10 w-full max-w-lg bg-white rounded-t-2xl shadow-2xl max-h-[88vh] flex flex-col overflow-hidden">
            <div className="px-4 sm:px-5 py-4 border-b border-slate-200 flex items-center justify-between gap-3 shrink-0">
              <div>
                <h2 className="font-display text-lg font-bold text-navy-900">My Order · Running Bill</h2>
                <p className="text-xs text-slate-500">
                  Table {menuData.table.tableNumber}
                  {runningBill ? ` · ${runningBill.id}` : ''}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setMobileCartOpen(false)}
                aria-label="Close cart drawer"
                className="min-w-[42px] min-h-[42px] flex items-center justify-center text-slate-400 hover:text-navy-900 hover:bg-slate-100 rounded-lg cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="p-4 sm:p-5 overflow-y-auto pb-[max(1.25rem,env(safe-area-inset-bottom))]">
              {renderOrderSummaryPanelContent('mobile')}
            </div>
          </div>
        </div>
      )}

      {/* One-Page No-GST Combined Digital Receipt Modal */}
      <InvoiceModal
        invoice={receiptModalInvoice}
        initialFormat="A4"
        autoPrint={receiptAutoPrint}
        onClose={() => {
          setReceiptModalInvoice(null);
          setReceiptAutoPrint(false);
        }}
      />
    </div>
  );
}
