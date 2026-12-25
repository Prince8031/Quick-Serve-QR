import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  Banknote,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Clock,
  CreditCard,
  Download,
  Eye,
  Printer,
  Receipt,
  RefreshCw,
  Search,
  Smartphone,
  SplitSquareVertical,
  UtensilsCrossed,
  XCircle,
} from 'lucide-react';
import type {
  OrderStatus,
  PaymentMethod,
  PaymentRecord,
  Restaurant,
  RestaurantSettings,
  RestaurantTable,
  RunningBill,
  UserRole,
} from '../types';
import { callBackend } from '../lib/apiClient';
import {
  canRolePerformAction,
  formatCurrency,
  formatRelativeTime,
  fromPaise,
  resolveCurrencySymbol,
  roundMoney,
  toPaise,
} from '../lib/domainRules';
import {
  buildRunningBillReceiptData,
  downloadInvoicePdf,
  type InvoiceData,
  type InvoicePaperFormat,
} from '../lib/invoiceUtils';
import { InvoiceModal } from './InvoiceModal';
import {
  AlertBanner,
  Button,
  Card,
  CardHeader,
  EmptyState,
  FormField,
  Input,
  LoadingSkeleton,
  PageHeader,
  SegmentedTabs,
  Select,
  StatusBadge,
  type StatusTone,
} from './ui';

interface RunningBillsViewProps {
  userRole: UserRole;
  settings: RestaurantSettings;
  restaurantName?: string;
  restaurant?: Partial<Restaurant>;
  onNavigateBilling?: () => void;
}

type BillFilter = 'ALL' | 'OPEN' | 'PENDING_PAYMENT' | 'PARTIAL' | 'PAID' | 'CLOSED';
type ItemsViewMode = 'by_order' | 'combined';

const ORDER_STATUS_TONE: Record<OrderStatus, StatusTone> = {
  PENDING: 'amber',
  CONFIRMED: 'sky',
  PREPARING: 'teal',
  READY: 'emerald',
  SERVED: 'slate',
  COMPLETED: 'navy',
  CANCELLED: 'rose',
};

const COUNTER_METHODS: Array<{
  id: PaymentMethod;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { id: 'UPI', label: 'UPI', icon: Smartphone },
  { id: 'CASH', label: 'Cash', icon: Banknote },
  { id: 'CARD', label: 'Card', icon: CreditCard },
  { id: 'SPLIT', label: 'Split', icon: SplitSquareVertical },
];

function naturalTableCompare(a: string, b: string): number {
  const numA = parseInt(String(a).replace(/\D+/g, ''), 10);
  const numB = parseInt(String(b).replace(/\D+/g, ''), 10);
  if (!Number.isNaN(numA) && !Number.isNaN(numB) && numA !== numB) {
    return numA - numB;
  }
  return String(a).localeCompare(String(b), undefined, { numeric: true, sensitivity: 'base' });
}

function formatDateTime(iso?: string): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function computeBillItemCount(bill: RunningBill): number {
  if (typeof bill.itemCount === 'number' && bill.itemCount >= 0) return bill.itemCount;
  return (bill.items || []).reduce((sum, item) => sum + Number(item.quantity || 0), 0);
}

function getLatestOrderTimestamp(bill: RunningBill): string {
  if (bill.latestOrderAt) return bill.latestOrderAt;
  if (!bill.orders || bill.orders.length === 0) return bill.openedAt;
  return bill.orders
    .map((o) => o.createdAt || o.updatedAt || '')
    .filter(Boolean)
    .sort()
    .slice(-1)[0] || bill.openedAt;
}

function matchBillToPayment(bill: RunningBill, p: PaymentRecord): boolean {
  const rbId = bill.id.toUpperCase();
  if (p.runningBillId && p.runningBillId.toUpperCase() === rbId) return true;
  if (String(p.orderCode || '').toUpperCase() === rbId) return true;
  if (bill.orderIds.includes(p.orderId)) return true;
  if (Array.isArray(p.orderIds) && p.orderIds.some((oid) => bill.orderIds.includes(oid))) return true;
  return false;
}

