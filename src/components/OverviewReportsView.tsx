import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  ChefHat,
  ClipboardList,
  CreditCard,
  Package,
  QrCode,
  RefreshCw,
  TrendingUp,
  Utensils,
} from 'lucide-react';
import type {
  MenuItem,
  Order,
  OrderStatus,
  PaymentMethod,
  ReportsPayload,
  RestaurantSettings,
  RestaurantTable,
} from '../types';
import type { NavSection } from '../App';
import { callBackend } from '../lib/apiClient';
import {
  formatCurrency,
  formatRelativeTime,
  resolveCurrencySymbol,
  roundMoney,
} from '../lib/domainRules';
import {
  AlertBanner,
  Button,
  Card,
  CardHeader,
  EmptyState,
  PageHeader,
  SegmentedTabs,
  StatusBadge,
  type StatusTone,
} from './ui';

interface OverviewReportsViewProps {
  settings: RestaurantSettings;
  restaurantName: string;
  mode?: 'overview' | 'reports';
  onNavigate: (section: NavSection) => void;
}

type DateRangeFilter = 'TODAY' | '7D' | 'ALL';

const ORDER_STATUS_TONE: Record<OrderStatus, StatusTone> = {
  PENDING: 'amber',
  CONFIRMED: 'sky',
  PREPARING: 'teal',
  READY: 'emerald',
  SERVED: 'slate',
  COMPLETED: 'navy',
  CANCELLED: 'rose',
};

const ACTIVE_ORDER_STATUSES: OrderStatus[] = ['PENDING', 'CONFIRMED', 'PREPARING', 'READY'];

function isWithinRange(iso: string, range: DateRangeFilter): boolean {
  if (range === 'ALL') return true;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return false;
  const now = new Date();
  if (range === 'TODAY') {
    return (
      d.getFullYear() === now.getFullYear() &&
      d.getMonth() === now.getMonth() &&
      d.getDate() === now.getDate()
    );
  }
  const sevenDaysAgo = Date.now() - 7 * 24 * 60 * 60 * 1000;
  return d.getTime() >= sevenDaysAgo;
}

