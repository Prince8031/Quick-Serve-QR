import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowRight,
  CheckCircle2,
  ChefHat,
  ClipboardList,
  Clock,
  CreditCard,
  Eye,
  RefreshCw,
  Search,
  XCircle,
} from 'lucide-react';
import type { Order, OrderStatus, RestaurantSettings, RunningBill, UserRole } from '../types';
import { callBackend } from '../lib/apiClient';
import {
  canRolePerformAction,
  canTransitionOrderStatus,
  formatCurrency,
  formatRelativeTime,
  resolveCurrencySymbol,
} from '../lib/domainRules';
import { ConfirmDialog } from './ConfirmDialog';
import {
  AlertBanner,
  Button,
  Card,
  EmptyState,
  Input,
  ModalDialog,
  PageHeader,
  SegmentedTabs,
  StatusBadge,
  type StatusTone,
} from './ui';

interface OrdersAndKitchenViewProps {
  mode: 'orders' | 'kitchen';
  userRole: UserRole;
  settings: RestaurantSettings;
  onNavigateBilling?: () => void;
}

const STATUS_TONE: Record<OrderStatus, StatusTone> = {
  PENDING: 'amber',
  CONFIRMED: 'sky',
  PREPARING: 'teal',
  READY: 'emerald',
  SERVED: 'slate',
  COMPLETED: 'navy',
  CANCELLED: 'rose',
};

const TIMELINE_STAGES: OrderStatus[] = [
  'PENDING',
  'CONFIRMED',
  'PREPARING',
  'READY',
  'SERVED',
  'COMPLETED',
];

const NEXT_STAGE_LABEL: Partial<Record<OrderStatus, { next: OrderStatus; label: string }>> = {
  PENDING: { next: 'CONFIRMED', label: 'Confirm Order' },
  CONFIRMED: { next: 'PREPARING', label: 'Start Preparing' },
  PREPARING: { next: 'READY', label: 'Mark Ready' },
  READY: { next: 'SERVED', label: 'Mark Served' },
  SERVED: { next: 'COMPLETED', label: 'Complete' },
};

