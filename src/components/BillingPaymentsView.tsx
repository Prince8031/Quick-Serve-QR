import React, { useEffect, useMemo, useState } from 'react';
import {
  Banknote,
  Calendar,
  CheckCircle2,
  CreditCard,
  Download,
  Eye,
  FileText,
  Printer,
  Receipt,
  RefreshCw,
  Search,
  Smartphone,
  SplitSquareVertical,
  XCircle,
} from 'lucide-react';
import type {
  Order,
  PaymentMethod,
  PaymentRecord,
  Restaurant,
  RestaurantSettings,
  RunningBill,
} from '../types';
import { callBackend } from '../lib/apiClient';
import {
  formatCurrency,
  formatRelativeTime,
  resolveCurrencySymbol,
  roundMoney,
} from '../lib/domainRules';
import {
  buildInvoiceData,
  buildRunningBillReceiptData,
  type DisplayPaymentStatus,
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
} from './ui';

interface BillingPaymentsViewProps {
  settings: RestaurantSettings;
  restaurantName?: string;
  restaurant?: Partial<Restaurant>;
}

const PAYMENT_METHODS: Array<{
  id: PaymentMethod;
  label: string;
  hint: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { id: 'UPI', label: 'UPI', hint: 'GPay / PhonePe / QR', icon: Smartphone },
  { id: 'CARD', label: 'Card', hint: 'POS Debit / Credit', icon: CreditCard },
  { id: 'CASH', label: 'Cash', hint: 'Counter Tender', icon: Banknote },
  { id: 'SPLIT', label: 'Split', hint: 'Multi-tender', icon: SplitSquareVertical },
];

const STATUS_BADGE_TONE: Record<DisplayPaymentStatus, 'emerald' | 'amber' | 'rose' | 'navy' | 'teal'> = {
  PAID: 'emerald',
  PARTIAL: 'amber',
  PENDING: 'navy',
  REFUNDED: 'rose',
  FAILED: 'rose',
  CANCELLED: 'rose',
};

type BillingTab = 'checkout' | 'history' | 'ledger';
type DateFilterPreset = 'ALL' | 'TODAY' | '7D' | 'CUSTOM';