export function OverviewReportsView({
  settings,
  restaurantName,
  mode = 'overview',
  onNavigate,
}: OverviewReportsViewProps) {
  const [report, setReport] = useState<ReportsPayload | null>(null);
  const [orders, setOrders] = useState<Order[]>([]);
  const [tables, setTables] = useState<RestaurantTable[]>([]);
  const [menuItems, setMenuItems] = useState<MenuItem[]>([]);
  const [range, setRange] = useState<DateRangeFilter>('ALL');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const fetchDashboard = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const [rep, ordList, tblList, menuList] = await Promise.all([
        callBackend<ReportsPayload>('reports.summary'),
        callBackend<Order[]>('orders.list', { status: 'ALL' }),
        callBackend<RestaurantTable[]>('tables.list'),
        callBackend<MenuItem[]>('menu.list').catch(() => [] as MenuItem[]),
      ]);
      setReport(rep);
      setOrders(ordList);
      setTables(tblList);
      setMenuItems(menuList);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load dashboard analytics.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchDashboard();
  }, [fetchDashboard]);

  const sym = resolveCurrencySymbol(settings.currencySymbol);

  const filteredOrders = useMemo(
    () => orders.filter((o) => isWithinRange(o.createdAt, range)),
    [orders, range]
  );

  const todayOrders = useMemo(
    () => orders.filter((o) => isWithinRange(o.createdAt, 'TODAY') && o.status !== 'CANCELLED'),
    [orders]
  );

  const todayRevenue = useMemo(
    () => roundMoney(todayOrders.reduce((s, o) => s + o.grandTotal, 0)),
    [todayOrders]
  );

  const pendingOrdersCount = useMemo(
    () => orders.filter((o) => ACTIVE_ORDER_STATUSES.includes(o.status)).length,
    [orders]
  );

  const availableTablesCount = useMemo(
    () => tables.filter((t) => t.status === 'AVAILABLE' && t.isActive).length,
    [tables]
  );

  const activeTablesCount = useMemo(
    () => tables.filter((t) => t.status === 'OCCUPIED' || t.status === 'BILL_REQUESTED').length,
    [tables]
  );

  const availableMenuCount = useMemo(
    () => menuItems.filter((m) => m.isAvailable).length,
    [menuItems]
  );

  const statusCounts = useMemo(() => {
    const base: Record<OrderStatus, number> = {
      PENDING: 0,
      CONFIRMED: 0,
      PREPARING: 0,
      READY: 0,
      SERVED: 0,
      COMPLETED: 0,
      CANCELLED: 0,
    };
    for (const o of filteredOrders) {
      base[o.status] = (base[o.status] || 0) + 1;
    }
    return base;
  }, [filteredOrders]);

  const rangeMetrics = useMemo(() => {
    if (range === 'ALL' && report) {
      return {
        revenue: report.summary.grossRevenue,
        netSales: report.summary.netSales,
        totalTax: report.summary.totalTax,
        orderCount: report.summary.orderCount,
        avgTicket: report.summary.averageOrderValue,
        cancelled: report.summary.cancelledCount,
      };
    }
    const valid = filteredOrders.filter((o) => o.status !== 'CANCELLED');
    const revenue = roundMoney(valid.reduce((s, o) => s + o.grandTotal, 0));
    const netSales = roundMoney(valid.reduce((s, o) => s + o.subtotal, 0));
    const totalTax = roundMoney(valid.reduce((s, o) => s + o.taxAmount, 0));
    return {
      revenue,
      netSales,
      totalTax,
      orderCount: valid.length,
      avgTicket: valid.length > 0 ? roundMoney(revenue / valid.length) : 0,
      cancelled: filteredOrders.filter((o) => o.status === 'CANCELLED').length,
    };
  }, [range, report, filteredOrders]);

  // Build real revenue chart buckets from live orders (hourly for Today, daily for 7D/ALL)
  const revenueSeries = useMemo(() => {
    const valid = filteredOrders.filter((o) => o.status !== 'CANCELLED');
    const map = new Map<string, { label: string; revenue: number; count: number; sortKey: number }>();

    for (const o of valid) {
      const d = new Date(o.createdAt);
      if (Number.isNaN(d.getTime())) continue;
      const key =
        range === 'TODAY'
          ? `${d.getHours().toString().padStart(2, '0')}:00`
          : d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short' });
      const sortKey =
        range === 'TODAY'
          ? d.getHours()
          : new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
      const prev = map.get(key) || { label: key, revenue: 0, count: 0, sortKey };
      prev.revenue = roundMoney(prev.revenue + o.grandTotal);
      prev.count += 1;
      map.set(key, prev);
    }

    return Array.from(map.values())
      .sort((a, b) => a.sortKey - b.sortKey)
      .slice(-8);
  }, [filteredOrders, range]);

  const maxChartRevenue = useMemo(
    () => Math.max(...revenueSeries.map((b) => b.revenue), 1),
    [revenueSeries]
  );

  const maxChartOrders = useMemo(
    () => Math.max(...revenueSeries.map((b) => b.count), 1),
    [revenueSeries]
  );

  const recentOrders = useMemo(
    () =>
      [...filteredOrders]
        .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
        .slice(0, 6),
    [filteredOrders]
  );

  if (loading && !report) {
    return (
      <div className="space-y-6">
        <div className="h-12 bg-white border border-slate-200 rounded-xl animate-pulse w-1/3" />
        <div className="grid grid-cols-2 lg:grid-cols-3 xl:grid-cols-6 gap-3.5 sm:gap-4">
          {[1, 2, 3, 4, 5, 6].map((n) => (
            <div key={n} className="h-32 bg-white border border-slate-200 rounded-2xl animate-pulse" />
          ))}
        </div>
        <div className="grid lg:grid-cols-12 gap-6">
          <div className="lg:col-span-7 h-72 bg-white border border-slate-200 rounded-xl animate-pulse" />
          <div className="lg:col-span-5 h-72 bg-white border border-slate-200 rounded-xl animate-pulse" />
        </div>
      </div>
    );
  }

  if (error && !report) {
    return (
      <AlertBanner
        tone="error"
        title="Could not load dashboard metrics"
        message={error}
        action={
          <Button variant="primary" size="sm" onClick={fetchDashboard}>
            Retry
          </Button>
        }
      />
    );
  }

  if (!report) return null;

  const paymentMethods: PaymentMethod[] = ['UPI', 'CARD', 'CASH', 'SPLIT'];
  const totalCollected = Math.max(report.summary.collectedPayments, 0.01);

  return (
    <div className="space-y-7">
      <PageHeader
        title={mode === 'reports' ? 'Reports & Analytics' : `${restaurantName} Overview`}
        subtitle={
          <>
            {mode === 'reports'
              ? 'Revenue trends, order volume, payment breakdown, and top dishes'
              : 'Live operational snapshot across orders, menu, floor, and stock'}{' '}
            · Synced{' '}
            <span className="font-mono tabular-nums">
              {new Date(report.generatedAt).toLocaleTimeString()}
            </span>
          </>
        }
        actions={
          <>
            <SegmentedTabs
              ariaLabel="Date range filter"
              value={range}
              onChange={setRange}
              options={[
                { id: 'TODAY', label: 'Today' },
                { id: '7D', label: 'Last 7 Days' },
                { id: 'ALL', label: 'All Time' },
              ]}
            />
            <Button
              variant="secondary"
              size="sm"
              loading={loading}
              leftIcon={<RefreshCw className="w-3.5 h-3.5" />}
              onClick={fetchDashboard}
            >
              Refresh
            </Button>
          </>
        }
      />

      {error && <AlertBanner tone="error" message={error} />}

      {/* 6-Card Executive KPI Strip — Real Backend Data Only */}
      <div className="grid grid-cols-2 lg:grid-cols-3 xl:grid-cols-6 gap-3.5 sm:gap-4">
        <Card className="p-4 sm:p-5 flex flex-col justify-between">
          <div className="flex items-start justify-between gap-2 min-h-[2.25rem]">
            <span className="text-xs font-semibold text-slate-500 leading-snug pt-0.5">Total Orders</span>
            <span className="w-8 h-8 rounded-lg bg-teal-50 text-teal-700 flex items-center justify-center shrink-0">
              <ClipboardList className="w-4 h-4" />
            </span>
          </div>
          <div className="font-mono tabular-nums text-2xl font-bold text-navy-900 mt-3 leading-none">
            {rangeMetrics.orderCount}
          </div>
          <div className="text-[11px] text-slate-500 mt-2 font-mono tabular-nums truncate">
            Avg {formatCurrency(rangeMetrics.avgTicket, sym)}
          </div>
        </Card>

        <Card className="p-4 sm:p-5 flex flex-col justify-between">
          <div className="flex items-start justify-between gap-2 min-h-[2.25rem]">
            <span className="text-xs font-semibold text-slate-500 leading-snug pt-0.5">Today&apos;s Revenue</span>
            <span className="w-8 h-8 rounded-lg bg-teal-50 text-teal-700 flex items-center justify-center shrink-0">
              <TrendingUp className="w-4 h-4" />
            </span>
          </div>
          <div className="font-mono tabular-nums text-xl sm:text-2xl font-bold text-teal-700 mt-3 leading-none truncate">
            {formatCurrency(todayRevenue, sym)}
          </div>
          <div className="text-[11px] text-slate-500 mt-2 font-mono tabular-nums truncate">
            {range === 'ALL' ? 'Gross' : range === '7D' ? '7D' : 'Today'} {formatCurrency(rangeMetrics.revenue, sym)}
          </div>
        </Card>

        <Card className="p-4 sm:p-5 flex flex-col justify-between">
          <div className="flex items-start justify-between gap-2 min-h-[2.25rem]">
            <span className="text-xs font-semibold text-slate-500 leading-snug pt-0.5">Active Orders</span>
            <span className="w-8 h-8 rounded-lg bg-amber-50 text-amber-700 flex items-center justify-center shrink-0">
              <ChefHat className="w-4 h-4" />
            </span>
          </div>
          <div className="font-mono tabular-nums text-2xl font-bold text-amber-700 mt-3 leading-none">
            {pendingOrdersCount}
          </div>
          <button
            type="button"
            onClick={() => onNavigate('kitchen')}
            className="text-[11px] font-semibold text-teal-700 hover:text-teal-900 mt-2 inline-flex items-center gap-1 cursor-pointer w-fit"
          >
            <span>Open Kitchen</span>
            <ArrowRight className="w-3 h-3" />
          </button>
        </Card>

        <Card className="p-4 sm:p-5 flex flex-col justify-between">
          <div className="flex items-start justify-between gap-2 min-h-[2.25rem]">
            <span className="text-xs font-semibold text-slate-500 leading-snug pt-0.5">Menu Items</span>
            <span className="w-8 h-8 rounded-lg bg-teal-50 text-teal-700 flex items-center justify-center shrink-0">
              <Utensils className="w-4 h-4" />
            </span>
          </div>
          <div className="font-mono tabular-nums text-2xl font-bold text-navy-900 mt-3 leading-none">
            {menuItems.length}
          </div>
          <div className="text-[11px] text-slate-500 mt-2 font-mono tabular-nums truncate">
            {availableMenuCount} available
          </div>
        </Card>

        <Card className="p-4 sm:p-5 flex flex-col justify-between">
          <div className="flex items-start justify-between gap-2 min-h-[2.25rem]">
            <span className="text-xs font-semibold text-slate-500 leading-snug pt-0.5">Available Tables</span>
            <span className="w-8 h-8 rounded-lg bg-emerald-50 text-emerald-700 flex items-center justify-center shrink-0">
              <QrCode className="w-4 h-4" />
            </span>
          </div>
          <div className="font-mono tabular-nums text-2xl font-bold text-emerald-700 mt-3 leading-none">
            {availableTablesCount}
          </div>
          <div className="text-[11px] text-slate-500 mt-2 font-mono tabular-nums truncate">
            {activeTablesCount}/{tables.length} seated
          </div>
        </Card>

        <Card className="p-4 sm:p-5 flex flex-col justify-between">
          <div className="flex items-start justify-between gap-2 min-h-[2.25rem]">
            <span className="text-xs font-semibold text-slate-500 leading-snug pt-0.5">Low Stock Items</span>
            <span
              className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 ${
                report.lowStockCount > 0 ? 'bg-rose-50 text-rose-600' : 'bg-emerald-50 text-emerald-700'
              }`}
            >
              <Package className="w-4 h-4" />
            </span>
          </div>
          <div
            className={`font-mono tabular-nums text-2xl font-bold mt-3 leading-none ${
              report.lowStockCount > 0 ? 'text-rose-600' : 'text-emerald-700'
            }`}
          >
            {report.lowStockCount}
          </div>
          <div className="text-[11px] text-slate-500 mt-1.5">
            {report.lowStockCount > 0 ? (
              <button
                type="button"
                onClick={() => onNavigate('inventory')}
                className="font-semibold text-teal-700 hover:text-teal-900 cursor-pointer"
              >
                Review reorder list
              </button>
            ) : (
              'All stock healthy'
            )}
          </div>
        </Card>
      </div>

      {/* Quick Action Bar */}
      <div className="flex flex-wrap items-center gap-2.5">
        <Button variant="navy" size="sm" leftIcon={<ClipboardList className="w-3.5 h-3.5" />} onClick={() => onNavigate('orders')}>
          Live Orders
        </Button>
        <Button variant="secondary" size="sm" leftIcon={<ChefHat className="w-3.5 h-3.5 text-teal-700" />} onClick={() => onNavigate('kitchen')}>
          Kitchen Queue
        </Button>
        <Button variant="secondary" size="sm" leftIcon={<Utensils className="w-3.5 h-3.5 text-teal-700" />} onClick={() => onNavigate('menu')}>
          Manage Menu
        </Button>
        <Button variant="secondary" size="sm" leftIcon={<QrCode className="w-3.5 h-3.5 text-teal-700" />} onClick={() => onNavigate('qrcodes')}>
          Table QR Codes
        </Button>
        <Button variant="secondary" size="sm" leftIcon={<CreditCard className="w-3.5 h-3.5 text-teal-700" />} onClick={() => onNavigate('billing')}>
          Settle Bills
        </Button>
        <Button variant="secondary" size="sm" leftIcon={<Package className="w-3.5 h-3.5 text-teal-700" />} onClick={() => onNavigate('inventory')}>
          Adjust Stock
        </Button>
      </div>

      {/* Analytics Charts Row */}
      <div className="grid lg:grid-cols-12 gap-6">
        {/* Revenue Bar Chart */}
        <Card className="lg:col-span-7 overflow-hidden">
          <CardHeader
            icon={<TrendingUp className="w-4 h-4" />}
            title="Sales Revenue Trend"
            subtitle={`Net ${formatCurrency(rangeMetrics.netSales, sym)} · Tax ${formatCurrency(rangeMetrics.totalTax, sym)} · ${rangeMetrics.cancelled} cancelled`}
          />
          <div className="p-5">
            {revenueSeries.length === 0 ? (
              <div className="h-52 flex items-center justify-center text-sm text-slate-500">
                No completed or active orders found in this date range yet.
              </div>
            ) : (
              <div className="overflow-x-auto no-scrollbar pb-1">
                <div className="h-52 flex items-end gap-2.5 sm:gap-3 pt-4 min-w-[340px]">
                  {revenueSeries.map((bucket) => {
                    const heightPct = Math.max(8, Math.round((bucket.revenue / maxChartRevenue) * 100));
                    return (
                      <div
                        key={bucket.label}
                        className="flex-1 min-w-[38px] flex flex-col items-center justify-end gap-2 h-full group"
                      >
                        <div className="font-mono tabular-nums text-[10px] sm:text-[11px] font-semibold text-navy-900 truncate max-w-full">
                          {formatCurrency(bucket.revenue, sym).replace(/\.00$/, '')}
                        </div>
                        <div className="w-full max-w-[56px] flex-1 flex items-end">
                          <div
                            className="w-full rounded-t-lg bg-gradient-to-t from-navy-900 to-teal-700 transition-all duration-200 group-hover:from-teal-800 group-hover:to-teal-500"
                            style={{ height: `${heightPct}%` }}
                            title={`${bucket.label}: ${formatCurrency(bucket.revenue, sym)} (${bucket.count} orders)`}
                          />
                        </div>
                        <div className="text-[10px] sm:text-[11px] font-mono text-slate-500 truncate max-w-full">
                          {bucket.label}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
        </Card>

        {/* Orders Overview Chart */}
        <Card className="lg:col-span-5 overflow-hidden">
          <CardHeader
            icon={<ClipboardList className="w-4 h-4" />}
            title="Orders Overview"
            subtitle={`${rangeMetrics.orderCount} orders · ${formatCurrency(report.summary.collectedPayments, sym)} collected`}
          />
          <div className="p-5">
            {revenueSeries.length === 0 ? (
              <div className="h-52 flex items-center justify-center text-sm text-slate-500">
                No order volume in this range yet.
              </div>
            ) : (
              <div className="overflow-x-auto no-scrollbar pb-1">
                <div className="h-52 flex items-end gap-2.5 sm:gap-3 pt-4 min-w-[260px]">
                  {revenueSeries.map((bucket) => {
                    const heightPct = Math.max(10, Math.round((bucket.count / maxChartOrders) * 100));
                    return (
                      <div
                        key={`ord-${bucket.label}`}
                        className="flex-1 min-w-[36px] flex flex-col items-center justify-end gap-2 h-full group"
                      >
                        <div className="font-mono tabular-nums text-[10px] sm:text-[11px] font-semibold text-teal-800">
                          {bucket.count}
                        </div>
                        <div className="w-full max-w-[44px] flex-1 flex items-end">
                          <div
                            className="w-full rounded-t-lg bg-emerald-500 group-hover:bg-teal-700 transition-colors duration-200"
                            style={{ height: `${heightPct}%` }}
                            title={`${bucket.label}: ${bucket.count} order(s)`}
                          />
                        </div>
                        <div className="text-[10px] sm:text-[11px] font-mono text-slate-500 truncate max-w-full">
                          {bucket.label}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
        </Card>
      </div>

      {/* Order Status Summary + Payment Method Breakdown */}
      <div className="grid lg:grid-cols-12 gap-6">
        <Card className="lg:col-span-7 overflow-hidden">
          <CardHeader
            icon={<ChefHat className="w-4 h-4" />}
            title="Order Status Summary"
            subtitle={`Distribution across ${filteredOrders.length} total order(s)`}
          />
          <div className="p-5 grid grid-cols-2 sm:grid-cols-3 gap-3.5">
            {(
              [
                { status: 'PENDING', label: 'Pending', bar: 'bg-amber-500', text: 'text-amber-800' },
                { status: 'CONFIRMED', label: 'Confirmed', bar: 'bg-sky-500', text: 'text-sky-800' },
                { status: 'PREPARING', label: 'Preparing', bar: 'bg-teal-700', text: 'text-teal-800' },
                { status: 'READY', label: 'Ready', bar: 'bg-emerald-500', text: 'text-emerald-800' },
                { status: 'COMPLETED', label: 'Completed', bar: 'bg-navy-900', text: 'text-navy-900' },
                { status: 'CANCELLED', label: 'Cancelled', bar: 'bg-rose-500', text: 'text-rose-700' },
              ] as Array<{ status: OrderStatus; label: string; bar: string; text: string }>
            ).map((row) => {
              const count = statusCounts[row.status] || 0;
              const pct = filteredOrders.length > 0 ? Math.round((count / filteredOrders.length) * 100) : 0;
              return (
                <div key={row.status} className="space-y-1.5 bg-slate-50/80 border border-slate-200/70 rounded-xl p-3.5">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-semibold text-slate-600">{row.label}</span>
                    <span className={`font-mono tabular-nums font-bold ${row.text}`}>{count}</span>
                  </div>
                  <div className="h-1.5 bg-slate-200/80 rounded-full overflow-hidden">
                    <div className={`h-full rounded-full ${row.bar}`} style={{ width: `${pct}%` }} />
                  </div>
                </div>
              );
            })}
          </div>
        </Card>

        {/* Payment Method Breakdown */}
        <Card className="lg:col-span-5 overflow-hidden">
          <CardHeader
            icon={<CreditCard className="w-4 h-4" />}
            title="Payment Method Breakdown"
            subtitle={`Total collected ${formatCurrency(report.summary.collectedPayments, sym)}`}
          />
          <div className="p-5 space-y-4">
            {paymentMethods.map((method) => {
              const amt = report.paymentMethodTotals[method] || 0;
              const pct =
                report.summary.collectedPayments > 0
                  ? Math.round((amt / totalCollected) * 100)
                  : 0;
              return (
                <div key={method} className="space-y-1.5">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-semibold text-navy-900">{method}</span>
                    <span className="font-mono tabular-nums text-slate-600">
                      {formatCurrency(amt, sym)} · {pct}%
                    </span>
                  </div>
                  <div className="h-2.5 bg-slate-100 rounded-full overflow-hidden">
                    <div
                      className="h-full bg-teal-700 rounded-full transition-all duration-300"
                      style={{ width: `${pct}%` }}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        </Card>
      </div>

      {/* Bottom Split: Recent Orders, Best-Selling Products & Low-Stock Watchlist */}
      <div className="grid lg:grid-cols-12 gap-6 items-start">
        {/* Recent Orders */}
        <Card className="lg:col-span-7 overflow-hidden">
          <CardHeader
            title="Recent Orders"
            subtitle={`Showing latest ${recentOrders.length} orders`}
            action={
              <Button variant="ghost" size="sm" onClick={() => onNavigate('orders')}>
                View All
              </Button>
            }
          />
          {recentOrders.length === 0 ? (
            <div className="p-8 text-center text-sm text-slate-500">
              No orders recorded in this range. Customer QR orders appear here immediately.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50/80 text-left text-xs font-semibold text-slate-500">
                    <th className="py-2.5 px-5">Order &amp; Table</th>
                    <th className="py-2.5 px-4">Status</th>
                    <th className="py-2.5 px-4">Payment</th>
                    <th className="py-2.5 px-5 text-right">Amount</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {recentOrders.map((order) => (
                    <tr key={order.id} className="hover:bg-slate-50/80 transition-colors">
                      <td className="py-3 px-5">
                        <div className="font-mono font-semibold text-navy-900 text-xs">
                          {order.orderCode} · Table {order.tableNumber}
                        </div>
                        <div className="text-xs text-slate-500 mt-0.5">
                          {order.customerName} · {formatRelativeTime(order.createdAt)}
                        </div>
                      </td>
                      <td className="py-3 px-4">
                        <StatusBadge tone={ORDER_STATUS_TONE[order.status]} label={order.status} />
                      </td>
                      <td className="py-3 px-4">
                        <span
                          className={`text-xs font-semibold ${
                            order.paymentStatus === 'PAID'
                              ? 'text-emerald-700'
                              : order.paymentStatus === 'PARTIAL'
                              ? 'text-amber-700'
                              : 'text-slate-500'
                          }`}
                        >
                          {order.paymentStatus}
                        </span>
                      </td>
                      <td className="py-3 px-5 text-right font-mono tabular-nums font-semibold text-navy-900">
                        {formatCurrency(order.grandTotal, sym)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>

        {/* Right Stack: Best-Selling Products & Low-Stock Alerts */}
        <div className="lg:col-span-5 space-y-6">
          <Card className="overflow-hidden">
            <CardHeader title="Best-Selling Products" subtitle="Ranked by line revenue" />
            {report.topItems.length === 0 ? (
              <div className="p-6 text-center text-sm text-slate-500">
                Item sales populate automatically as orders are placed.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50/80 text-left text-xs font-semibold text-slate-500">
                      <th className="py-2.5 px-5">Dish</th>
                      <th className="py-2.5 px-3 text-right">Qty</th>
                      <th className="py-2.5 px-5 text-right">Revenue</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {report.topItems.slice(0, 6).map((item) => (
                      <tr key={item.menuItemId} className="hover:bg-slate-50/80">
                        <td className="py-2.5 px-5 font-medium text-navy-900 truncate max-w-[180px]">
                          {item.itemName}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-600">
                          {item.quantitySold}
                        </td>
                        <td className="py-2.5 px-5 text-right font-mono tabular-nums font-semibold text-navy-900">
                          {formatCurrency(item.revenue, sym)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Card>

          <Card className="overflow-hidden">
            <CardHeader
              title="Low-Stock Watchlist"
              subtitle={`${report.lowStockCount} items at or below reorder level`}
              action={
                <Button variant="ghost" size="sm" onClick={() => onNavigate('inventory')}>
                  Inventory
                </Button>
              }
            />
            {report.lowStockItems.length === 0 ? (
              <div className="p-6">
                <EmptyState
                  icon={<Package className="w-5 h-5" />}
                  title="Inventory levels healthy"
                  description="All tracked ingredients are currently above their reorder threshold."
                />
              </div>
            ) : (
              <ul className="divide-y divide-slate-100 px-5 py-2">
                {report.lowStockItems.map((inv) => (
                  <li key={inv.id} className="py-3 flex items-center justify-between gap-3 text-sm">
                    <div className="min-w-0">
                      <div className="font-semibold text-navy-900 truncate flex items-center gap-1.5">
                        <AlertTriangle className="w-3.5 h-3.5 text-amber-600 shrink-0" />
                        <span className="truncate">{inv.name}</span>
                      </div>
                      <div className="text-xs text-slate-500 font-mono mt-0.5">
                        {inv.sku} · Reorder at {inv.reorderLevel} {inv.unit}
                      </div>
                    </div>
                    <div className="text-right font-mono tabular-nums text-rose-600 font-bold whitespace-nowrap">
                      {inv.currentStock} {inv.unit}
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </div>
      </div>
    </div>
  );
}
