import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  CheckCircle2,
  ChevronRight,
  Clock,
  Minus,
  Plus,
  RefreshCw,
  Search,
  ShoppingBag,
  Trash2,
  UtensilsCrossed,
  X,
} from 'lucide-react';
import type { Order, OrderStatus, PublicQrMenuData } from '../types';
import { callBackend } from '../lib/apiClient';
import { formatCurrency, resolveCurrencySymbol, roundMoney } from '../lib/domainRules';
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

const ORDER_STEPS: OrderStatus[] = ['PENDING', 'CONFIRMED', 'PREPARING', 'READY', 'SERVED'];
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

  // Placed order tracking via honest 10s polling
  const [trackedOrder, setTrackedOrder] = useState<Order | null>(null);
  const [lastPolledAt, setLastPolledAt] = useState<string>('');
  const [polling, setPolling] = useState(false);

  // Per-checkout idempotency key prevents accidental double taps creating duplicate orders
  const [checkoutIdempotencyKey, setCheckoutIdempotencyKey] = useState(
    () => `qr_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`
  );

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError('');
    setActiveCat('ALL');
    setSearchQuery('');
    setCart([]);
    setTrackedOrder(null);
    setLastPolledAt('');
    setMobileCartOpen(false);
    setCustomerNotes('');
    setCheckoutIdempotencyKey(`qr_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`);

    callBackend<PublicQrMenuData>(
      'public.getMenu',
      { qrToken },
      forceSandboxPreview ? { forceSandbox: true } : undefined
    )
      .then((data) => {
        if (!cancelled) setMenuData(data);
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
  }, [qrToken, forceSandboxPreview]);

  // Lock body scroll and allow Escape close while mobile cart drawer is open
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

  const pollOrderStatus = useCallback(
    async (orderCode: string) => {
      setPolling(true);
      try {
        const res = await callBackend<{ order: Order; polledAt: string }>(
          'public.getOrderStatus',
          {
            qrToken,
            orderCode,
          },
          forceSandboxPreview ? { forceSandbox: true } : undefined
        );
        setTrackedOrder(res.order);
        setLastPolledAt(res.polledAt);
      } catch {
        // Keep last known order visible
      } finally {
        setPolling(false);
      }
    },
    [qrToken, forceSandboxPreview]
  );

  useEffect(() => {
    if (!trackedOrder) return;
    if (trackedOrder.status === 'COMPLETED' || trackedOrder.status === 'CANCELLED') return;
    const timer = window.setInterval(() => {
      if (typeof document !== 'undefined' && document.hidden) return;
      pollOrderStatus(trackedOrder.orderCode);
    }, 10000);
    return () => window.clearInterval(timer);
  }, [trackedOrder, pollOrderStatus]);

  function addToCart(item: { id: string; name: string; price: number }) {
    setCart((prev) => {
      const existing = prev.find((c) => c.menuItemId === item.id);
      if (existing) {
        return prev.map((c) => (c.menuItemId === item.id ? { ...c, quantity: c.quantity + 1 } : c));
      }
      return [...prev, { menuItemId: item.id, name: item.name, price: item.price, quantity: 1 }];
    });
  }

  function updateQty(menuItemId: string, delta: number) {
    setCart((prev) =>
      prev
        .map((c) => (c.menuItemId === menuItemId ? { ...c, quantity: c.quantity + delta } : c))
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
    setSubmitting(true);
    try {
      const res = await callBackend<{ duplicatePrevented: boolean; order: Order }>(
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
      setTrackedOrder(res.order);
      setLastPolledAt(new Date().toISOString());
      setCart([]);
      setCustomerNotes('');
      setMobileCartOpen(false);
      setCheckoutIdempotencyKey(`qr_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`);
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Order submission failed.');
    } finally {
      setSubmitting(false);
    }
  }

  const sym = resolveCurrencySymbol(menuData?.restaurant.currencySymbol, menuData?.restaurant.currency);
  const totalCartCount = cart.reduce((s, c) => s + c.quantity, 0);
  const subtotal = roundMoney(cart.reduce((s, c) => s + c.price * c.quantity, 0));
  const estTax = menuData ? roundMoney(subtotal * (menuData.restaurant.taxRatePercent / 100)) : 0;
  const estService = menuData ? roundMoney(subtotal * (menuData.restaurant.serviceChargePercent / 100)) : 0;
  const estTotal = roundMoney(subtotal + estTax + estService);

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

  const renderCartForm = (idPrefix: string) => (
    <form onSubmit={handlePlaceOrder} className="space-y-4">
      <ul className="divide-y divide-slate-100 max-h-64 overflow-y-auto pr-0.5">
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
                {formatCurrency(line.price * line.quantity, sym)}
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
          <span>Subtotal</span>
          <span className="font-mono tabular-nums">{formatCurrency(subtotal, sym)}</span>
        </div>
        <div className="flex justify-between">
          <span>Tax ({menuData.restaurant.taxRatePercent}%)</span>
          <span className="font-mono tabular-nums">{formatCurrency(estTax, sym)}</span>
        </div>
        {menuData.restaurant.serviceChargePercent > 0 && (
          <div className="flex justify-between">
            <span>Service Charge ({menuData.restaurant.serviceChargePercent}%)</span>
            <span className="font-mono tabular-nums">{formatCurrency(estService, sym)}</span>
          </div>
        )}
        <div className="flex justify-between text-sm font-bold text-navy-900 pt-2 mt-1 border-t border-slate-200">
          <span>Estimated Total</span>
          <span className="font-mono tabular-nums text-teal-800">{formatCurrency(estTotal, sym)}</span>
        </div>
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
        {submitting ? 'Sending Order to Kitchen...' : `Place Order · ${formatCurrency(estTotal, sym)}`}
      </Button>
      <p className="text-[11px] text-slate-400 text-center">
        Prices and taxes are verified directly by the restaurant server on submission.
      </p>
    </form>
  );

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
          totalCartCount > 0 ? 'pb-28 lg:pb-8' : 'pb-8'
        }`}
      >
        <div className="lg:col-span-8 min-w-0 space-y-5">
          {/* Active Order Live Tracker */}
          {trackedOrder && (
            <Card className="border-teal-600/40 overflow-hidden">
              <div className="bg-teal-50/70 px-5 py-4 border-b border-teal-200/70 flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2.5">
                  <span className="w-8 h-8 rounded-lg bg-teal-700 text-white flex items-center justify-center shrink-0">
                    <CheckCircle2 className="w-4 h-4" />
                  </span>
                  <div>
                    <div className="text-xs font-semibold text-teal-900">Order Confirmed · Sent to Kitchen</div>
                    <h2 className="font-display text-lg font-bold text-navy-900">
                      {trackedOrder.orderCode}
                    </h2>
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <StatusBadge tone="teal" label={trackedOrder.status} />
                  {trackedOrder.paymentStatus && (
                    <StatusBadge
                      tone={trackedOrder.paymentStatus === 'PAID' ? 'emerald' : 'slate'}
                      label={trackedOrder.paymentStatus}
                    />
                  )}
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => pollOrderStatus(trackedOrder.orderCode)}
                    disabled={polling}
                    leftIcon={<RefreshCw className={`w-3.5 h-3.5 ${polling ? 'animate-spin' : ''}`} />}
                  >
                    Refresh
                  </Button>
                </div>
              </div>

              <div className="p-5 space-y-4">
                <div className="grid grid-cols-5 gap-1.5 sm:gap-2">
                  {ORDER_STEPS.map((step, idx) => {
                    const currentIdx = ORDER_STEPS.indexOf(trackedOrder.status);
                    const reached = currentIdx >= idx || trackedOrder.status === 'COMPLETED';
                    return (
                      <div key={step} className="space-y-1.5 min-w-0">
                        <div
                          className={`h-2 rounded-full transition-colors ${
                            reached ? 'bg-teal-700' : 'bg-slate-200'
                          }`}
                        />
                        <div
                          className={`text-[10px] sm:text-xs font-semibold tracking-tight ${
                            reached ? 'text-navy-900' : 'text-slate-400'
                          }`}
                        >
                          {step.charAt(0) + step.slice(1).toLowerCase()}
                        </div>
                      </div>
                    );
                  })}
                </div>

                <div className="pt-3 border-t border-slate-200 flex flex-wrap items-center justify-between gap-2 text-sm">
                  <span className="text-slate-600">
                    {trackedOrder.items.map((i) => `${i.quantity}× ${i.itemName}`).join(', ')}
                  </span>
                  <span className="font-mono tabular-nums font-bold text-navy-900 whitespace-nowrap">
                    {formatCurrency(trackedOrder.grandTotal, sym)}
                  </span>
                </div>
                <p className="text-[11px] text-slate-400">
                  Live status updates automatically every 10s · Last checked{' '}
                  <span className="font-mono tabular-nums">
                    {lastPolledAt ? new Date(lastPolledAt).toLocaleTimeString() : '—'}
                  </span>
                </p>
              </div>
            </Card>
          )}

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
                            Added · {formatCurrency(inCart.price * inCart.quantity, sym)}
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

        {/* Desktop Sticky Cart Column */}
        <aside
          id="customer-cart-panel"
          className="hidden lg:block lg:col-span-4 min-w-0 lg:sticky lg:top-32"
        >
          <Card className="p-5 space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-slate-200">
              <h2 className="font-display text-base font-bold text-navy-900 flex items-center gap-2">
                <ShoppingBag className="w-4 h-4 text-teal-700" />
                <span>Your Table Order</span>
              </h2>
              <span className="font-mono tabular-nums text-xs font-semibold text-slate-500">
                {totalCartCount} {totalCartCount === 1 ? 'item' : 'items'}
              </span>
            </div>

            {cart.length === 0 ? (
              <div className="py-6 text-center space-y-2">
                <p className="text-sm font-medium text-navy-900">Your cart is empty</p>
                <p className="text-xs text-slate-500 leading-relaxed">
                  Add dishes from the menu to send your order directly to the kitchen for Table{' '}
                  {menuData.table.tableNumber}.
                </p>
              </div>
            ) : (
              renderCartForm('desktop')
            )}
          </Card>
        </aside>
      </main>

      <footer className={`border-t border-slate-200/80 bg-white/70 py-5 px-4 text-center text-xs text-slate-500 ${totalCartCount > 0 ? 'pb-28 lg:pb-5' : ''}`}>
        Quick Serve QR · Developed by <span className="font-semibold text-navy-900">Prince Kumar</span>
      </footer>

      {/* Mobile Sticky Bottom Cart Bar */}
      {totalCartCount > 0 && !mobileCartOpen && (
        <div className="fixed bottom-0 inset-x-0 z-30 lg:hidden bg-navy-900 text-white border-t border-navy-800 px-3.5 sm:px-4 pt-2.5 pb-[max(0.625rem,env(safe-area-inset-bottom))] min-h-16 shadow-xl flex items-center justify-between gap-2.5">
          <div className="min-w-0">
            <div className="text-[11px] font-medium text-teal-300 truncate">
              {totalCartCount} {totalCartCount === 1 ? 'item' : 'items'} · Table {menuData.table.tableNumber}
            </div>
            <div className="font-mono tabular-nums font-bold text-base text-white leading-tight">
              {formatCurrency(estTotal, sym)}
            </div>
          </div>
          <Button
            onClick={() => setMobileCartOpen(true)}
            rightIcon={<ChevronRight className="w-4 h-4" />}
            size="md"
            className="min-h-[44px] px-3.5 sm:px-4"
          >
            <span className="sm:hidden">View Cart</span>
            <span className="hidden sm:inline">View Cart &amp; Checkout</span>
          </Button>
        </div>
      )}

      {/* Mobile Slide-Up Checkout Drawer */}
      {mobileCartOpen && (
        <div
          className="fixed inset-0 z-50 lg:hidden flex items-end justify-center"
          role="dialog"
          aria-modal="true"
          aria-label="Checkout cart drawer"
        >
          <div
            className="fixed inset-0 bg-navy-950/60 backdrop-blur-[2px]"
            onClick={() => setMobileCartOpen(false)}
            aria-hidden="true"
          />
          <div className="relative z-10 w-full max-w-lg bg-white rounded-t-2xl shadow-2xl max-h-[88vh] flex flex-col overflow-hidden">
            <div className="px-4 sm:px-5 py-4 border-b border-slate-200 flex items-center justify-between gap-3 shrink-0">
              <div>
                <h2 className="font-display text-lg font-bold text-navy-900">Your Table Order</h2>
                <p className="text-xs text-slate-500">
                  Table {menuData.table.tableNumber} · {totalCartCount}{' '}
                  {totalCartCount === 1 ? 'item' : 'items'}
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
              {cart.length === 0 ? (
                <p className="text-sm text-slate-500 py-6 text-center">Your cart is empty.</p>
              ) : (
                renderCartForm('mobile')
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