export function OrdersAndKitchenView({
  mode,
  userRole,
  settings,
  onNavigateBilling,
}: OrdersAndKitchenViewProps) {
  const [orders, setOrders] = useState<Order[]>([]);
  const [runningBills, setRunningBills] = useState<RunningBill[]>([]);
  const [statusFilter, setStatusFilter] = useState<string>('ALL');
  const [searchQuery, setSearchQuery] = useState('');
  const [loading, setLoading] = useState(true);
  const [busyOrderId, setBusyOrderId] = useState<string>('');
  const [error, setError] = useState('');
  const [lastSyncedAt, setLastSyncedAt] = useState<string>('');
  const [autoRefresh, setAutoRefresh] = useState(true);
  const [pendingCancelOrder, setPendingCancelOrder] = useState<Order | null>(null);
  const [detailOrder, setDetailOrder] = useState<Order | null>(null);
  const [nowMs, setNowMs] = useState(() => Date.now());

  const sym = resolveCurrencySymbol(settings.currencySymbol);
  const canCancel = canRolePerformAction(userRole, ['OWNER', 'MANAGER']);
  const canAdvanceKitchen = canRolePerformAction(userRole, ['OWNER', 'MANAGER', 'KITCHEN']);
  const canSettlePayment = canRolePerformAction(userRole, ['OWNER', 'MANAGER', 'CASHIER']);

  const inFlightRef = useRef(false);

  const loadData = useCallback(async () => {
    if (inFlightRef.current) return;
    inFlightRef.current = true;
    setError('');
    try {
      const billsPromise = callBackend<RunningBill[]>('runningBills.list').catch(
        () => [] as RunningBill[]
      );
      if (mode === 'kitchen') {
        const [res, bills] = await Promise.all([
          callBackend<{ syncedAt: string; tickets: Order[] }>('kitchen.queue'),
          billsPromise,
        ]);
        setOrders(res.tickets);
        setRunningBills(bills);
        setLastSyncedAt(res.syncedAt);
      } else {
        const [list, bills] = await Promise.all([
          callBackend<Order[]>('orders.list', { status: statusFilter }),
          billsPromise,
        ]);
        setOrders(list);
        setRunningBills(bills);
        setLastSyncedAt(new Date().toISOString());
      }
      setNowMs(Date.now());
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load orders.');
    } finally {
      inFlightRef.current = false;
      setLoading(false);
    }
  }, [mode, statusFilter]);

  useEffect(() => {
    setLoading(true);
    loadData();
  }, [loadData]);

  // Honest polling mechanism: refreshes from backend every 15s when enabled and tab visible
  useEffect(() => {
    if (!autoRefresh) return;
    const timer = window.setInterval(() => {
      if (typeof document !== 'undefined' && document.hidden) return;
      loadData();
    }, 15000);
    return () => window.clearInterval(timer);
  }, [autoRefresh, loadData]);

  // Keep KDS timers updating smoothly every 30s between polls
  useEffect(() => {
    if (mode !== 'kitchen') return;
    const tick = window.setInterval(() => setNowMs(Date.now()), 30000);
    return () => window.clearInterval(tick);
  }, [mode]);

  async function handleStatusChange(orderId: string, nextStatus: OrderStatus) {
    setBusyOrderId(orderId);
    setError('');
    try {
      if (mode === 'kitchen' && nextStatus !== 'CANCELLED') {
        await callBackend('kitchen.advance', { id: orderId, nextStatus });
      } else {
        await callBackend('orders.updateStatus', { id: orderId, status: nextStatus });
      }
      await loadData();
      if (detailOrder && detailOrder.id === orderId) {
        setDetailOrder((prev) => (prev ? { ...prev, status: nextStatus } : null));
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Status update failed.');
    } finally {
      setBusyOrderId('');
    }
  }

  const billsById = useMemo(() => {
    const map: Record<string, RunningBill> = {};
    for (const bill of runningBills) map[bill.id] = bill;
    return map;
  }, [runningBills]);

  const visibleOrders = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return orders;
    return orders.filter((o) => {
      const itemsText = o.items.map((i) => i.itemName).join(' ');
      const hay = `${o.orderCode} ${o.runningBillId || ''} ${o.tableNumber} ${o.customerName} ${o.status} ${itemsText}`.toLowerCase();
      return hay.includes(q);
    });
  }, [orders, searchQuery]);

  function getElapsedMinutes(ticket: Order): number {
    if (ticket.createdAt) {
      const parsed = new Date(ticket.createdAt).getTime();
      if (!Number.isNaN(parsed)) {
        return Math.max(0, Math.floor((nowMs - parsed) / 60000));
      }
    }
    return ticket.elapsedMinutes ?? 0;
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title={mode === 'kitchen' ? 'Kitchen Display System' : 'Live Orders'}
        subtitle={
          <>
            {mode === 'kitchen'
              ? 'High-visibility FIFO ticket queue · Overdue alert at ' +
                (settings.kitchenAlertMinutes || 15) +
                'm'
              : 'Searchable order ledger with itemized details and stage progression'}
            {lastSyncedAt && (
              <>
                {' '}
                · Synced{' '}
                <span className="font-mono tabular-nums">
                  {new Date(lastSyncedAt).toLocaleTimeString()}
                </span>
              </>
            )}
          </>
        }
        actions={
          <>
            <label className="inline-flex items-center gap-2 px-3 py-2 bg-white border border-slate-200 rounded-lg text-xs font-semibold text-slate-700 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={autoRefresh}
                onChange={(e) => setAutoRefresh(e.target.checked)}
                className="rounded border-slate-300 text-teal-700 focus:ring-teal-600"
              />
              <span>Auto-poll (15s)</span>
            </label>
            <Button
              variant="secondary"
              size="sm"
              loading={loading}
              leftIcon={<RefreshCw className="w-3.5 h-3.5" />}
              onClick={loadData}
            >
              Refresh
            </Button>
          </>
        }
      />

      {mode === 'orders' && (
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="relative flex-1 max-w-md">
            <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <Input
              type="search"
              aria-label="Search orders"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search order code, table, guest, or dish..."
              className="pl-10"
            />
          </div>

          <SegmentedTabs
            ariaLabel="Order status filter"
            value={statusFilter}
            onChange={setStatusFilter}
            options={[
              { id: 'ALL', label: 'All' },
              { id: 'PENDING', label: 'Pending' },
              { id: 'CONFIRMED', label: 'Confirmed' },
              { id: 'PREPARING', label: 'Preparing' },
              { id: 'READY', label: 'Ready' },
              { id: 'SERVED', label: 'Served' },
              { id: 'COMPLETED', label: 'Completed' },
              { id: 'CANCELLED', label: 'Cancelled' },
            ]}
          />
        </div>
      )}

      {error && <AlertBanner tone="error" message={error} onDismiss={() => setError('')} />}

      {loading && orders.length === 0 ? (
        <div className="grid md:grid-cols-2 lg:grid-cols-3 gap-4">
          {[1, 2, 3].map((n) => (
            <div key={n} className="h-56 bg-white border border-slate-200 rounded-xl animate-pulse" />
          ))}
        </div>
      ) : visibleOrders.length === 0 ? (
        <EmptyState
          icon={mode === 'kitchen' ? <ChefHat className="w-5 h-5" /> : <ClipboardList className="w-5 h-5" />}
          title={mode === 'kitchen' ? 'Kitchen queue is clear' : 'No matching orders'}
          description={
            mode === 'kitchen'
              ? 'Incoming table orders from the Customer QR Menu appear here automatically on the next poll.'
              : 'Try adjusting your status filter or search term, or wait for new table orders.'
          }
        />
      ) : mode === 'kitchen' ? (
        /* High-Visibility Kitchen Display Grid */
        <div className="grid md:grid-cols-2 xl:grid-cols-3 gap-5">
          {visibleOrders.map((ticket) => {
            const elapsed = getElapsedMinutes(ticket);
            const overdue = elapsed >= (settings.kitchenAlertMinutes || 15);
            const nextAction = NEXT_STAGE_LABEL[ticket.status];
            const bill = ticket.runningBillId ? billsById[ticket.runningBillId] : undefined;
            return (
              <article
                key={ticket.id}
                className={`bg-white border rounded-2xl overflow-hidden flex flex-col justify-between shadow-xs ${
                  overdue ? 'border-amber-400 ring-1 ring-amber-300/60' : 'border-slate-200/90'
                }`}
              >
                <div>
                  {/* High-Contrast Ticket Header */}
                  <div
                    className={`px-5 py-4 flex items-start justify-between gap-3 ${
                      overdue ? 'bg-amber-950 text-white' : 'bg-navy-900 text-white'
                    }`}
                  >
                    <div className="min-w-0">
                      <div className="font-mono text-base font-bold tracking-tight flex flex-wrap items-baseline gap-x-1.5">
                        <span className="whitespace-nowrap">{ticket.orderCode}</span>
                        <span className="text-slate-400" aria-hidden="true">·</span>
                        <span className="whitespace-nowrap text-teal-200">Table {ticket.tableNumber}</span>
                      </div>
                      <div className="text-xs text-slate-300 mt-0.5 truncate">
                        {ticket.customerName} · {formatRelativeTime(ticket.createdAt)}
                      </div>
                      {ticket.runningBillId && (
                        <div className="mt-1.5 inline-flex flex-wrap items-center gap-1.5 text-[11px] font-mono bg-white/10 border border-white/15 rounded-md px-2 py-0.5 text-teal-100">
                          <span>Bill {ticket.runningBillId}</span>
                          {bill && bill.orderCodes.length > 1 && (
                            <span className="text-slate-300">
                              · {bill.orderCodes.length} tickets
                            </span>
                          )}
                        </div>
                      )}
                    </div>
                    <div className="text-right shrink-0">
                      <div
                        className={`inline-flex items-center gap-1 font-mono tabular-nums text-sm font-bold ${
                          overdue ? 'text-amber-300' : 'text-teal-300'
                        }`}
                      >
                        <Clock className="w-4 h-4" />
                        <span>{elapsed}m</span>
                      </div>
                      <div className="text-[11px] font-semibold text-slate-300 mt-0.5">
                        {overdue ? 'OVERDUE · ' : ''}
                        {ticket.status}
                      </div>
                    </div>
                  </div>

                  {/* Ticket Line Items */}
                  <div className="p-5 space-y-4">
                    <ul className="space-y-3">
                      {ticket.items.map((line) => (
                        <li key={line.id} className="text-sm">
                          <div className="flex items-baseline justify-between gap-3">
                            <span className="font-semibold text-navy-900 text-[15px]">
                              <span className="font-mono tabular-nums text-teal-700 font-bold mr-2">
                                {line.quantity}×
                              </span>
                              {line.itemName}
                            </span>
                            <span className="font-mono tabular-nums text-xs text-slate-500 whitespace-nowrap">
                              {formatCurrency(line.lineTotal, sym)}
                            </span>
                          </div>
                          {line.notes && (
                            <p className="text-xs font-medium text-amber-900 bg-amber-50 border border-amber-200 rounded-md px-2.5 py-1 mt-1.5">
                              Note: {line.notes}
                            </p>
                          )}
                        </li>
                      ))}
                    </ul>

                    {ticket.customerNotes && (
                      <div className="text-xs font-medium text-navy-900 bg-slate-100 border border-slate-200 rounded-lg p-3">
                        Guest instruction: {ticket.customerNotes}
                      </div>
                    )}

                    <div className="pt-3 border-t border-slate-100 space-y-1 text-xs">
                      <div className="flex items-center justify-between">
                        <span className="text-slate-500">Ticket · {ticket.paymentStatus}</span>
                        <span className="font-mono tabular-nums font-bold text-navy-900">
                          {formatCurrency(ticket.grandTotal, sym)}
                        </span>
                      </div>
                      {bill && bill.orderCodes.length > 1 && (
                        <div className="flex items-center justify-between text-[11px] text-teal-800 bg-teal-50/70 rounded-md px-2 py-1">
                          <span>
                            Table Bill ({bill.orderCodes.length} orders) · {bill.paymentStatus}
                          </span>
                          <span className="font-mono tabular-nums font-bold">
                            {formatCurrency(bill.grandTotal, sym)}
                          </span>
                        </div>
                      )}
                    </div>
                  </div>
                </div>

                {/* Touch-Friendly KDS Controls */}
                <div className="px-4 sm:px-5 py-3.5 bg-slate-50 border-t border-slate-200/80 flex flex-wrap items-center gap-2">
                  {nextAction && canAdvanceKitchen && (
                    <Button
                      variant="primary"
                      size="md"
                      loading={busyOrderId === ticket.id}
                      rightIcon={<ArrowRight className="w-4 h-4" />}
                      onClick={() => handleStatusChange(ticket.id, nextAction.next)}
                      className="flex-1"
                    >
                      {nextAction.label}
                    </Button>
                  )}
                  {nextAction && !canAdvanceKitchen && (
                    <span className="flex-1 text-xs text-slate-500">
                      View-only queue ({userRole})
                    </span>
                  )}
                  {canCancel && canTransitionOrderStatus(ticket.status, 'CANCELLED') && (
                    <Button
                      variant="secondary"
                      size="md"
                      disabled={busyOrderId === ticket.id}
                      onClick={() => setPendingCancelOrder(ticket)}
                      aria-label={`Cancel order ${ticket.orderCode}`}
                      className="text-rose-600 hover:bg-rose-50 hover:border-rose-200"
                    >
                      Cancel
                    </Button>
                  )}
                </div>
              </article>
            );
          })}
        </div>
      ) : (
        /* Searchable Orders Ledger Table */
        <Card className="overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/80 text-left text-xs font-semibold text-slate-500">
                  <th className="py-3 px-5">Order &amp; Table</th>
                  <th className="py-3 px-4">Items</th>
                  <th className="py-3 px-4">Status</th>
                  <th className="py-3 px-4">Payment</th>
                  <th className="py-3 px-4 text-right">Total</th>
                  <th className="py-3 px-5 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {visibleOrders.map((order) => {
                  const nextAction = NEXT_STAGE_LABEL[order.status];
                  const bill = order.runningBillId ? billsById[order.runningBillId] : undefined;
                  return (
                    <tr key={order.id} className="hover:bg-slate-50/80 align-top transition-colors">
                      <td className="py-3.5 px-5">
                        <button
                          type="button"
                          onClick={() => setDetailOrder(order)}
                          className="text-left group cursor-pointer"
                        >
                          <div className="font-mono font-bold text-navy-900 group-hover:text-teal-700 transition-colors">
                            {order.orderCode}
                          </div>
                          <div className="text-xs text-slate-500 mt-0.5">
                            Table {order.tableNumber} · {order.customerName} ·{' '}
                            {formatRelativeTime(order.createdAt)}
                          </div>
                          {order.runningBillId && (
                            <div className="text-[11px] font-mono text-teal-800 mt-0.5">
                              {order.runningBillId}
                              {bill && bill.orderCodes.length > 1
                                ? ` · Combined ${formatCurrency(bill.grandTotal, sym)} (${bill.orderCodes.length} orders)`
                                : ''}
                            </div>
                          )}
                        </button>
                      </td>
                      <td className="py-3.5 px-4">
                        <div className="space-y-0.5 text-slate-700">
                          {order.items.slice(0, 3).map((i) => (
                            <div key={i.id} className="text-xs">
                              <span className="font-mono tabular-nums font-semibold text-navy-900">
                                {i.quantity}×
                              </span>{' '}
                              {i.itemName}
                            </div>
                          ))}
                          {order.items.length > 3 && (
                            <div className="text-[11px] text-teal-700 font-medium">
                              +{order.items.length - 3} more items
                            </div>
                          )}
                        </div>
                      </td>
                      <td className="py-3.5 px-4">
                        <StatusBadge tone={STATUS_TONE[order.status]} label={order.status} />
                      </td>
                      <td className="py-3.5 px-4">
                        <StatusBadge
                          tone={
                            order.paymentStatus === 'PAID'
                              ? 'emerald'
                              : order.paymentStatus === 'PARTIAL'
                              ? 'amber'
                              : 'slate'
                          }
                          label={order.paymentStatus}
                        />
                      </td>
                      <td className="py-3.5 px-4 text-right font-mono tabular-nums font-bold text-navy-900">
                        {formatCurrency(order.grandTotal, sym)}
                      </td>
                      <td className="py-3.5 px-5 text-right">
                        <div className="inline-flex items-center justify-end gap-1.5">
                          <button
                            type="button"
                            onClick={() => setDetailOrder(order)}
                            aria-label={`View details for ${order.orderCode}`}
                            className="p-2 text-slate-500 hover:text-navy-900 hover:bg-slate-100 rounded-lg cursor-pointer"
                          >
                            <Eye className="w-4 h-4" />
                          </button>

                          {nextAction && nextAction.next === 'COMPLETED' && order.paymentStatus !== 'PAID' ? (
                            canSettlePayment && onNavigateBilling ? (
                              <Button
                                variant="subtle"
                                size="sm"
                                leftIcon={<CreditCard className="w-3.5 h-3.5" />}
                                onClick={onNavigateBilling}
                              >
                                Settle Bill
                              </Button>
                            ) : (
                              <span className="text-xs font-semibold text-amber-700 whitespace-nowrap px-2">
                                Awaiting Payment
                              </span>
                            )
                          ) : nextAction && (nextAction.next !== 'COMPLETED' || canSettlePayment) ? (
                            <Button
                              variant="primary"
                              size="sm"
                              loading={busyOrderId === order.id}
                              onClick={() => handleStatusChange(order.id, nextAction.next)}
                            >
                              {nextAction.label}
                            </Button>
                          ) : null}

                          {canCancel && canTransitionOrderStatus(order.status, 'CANCELLED') && (
                            <button
                              type="button"
                              disabled={busyOrderId === order.id}
                              onClick={() => setPendingCancelOrder(order)}
                              aria-label={`Cancel order ${order.orderCode}`}
                              className="p-2 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-lg cursor-pointer"
                            >
                              <XCircle className="w-4 h-4" />
                            </button>
                          )}

                          {order.status === 'COMPLETED' && (
                            <span className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-700 pl-1">
                              <CheckCircle2 className="w-3.5 h-3.5" />
                              Settled
                            </span>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      {/* Order Details & Status Timeline Modal */}
      <ModalDialog
        open={Boolean(detailOrder)}
        title={detailOrder ? `Order ${detailOrder.orderCode}` : 'Order Details'}
        subtitle={
          detailOrder
            ? `Table ${detailOrder.tableNumber}${
                detailOrder.runningBillId ? ` · Bill ${detailOrder.runningBillId}` : ''
              } · ${detailOrder.customerName} · Placed ${new Date(
                detailOrder.createdAt
              ).toLocaleString()}`
            : undefined
        }
        onClose={() => setDetailOrder(null)}
      >
        {detailOrder && (
          <div className="space-y-6">
            {/* Status Timeline */}
            {detailOrder.status === 'CANCELLED' ? (
              <AlertBanner tone="error" message="This order has been cancelled." />
            ) : (
              <div className="space-y-2">
                <div className="text-xs font-semibold text-slate-500">Order Progress Timeline</div>
                <div className="grid grid-cols-3 sm:grid-cols-6 gap-2">
                  {TIMELINE_STAGES.map((stage, idx) => {
                    const currentIdx = TIMELINE_STAGES.indexOf(detailOrder.status);
                    const reached = currentIdx >= idx;
                    return (
                      <div key={stage} className="space-y-1.5">
                        <div
                          className={`h-2 rounded-full ${
                            reached ? 'bg-teal-700' : 'bg-slate-200'
                          }`}
                        />
                        <div
                          className={`text-[11px] font-semibold truncate ${
                            reached ? 'text-navy-900' : 'text-slate-400'
                          }`}
                        >
                          {stage.charAt(0) + stage.slice(1).toLowerCase()}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {detailOrder.customerNotes && (
              <div className="bg-amber-50 border border-amber-200 rounded-xl p-3.5 text-xs text-amber-950">
                <strong>Kitchen note:</strong> {detailOrder.customerNotes}
              </div>
            )}

            {/* Itemized Breakdown */}
            <div className="border border-slate-200 rounded-xl overflow-x-auto">
              <table className="w-full text-sm min-w-[360px]">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-left text-xs font-semibold text-slate-500">
                    <th className="py-2.5 px-4">Item</th>
                    <th className="py-2.5 px-3 text-right">Qty</th>
                    <th className="py-2.5 px-3 text-right">Unit</th>
                    <th className="py-2.5 px-4 text-right">Total</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {detailOrder.items.map((line) => (
                    <tr key={line.id}>
                      <td className="py-2.5 px-4 font-medium text-navy-900">
                        {line.itemName}
                        {line.notes && (
                          <div className="text-xs text-amber-700 mt-0.5">{line.notes}</div>
                        )}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono tabular-nums">{line.quantity}</td>
                      <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-600">
                        {formatCurrency(line.unitPrice, sym)}
                      </td>
                      <td className="py-2.5 px-4 text-right font-mono tabular-nums font-semibold text-navy-900">
                        {formatCurrency(line.lineTotal, sym)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {/* Totals Summary */}
            <div className="space-y-1.5 text-sm bg-slate-50 border border-slate-200 rounded-xl p-4">
              <div className="flex justify-between text-slate-600">
                <span>Subtotal</span>
                <span className="font-mono tabular-nums">{formatCurrency(detailOrder.subtotal, sym)}</span>
              </div>
              {detailOrder.taxAmount > 0 && (
                <div className="flex justify-between text-slate-600">
                  <span>Additional Charge</span>
                  <span className="font-mono tabular-nums">{formatCurrency(detailOrder.taxAmount, sym)}</span>
                </div>
              )}
              {detailOrder.serviceChargeAmount > 0 && (
                <div className="flex justify-between text-slate-600">
                  <span>Service Charge ({detailOrder.serviceChargeRate}%)</span>
                  <span className="font-mono tabular-nums">
                    {formatCurrency(detailOrder.serviceChargeAmount, sym)}
                  </span>
                </div>
              )}
              <div className="flex justify-between font-bold text-navy-900 pt-2 border-t border-slate-200 text-base">
                <span>Grand Total ({detailOrder.paymentStatus})</span>
                <span className="font-mono tabular-nums text-teal-800">
                  {formatCurrency(detailOrder.grandTotal, sym)}
                </span>
              </div>
            </div>
          </div>
        )}
      </ModalDialog>

      <ConfirmDialog
        open={Boolean(pendingCancelOrder)}
        title="Cancel Order?"
        description={
          pendingCancelOrder
            ? `Cancel order ${pendingCancelOrder.orderCode} for Table ${pendingCancelOrder.tableNumber}? Cancelled orders cannot be resumed.`
            : ''
        }
        confirmLabel="Cancel Order"
        busy={Boolean(pendingCancelOrder && busyOrderId === pendingCancelOrder.id)}
        onConfirm={async () => {
          if (!pendingCancelOrder) return;
          const target = pendingCancelOrder;
          setPendingCancelOrder(null);
          await handleStatusChange(target.id, 'CANCELLED');
        }}
        onCancel={() => setPendingCancelOrder(null)}
      />
    </div>
  );
}