export function BillingPaymentsView({
  settings,
  restaurantName,
  restaurant,
}: BillingPaymentsViewProps) {
  const [activeTab, setActiveTab] = useState<BillingTab>('checkout');
  const [orders, setOrders] = useState<Order[]>([]);
  const [runningBills, setRunningBills] = useState<RunningBill[]>([]);
  const [payments, setPayments] = useState<PaymentRecord[]>([]);
  const [selectedBillId, setSelectedBillId] = useState<string>('');
  const [searchTerm, setSearchTerm] = useState<string>('');
  const [method, setMethod] = useState<PaymentMethod>('UPI');
  const [amountInput, setAmountInput] = useState<string>('');
  const [reference, setReference] = useState<string>('');
  const [paymentConfirmed, setPaymentConfirmed] = useState(false);
  const [printFormat, setPrintFormat] = useState<InvoicePaperFormat>('A4');
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [paymentAttemptKey, setPaymentAttemptKey] = useState(
    () => `pay_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`
  );

  // Billing History filters
  const [historySearch, setHistorySearch] = useState('');
  const [historyDatePreset, setHistoryDatePreset] = useState<DateFilterPreset>('ALL');
  const [historyCustomDate, setHistoryCustomDate] = useState('');
  const [historyStatusFilter, setHistoryStatusFilter] = useState<'ALL' | DisplayPaymentStatus>('ALL');

  // Invoice Preview Modal state
  const [previewInvoice, setPreviewInvoice] = useState<InvoiceData | null>(null);
  const [previewAutoPrint, setPreviewAutoPrint] = useState(false);

  // Pending Payment Verification state (per paymentId — supports both UPI & CASH)
  const [verifyChecked, setVerifyChecked] = useState<Record<string, boolean>>({});
  const [verifyRefOverrides, setVerifyRefOverrides] = useState<Record<string, string>>({});
  const [rejectingId, setRejectingId] = useState<string>('');
  const [rejectReason, setRejectReason] = useState<string>('');
  const [verifyingId, setVerifyingId] = useState<string>('');
  const [verifyingAction, setVerifyingAction] = useState<'confirm' | 'reject' | ''>('');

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

  function rotatePaymentKey() {
    setPaymentAttemptKey(`pay_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`);
  }

  async function loadBilling() {
    setLoading(true);
    setError('');
    try {
      const [ordList, payList, billList] = await Promise.all([
        callBackend<Order[]>('orders.list', { status: 'ALL' }),
        callBackend<PaymentRecord[]>('payments.list'),
        callBackend<RunningBill[]>('runningBills.list').catch(() => [] as RunningBill[]),
      ]);
      setOrders(ordList);
      setPayments(payList);
      setRunningBills(billList);
      const openBills = billList.filter((b) => b.status === 'OPEN' && b.balanceDue > 0);
      if (openBills.length > 0 && !openBills.some((b) => b.id === selectedBillId)) {
        setSelectedBillId(openBills[0].id);
        setAmountInput('');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load billing data.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadBilling();
  }, []);

  const ordersById = useMemo(() => {
    const map: Record<string, Order> = {};
    for (const o of orders) map[o.id] = o;
    return map;
  }, [orders]);

  const billsById = useMemo(() => {
    const map: Record<string, RunningBill> = {};
    for (const b of runningBills) map[b.id] = b;
    return map;
  }, [runningBills]);

  const pendingPayments = useMemo(
    () =>
      payments
        .filter((p) => p.status === 'PENDING')
        .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()),
    [payments]
  );

  const openRunningBills = useMemo(
    () =>
      runningBills
        .filter((b) => b.status === 'OPEN' && b.balanceDue > 0)
        .sort((a, b) => new Date(b.openedAt).getTime() - new Date(a.openedAt).getTime()),
    [runningBills]
  );

  // Build combined receipt records for all running bills (fallback to per-order if backend returned no running bills)
  const allInvoices = useMemo(() => {
    if (runningBills.length > 0) {
      return [...runningBills]
        .sort((a, b) => new Date(b.openedAt).getTime() - new Date(a.openedAt).getTime())
        .map((bill) => {
          const billPayments = payments.filter(
            (p) => p.runningBillId === bill.id || bill.orderIds.includes(p.orderId)
          );
          return buildRunningBillReceiptData(bill, effectiveRestaurant, settings, billPayments);
        });
    }
    return [...orders]
      .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
      .map((ord) => buildInvoiceData(ord, payments, effectiveRestaurant, settings));
  }, [runningBills, orders, payments, effectiveRestaurant, settings]);

  const filteredOpenBills = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    if (!q) return openRunningBills;
    return openRunningBills.filter((b) => {
      const hay = `${b.id} ${b.receiptNumber} ${b.tableNumber} ${b.customerName} ${b.orderCodes.join(' ')}`.toLowerCase();
      return hay.includes(q);
    });
  }, [openRunningBills, searchTerm]);

  const activeBill =
    openRunningBills.find((b) => b.id === selectedBillId) || openRunningBills[0] || null;

  const activeInvoice = useMemo(() => {
    if (!activeBill) return null;
    const billPayments = payments.filter(
      (p) => p.runningBillId === activeBill.id || activeBill.orderIds.includes(p.orderId)
    );
    return buildRunningBillReceiptData(activeBill, effectiveRestaurant, settings, billPayments);
  }, [activeBill, payments, effectiveRestaurant, settings]);

  const paidForActive = activeInvoice ? activeInvoice.paidAmount : 0;
  const remainingBalance = activeInvoice ? activeInvoice.balanceDue : 0;

  const totalCollected = useMemo(
    () =>
      payments
        .filter((p) => p.status === 'PAID')
        .reduce((sum, p) => roundMoney(sum + p.amount), 0),
    [payments]
  );

  const totalOpenDue = useMemo(
    () =>
      openRunningBills.reduce((sum, bill) => roundMoney(sum + bill.balanceDue), 0),
    [openRunningBills]
  );

  const paidInvoicesCount = useMemo(
    () => allInvoices.filter((inv) => inv.paymentStatus === 'PAID').length,
    [allInvoices]
  );

  const filteredHistoryInvoices = useMemo(() => {
    const q = historySearch.trim().toLowerCase();
    const now = new Date();
    const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
    const sevenDaysAgo = startOfToday - 6 * 24 * 60 * 60 * 1000;

    return allInvoices.filter((inv) => {
      if (historyStatusFilter !== 'ALL' && inv.paymentStatus !== historyStatusFilter) {
        return false;
      }
      if (q) {
        const orderIdsStr = (inv.orderCodes || [inv.orderCode]).join(' ');
        const hay = `${inv.invoiceNumber} ${inv.runningBillId || ''} ${orderIdsStr} ${inv.tableNumber} ${inv.customerName} ${inv.paymentMethodLabel}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      const ts = new Date(inv.issuedAt).getTime();
      if (historyDatePreset === 'TODAY' && ts < startOfToday) return false;
      if (historyDatePreset === '7D' && ts < sevenDaysAgo) return false;
      if (historyDatePreset === 'CUSTOM' && historyCustomDate) {
        const d = new Date(inv.issuedAt);
        const isoDate = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
        if (isoDate !== historyCustomDate) return false;
      }
      return true;
    });
  }, [allInvoices, historySearch, historyStatusFilter, historyDatePreset, historyCustomDate]);

  function openInvoiceModal(inv: InvoiceData, shouldAutoPrint = false) {
    setPreviewAutoPrint(shouldAutoPrint);
    setPreviewInvoice(inv);
  }

  async function handleRecordPayment(e: React.FormEvent) {
    e.preventDefault();
    if (!activeBill) return;
    setError('');
    setSuccess('');

    const rawAmount = amountInput.trim() ? Number(amountInput) : remainingBalance;
    const payAmount = roundMoney(rawAmount);
    if (!Number.isFinite(rawAmount) || payAmount <= 0 || payAmount > remainingBalance) {
      setError(
        `Payment amount must be between ${formatCurrency(0.01, sym)} and ${formatCurrency(remainingBalance, sym)}.`
      );
      return;
    }

    if (!paymentConfirmed) {
      setError('Please confirm that payment has been verified and received before recording settlement.');
      return;
    }

    setSubmitting(true);
    try {
      const res = await callBackend<{
        payment: PaymentRecord;
        remainingBalance: number;
        fullyPaid: boolean;
        duplicatePrevented?: boolean;
      }>('payments.record', {
        runningBillId: activeBill.id,
        orderId: activeBill.orderIds[0],
        method,
        amount: payAmount,
        reference: reference.trim(),
        confirmed: true,
        idempotencyKey: paymentAttemptKey,
      });
      setReference('');
      setAmountInput('');
      setPaymentConfirmed(false);
      rotatePaymentKey();
      setSuccess(
        res.duplicatePrevented
          ? `Duplicate payment prevented for ${activeBill.id}. Existing payment already recorded.`
          : res.fullyPaid
          ? `Recorded ${method} payment of ${formatCurrency(res.payment.amount, sym)} for ${activeBill.receiptNumber}. Running bill closed & Table ${activeBill.tableNumber} freed.`
          : `Recorded partial ${method} payment of ${formatCurrency(res.payment.amount, sym)} for ${activeBill.id}. Remaining balance: ${formatCurrency(res.remainingBalance, sym)}.`
      );
      await loadBilling();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Payment recording failed.');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleConfirmPendingPayment(payment: PaymentRecord) {
    setError('');
    setSuccess('');
    const isCash = payment.method === 'CASH';
    if (!verifyChecked[payment.id]) {
      setError(
        isCash
          ? 'Please check the verification box confirming physical cash was received from the guest.'
          : 'Please check the verification box confirming the exact UPI amount was received before confirming.'
      );
      return;
    }
    setVerifyingId(payment.id);
    setVerifyingAction('confirm');
    try {
      const refValue =
        !isCash && verifyRefOverrides[payment.id] !== undefined
          ? verifyRefOverrides[payment.id].trim()
          : payment.reference;
      const res = await callBackend<{
        payment: PaymentRecord;
        fullyPaid: boolean;
        remainingBalance: number;
      }>('payments.confirm', {
        paymentId: payment.id,
        reference: refValue,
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
      const label = payment.runningBillId || payment.orderCode;
      setSuccess(
        res.fullyPaid
          ? `${payment.method} payment of ${formatCurrency(res.payment.amount, sym)} confirmed for ${label}. Combined receipt is now PAID and table freed.`
          : `${payment.method} payment of ${formatCurrency(res.payment.amount, sym)} confirmed for ${label}. Remaining balance: ${formatCurrency(res.remainingBalance, sym)}.`
      );
      await loadBilling();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to confirm payment.');
    } finally {
      setVerifyingId('');
      setVerifyingAction('');
    }
  }

  async function handleRejectPendingPayment(payment: PaymentRecord) {
    setError('');
    setSuccess('');
    setVerifyingId(payment.id);
    setVerifyingAction('reject');
    try {
      const defaultReason =
        payment.method === 'CASH'
          ? 'Cash payment not received by restaurant staff.'
          : 'Payment not received in restaurant UPI account.';
      await callBackend<{ payment: PaymentRecord }>('payments.reject', {
        paymentId: payment.id,
        reason: rejectReason.trim() || defaultReason,
      });
      setSuccess(
        `Rejected pending ${payment.method} request for ${payment.runningBillId || payment.orderCode}. The running bill remains OPEN and unpaid.`
      );
      await loadBilling();
      setRejectingId('');
      setRejectReason('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to reject payment.');
    } finally {
      setVerifyingId('');
      setVerifyingAction('');
    }
  }

  function resolvePaymentOrderCodes(p: PaymentRecord): string[] {
    if (p.runningBillId && billsById[p.runningBillId]) {
      return billsById[p.runningBillId].orderCodes;
    }
    if (p.orderIds && p.orderIds.length > 0) {
      return p.orderIds.map((oid) => ordersById[oid]?.orderCode || oid);
    }
    return p.orderCode ? [p.orderCode] : [];
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Billing & Payments"
        subtitle="Verify customer UPI & Cash payments against table running bills, issue combined no-GST digital receipts (A4/80mm/58mm), and track billing history."
        actions={
          <div className="flex items-center gap-2 shrink-0">
            <div className="w-36 shrink-0">
              <Select
                aria-label="Default receipt print size"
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
              onClick={loadBilling}
              leftIcon={<RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />}
            >
              Refresh
            </Button>
          </div>
        }
      />

      {/* Billing KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5 sm:gap-4">
        <Card className="p-4">
          <div className="text-xs font-semibold text-slate-500 uppercase tracking-wider">Open Bills</div>
          <div className="mt-1.5 font-mono tabular-nums text-2xl font-bold text-navy-900">
            {openRunningBills.length}
          </div>
          <div className="text-xs text-slate-500 mt-0.5">Active table sessions</div>
        </Card>
        <Card className="p-4">
          <div className="text-xs font-semibold text-slate-500 uppercase tracking-wider">Amount Due</div>
          <div className="mt-1.5 font-mono tabular-nums text-2xl font-bold text-amber-700 truncate">
            {formatCurrency(totalOpenDue, sym)}
          </div>
          <div className="text-xs text-slate-500 mt-0.5">Across unpaid tables</div>
        </Card>
        <Card className="p-4">
          <div className="text-xs font-semibold text-slate-500 uppercase tracking-wider">Total Collected</div>
          <div className="mt-1.5 font-mono tabular-nums text-2xl font-bold text-teal-700 truncate">
            {formatCurrency(totalCollected, sym)}
          </div>
          <div className="text-xs text-slate-500 mt-0.5">{payments.length} ledger entries</div>
        </Card>
        <Card className="p-4">
          <div className="text-xs font-semibold text-slate-500 uppercase tracking-wider">Paid Receipts</div>
          <div className="mt-1.5 font-mono tabular-nums text-2xl font-bold text-emerald-700">
            {paidInvoicesCount}
          </div>
          <div className="text-xs text-slate-500 mt-0.5">of {allInvoices.length} total bills</div>
        </Card>
      </div>

      <SegmentedTabs
        ariaLabel="Billing sections"
        value={activeTab}
        onChange={setActiveTab}
        options={[
          { id: 'checkout', label: 'Open Bills & Checkout', count: openRunningBills.length },
          { id: 'history', label: 'Billing History', count: allInvoices.length },
          { id: 'ledger', label: 'Payments Ledger', count: payments.length },
        ]}
      />

      {error && <AlertBanner tone="error" message={error} onDismiss={() => setError('')} />}
      {success && <AlertBanner tone="success" message={success} onDismiss={() => setSuccess('')} />}

      {/* PENDING PAYMENT VERIFICATIONS PANEL (BOTH UPI & CASH) */}
      {pendingPayments.length > 0 && (
        <Card className="border-amber-300 bg-amber-50/40 overflow-hidden">
          <div className="px-5 py-3.5 border-b border-amber-200/80 bg-amber-50 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2.5">
              <span className="w-8 h-8 rounded-lg bg-amber-600 text-white flex items-center justify-center shrink-0">
                <Receipt className="w-4 h-4" />
              </span>
              <div>
                <h2 className="font-display text-base font-bold text-amber-950">
                  Pending Payment Verifications
                </h2>
                <p className="text-xs text-amber-800">
                  Verify UPI transfers in the restaurant account or confirm physical cash received before marking a bill PAID.
                </p>
              </div>
            </div>
            <StatusBadge tone="amber" label={`${pendingPayments.length} awaiting`} />
          </div>
          <div className="divide-y divide-amber-200/70">
            {pendingPayments.map((p) => {
              const bill = p.runningBillId ? billsById[p.runningBillId] : undefined;
              const ord = ordersById[p.orderId];
              const isCash = p.method === 'CASH';
              const isBusy = verifyingId === p.id;
              const isRejectOpen = rejectingId === p.id;
              const orderCodes = resolvePaymentOrderCodes(p);
              const tableLabel = p.tableNumber || bill?.tableNumber || ord?.tableNumber || '—';
              const customerLabel = p.customerName || bill?.customerName || ord?.customerName || '';
              const refVal =
                verifyRefOverrides[p.id] !== undefined ? verifyRefOverrides[p.id] : p.reference;
              return (
                <div key={p.id} className="p-4 sm:p-5 bg-white/95 space-y-3">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <StatusBadge
                          tone={isCash ? 'emerald' : 'teal'}
                          label={isCash ? 'CASH' : 'UPI'}
                        />
                        <span className="font-mono text-sm font-bold text-navy-900">
                          {p.runningBillId || p.orderCode}
                        </span>
                        <span className="text-xs font-semibold text-teal-800">
                          · Table {tableLabel}
                        </span>
                        <StatusBadge tone="amber" label="PENDING" />
                      </div>
                      <div className="text-xs text-slate-600 flex flex-wrap gap-x-2 gap-y-0.5">
                        <span className="font-mono text-slate-500">ID: {p.id}</span>
                        {orderCodes.length > 0 && (
                          <span>
                            · Orders:{' '}
                            <span className="font-mono font-medium text-slate-800">
                              {orderCodes.join(', ')}
                            </span>
                          </span>
                        )}
                        {customerLabel && <span>· Guest: {customerLabel}</span>}
                      </div>
                      <div className="text-xs text-slate-500">
                        Requested {new Date(p.createdAt).toLocaleString('en-IN')}
                        {isCash
                          ? ' · Customer requested Cash verification'
                          : p.reference
                          ? ` · Customer UTR: ${p.reference}`
                          : ' · No UTR entered'}
                      </div>
                    </div>
                    <div className="text-right shrink-0">
                      <div className="font-mono tabular-nums text-lg font-bold text-navy-900">
                        {formatCurrency(p.amount, sym)}
                      </div>
                      {bill && (
                        <div className="text-[11px] text-slate-500">
                          Bill Total: {formatCurrency(bill.grandTotal, sym)}
                        </div>
                      )}
                    </div>
                  </div>

                  <div className="grid sm:grid-cols-12 gap-3 items-end">
                    <div className="sm:col-span-5">
                      {isCash ? (
                        <div className="h-9 px-3 rounded-lg border border-emerald-200 bg-emerald-50/70 text-xs font-medium text-emerald-900 flex items-center gap-2">
                          <Banknote className="w-4 h-4 text-emerald-700 shrink-0" />
                          <span className="truncate">Collect physical cash at table / counter</span>
                        </div>
                      ) : (
                        <>
                          <label
                            htmlFor={`verify-ref-${p.id}`}
                            className="block text-[11px] font-semibold text-slate-600 mb-1"
                          >
                            Verified UTR / Reference
                          </label>
                          <Input
                            id={`verify-ref-${p.id}`}
                            type="text"
                            value={refVal}
                            onChange={(e) =>
                              setVerifyRefOverrides((prev) => ({ ...prev, [p.id]: e.target.value }))
                            }
                            placeholder="Enter bank/UPI UTR"
                            className="h-9 text-xs font-mono"
                          />
                        </>
                      )}
                    </div>
                    <div className="sm:col-span-7 flex flex-wrap items-center gap-2">
                      <Button
                        type="button"
                        variant="primary"
                        size="sm"
                        loading={isBusy && verifyingAction === 'confirm'}
                        disabled={isBusy || !verifyChecked[p.id]}
                        leftIcon={<CheckCircle2 className="w-3.5 h-3.5" />}
                        onClick={() => handleConfirmPendingPayment(p)}
                      >
                        {isCash ? 'Confirm Cash Received' : 'Confirm UPI Payment'}
                      </Button>
                      <Button
                        type="button"
                        variant="secondary"
                        size="sm"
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
                        setVerifyChecked((prev) => ({ ...prev, [p.id]: e.target.checked }))
                      }
                      className="mt-0.5 rounded border-slate-300 text-teal-700 focus:ring-teal-600"
                    />
                    <span>
                      {isCash
                        ? `I physically received and verified this exact cash amount (${formatCurrency(p.amount, sym)}) from the guest.`
                        : `I verified this exact amount (${formatCurrency(p.amount, sym)}) was received in the restaurant UPI account.`}
                    </span>
                  </label>

                  {isRejectOpen && (
                    <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-slate-200">
                      <div className="flex-1 min-w-[200px]">
                        <Input
                          type="text"
                          value={rejectReason}
                          onChange={(e) => setRejectReason(e.target.value)}
                          placeholder={
                            isCash
                              ? 'Reason (e.g. Cash not received / table requested UPI instead)'
                              : 'Reason (e.g. Amount not received / wrong UTR)'
                          }
                          aria-label="Rejection reason"
                          className="h-9 text-xs"
                        />
                      </div>
                      <Button
                        type="button"
                        variant="danger"
                        size="sm"
                        loading={isBusy && verifyingAction === 'reject'}
                        onClick={() => handleRejectPendingPayment(p)}
                      >
                        Confirm Reject
                      </Button>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </Card>
      )}

      {/* TAB 1: OPEN RUNNING BILLS & CHECKOUT */}
      {activeTab === 'checkout' && (
        <div className="grid lg:grid-cols-12 gap-6 items-start">
          {/* Open Running Bills Selector */}
          <Card className="lg:col-span-5 overflow-hidden">
            <CardHeader
              title="Open Running Bills"
              subtitle="One combined bill per active table session"
              icon={<Receipt className="w-4 h-4" />}
            />
            <div className="px-4 py-3 border-b border-slate-100 bg-slate-50/50">
              <div className="relative">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <Input
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                  placeholder="Search bill ID, order code, table, or guest..."
                  className="pl-9 text-sm"
                  aria-label="Filter open bills"
                />
              </div>
            </div>

            {loading ? (
              <div className="p-5">
                <LoadingSkeleton rows={4} />
              </div>
            ) : filteredOpenBills.length === 0 ? (
              <div className="p-6">
                <EmptyState
                  icon={<CheckCircle2 className="w-5 h-5" />}
                  title="All table bills settled"
                  description="No unpaid running bills match your search. View completed combined receipts inside Billing History."
                  action={
                    <Button variant="secondary" size="sm" onClick={() => setActiveTab('history')}>
                      Open Billing History
                    </Button>
                  }
                />
              </div>
            ) : (
              <div className="divide-y divide-slate-100 max-h-[560px] overflow-y-auto">
                {filteredOpenBills.map((bill) => {
                  const selected = activeBill?.id === bill.id;
                  const statusTone: DisplayPaymentStatus =
                    bill.paymentStatus === 'PARTIAL' ? 'PARTIAL' : 'PENDING';
                  return (
                    <button
                      key={bill.id}
                      type="button"
                      onClick={() => {
                        setSelectedBillId(bill.id);
                        setAmountInput('');
                        setPaymentConfirmed(false);
                        rotatePaymentKey();
                      }}
                      className={`w-full text-left px-4 py-3.5 transition-colors cursor-pointer ${
                        selected
                          ? 'bg-teal-50/90 border-l-4 border-l-teal-700'
                          : 'hover:bg-slate-50/80 border-l-4 border-l-transparent'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="font-mono text-xs font-bold text-navy-900">
                              {bill.id}
                            </span>
                            <span className="text-[11px] font-semibold text-teal-800">
                              · Table {bill.tableNumber}
                            </span>
                          </div>
                          <div className="text-[11px] font-mono text-slate-600 mt-0.5 truncate">
                            {bill.orderCodes.length} order{bill.orderCodes.length === 1 ? '' : 's'}:{' '}
                            {bill.orderCodes.join(', ')}
                          </div>
                          <div className="text-[11px] text-slate-500 mt-0.5">
                            {bill.customerName ? `${bill.customerName} · ` : ''}
                            {new Date(bill.openedAt).toLocaleString('en-IN')}
                          </div>
                        </div>
                        <div className="text-right shrink-0">
                          <div className="font-mono tabular-nums text-sm font-bold text-navy-900">
                            {formatCurrency(bill.balanceDue, sym)}
                          </div>
                          <StatusBadge
                            tone={STATUS_BADGE_TONE[statusTone]}
                            label={bill.paymentStatus === 'PARTIAL' ? 'PARTIAL' : 'OPEN'}
                            className="mt-1"
                          />
                        </div>
                      </div>
                      <div className="flex items-center justify-between gap-2 mt-1.5 text-[11px] text-slate-500">
                        <span>
                          {bill.paymentSummary?.pendingVerification
                            ? `${bill.paymentSummary.pendingMethod || 'Payment'} pending verification`
                            : `Paid: ${formatCurrency(bill.paidAmount, sym)}`}
                        </span>
                        <span>Total: {formatCurrency(bill.grandTotal, sym)}</span>
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </Card>

          {/* Active Running Bill & Settlement Panel */}
          <Card className="lg:col-span-7 overflow-hidden">
            {!activeInvoice || !activeBill ? (
              <div className="p-10 text-center text-sm text-slate-500">
                Select an open running bill from the left panel to review its combined items, print, download PDF, or record verified payment.
              </div>
            ) : (
              <div>
                <div className="p-4 sm:p-6 space-y-5">
                  <div className="flex flex-wrap items-start justify-between gap-4 pb-4 border-b border-slate-200">
                    <div>
                      <div className="text-xs font-semibold uppercase tracking-wider text-teal-800">
                        {effectiveRestaurant.name} · Combined Running Bill
                      </div>
                      <h2 className="font-display text-xl font-bold text-navy-900 mt-1">
                        {activeBill.id} · Table {activeBill.tableNumber}
                      </h2>
                      <p className="text-xs text-slate-500 mt-1">
                        Receipt{' '}
                        <span className="font-mono font-semibold text-slate-700">
                          {activeInvoice.invoiceNumber}
                        </span>
                        {' · '}Orders:{' '}
                        <span className="font-mono font-semibold text-slate-700">
                          {activeBill.orderCodes.join(', ')}
                        </span>
                        {activeInvoice.customerName ? ` · Guest: ${activeInvoice.customerName}` : ''}
                        {' · '}Opened {formatRelativeTime(activeBill.openedAt)}
                      </p>
                    </div>
                    <div className="text-right">
                      <div className="text-xs font-medium text-slate-500">Balance Due</div>
                      <div className="font-mono tabular-nums text-2xl font-bold text-teal-800">
                        {formatCurrency(remainingBalance, sym)}
                      </div>
                      <StatusBadge
                        tone={STATUS_BADGE_TONE[activeInvoice.paymentStatus]}
                        label={activeInvoice.paymentStatus}
                        className="mt-1"
                      />
                    </div>
                  </div>

                  {/* Invoice Quick Actions: View, Print Bill, Download PDF */}
                  <div className="flex flex-wrap items-center gap-2">
                    <Button
                      variant="primary"
                      size="sm"
                      leftIcon={<Printer className="w-3.5 h-3.5" />}
                      onClick={() => openInvoiceModal(activeInvoice, true)}
                    >
                      Print Bill ({printFormat === 'A4' ? 'A4' : printFormat === 'THERMAL_80' ? '80mm' : '58mm'})
                    </Button>
                    <Button
                      variant="secondary"
                      size="sm"
                      leftIcon={<Eye className="w-3.5 h-3.5" />}
                      onClick={() => openInvoiceModal(activeInvoice, false)}
                    >
                      View Receipt
                    </Button>
                    <Button
                      variant="secondary"
                      size="sm"
                      leftIcon={<Download className="w-3.5 h-3.5" />}
                      onClick={() => downloadInvoicePdf(activeInvoice, printFormat)}
                    >
                      Download PDF
                    </Button>
                  </div>

                  {/* Combined Line Items Table */}
                  <div className="border border-slate-200/80 rounded-xl overflow-x-auto">
                    <table className="w-full text-sm min-w-[340px]">
                      <thead>
                        <tr className="bg-slate-50 border-b border-slate-200 text-left text-xs font-semibold text-slate-500">
                          <th className="py-2.5 px-4">Item</th>
                          <th className="py-2.5 px-3 text-right">Qty</th>
                          <th className="py-2.5 px-3 text-right">Unit Price</th>
                          <th className="py-2.5 px-4 text-right">Item Total</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {activeInvoice.items.map((line) => (
                          <tr key={line.id}>
                            <td className="py-2.5 px-4 font-medium text-navy-900">
                              <span>{line.name}</span>
                              {activeBill.orderCodes.length > 1 && line.orderCode && (
                                <span className="ml-1.5 font-mono text-[10px] font-semibold text-teal-800 bg-teal-50 px-1.5 py-0.5 rounded">
                                  {line.orderCode}
                                </span>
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

                  {/* Totals Breakdown (Strictly No GST wording) */}
                  <div className="bg-slate-50/80 border border-slate-200/80 rounded-xl p-4 space-y-1.5 text-sm">
                    <div className="flex justify-between text-slate-600">
                      <span>Subtotal</span>
                      <span className="font-mono tabular-nums">{formatCurrency(activeInvoice.subtotal, sym)}</span>
                    </div>
                    {activeInvoice.discountAmount > 0 && (
                      <div className="flex justify-between text-emerald-700">
                        <span>Discount</span>
                        <span className="font-mono tabular-nums">
                          -{formatCurrency(activeInvoice.discountAmount, sym)}
                        </span>
                      </div>
                    )}
                    {activeInvoice.serviceChargeAmount > 0 && (
                      <div className="flex justify-between text-slate-600">
                        <span>Service Charge</span>
                        <span className="font-mono tabular-nums">
                          {formatCurrency(activeInvoice.serviceChargeAmount, sym)}
                        </span>
                      </div>
                    )}
                    {activeInvoice.taxAmount > 0 && (
                      <div className="flex justify-between text-slate-600">
                        <span>Additional Charge</span>
                        <span className="font-mono tabular-nums">{formatCurrency(activeInvoice.taxAmount, sym)}</span>
                      </div>
                    )}
                    {paidForActive > 0 && (
                      <div className="flex justify-between text-emerald-700 font-medium">
                        <span>Amount Already Paid ({activeInvoice.paymentMethodLabel})</span>
                        <span className="font-mono tabular-nums">-{formatCurrency(paidForActive, sym)}</span>
                      </div>
                    )}
                    <div className="flex justify-between font-bold text-navy-900 text-base pt-2.5 mt-1 border-t border-slate-200">
                      <span>Grand Total</span>
                      <span className="font-mono tabular-nums">{formatCurrency(activeInvoice.grandTotal, sym)}</span>
                    </div>
                    {activeInvoice.footerMessage && (
                      <p className="text-[11px] text-slate-500 pt-2 text-center border-t border-slate-200/70">
                        {activeInvoice.footerMessage}
                      </p>
                    )}
                  </div>
                </div>

                {/* Payment Capture Form */}
                <form
                  onSubmit={handleRecordPayment}
                  className="px-4 sm:px-6 pb-5 sm:pb-6 pt-5 border-t border-slate-200 bg-slate-50/40 space-y-4"
                >
                  <div>
                    <span className="block text-xs font-semibold text-slate-700 mb-2">
                      Select Payment Method
                    </span>
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                      {PAYMENT_METHODS.map((pm) => {
                        const Icon = pm.icon;
                        const active = method === pm.id;
                        return (
                          <button
                            key={pm.id}
                            type="button"
                            onClick={() => {
                              setMethod(pm.id);
                              setPaymentConfirmed(false);
                              rotatePaymentKey();
                            }}
                            className={`p-3 rounded-xl border text-left transition-all cursor-pointer ${
                              active
                                ? 'bg-navy-900 border-navy-900 text-white shadow-xs'
                                : 'bg-white border-slate-200 text-slate-700 hover:border-teal-600/50 hover:bg-teal-50/30'
                            }`}
                          >
                            <Icon className={`w-4 h-4 ${active ? 'text-teal-300' : 'text-teal-700'}`} />
                            <div className="font-semibold text-sm mt-1.5">{pm.label}</div>
                            <div className={`text-[11px] ${active ? 'text-slate-300' : 'text-slate-500'}`}>
                              {pm.hint}
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <div className="grid sm:grid-cols-2 gap-4">
                    <FormField
                      id="pay-amount"
                      label={`Amount (${sym})`}
                      hint={`Max ${formatCurrency(remainingBalance, sym)}`}
                    >
                      <Input
                        id="pay-amount"
                        type="number"
                        step="0.01"
                        min="0.01"
                        max={remainingBalance}
                        value={amountInput}
                        onChange={(e) => {
                          setAmountInput(e.target.value);
                          rotatePaymentKey();
                        }}
                        placeholder={remainingBalance.toFixed(2)}
                        className="font-mono"
                      />
                      <div className="flex flex-wrap items-center gap-2 pt-1">
                        <button
                          type="button"
                          onClick={() => {
                            setAmountInput(roundMoney(remainingBalance / 2).toFixed(2));
                            rotatePaymentKey();
                          }}
                          className="text-xs font-semibold text-teal-800 hover:text-teal-900 bg-teal-50 hover:bg-teal-100 px-2.5 py-2 sm:py-1 rounded-md cursor-pointer"
                        >
                          50% Split ({formatCurrency(roundMoney(remainingBalance / 2), sym)})
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setAmountInput(remainingBalance.toFixed(2));
                            rotatePaymentKey();
                          }}
                          className="text-xs font-semibold text-navy-900 hover:bg-slate-200 bg-slate-100 px-2.5 py-2 sm:py-1 rounded-md cursor-pointer"
                        >
                          Full Balance
                        </button>
                      </div>
                    </FormField>

                    <FormField
                      id="pay-ref"
                      label="Receipt / Transaction Ref"
                      hint={method === 'CASH' ? 'Optional' : 'Recommended for UPI / Card verification'}
                    >
                      <Input
                        id="pay-ref"
                        type="text"
                        value={reference}
                        onChange={(e) => setReference(e.target.value)}
                        placeholder="UPI UTR / Card Auth / Cash Drawer"
                      />
                    </FormField>
                  </div>

                  <label className="flex items-start gap-2.5 text-xs text-slate-700 bg-white border border-slate-200 rounded-xl p-3 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={paymentConfirmed}
                      onChange={(e) => setPaymentConfirmed(e.target.checked)}
                      className="mt-0.5 rounded border-slate-300 text-teal-700 focus:ring-teal-600"
                    />
                    <span>
                      I confirm this <strong>{method}</strong> payment has been verified and received before recording settlement on{' '}
                      <strong>{activeBill.id}</strong> ({activeInvoice.invoiceNumber}).
                    </span>
                  </label>

                  <Button
                    type="submit"
                    size="lg"
                    loading={submitting}
                    leftIcon={<CreditCard className="w-4 h-4" />}
                    className="w-full"
                  >
                    {submitting
                      ? 'Recording payment...'
                      : `Record ${method} Payment (${formatCurrency(
                          amountInput.trim() ? Number(amountInput) || remainingBalance : remainingBalance,
                          sym
                        )})`}
                  </Button>
                </form>
              </div>
            )}
          </Card>
        </div>
      )}

      {/* TAB 2: BILLING HISTORY */}
      {activeTab === 'history' && (
        <Card className="overflow-hidden">
          <CardHeader
            title="Billing History"
            subtitle="View, reprint, or download combined no-GST PDF receipts for any running bill"
            icon={<FileText className="w-4 h-4" />}
            action={
              <span className="font-mono tabular-nums text-xs font-semibold text-slate-500">
                {filteredHistoryInvoices.length} receipt(s)
              </span>
            }
          />

          {/* Search, Status & Date Filters */}
          <div className="px-4 sm:px-5 py-3.5 border-b border-slate-200 bg-slate-50/70 flex flex-col lg:flex-row lg:items-center gap-3">
            <div className="relative flex-1 min-w-[200px]">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <Input
                value={historySearch}
                onChange={(e) => setHistorySearch(e.target.value)}
                placeholder="Search receipt #, bill ID, order ID, table, or customer..."
                className="pl-9 text-sm"
                aria-label="Search billing history"
              />
            </div>

            <div className="flex flex-wrap sm:flex-nowrap items-center gap-2 shrink-0">
              <div className="w-36 shrink-0">
                <Select
                  aria-label="Filter by payment status"
                  value={historyStatusFilter}
                  onChange={(e) => setHistoryStatusFilter(e.target.value as 'ALL' | DisplayPaymentStatus)}
                  className="h-10 py-0 text-xs"
                >
                  <option value="ALL">All Statuses</option>
                  <option value="PAID">Paid</option>
                  <option value="PENDING">Pending</option>
                  <option value="PARTIAL">Partial</option>
                  <option value="REFUNDED">Refunded</option>
                  <option value="CANCELLED">Cancelled</option>
                </Select>
              </div>

              <div className="inline-flex items-center gap-1.5 shrink-0">
                <Calendar className="w-4 h-4 text-slate-400 shrink-0 hidden sm:block" />
                <div className="w-32 shrink-0">
                  <Select
                    aria-label="Filter by date range"
                    value={historyDatePreset}
                    onChange={(e) => setHistoryDatePreset(e.target.value as DateFilterPreset)}
                    className="h-10 py-0 text-xs"
                  >
                    <option value="ALL">All Dates</option>
                    <option value="TODAY">Today</option>
                    <option value="7D">Last 7 Days</option>
                    <option value="CUSTOM">Pick Date</option>
                  </Select>
                </div>
              </div>

              {historyDatePreset === 'CUSTOM' && (
                <div className="w-40 shrink-0">
                  <Input
                    type="date"
                    value={historyCustomDate}
                    onChange={(e) => setHistoryCustomDate(e.target.value)}
                    className="h-10 py-0 text-xs"
                    aria-label="Select invoice date"
                  />
                </div>
              )}
            </div>
          </div>

          {loading ? (
            <div className="p-6">
              <LoadingSkeleton rows={5} />
            </div>
          ) : filteredHistoryInvoices.length === 0 ? (
            <div className="p-8">
              <EmptyState
                icon={<FileText className="w-5 h-5" />}
                title="No matching receipts"
                description="Try clearing your search, payment status, or date filters."
              />
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm min-w-[820px]">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50/90 text-left text-xs font-semibold text-slate-500">
                    <th className="py-3 px-5">Receipt #</th>
                    <th className="py-3 px-4">Running Bill &amp; Orders</th>
                    <th className="py-3 px-4">Date &amp; Time</th>
                    <th className="py-3 px-4">Table</th>
                    <th className="py-3 px-4 text-right">Amount</th>
                    <th className="py-3 px-4">Method</th>
                    <th className="py-3 px-4">Status</th>
                    <th className="py-3 px-5 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredHistoryInvoices.map((inv) => {
                    const orderCodes = inv.orderCodes && inv.orderCodes.length > 0 ? inv.orderCodes : [inv.orderCode];
                    return (
                      <tr key={inv.runningBillId || inv.orderId} className="hover:bg-slate-50/70 transition-colors">
                        <td className="py-3.5 px-5 font-mono font-bold text-navy-900 whitespace-nowrap">
                          {inv.invoiceNumber}
                        </td>
                        <td className="py-3.5 px-4 text-xs text-slate-600">
                          {inv.runningBillId && (
                            <div className="font-mono font-semibold text-teal-800">
                              {inv.runningBillId}
                            </div>
                          )}
                          <div className="font-mono text-[11px] text-slate-500">
                            {orderCodes.join(', ')}
                          </div>
                        </td>
                        <td className="py-3.5 px-4 font-mono tabular-nums text-xs text-slate-500 whitespace-nowrap">
                          {new Date(inv.issuedAt).toLocaleString('en-IN')}
                        </td>
                        <td className="py-3.5 px-4 font-semibold text-slate-700 whitespace-nowrap">
                          Table {inv.tableNumber}
                        </td>
                        <td className="py-3.5 px-4 text-right font-mono tabular-nums font-bold text-navy-900 whitespace-nowrap">
                          {formatCurrency(inv.grandTotal, sym)}
                        </td>
                        <td className="py-3.5 px-4 text-xs font-medium text-slate-700 whitespace-nowrap">
                          {inv.paymentMethodLabel}
                        </td>
                        <td className="py-3.5 px-4 whitespace-nowrap">
                          <StatusBadge
                            tone={STATUS_BADGE_TONE[inv.paymentStatus]}
                            label={inv.paymentStatus}
                          />
                        </td>
                        <td className="py-3.5 px-5 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => openInvoiceModal(inv, false)}
                              aria-label={`View receipt ${inv.invoiceNumber}`}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-teal-800 bg-teal-50 hover:bg-teal-100 rounded-lg cursor-pointer"
                            >
                              <Eye className="w-3.5 h-3.5" />
                              <span>View</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => openInvoiceModal(inv, true)}
                              aria-label={`Print receipt ${inv.invoiceNumber}`}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-navy-900 bg-slate-100 hover:bg-slate-200 rounded-lg cursor-pointer"
                            >
                              <Printer className="w-3.5 h-3.5" />
                              <span>Print</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => downloadInvoicePdf(inv, printFormat)}
                              aria-label={`Download PDF receipt ${inv.invoiceNumber}`}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-navy-900 bg-slate-100 hover:bg-slate-200 rounded-lg cursor-pointer"
                            >
                              <Download className="w-3.5 h-3.5" />
                              <span>PDF</span>
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      )}

      {/* TAB 3: IMMUTABLE PAYMENTS LEDGER */}
      {activeTab === 'ledger' && (
        <Card className="overflow-hidden">
          <CardHeader
            title="Recorded Payments Ledger"
            subtitle="Immutable payment settlement history synced with the Payments sheet"
            icon={<CreditCard className="w-4 h-4" />}
            action={
              <span className="font-mono tabular-nums text-xs font-semibold text-slate-500">
                {payments.length} entries
              </span>
            }
          />
          {payments.length === 0 ? (
            <div className="p-6">
              <EmptyState
                icon={<Receipt className="w-5 h-5" />}
                title="No payments recorded yet"
                description="Settled transactions will appear here with method, reference, status, and timestamp."
              />
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm min-w-[780px]">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50/90 text-left text-xs font-semibold text-slate-500">
                    <th className="py-3 px-5">Running Bill / Order</th>
                    <th className="py-3 px-4">Table</th>
                    <th className="py-3 px-4">Method</th>
                    <th className="py-3 px-4">Status</th>
                    <th className="py-3 px-4">Reference / Reason</th>
                    <th className="py-3 px-4">Paid At</th>
                    <th className="py-3 px-5 text-right">Amount</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {payments.map((p) => {
                    const tableLabel =
                      p.tableNumber ||
                      (p.runningBillId ? billsById[p.runningBillId]?.tableNumber : '') ||
                      ordersById[p.orderId]?.tableNumber ||
                      '—';
                    return (
                      <tr key={p.id} className="hover:bg-slate-50/70 transition-colors">
                        <td className="py-3.5 px-5">
                          <div className="font-mono font-semibold text-navy-900">
                            {p.runningBillId || p.orderCode}
                          </div>
                          {p.runningBillId && p.orderCode && (
                            <div className="font-mono text-[11px] text-slate-500">
                              {p.orderCode}
                            </div>
                          )}
                        </td>
                        <td className="py-3.5 px-4 text-xs font-semibold text-slate-700 whitespace-nowrap">
                          Table {tableLabel}
                        </td>
                        <td className="py-3.5 px-4">
                          <StatusBadge tone={p.method === 'CASH' ? 'emerald' : 'teal'} label={p.method} />
                        </td>
                        <td className="py-3.5 px-4">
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
                        </td>
                        <td className="py-3.5 px-4 text-xs text-slate-600">
                          <div className="font-mono">{p.reference || '—'}</div>
                          {p.status === 'REJECTED' && p.rejectionReason && (
                            <div className="text-[11px] text-rose-700 mt-0.5">
                              Reason: {p.rejectionReason}
                            </div>
                          )}
                        </td>
                        <td className="py-3.5 px-4 font-mono tabular-nums text-xs text-slate-500 whitespace-nowrap">
                          {p.paidAt ? new Date(p.paidAt).toLocaleString('en-IN') : 'Awaiting confirmation'}
                        </td>
                        <td
                          className={`py-3.5 px-5 text-right font-mono tabular-nums font-bold ${
                            p.status === 'PAID'
                              ? 'text-emerald-700'
                              : p.status === 'PENDING'
                              ? 'text-amber-700'
                              : 'text-rose-700'
                          }`}
                        >
                          {formatCurrency(p.amount, sym)}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      )}

      {/* Professional Combined Receipt Preview / Print / PDF Modal */}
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