export function RunningBillsView({
  userRole,
  settings,
  restaurantName,
  restaurant,
  onNavigateBilling,
}: RunningBillsViewProps) {
  const canManagePayments = canRolePerformAction(userRole, ['OWNER', 'MANAGER', 'CASHIER']);

  const [tables, setTables] = useState<RestaurantTable[]>([]);
  const [runningBills, setRunningBills] = useState<RunningBill[]>([]);
  const [payments, setPayments] = useState<PaymentRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [autoRefresh, setAutoRefresh] = useState(true);
  const [lastSyncedAt, setLastSyncedAt] = useState<string>('');
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  // Filtering & Navigation
  const [filter, setFilter] = useState<BillFilter>('ALL');
  const [searchTerm, setSearchTerm] = useState('');
  const [selectedBillId, setSelectedBillId] = useState<string>('');
  const [itemsViewMode, setItemsViewMode] = useState<ItemsViewMode>('by_order');
  const [expandedOrderIds, setExpandedOrderIds] = useState<Record<string, boolean>>({});
  const [printFormat, setPrintFormat] = useState<InvoicePaperFormat>('A4');

  // Receipt Preview Modal
  const [previewInvoice, setPreviewInvoice] = useState<InvoiceData | null>(null);
  const [previewAutoPrint, setPreviewAutoPrint] = useState(false);

  // Payment Verification Controls
  const [verifyChecked, setVerifyChecked] = useState<Record<string, boolean>>({});
  const [verifyRefOverrides, setVerifyRefOverrides] = useState<Record<string, string>>({});
  const [rejectingId, setRejectingId] = useState('');
  const [rejectReason, setRejectReason] = useState('');
  const [verifyingId, setVerifyingId] = useState('');
  const [verifyingAction, setVerifyingAction] = useState<'confirm' | 'reject' | ''>('');

  // Direct Counter Payment Capture Controls
  const [payMethod, setPayMethod] = useState<PaymentMethod>('UPI');
  const [payAmountInput, setPayAmountInput] = useState('');
  const [payRef, setPayRef] = useState('');
  const [payConfirmed, setPayConfirmed] = useState(false);
  const [submittingPay, setSubmittingPay] = useState(false);
  const [attemptKey, setAttemptKey] = useState(
    () => `rbpay_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`
  );

  const sym = resolveCurrencySymbol(settings.currencySymbol, restaurant?.currency);
  const effectiveRestaurant: Partial<Restaurant> = useMemo(
    () => ({
      name: restaurant?.name || restaurantName || 'GIP Restaurant',
      address: restaurant?.address || '',
      phone: restaurant?.phone || '',
      currency: restaurant?.currency || 'INR',
    }),
    [restaurant, restaurantName]
  );

  function rotateAttemptKey() {
    setAttemptKey(`rbpay_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`);
  }

  const loadData = useCallback(
    async (silent = false) => {
      if (!silent) setLoading(true);
      try {
        const [tblList, billList, payList] = await Promise.all([
          callBackend<RestaurantTable[]>('tables.list'),
          callBackend<RunningBill[]>('runningBills.list'),
          canManagePayments
            ? callBackend<PaymentRecord[]>('payments.list')
            : Promise.resolve([] as PaymentRecord[]),
        ]);
        setTables(tblList);
        setRunningBills(billList);
        setPayments(payList);
        setLastSyncedAt(new Date().toISOString());
        if (!silent) setError('');
      } catch (err) {
        if (!silent) {
          setError(err instanceof Error ? err.message : 'Unable to load running bills.');
        }
      } finally {
        if (!silent) setLoading(false);
      }
    },
    [canManagePayments]
  );

  useEffect(() => {
    loadData(false);
  }, [loadData]);

  useEffect(() => {
    if (!autoRefresh) return;
    const id = window.setInterval(() => {
      loadData(true);
    }, 15000);
    return () => window.clearInterval(id);
  }, [autoRefresh, loadData]);

  // Expand all orders by default when switching into a Running Bill Detail view
  const selectedBill = useMemo(
    () => runningBills.find((b) => b.id === selectedBillId) || null,
    [runningBills, selectedBillId]
  );

  useEffect(() => {
    if (!selectedBill) return;
    const next: Record<string, boolean> = {};
    (selectedBill.orders || []).forEach((o) => {
      next[o.id] = true;
    });
    setExpandedOrderIds(next);
    setPayAmountInput('');
    setPayRef('');
    setPayConfirmed(false);
    rotateAttemptKey();
  }, [selectedBill?.id]);

  // Keep open/closed bill lists accurately derived from backend RunningBills
  const activeTables = useMemo(
    () =>
      [...tables]
        .filter((t) => t.isActive)
        .sort((a, b) => naturalTableCompare(a.tableNumber, b.tableNumber)),
    [tables]
  );

  const openBillsByTableId = useMemo(() => {
    const map: Record<string, RunningBill> = {};
    runningBills
      .filter((b) => b.status === 'OPEN')
      .forEach((b) => {
        if (!map[b.tableId] || String(b.openedAt) > String(map[b.tableId].openedAt)) {
          map[b.tableId] = b;
        }
      });
    return map;
  }, [runningBills]);

  const latestClosedBillByTableId = useMemo(() => {
    const map: Record<string, RunningBill> = {};
    runningBills
      .filter((b) => b.status === 'CLOSED')
      .forEach((b) => {
        if (!map[b.tableId] || String(b.closedAt || b.openedAt) > String(map[b.tableId].closedAt || map[b.tableId].openedAt)) {
          map[b.tableId] = b;
        }
      });
    return map;
  }, [runningBills]);

  const openBills = useMemo(
    () => runningBills.filter((b) => b.status === 'OPEN'),
    [runningBills]
  );

  const closedBills = useMemo(
    () =>
      runningBills
        .filter((b) => b.status === 'CLOSED')
        .sort((a, b) => String(b.closedAt || b.openedAt).localeCompare(String(a.closedAt || a.openedAt))),
    [runningBills]
  );

  const pendingVerificationBills = useMemo(
    () => openBills.filter((b) => b.paymentSummary?.pendingVerification),
    [openBills]
  );

  const partialBills = useMemo(
    () => openBills.filter((b) => b.paymentStatus === 'PARTIAL' && toPaise(b.balanceDue) > 0),
    [openBills]
  );

  const paidBills = useMemo(
    () => runningBills.filter((b) => b.paymentStatus === 'PAID' && toPaise(b.balanceDue) <= 0),
    [runningBills]
  );

  const totalOutstandingPaise = useMemo(
    () => openBills.reduce((sum, b) => sum + toPaise(b.balanceDue), 0),
    [openBills]
  );

  const totalPendingRequests = useMemo(() => {
    if (canManagePayments) {
      return payments.filter((p) => p.status === 'PENDING').length;
    }
    return pendingVerificationBills.length;
  }, [canManagePayments, payments, pendingVerificationBills]);

  // Helper to build a strictly NO-GST combined receipt from live bill & payment records
  function buildReceiptForBill(bill: RunningBill): InvoiceData {
    const linked = payments.filter((p) => matchBillToPayment(bill, p));
    return buildRunningBillReceiptData(bill, effectiveRestaurant, settings, linked);
  }

  function openReceipt(bill: RunningBill, autoPrint = false) {
    setPreviewAutoPrint(autoPrint);
    setPreviewInvoice(buildReceiptForBill(bill));
  }

  // Filter table cards (for ALL / OPEN / PENDING_PAYMENT / PARTIAL)
  const searchQuery = searchTerm.trim().toLowerCase();

  const visibleTableSlots = useMemo(() => {
    return activeTables
      .map((table) => {
        const openBill = openBillsByTableId[table.id] || null;
        const recentClosed = !openBill ? latestClosedBillByTableId[table.id] || null : null;
        return { table, openBill, recentClosed };
      })
      .filter(({ table, openBill, recentClosed }) => {
        const bill = openBill || recentClosed;
        if (filter === 'OPEN' && !openBill) return false;
        if (filter === 'PENDING_PAYMENT' && (!openBill || !openBill.paymentSummary?.pendingVerification)) {
          return false;
        }
        if (filter === 'PARTIAL' && (!openBill || openBill.paymentStatus !== 'PARTIAL')) {
          return false;
        }
        if (filter === 'PAID' || filter === 'CLOSED') {
          return false;
        }
        if (searchQuery) {
          const hay = [
            table.tableNumber,
            table.label,
            table.zone,
            bill?.id || '',
            bill?.customerName || '',
            bill?.orderCodes?.join(' ') || '',
          ]
            .join(' ')
            .toLowerCase();
          if (!hay.includes(searchQuery)) return false;
        }
        return true;
      });
  }, [activeTables, openBillsByTableId, latestClosedBillByTableId, filter, searchQuery]);

  // Filter bill cards for Paid / Closed Sessions (and show closed history below Active grid on ALL)
  const visibleClosedBills = useMemo(() => {
    const source = filter === 'PAID' ? paidBills : closedBills;
    if (!searchQuery) return source;
    return source.filter((bill) => {
      const hay = `${bill.tableNumber} ${bill.id} ${bill.receiptNumber} ${bill.customerName} ${bill.orderCodes.join(' ')}`.toLowerCase();
      return hay.includes(searchQuery);
    });
  }, [filter, paidBills, closedBills, searchQuery]);

  // Linked payments for currently opened Running Bill Detail
  const selectedBillPayments = useMemo(() => {
    if (!selectedBill) return [];
    return payments
      .filter((p) => matchBillToPayment(selectedBill, p))
      .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
  }, [selectedBill, payments]);

  async function handleConfirmPayment(payment: PaymentRecord) {
    setError('');
    setSuccess('');
    const isCash = payment.method === 'CASH';
    if (!verifyChecked[payment.id]) {
      setError(
        isCash
          ? 'Please confirm you physically received this exact cash amount before marking PAID.'
          : 'Please confirm you verified this exact UPI transaction in the restaurant account.'
      );
      return;
    }
    setVerifyingId(payment.id);
    setVerifyingAction('confirm');
    try {
      const refVal =
        !isCash && verifyRefOverrides[payment.id] !== undefined
          ? verifyRefOverrides[payment.id].trim()
          : payment.reference;
      const res = await callBackend<{
        payment: PaymentRecord;
        remainingBalance: number;
        fullyPaid: boolean;
      }>('payments.confirm', {
        paymentId: payment.id,
        reference: refVal,
        confirmed: true,
      });
      setVerifyChecked((prev) => {
        const next = { ...prev };
        delete next[payment.id];
        return next;
      });
      setVerifyRefOverrides((prev) => {
        const next = { ...prev };
        delete next[payment.id];
        return next;
      });
      setSuccess(
        res.fullyPaid
          ? `${payment.method} payment of ${formatCurrency(res.payment.amount, sym)} confirmed! Running bill is now PAID & CLOSED, receipt saved, and table freed.`
          : `${payment.method} payment of ${formatCurrency(res.payment.amount, sym)} confirmed. Outstanding balance: ${formatCurrency(res.remainingBalance, sym)}.`
      );
      await loadData(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to confirm payment.');
    } finally {
      setVerifyingId('');
      setVerifyingAction('');
    }
  }

  async function handleRejectPayment(payment: PaymentRecord) {
    setError('');
    setSuccess('');
    setVerifyingId(payment.id);
    setVerifyingAction('reject');
    try {
      const defaultReason =
        payment.method === 'CASH'
          ? 'Cash payment not received by restaurant staff.'
          : 'UPI transfer not received in restaurant account.';
      await callBackend('payments.reject', {
        paymentId: payment.id,
        reason: rejectReason.trim() || defaultReason,
      });
      setRejectingId('');
      setRejectReason('');
      setSuccess(
        `Rejected ${payment.method} payment request (${payment.id}). Running bill remains OPEN and unpaid.`
      );
      await loadData(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to reject payment.');
    } finally {
      setVerifyingId('');
      setVerifyingAction('');
    }
  }

  async function handleRecordCounterPayment(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedBill || selectedBill.status === 'CLOSED') return;
    setError('');
    setSuccess('');

    const maxBal = fromPaise(toPaise(selectedBill.balanceDue));
    const raw = payAmountInput.trim() ? Number(payAmountInput) : maxBal;
    const payAmt = roundMoney(raw);

    if (!Number.isFinite(raw) || toPaise(payAmt) <= 0 || toPaise(payAmt) > toPaise(maxBal)) {
      setError(
        `Enter an amount between ${formatCurrency(0.01, sym)} and ${formatCurrency(maxBal, sym)}. Overpayment is blocked.`
      );
      return;
    }
    if (!payConfirmed) {
      setError(
        payMethod === 'CASH'
          ? 'Check the box confirming physical cash was received before recording settlement.'
          : 'Check the box confirming the payment was verified and received before recording settlement.'
      );
      return;
    }

    setSubmittingPay(true);
    try {
      const res = await callBackend<{
        payment: PaymentRecord;
        remainingBalance: number;
        fullyPaid: boolean;
        duplicatePrevented?: boolean;
      }>('payments.record', {
        runningBillId: selectedBill.id,
        orderId: selectedBill.orderIds[0],
        method: payMethod,
        amount: payAmt,
        reference: payRef.trim(),
        confirmed: true,
        idempotencyKey: attemptKey,
      });
      setPayAmountInput('');
      setPayRef('');
      setPayConfirmed(false);
      rotateAttemptKey();
      setSuccess(
        res.duplicatePrevented
          ? `Duplicate payment blocked for ${selectedBill.id}.`
          : res.fullyPaid
          ? `Recorded ${payMethod} payment of ${formatCurrency(res.payment.amount, sym)}. Running bill ${selectedBill.id} is PAID & CLOSED, Table ${selectedBill.tableNumber} is now AVAILABLE.`
          : `Recorded partial ${payMethod} payment of ${formatCurrency(res.payment.amount, sym)}. Outstanding balance: ${formatCurrency(res.remainingBalance, sym)}.`
      );
      await loadData(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to record payment.');
    } finally {
      setSubmittingPay(false);
    }
  }

  function toggleOrderExpand(orderId: string) {
    setExpandedOrderIds((prev) => ({ ...prev, [orderId]: !prev[orderId] }));
  }

  function setAllOrdersExpanded(bill: RunningBill, value: boolean) {
    const next: Record<string, boolean> = {};
    bill.orders.forEach((o) => {
      next[o.id] = value;
    });
    setExpandedOrderIds(next);
  }

  // =========================================================================
  // VIEW A: RUNNING BILL DETAILS PAGE
  // =========================================================================
  if (selectedBill) {
    const isClosed = selectedBill.status === 'CLOSED';
    const isPaid = selectedBill.paymentStatus === 'PAID' && toPaise(selectedBill.balanceDue) <= 0;
    const itemCount = computeBillItemCount(selectedBill);
    const latestOrderAt = getLatestOrderTimestamp(selectedBill);
    const invoiceData = buildReceiptForBill(selectedBill);
    const pendingList = selectedBillPayments.filter((p) => p.status === 'PENDING');
    const balancePaise = toPaise(selectedBill.balanceDue);

    return (
      <div className="space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <Button
            variant="secondary"
            size="sm"
            onClick={() => setSelectedBillId('')}
            leftIcon={<ArrowLeft className="w-4 h-4" />}
          >
            Back to All Tables
          </Button>
          <div className="flex flex-wrap items-center gap-2">
            <div className="w-36 shrink-0">
              <Select
                aria-label="Receipt print paper size"
                value={printFormat}
                onChange={(e) => setPrintFormat(e.target.value as InvoicePaperFormat)}
                className="!py-1 !px-3 h-9 !text-xs leading-normal"
              >
                <option value="A4">A4 Receipt</option>
                <option value="THERMAL_80">80mm Thermal</option>
                <option value="THERMAL_58">58mm Thermal</option>
              </Select>
            </div>
            <Button
              variant="secondary"
              size="sm"
              onClick={() => loadData(false)}
              leftIcon={<RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />}
            >
              Refresh
            </Button>
          </div>
        </div>

        <PageHeader
          title={`Table ${selectedBill.tableNumber} · Running Bill ${selectedBill.id}`}
          subtitle={
            <span>
              {selectedBill.orders.length} order{selectedBill.orders.length === 1 ? '' : 's'} · {itemCount}{' '}
              item{itemCount === 1 ? '' : 's'} · Receipt{' '}
              <span className="font-mono font-semibold text-navy-900">{selectedBill.receiptNumber}</span>
            </span>
          }
          actions={
            <div className="flex flex-wrap items-center gap-2">
              <StatusBadge
                tone={isClosed ? 'navy' : 'teal'}
                label={isClosed ? 'SESSION CLOSED' : 'SESSION OPEN'}
              />
              <StatusBadge
                tone={
                  isPaid
                    ? 'emerald'
                    : selectedBill.paymentSummary?.pendingVerification
                    ? 'amber'
                    : selectedBill.paymentStatus === 'PARTIAL'
                    ? 'sky'
                    : 'slate'
                }
                label={
                  isPaid
                    ? 'PAID'
                    : selectedBill.paymentSummary?.pendingVerification
                    ? 'PENDING VERIFICATION'
                    : selectedBill.paymentStatus === 'PARTIAL'
                    ? 'PARTIALLY PAID'
                    : 'UNPAID'
                }
              />
            </div>
          }
        />

        {error && <AlertBanner tone="error" message={error} onDismiss={() => setError('')} />}
        {success && <AlertBanner tone="success" message={success} onDismiss={() => setSuccess('')} />}

        {/* Receipt & Print Action Bar */}
        <Card className="p-4 flex flex-wrap items-center justify-between gap-3 bg-slate-50/70">
          <div className="text-xs text-slate-600">
            {isPaid
              ? `Fully paid and verified${selectedBill.confirmedAt ? ` on ${formatDateTime(selectedBill.confirmedAt)}` : ''}. Receipt preserved for viewing and reprinting.`
              : 'Combined bill summary. Final PAID receipt unlocks only after full staff-verified payment.'}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button
              variant="secondary"
              size="sm"
              leftIcon={<Eye className="w-3.5 h-3.5" />}
              onClick={() => openReceipt(selectedBill, false)}
            >
              View Combined Bill
            </Button>
            <Button
              variant="secondary"
              size="sm"
              leftIcon={<Download className="w-3.5 h-3.5" />}
              onClick={() => downloadInvoicePdf(invoiceData, printFormat)}
            >
              Download Receipt PDF
            </Button>
            <Button
              variant="primary"
              size="sm"
              leftIcon={<Printer className="w-3.5 h-3.5" />}
              onClick={() => openReceipt(selectedBill, true)}
            >
              {isPaid ? 'Reprint Receipt' : 'Print Bill'}
            </Button>
          </div>
        </Card>

        {/* Bill Information Summary Strip */}
        <Card className="p-4 sm:p-5">
          <h2 className="font-display text-sm font-bold text-navy-900 uppercase tracking-wider mb-3.5">
            Bill Information
          </h2>
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 text-sm">
            <div>
              <div className="text-xs text-slate-500">Table Number</div>
              <div className="font-display font-bold text-navy-900 mt-0.5">
                Table {selectedBill.tableNumber}
              </div>
            </div>
            <div>
              <div className="text-xs text-slate-500">Running Bill ID</div>
              <div className="font-mono font-bold text-teal-800 mt-0.5 break-all">
                {selectedBill.id}
              </div>
            </div>
            <div>
              <div className="text-xs text-slate-500">Session Started</div>
              <div className="font-medium text-navy-900 mt-0.5 tabular-nums">
                {formatDateTime(selectedBill.openedAt)}
              </div>
            </div>
            <div>
              <div className="text-xs text-slate-500">Latest Order</div>
              <div className="font-medium text-navy-900 mt-0.5 tabular-nums">
                {formatDateTime(latestOrderAt)}
              </div>
            </div>
            <div className="col-span-2 lg:col-span-3">
              <div className="text-xs text-slate-500">Associated Order IDs</div>
              <div className="flex flex-wrap gap-1.5 mt-1">
                {selectedBill.orderCodes.map((code) => (
                  <span
                    key={code}
                    className="font-mono text-xs font-semibold text-teal-900 bg-teal-50 border border-teal-200/80 px-2 py-0.5 rounded-md whitespace-nowrap"
                  >
                    {code}
                  </span>
                ))}
              </div>
            </div>
            <div>
              <div className="text-xs text-slate-500">Guest</div>
              <div className="font-medium text-navy-900 mt-0.5 truncate">
                {selectedBill.customerName || 'Table Guest'}
              </div>
            </div>
          </div>
        </Card>

        <div className="grid lg:grid-cols-12 gap-6 items-start">
          {/* Left 7 Cols: Orders & Item Details */}
          <div className="lg:col-span-7 space-y-6">
            <Card className="overflow-hidden">
              <CardHeader
                title="Order & Item Details"
                subtitle="Individual kitchen orders stay separate while totals combine cleanly into one bill"
                icon={<UtensilsCrossed className="w-4 h-4" />}
                action={
                  <div className="flex items-center gap-2">
                    <SegmentedTabs<ItemsViewMode>
                      ariaLabel="Item details view mode"
                      value={itemsViewMode}
                      onChange={setItemsViewMode}
                      options={[
                        { id: 'by_order', label: 'By Order', count: selectedBill.orders.length },
                        { id: 'combined', label: 'Combined Items', count: itemCount },
                      ]}
                    />
                  </div>
                }
              />

              {itemsViewMode === 'by_order' ? (
                <div className="divide-y divide-slate-200/80">
                  <div className="px-4 sm:px-5 py-2 bg-slate-50/70 flex items-center justify-between text-xs">
                    <span className="text-slate-500">
                      Click any order to expand or collapse its line items.
                    </span>
                    <div className="flex items-center gap-3 shrink-0">
                      <button
                        type="button"
                        onClick={() => setAllOrdersExpanded(selectedBill, true)}
                        className="font-semibold text-teal-800 hover:underline cursor-pointer"
                      >
                        Expand all
                      </button>
                      <button
                        type="button"
                        onClick={() => setAllOrdersExpanded(selectedBill, false)}
                        className="font-semibold text-slate-600 hover:underline cursor-pointer"
                      >
                        Collapse all
                      </button>
                    </div>
                  </div>
                  {selectedBill.orders.map((ord) => {
                    const expanded = Boolean(expandedOrderIds[ord.id]);
                    const ordQty = (ord.items || []).reduce((s, it) => s + Number(it.quantity || 0), 0);
                    return (
                      <div key={ord.id} className="bg-white">
                        <button
                          type="button"
                          onClick={() => toggleOrderExpand(ord.id)}
                          aria-expanded={expanded}
                          className="w-full px-4 sm:px-5 py-3.5 flex flex-wrap items-center justify-between gap-2 hover:bg-slate-50/80 transition-colors cursor-pointer text-left"
                        >
                          <div className="flex items-center gap-2.5 min-w-0">
                            {expanded ? (
                              <ChevronDown className="w-4 h-4 text-teal-700 shrink-0" />
                            ) : (
                              <ChevronRight className="w-4 h-4 text-slate-400 shrink-0" />
                            )}
                            <div className="min-w-0">
                              <div className="flex flex-wrap items-center gap-2">
                                <span className="font-mono text-sm font-bold text-navy-900 whitespace-nowrap">
                                  {ord.orderCode}
                                </span>
                                <StatusBadge
                                  tone={ORDER_STATUS_TONE[ord.status] || 'slate'}
                                  label={ord.status}
                                />
                                <span className="text-xs text-slate-500">
                                  {ordQty} item{ordQty === 1 ? '' : 's'}
                                </span>
                              </div>
                              <div className="text-[11px] text-slate-500 mt-0.5 tabular-nums">
                                Placed {formatDateTime(ord.createdAt)}
                                {ord.customerNotes ? ` · Note: ${ord.customerNotes}` : ''}
                              </div>
                            </div>
                          </div>
                          <div className="font-mono tabular-nums text-sm font-bold text-navy-900 shrink-0">
                            {formatCurrency(ord.grandTotal, sym)}
                          </div>
                        </button>

                        {expanded && (
                          <div className="px-4 sm:px-5 pb-4 overflow-x-auto">
                            <table className="w-full text-sm border border-slate-200/80 rounded-xl overflow-hidden min-w-[360px]">
                              <thead>
                                <tr className="bg-slate-50 border-b border-slate-200 text-left text-xs font-semibold text-slate-500">
                                  <th className="py-2 px-3">Item</th>
                                  <th className="py-2 px-2 text-right">Qty</th>
                                  <th className="py-2 px-2 text-right">Unit Price</th>
                                  <th className="py-2 px-3 text-right">Line Total</th>
                                </tr>
                              </thead>
                              <tbody className="divide-y divide-slate-100">
                                {ord.items.map((line) => (
                                  <tr key={line.id}>
                                    <td className="py-2 px-3 font-medium text-navy-900">
                                      <div>{line.itemName}</div>
                                      {line.notes && (
                                        <div className="text-[11px] text-slate-500 italic">{line.notes}</div>
                                      )}
                                    </td>
                                    <td className="py-2 px-2 text-right font-mono tabular-nums text-slate-700">
                                      {line.quantity}
                                    </td>
                                    <td className="py-2 px-2 text-right font-mono tabular-nums text-slate-600">
                                      {formatCurrency(line.unitPrice, sym)}
                                    </td>
                                    <td className="py-2 px-3 text-right font-mono tabular-nums font-semibold text-navy-900">
                                      {formatCurrency(line.lineTotal, sym)}
                                    </td>
                                  </tr>
                                ))}
                              </tbody>
                            </table>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-sm min-w-[440px]">
                    <thead>
                      <tr className="bg-slate-50 border-b border-slate-200 text-left text-xs font-semibold text-slate-500">
                        <th className="py-2.5 px-4">Order</th>
                        <th className="py-2.5 px-3">Item</th>
                        <th className="py-2.5 px-3 text-right">Qty</th>
                        <th className="py-2.5 px-3 text-right">Price</th>
                        <th className="py-2.5 px-4 text-right">Total</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {selectedBill.items.map((line) => (
                        <tr key={line.id}>
                          <td className="py-2.5 px-4">
                            <span className="font-mono text-xs font-semibold text-teal-800 bg-teal-50 px-1.5 py-0.5 rounded whitespace-nowrap">
                              {line.orderCode}
                            </span>
                          </td>
                          <td className="py-2.5 px-3 font-medium text-navy-900">
                            <div>{line.itemName}</div>
                            {line.notes && (
                              <div className="text-[11px] text-slate-500 italic">{line.notes}</div>
                            )}
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-700">
                            {line.quantity}
                          </td>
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
              )}
            </Card>

            {/* Payment Details – UPI & Cash History */}
            {canManagePayments ? (
              <Card className="overflow-hidden">
                <CardHeader
                  title="Payment History — UPI & Cash"
                  subtitle="Every pending, rejected, and staff-confirmed transaction linked to this running bill"
                  icon={<CreditCard className="w-4 h-4" />}
                />

                {selectedBillPayments.length === 0 ? (
                  <div className="p-6 text-sm text-slate-500 text-center">
                    No payment requests or confirmed payments recorded for this running bill yet.
                  </div>
                ) : (
                  <div className="divide-y divide-slate-100">
                    {selectedBillPayments.map((p) => {
                      const isCash = p.method === 'CASH';
                      const isPending = p.status === 'PENDING';
                      const isBusy = verifyingId === p.id;
                      const isRejectOpen = rejectingId === p.id;
                      const refVal =
                        verifyRefOverrides[p.id] !== undefined
                          ? verifyRefOverrides[p.id]
                          : p.reference;

                      return (
                        <div
                          key={p.id}
                          className={`p-4 sm:p-5 space-y-3 ${
                            isPending ? 'bg-amber-50/40' : 'bg-white'
                          }`}
                        >
                          <div className="flex flex-wrap items-start justify-between gap-3">
                            <div className="space-y-1 min-w-0">
                              <div className="flex flex-wrap items-center gap-2">
                                <StatusBadge
                                  tone={isCash ? 'emerald' : p.method === 'UPI' ? 'teal' : 'slate'}
                                  label={p.method}
                                />
                                <StatusBadge
                                  tone={
                                    p.status === 'PAID'
                                      ? 'emerald'
                                      : p.status === 'PENDING'
                                      ? 'amber'
                                      : 'rose'
                                  }
                                  label={p.status}
                                />
                                <span className="font-mono text-xs text-slate-500 break-all">
                                  {p.id}
                                </span>
                              </div>
                              <div className="text-xs text-slate-600 space-y-0.5">
                                <div>
                                  Requested: <span className="tabular-nums">{formatDateTime(p.createdAt)}</span>
                                </div>
                                {p.status === 'PAID' && (
                                  <div>
                                    Confirmed: <span className="tabular-nums font-medium text-emerald-800">{formatDateTime(p.paidAt)}</span>
                                    {p.processedByUserId ? (
                                      <span> · Staff ID: <span className="font-mono">{p.processedByUserId}</span></span>
                                    ) : null}
                                  </div>
                                )}
                                {p.status === 'REJECTED' && (
                                  <div className="text-rose-700">
                                    Rejected: <span className="tabular-nums">{formatDateTime(p.rejectedAt || p.paidAt)}</span>
                                    {p.rejectionReason ? ` · ${p.rejectionReason}` : ''}
                                  </div>
                                )}
                                {p.reference && (
                                  <div>
                                    UTR / Ref: <span className="font-mono font-semibold text-navy-900">{p.reference}</span>
                                  </div>
                                )}
                              </div>
                            </div>

                            <div className="text-right shrink-0">
                              <div className="font-mono tabular-nums text-lg font-bold text-navy-900">
                                {formatCurrency(p.amount, sym)}
                              </div>
                              <div className="text-[11px] text-slate-500">
                                {p.status === 'PAID'
                                  ? 'Counted toward paid'
                                  : 'Not counted as received'}
                              </div>
                            </div>
                          </div>

                          {/* Inline Staff Verification Actions for PENDING UPI / CASH */}
                          {isPending && !isClosed && (
                            <div className="pt-3 border-t border-amber-200/80 space-y-3">
                              <div className="grid sm:grid-cols-12 gap-3 items-end">
                                <div className="sm:col-span-5">
                                  {isCash ? (
                                    <div className="h-9 px-3 rounded-lg border border-emerald-200 bg-emerald-50/70 text-xs font-medium text-emerald-900 flex items-center gap-2">
                                      <Banknote className="w-4 h-4 text-emerald-700 shrink-0" />
                                      <span className="truncate">Verify physical cash received</span>
                                    </div>
                                  ) : (
                                    <>
                                      <label
                                        htmlFor={`rb-verify-ref-${p.id}`}
                                        className="block text-[11px] font-semibold text-slate-600 mb-1"
                                      >
                                        Verified UTR / Reference
                                      </label>
                                      <Input
                                        id={`rb-verify-ref-${p.id}`}
                                        type="text"
                                        value={refVal}
                                        onChange={(e) =>
                                          setVerifyRefOverrides((prev) => ({
                                            ...prev,
                                            [p.id]: e.target.value,
                                          }))
                                        }
                                        placeholder="Enter bank/UPI UTR"
                                        className="h-9 text-xs font-mono"
                                      />
                                    </>
                                  )}
                                </div>
                                <div className="sm:col-span-7 flex flex-wrap items-center gap-2">
                                  <Button
                                    size="sm"
                                    variant="primary"
                                    loading={isBusy && verifyingAction === 'confirm'}
                                    disabled={isBusy || !verifyChecked[p.id]}
                                    leftIcon={<CheckCircle2 className="w-3.5 h-3.5" />}
                                    onClick={() => handleConfirmPayment(p)}
                                  >
                                    {isCash ? 'Confirm Cash Received' : 'Confirm UPI Payment'}
                                  </Button>
                                  <Button
                                    size="sm"
                                    variant="secondary"
                                    disabled={isBusy}
                                    leftIcon={<XCircle className="w-3.5 h-3.5 text-rose-600" />}
                                    onClick={() => {
                                      setRejectingId(isRejectOpen ? '' : p.id);
                                      setRejectReason('');
                                    }}
                                  >
                                    {isRejectOpen ? 'Cancel' : 'Reject'}
                                  </Button>
                                </div>
                              </div>

                              <label className="flex items-start gap-2 text-xs text-slate-700 cursor-pointer">
                                <input
                                  type="checkbox"
                                  checked={Boolean(verifyChecked[p.id])}
                                  onChange={(e) =>
                                    setVerifyChecked((prev) => ({
                                      ...prev,
                                      [p.id]: e.target.checked,
                                    }))
                                  }
                                  className="mt-0.5 rounded border-slate-300 text-teal-700 focus:ring-teal-600"
                                />
                                <span>
                                  {isCash
                                    ? `I physically received and verified ${formatCurrency(p.amount, sym)} in cash from Table ${selectedBill.tableNumber}.`
                                    : `I verified ${formatCurrency(p.amount, sym)} was actually received in the restaurant UPI account.`}
                                </span>
                              </label>

                              {isRejectOpen && (
                                <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-slate-200">
                                  <div className="flex-1 min-w-[200px]">
                                    <Input
                                      type="text"
                                      value={rejectReason}
                                      onChange={(e) => setRejectReason(e.target.value)}
                                      placeholder="Reason for rejecting request"
                                      className="h-9 text-xs"
                                    />
                                  </div>
                                  <Button
                                    size="sm"
                                    variant="danger"
                                    loading={isBusy && verifyingAction === 'reject'}
                                    onClick={() => handleRejectPayment(p)}
                                  >
                                    Confirm Reject
                                  </Button>
                                </div>
                              )}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </Card>
            ) : (
              <AlertBanner
                tone="info"
                message="Payment verification and settlement history are restricted to OWNER, MANAGER, and CASHIER roles."
              />
            )}
          </div>

          {/* Right 5 Cols: Billing Summary + Counter Payment Settlement */}
          <div className="lg:col-span-5 space-y-6">
            <Card className="p-5 space-y-4">
              <div className="flex items-center justify-between gap-2 pb-3 border-b border-slate-200">
                <h2 className="font-display text-base font-bold text-navy-900">Billing Summary</h2>
                <StatusBadge
                  tone={isPaid ? 'emerald' : balancePaise > 0 ? 'amber' : 'slate'}
                  label={isPaid ? 'SETTLED' : 'OPEN'}
                />
              </div>

              <div className="space-y-2 text-sm">
                <div className="flex justify-between text-slate-600">
                  <span>Subtotal</span>
                  <span className="font-mono tabular-nums">{formatCurrency(selectedBill.subtotal, sym)}</span>
                </div>
                {toPaise(selectedBill.discountAmount) > 0 && (
                  <div className="flex justify-between text-emerald-700">
                    <span>Discount</span>
                    <span className="font-mono tabular-nums">
                      -{formatCurrency(selectedBill.discountAmount, sym)}
                    </span>
                  </div>
                )}
                {toPaise(selectedBill.serviceChargeAmount) > 0 && (
                  <div className="flex justify-between text-slate-600">
                    <span>Service Charge</span>
                    <span className="font-mono tabular-nums">
                      {formatCurrency(selectedBill.serviceChargeAmount, sym)}
                    </span>
                  </div>
                )}
                {toPaise(selectedBill.taxAmount) > 0 && (
                  <div className="flex justify-between text-slate-600">
                    <span>Additional Charge</span>
                    <span className="font-mono tabular-nums">
                      {formatCurrency(selectedBill.taxAmount, sym)}
                    </span>
                  </div>
                )}
                <div className="flex justify-between font-bold text-navy-900 text-base pt-2.5 mt-1 border-t border-slate-200">
                  <span>Combined Total</span>
                  <span className="font-mono tabular-nums">
                    {formatCurrency(selectedBill.grandTotal, sym)}
                  </span>
                </div>
                <div className="flex justify-between text-emerald-700 font-semibold">
                  <span>Amount Paid</span>
                  <span className="font-mono tabular-nums">
                    {formatCurrency(selectedBill.paidAmount, sym)}
                  </span>
                </div>
                <div className="flex justify-between items-baseline pt-2.5 mt-1 border-t-2 border-slate-200">
                  <span className="font-bold text-navy-900">Outstanding Balance</span>
                  <span
                    className={`font-mono tabular-nums text-xl font-bold ${
                      balancePaise === 0 ? 'text-emerald-700' : 'text-teal-800'
                    }`}
                  >
                    {formatCurrency(selectedBill.balanceDue, sym)}
                  </span>
                </div>
              </div>

              {pendingList.length > 0 && (
                <div className="rounded-xl bg-amber-50 border border-amber-200 p-3 text-xs text-amber-900">
                  <strong>{pendingList.length} pending verification request(s)</strong> not yet
                  counted as received money. Confirm or reject above to update the balance.
                </div>
              )}
            </Card>

            {/* Counter Settlement Form (Only for authorized roles on OPEN bills with balance due) */}
            {canManagePayments && !isClosed && balancePaise > 0 && (
              <Card className="p-5">
                <form onSubmit={handleRecordCounterPayment} className="space-y-4">
                  <div>
                    <h3 className="font-display text-sm font-bold text-navy-900">
                      Record Verified Counter Payment
                    </h3>
                    <p className="text-xs text-slate-500 mt-0.5">
                      Supports full or partial payments. Session stays OPEN until balance hits ₹0.00.
                    </p>
                  </div>

                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                    {COUNTER_METHODS.map((pm) => {
                      const Icon = pm.icon;
                      const active = payMethod === pm.id;
                      return (
                        <button
                          key={pm.id}
                          type="button"
                          onClick={() => {
                            setPayMethod(pm.id);
                            setPayConfirmed(false);
                            rotateAttemptKey();
                          }}
                          className={`p-2.5 rounded-xl border text-center transition-colors cursor-pointer ${
                            active
                              ? 'bg-navy-900 border-navy-900 text-white'
                              : 'bg-white border-slate-200 text-slate-700 hover:border-teal-600/50'
                          }`}
                        >
                          <Icon
                            className={`w-4 h-4 mx-auto ${active ? 'text-emerald-300' : 'text-teal-700'}`}
                          />
                          <div className="text-xs font-semibold mt-1">{pm.label}</div>
                        </button>
                      );
                    })}
                  </div>

                  <FormField
                    id="rb-pay-amount"
                    label={`Amount (${sym})`}
                    hint={`Max ${formatCurrency(selectedBill.balanceDue, sym)}`}
                  >
                    <Input
                      id="rb-pay-amount"
                      type="number"
                      step="0.01"
                      min="0.01"
                      max={selectedBill.balanceDue}
                      value={payAmountInput}
                      onChange={(e) => {
                        setPayAmountInput(e.target.value);
                        rotateAttemptKey();
                      }}
                      placeholder={selectedBill.balanceDue.toFixed(2)}
                      className="font-mono"
                    />
                    <div className="flex flex-wrap gap-2 pt-1">
                      <button
                        type="button"
                        onClick={() => {
                          setPayAmountInput(
                            fromPaise(Math.floor(balancePaise / 2)).toFixed(2)
                          );
                          rotateAttemptKey();
                        }}
                        className="text-xs font-semibold text-teal-800 bg-teal-50 hover:bg-teal-100 px-2.5 py-1 rounded-md cursor-pointer"
                      >
                        50% Split
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setPayAmountInput(selectedBill.balanceDue.toFixed(2));
                          rotateAttemptKey();
                        }}
                        className="text-xs font-semibold text-navy-900 bg-slate-100 hover:bg-slate-200 px-2.5 py-1 rounded-md cursor-pointer"
                      >
                        Full Balance
                      </button>
                    </div>
                  </FormField>

                  <FormField
                    id="rb-pay-ref"
                    label="UTR / Reference (optional)"
                  >
                    <Input
                      id="rb-pay-ref"
                      type="text"
                      value={payRef}
                      onChange={(e) => setPayRef(e.target.value)}
                      placeholder={payMethod === 'CASH' ? 'Counter note (optional)' : 'UPI UTR / Auth Code'}
                      className="font-mono text-sm"
                    />
                  </FormField>

                  <label className="flex items-start gap-2 text-xs text-slate-700 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={payConfirmed}
                      onChange={(e) => setPayConfirmed(e.target.checked)}
                      className="mt-0.5 rounded border-slate-300 text-teal-700 focus:ring-teal-600"
                    />
                    <span>
                      {payMethod === 'CASH'
                        ? 'I physically received and verified the cash amount above.'
                        : 'I verified this payment was received in the restaurant account.'}
                    </span>
                  </label>

                  <Button
                    type="submit"
                    variant="primary"
                    className="w-full"
                    loading={submittingPay}
                    disabled={!payConfirmed}
                    leftIcon={<CheckCircle2 className="w-4 h-4" />}
                  >
                    Record Verified Payment
                  </Button>
                </form>
              </Card>
            )}
          </div>
        </div>

        <InvoiceModal
          invoice={previewInvoice}
          initialFormat={printFormat}
          autoPrint={previewAutoPrint}
          onClose={() => {
            setPreviewInvoice(null);
            setPreviewAutoPrint(false);
          }}
        />
      </div>
    );
  }

  // =========================================================================
  // VIEW B: TABLE-WISE RUNNING BILLS OVERVIEW GRID
  // =========================================================================
  return (
    <div className="space-y-6">
      <PageHeader
        title="Running Bills"
        subtitle="Table-wise active sessions, combined orders, UPI & Cash verification, and preserved closed receipts."
        actions={
          <div className="flex flex-wrap items-center gap-2 max-w-full">
            <button
              type="button"
              onClick={() => setAutoRefresh((v) => !v)}
              className={`h-9 px-3 rounded-lg border text-xs font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap ${
                autoRefresh
                  ? 'bg-teal-50 border-teal-200 text-teal-900'
                  : 'bg-white border-slate-300 text-slate-600 hover:bg-slate-50'
              }`}
            >
              <Clock className="w-3.5 h-3.5" />
              <span>{autoRefresh ? 'Auto-sync 15s' : 'Auto-sync Off'}</span>
            </button>
            <div className="w-32 sm:w-36 shrink-0">
              <Select
                aria-label="Default receipt format"
                value={printFormat}
                onChange={(e) => setPrintFormat(e.target.value as InvoicePaperFormat)}
                className="!py-1 !px-2.5 sm:!px-3 h-9 !text-xs leading-normal"
              >
                <option value="A4">A4 Receipt</option>
                <option value="THERMAL_80">80mm Thermal</option>
                <option value="THERMAL_58">58mm Thermal</option>
              </Select>
            </div>
            <Button
              variant="secondary"
              size="sm"
              onClick={() => loadData(false)}
              leftIcon={<RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />}
            >
              Refresh
            </Button>
          </div>
        }
      />

      {/* KPI Summary Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5 sm:gap-4">
        <Card className="p-4">
          <div className="text-xs font-semibold text-slate-500 uppercase tracking-wider">Open Bills</div>
          <div className="mt-1.5 font-mono tabular-nums text-2xl font-bold text-teal-800">
            {openBills.length}
          </div>
          <div className="text-xs text-slate-500 mt-0.5">
            of {activeTables.length} active table{activeTables.length === 1 ? '' : 's'}
          </div>
        </Card>
        <Card className="p-4">
          <div className="text-xs font-semibold text-slate-500 uppercase tracking-wider">
            Pending Payments
          </div>
          <div className="mt-1.5 font-mono tabular-nums text-2xl font-bold text-amber-700">
            {totalPendingRequests}
          </div>
          <div className="text-xs text-slate-500 mt-0.5">Awaiting staff verification</div>
        </Card>
        <Card className="p-4">
          <div className="text-xs font-semibold text-slate-500 uppercase tracking-wider">
            Outstanding Due
          </div>
          <div className="mt-1.5 font-mono tabular-nums text-2xl font-bold text-navy-900 truncate">
            {formatCurrency(fromPaise(totalOutstandingPaise), sym)}
          </div>
          <div className="text-xs text-slate-500 mt-0.5">Unpaid open sessions</div>
        </Card>
        <Card className="p-4">
          <div className="text-xs font-semibold text-slate-500 uppercase tracking-wider">
            Closed Sessions
          </div>
          <div className="mt-1.5 font-mono tabular-nums text-2xl font-bold text-emerald-700">
            {closedBills.length}
          </div>
          <div className="text-xs text-slate-500 mt-0.5">Ready for receipt reprint</div>
        </Card>
      </div>

      {/* Filters & Search */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <SegmentedTabs<BillFilter>
          ariaLabel="Filter running bills"
          value={filter}
          onChange={setFilter}
          options={[
            { id: 'ALL', label: 'All Tables', count: activeTables.length },
            { id: 'OPEN', label: 'Open Bills', count: openBills.length },
            { id: 'PENDING_PAYMENT', label: 'Pending Payments', count: pendingVerificationBills.length },
            { id: 'PARTIAL', label: 'Partially Paid', count: partialBills.length },
            { id: 'PAID', label: 'Paid Bills', count: paidBills.length },
            { id: 'CLOSED', label: 'Closed Sessions', count: closedBills.length },
          ]}
        />
        <div className="relative w-full lg:w-80">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <Input
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            placeholder="Search Table, Running Bill ID, Order ID..."
            aria-label="Search running bills"
            className="pl-9 text-sm"
          />
        </div>
      </div>

      {lastSyncedAt && (
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500">
          <span>Last synchronized {formatRelativeTime(lastSyncedAt)}</span>
          {canManagePayments && onNavigateBilling && totalPendingRequests > 0 && (
            <button
              type="button"
              onClick={onNavigateBilling}
              className="font-semibold text-teal-800 hover:underline cursor-pointer"
            >
              Open Payments Verification Queue →
            </button>
          )}
        </div>
      )}

      {error && <AlertBanner tone="error" message={error} onDismiss={() => setError('')} />}
      {success && <AlertBanner tone="success" message={success} onDismiss={() => setSuccess('')} />}

      {loading ? (
        <LoadingSkeleton rows={4} heightClass="h-44" />
      ) : (
        <>
          {/* Table-wise Running Bill Cards Grid (Shown on ALL, OPEN, PENDING_PAYMENT, PARTIAL) */}
          {filter !== 'PAID' && filter !== 'CLOSED' && (
            <section className="space-y-3">
              {visibleTableSlots.length === 0 ? (
                <EmptyState
                  icon={<Receipt className="w-5 h-5" />}
                  title="No matching table running bills"
                  description="Try clearing your search or switch to All Tables to inspect every configured table session."
                  action={
                    <Button
                      variant="secondary"
                      size="sm"
                      onClick={() => {
                        setFilter('ALL');
                        setSearchTerm('');
                      }}
                    >
                      Show All Tables
                    </Button>
                  }
                />
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
                  {visibleTableSlots.map(({ table, openBill, recentClosed }) => {
                    const hasPending = Boolean(openBill?.paymentSummary?.pendingVerification);
                    const isPartial = Boolean(openBill && openBill.paymentStatus === 'PARTIAL');
                    const isOpen = Boolean(openBill);
                    const displayBill = openBill || recentClosed;
                    const itemCount = displayBill ? computeBillItemCount(displayBill) : 0;

                    const borderTone = hasPending
                      ? 'border-amber-300 ring-1 ring-amber-200/70 bg-amber-50/20'
                      : isPartial
                      ? 'border-sky-300 bg-sky-50/15'
                      : isOpen
                      ? 'border-teal-300 bg-white'
                      : recentClosed
                      ? 'border-emerald-200/90 bg-white'
                      : 'border-slate-200/90 bg-slate-50/60';

                    const badgeTone: StatusTone = hasPending
                      ? 'amber'
                      : isPartial
                      ? 'sky'
                      : isOpen
                      ? 'teal'
                      : recentClosed
                      ? 'emerald'
                      : 'slate';

                    const badgeLabel = hasPending
                      ? `${openBill?.paymentSummary?.pendingMethod || 'PAYMENT'} PENDING`
                      : isPartial
                      ? 'PARTIALLY PAID'
                      : isOpen
                      ? 'OPEN · UNPAID'
                      : recentClosed
                      ? 'PAID · CLOSED'
                      : 'AVAILABLE';

                    return (
                      <div
                        key={table.id}
                        className={`rounded-2xl border p-4 sm:p-5 flex flex-col justify-between gap-4 transition-all ${borderTone} ${
                          displayBill ? 'hover:shadow-md hover:border-teal-500/70' : ''
                        }`}
                      >
                        <div className="space-y-3">
                          <div className="flex items-start justify-between gap-2">
                            <div className="min-w-0">
                              <div className="flex items-center gap-2">
                                <span className="font-display text-lg font-bold text-navy-900">
                                  Table {table.tableNumber}
                                </span>
                                {table.zone && (
                                  <span className="text-xs text-slate-500 truncate">{table.zone}</span>
                                )}
                              </div>
                              {displayBill ? (
                                <div className="font-mono text-xs font-semibold text-teal-800 mt-0.5 truncate">
                                  {displayBill.id}
                                </div>
                              ) : (
                                <div className="text-xs text-slate-500 mt-0.5">No active session</div>
                              )}
                            </div>
                            <StatusBadge tone={badgeTone} label={badgeLabel} />
                          </div>

                          {displayBill ? (
                            <>
                              <div className="grid grid-cols-3 gap-2 py-2.5 border-y border-slate-200/80 text-xs">
                                <div>
                                  <div className="text-slate-500">Orders</div>
                                  <div className="font-mono font-bold text-navy-900 text-sm mt-0.5">
                                    {displayBill.orders.length}
                                  </div>
                                </div>
                                <div>
                                  <div className="text-slate-500">Items</div>
                                  <div className="font-mono font-bold text-navy-900 text-sm mt-0.5">
                                    {itemCount}
                                  </div>
                                </div>
                                <div className="text-right">
                                  <div className="text-slate-500">Session</div>
                                  <div
                                    className={`font-bold text-xs mt-1 ${
                                      displayBill.status === 'OPEN'
                                        ? 'text-teal-800'
                                        : 'text-slate-600'
                                    }`}
                                  >
                                    {displayBill.status}
                                  </div>
                                </div>
                              </div>

                              <div className="space-y-1 text-xs">
                                <div className="flex justify-between text-slate-600">
                                  <span>Combined Total</span>
                                  <span className="font-mono tabular-nums font-semibold text-navy-900">
                                    {formatCurrency(displayBill.grandTotal, sym)}
                                  </span>
                                </div>
                                <div className="flex justify-between text-emerald-700">
                                  <span>Amount Paid</span>
                                  <span className="font-mono tabular-nums font-semibold">
                                    {formatCurrency(displayBill.paidAmount, sym)}
                                  </span>
                                </div>
                                <div className="flex justify-between text-sm font-bold pt-1 border-t border-slate-100">
                                  <span className="text-navy-900">Balance Due</span>
                                  <span
                                    className={`font-mono tabular-nums ${
                                      toPaise(displayBill.balanceDue) === 0
                                        ? 'text-emerald-700'
                                        : 'text-teal-800'
                                    }`}
                                  >
                                    {formatCurrency(displayBill.balanceDue, sym)}
                                  </span>
                                </div>
                              </div>

                              <div className="text-[11px] font-mono text-slate-500 truncate">
                                Orders: {displayBill.orderCodes.join(', ')}
                              </div>
                            </>
                          ) : (
                            <div className="py-6 text-center text-xs text-slate-500">
                              Ready for new guests. A fresh Running Bill ID will be created automatically when an order is placed.
                            </div>
                          )}
                        </div>

                        {displayBill && (
                          <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-slate-200/70">
                            <Button
                              variant={isOpen ? 'primary' : 'secondary'}
                              size="sm"
                              className="flex-1"
                              onClick={() => setSelectedBillId(displayBill.id)}
                            >
                              {isOpen ? 'Manage Bill' : 'View Closed Bill'}
                            </Button>
                            <Button
                              variant="secondary"
                              size="sm"
                              onClick={() => openReceipt(displayBill, false)}
                              leftIcon={<Printer className="w-3.5 h-3.5" />}
                            >
                              {displayBill.paymentStatus === 'PAID' ? 'Reprint' : 'Receipt'}
                            </Button>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </section>
          )}

          {/* Closed / Paid Running Bills Archive (Primary on PAID/CLOSED tabs, compact archive on ALL) */}
          {(filter === 'PAID' || filter === 'CLOSED' || (filter === 'ALL' && visibleClosedBills.length > 0)) && (
            <Card className="overflow-hidden">
              <CardHeader
                title={filter === 'PAID' ? 'Paid Running Bills' : 'Closed Sessions & Receipt Reprint'}
                subtitle="Previously closed bills remain preserved for viewing, downloading PDF, and reprinting"
                icon={<CheckCircle2 className="w-4 h-4" />}
              />

              {visibleClosedBills.length === 0 ? (
                <div className="p-8">
                  <EmptyState
                    icon={<Receipt className="w-5 h-5" />}
                    title="No closed running bills yet"
                    description="Completed and fully verified table sessions will appear here automatically for receipt reprinting."
                  />
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-sm min-w-[740px]">
                    <thead>
                      <tr className="bg-slate-50 border-b border-slate-200 text-left text-xs font-semibold text-slate-500">
                        <th className="py-2.5 px-4">Running Bill</th>
                        <th className="py-2.5 px-3">Table</th>
                        <th className="py-2.5 px-3">Orders</th>
                        <th className="py-2.5 px-3">Payment</th>
                        <th className="py-2.5 px-3">Closed At</th>
                        <th className="py-2.5 px-3 text-right">Total</th>
                        <th className="py-2.5 px-4 text-right">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {visibleClosedBills.map((bill) => (
                        <tr key={bill.id} className="hover:bg-slate-50/70 transition-colors">
                          <td className="py-3 px-4">
                            <div className="font-mono text-xs font-bold text-navy-900">{bill.id}</div>
                            <div className="font-mono text-[11px] text-slate-500">
                              {bill.receiptNumber}
                            </div>
                          </td>
                          <td className="py-3 px-3 font-semibold text-navy-900">
                            Table {bill.tableNumber}
                          </td>
                          <td className="py-3 px-3">
                            <div className="text-xs font-mono text-slate-700 max-w-[180px] truncate">
                              {bill.orderCodes.join(', ')}
                            </div>
                            <div className="text-[11px] text-slate-500">
                              {computeBillItemCount(bill)} items
                            </div>
                          </td>
                          <td className="py-3 px-3">
                            <StatusBadge tone="emerald" label={bill.paymentStatus} />
                            <div className="text-[11px] text-slate-500 mt-0.5">
                              {bill.paymentMethodLabel}
                            </div>
                          </td>
                          <td className="py-3 px-3 text-xs text-slate-600 tabular-nums whitespace-nowrap">
                            {formatDateTime(bill.closedAt || bill.confirmedAt)}
                          </td>
                          <td className="py-3 px-3 text-right font-mono tabular-nums font-bold text-navy-900 whitespace-nowrap">
                            {formatCurrency(bill.grandTotal, sym)}
                          </td>
                          <td className="py-3 px-4 text-right">
                            <div className="inline-flex items-center gap-1.5">
                              <Button
                                variant="secondary"
                                size="sm"
                                onClick={() => setSelectedBillId(bill.id)}
                              >
                                Details
                              </Button>
                              <Button
                                variant="secondary"
                                size="sm"
                                leftIcon={<Printer className="w-3.5 h-3.5" />}
                                onClick={() => openReceipt(bill, true)}
                              >
                                Reprint
                              </Button>
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </Card>
          )}
        </>
      )}

      <InvoiceModal
        invoice={previewInvoice}
        initialFormat={printFormat}
        autoPrint={previewAutoPrint}
        onClose={() => {
          setPreviewInvoice(null);
          setPreviewAutoPrint(false);
        }}
      />
    </div>
  );
}
