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
} from 'lucide-react';
import type {
  Order,
  PaymentMethod,
  PaymentRecord,
  Restaurant,
  RestaurantSettings,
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
  buildInvoiceNumber,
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
  const [payments, setPayments] = useState<PaymentRecord[]>([]);
  const [selectedOrderId, setSelectedOrderId] = useState<string>('');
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

  const sym = resolveCurrencySymbol(settings.currencySymbol, restaurant?.currency);
  const effectiveRestaurant: Partial<Restaurant> = useMemo(
    () => ({
      name: restaurant?.name || restaurantName || 'Quick Serve QR',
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
      const [ordList, payList] = await Promise.all([
        callBackend<Order[]>('orders.list', { status: 'ALL' }),
        callBackend<PaymentRecord[]>('payments.list'),
      ]);
      setOrders(ordList);
      setPayments(payList);
      const open = ordList.filter((o) => o.paymentStatus !== 'PAID' && o.status !== 'CANCELLED');
      if (open.length > 0 && !open.some((o) => o.id === selectedOrderId)) {
        setSelectedOrderId(open[0].id);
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

  const allInvoices = useMemo(
    () =>
      [...orders]
        .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
        .map((ord) => buildInvoiceData(ord, payments, effectiveRestaurant, settings)),
    [orders, payments, effectiveRestaurant, settings]
  );

  const openOrders = useMemo(
    () => orders.filter((o) => o.paymentStatus !== 'PAID' && o.status !== 'CANCELLED'),
    [orders]
  );

  const filteredOpenOrders = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    if (!q) return openOrders;
    return openOrders.filter(
      (o) =>
        o.orderCode.toLowerCase().includes(q) ||
        buildInvoiceNumber(o).toLowerCase().includes(q) ||
        o.tableNumber.toLowerCase().includes(q) ||
        o.customerName.toLowerCase().includes(q)
    );
  }, [openOrders, searchTerm]);

  const activeOrder = openOrders.find((o) => o.id === selectedOrderId) || openOrders[0] || null;
  const activeInvoice = useMemo(
    () => (activeOrder ? buildInvoiceData(activeOrder, payments, effectiveRestaurant, settings) : null),
    [activeOrder, payments, effectiveRestaurant, settings]
  );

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
      allInvoices
        .filter((inv) => inv.paymentStatus === 'PENDING' || inv.paymentStatus === 'PARTIAL')
        .reduce((sum, inv) => roundMoney(sum + inv.balanceDue), 0),
    [allInvoices]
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
        const hay = `${inv.invoiceNumber} ${inv.orderCode} ${inv.tableNumber} ${inv.customerName} ${inv.paymentMethodLabel}`.toLowerCase();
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
    if (!activeOrder) return;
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
        orderId: activeOrder.id,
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
          ? `Duplicate payment prevented for ${activeOrder.orderCode}. Existing payment already recorded.`
          : res.fullyPaid
          ? `Recorded ${method} payment of ${formatCurrency(res.payment.amount, sym)} for ${buildInvoiceNumber(activeOrder)}. Order settled & table freed.`
          : `Recorded partial ${method} payment of ${formatCurrency(res.payment.amount, sym)}. Remaining balance: ${formatCurrency(res.remainingBalance, sym)}.`
      );
      await loadBilling();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Payment recording failed.');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Billing & Payments"
        subtitle="Invoices, verified payment settlement, A4/80mm/58mm printing, PDF export, and billing history synced with Google Sheets."
        actions={
          <div className="flex items-center gap-2 shrink-0">
            <div className="w-36 shrink-0">
              <Select
                aria-label="Default invoice print size"
                value={printFormat}
                onChange={(e) => setPrintFormat(e.target.value as InvoicePaperFormat)}
                className="!py-1 !px-3 h-9 !text-xs leading-normal"
              >
                <option value="A4">A4 Invoice</option>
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
            {openOrders.length}
          </div>
          <div className="text-xs text-slate-500 mt-0.5">Awaiting checkout</div>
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
          <div className="text-xs font-semibold text-slate-500 uppercase tracking-wider">Paid Invoices</div>
          <div className="mt-1.5 font-mono tabular-nums text-2xl font-bold text-emerald-700">
            {paidInvoicesCount}
          </div>
          <div className="text-xs text-slate-500 mt-0.5">of {allInvoices.length} total orders</div>
        </Card>
      </div>

      <SegmentedTabs
        ariaLabel="Billing sections"
        value={activeTab}
        onChange={setActiveTab}
        options={[
          { id: 'checkout', label: 'Open Bills & Checkout', count: openOrders.length },
          { id: 'history', label: 'Billing History', count: allInvoices.length },
          { id: 'ledger', label: 'Payments Ledger', count: payments.length },
        ]}
      />

      {error && <AlertBanner tone="error" message={error} onDismiss={() => setError('')} />}
      {success && <AlertBanner tone="success" message={success} onDismiss={() => setSuccess('')} />}

      {/* TAB 1: OPEN BILLS & CHECKOUT */}
      {activeTab === 'checkout' && (
        <div className="grid lg:grid-cols-12 gap-6 items-start">
          {/* Open Bills Selector */}
          <Card className="lg:col-span-5 overflow-hidden">
            <CardHeader
              title="Open Unpaid Bills"
              subtitle="Invoice number, order ID, table, customer & balance"
              icon={<Receipt className="w-4 h-4" />}
            />
            <div className="px-4 py-3 border-b border-slate-100 bg-slate-50/50">
              <div className="relative">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <Input
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                  placeholder="Search invoice, order, table, or guest..."
                  className="pl-9 text-sm"
                  aria-label="Filter open bills"
                />
              </div>
            </div>

            {loading ? (
              <div className="p-5">
                <LoadingSkeleton rows={4} />
              </div>
            ) : filteredOpenOrders.length === 0 ? (
              <div className="p-6">
                <EmptyState
                  icon={<CheckCircle2 className="w-5 h-5" />}
                  title="All bills settled"
                  description="No unpaid orders match your search. View completed bills inside Billing History."
                  action={
                    <Button variant="secondary" size="sm" onClick={() => setActiveTab('history')}>
                      Open Billing History
                    </Button>
                  }
                />
              </div>
            ) : (
              <div className="divide-y divide-slate-100 max-h-[560px] overflow-y-auto">
                {filteredOpenOrders.map((ord) => {
                  const inv = buildInvoiceData(ord, payments, effectiveRestaurant, settings);
                  const selected = activeOrder?.id === ord.id;
                  return (
                    <button
                      key={ord.id}
                      type="button"
                      onClick={() => {
                        setSelectedOrderId(ord.id);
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
                              {inv.invoiceNumber}
                            </span>
                            <span className="text-[11px] font-mono text-slate-500">
                              · {ord.orderCode}
                            </span>
                          </div>
                          <div className="text-xs font-semibold text-teal-800 mt-0.5">
                            Table {ord.tableNumber}
                            {ord.customerName ? ` · ${ord.customerName}` : ''}
                          </div>
                          <div className="text-[11px] text-slate-500 mt-0.5">
                            {new Date(ord.createdAt).toLocaleString('en-IN')}
                          </div>
                        </div>
                        <div className="text-right shrink-0">
                          <div className="font-mono tabular-nums text-sm font-bold text-navy-900">
                            {formatCurrency(inv.balanceDue, sym)}
                          </div>
                          <StatusBadge
                            tone={STATUS_BADGE_TONE[inv.paymentStatus]}
                            label={inv.paymentStatus}
                            className="mt-1"
                          />
                        </div>
                      </div>
                      <div className="flex items-center justify-between gap-2 mt-1.5 text-[11px] text-slate-500">
                        <span>Method: {inv.paymentMethodLabel}</span>
                        <span>Total: {formatCurrency(inv.grandTotal, sym)}</span>
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </Card>

          {/* Active Invoice & Payment Settlement Panel */}
          <Card className="lg:col-span-7 overflow-hidden">
            {!activeInvoice || !activeOrder ? (
              <div className="p-10 text-center text-sm text-slate-500">
                Select an open order from the left panel to review its invoice, print, download PDF, or record verified payment.
              </div>
            ) : (
              <div>
                <div className="p-4 sm:p-6 space-y-5">
                  <div className="flex flex-wrap items-start justify-between gap-4 pb-4 border-b border-slate-200">
                    <div>
                      <div className="text-xs font-semibold uppercase tracking-wider text-teal-800">
                        {effectiveRestaurant.name} · Tax Invoice
                      </div>
                      <h2 className="font-display text-xl font-bold text-navy-900 mt-1">
                        {activeInvoice.invoiceNumber} · Table {activeInvoice.tableNumber}
                      </h2>
                      <p className="text-xs text-slate-500 mt-1">
                        Order <span className="font-mono font-semibold text-slate-700">{activeInvoice.orderCode}</span>
                        {activeInvoice.customerName ? ` · Guest: ${activeInvoice.customerName}` : ''}
                        {' · '}Opened {formatRelativeTime(activeOrder.createdAt)}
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
                      View Invoice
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

                  {/* Line Items Table */}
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
                            <td className="py-2.5 px-4 font-medium text-navy-900">{line.name}</td>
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

                  {/* Totals Breakdown */}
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
                    {(activeInvoice.taxAmount > 0 || activeInvoice.taxRate > 0) && (
                      <div className="flex justify-between text-slate-600">
                        <span>Tax / GST ({activeInvoice.taxRate}%)</span>
                        <span className="font-mono tabular-nums">{formatCurrency(activeInvoice.taxAmount, sym)}</span>
                      </div>
                    )}
                    {(activeInvoice.serviceChargeAmount > 0 || activeInvoice.serviceChargeRate > 0) && (
                      <div className="flex justify-between text-slate-600">
                        <span>Service Charge ({activeInvoice.serviceChargeRate}%)</span>
                        <span className="font-mono tabular-nums">
                          {formatCurrency(activeInvoice.serviceChargeAmount, sym)}
                        </span>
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
                      I confirm this <strong>{method}</strong> payment has been verified and received before marking{' '}
                      <strong>{activeInvoice.invoiceNumber}</strong> as paid.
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
            subtitle="View, reprint, or download PDF invoices for any past or active order"
            icon={<FileText className="w-4 h-4" />}
            action={
              <span className="font-mono tabular-nums text-xs font-semibold text-slate-500">
                {filteredHistoryInvoices.length} invoice(s)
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
                placeholder="Search invoice #, order ID, table, or customer..."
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
                title="No matching invoices"
                description="Try clearing your search, payment status, or date filters."
              />
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm min-w-[780px]">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50/90 text-left text-xs font-semibold text-slate-500">
                    <th className="py-3 px-5">Invoice #</th>
                    <th className="py-3 px-4">Order ID</th>
                    <th className="py-3 px-4">Date &amp; Time</th>
                    <th className="py-3 px-4">Table</th>
                    <th className="py-3 px-4 text-right">Amount</th>
                    <th className="py-3 px-4">Method</th>
                    <th className="py-3 px-4">Status</th>
                    <th className="py-3 px-5 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredHistoryInvoices.map((inv) => (
                    <tr key={inv.orderId} className="hover:bg-slate-50/70 transition-colors">
                      <td className="py-3.5 px-5 font-mono font-bold text-navy-900 whitespace-nowrap">
                        {inv.invoiceNumber}
                      </td>
                      <td className="py-3.5 px-4 font-mono text-xs text-slate-600 whitespace-nowrap">
                        {inv.orderCode}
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
                            aria-label={`View invoice ${inv.invoiceNumber}`}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-teal-800 bg-teal-50 hover:bg-teal-100 rounded-lg cursor-pointer"
                          >
                            <Eye className="w-3.5 h-3.5" />
                            <span>View</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => openInvoiceModal(inv, true)}
                            aria-label={`Print invoice ${inv.invoiceNumber}`}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-navy-900 bg-slate-100 hover:bg-slate-200 rounded-lg cursor-pointer"
                          >
                            <Printer className="w-3.5 h-3.5" />
                            <span>Print</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => downloadInvoicePdf(inv, printFormat)}
                            aria-label={`Download PDF invoice ${inv.invoiceNumber}`}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-navy-900 bg-slate-100 hover:bg-slate-200 rounded-lg cursor-pointer"
                          >
                            <Download className="w-3.5 h-3.5" />
                            <span>PDF</span>
                          </button>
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
              <table className="w-full text-sm min-w-[640px]">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50/90 text-left text-xs font-semibold text-slate-500">
                    <th className="py-3 px-5">Order</th>
                    <th className="py-3 px-4">Method</th>
                    <th className="py-3 px-4">Status</th>
                    <th className="py-3 px-4">Reference</th>
                    <th className="py-3 px-4">Paid At</th>
                    <th className="py-3 px-5 text-right">Amount</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {payments.map((p) => (
                    <tr key={p.id} className="hover:bg-slate-50/70 transition-colors">
                      <td className="py-3.5 px-5 font-mono font-semibold text-navy-900">{p.orderCode}</td>
                      <td className="py-3.5 px-4">
                        <StatusBadge tone="teal" label={p.method} />
                      </td>
                      <td className="py-3.5 px-4">
                        <StatusBadge tone={p.status === 'PAID' ? 'emerald' : 'rose'} label={p.status} />
                      </td>
                      <td className="py-3.5 px-4 font-mono text-xs text-slate-600">{p.reference || '—'}</td>
                      <td className="py-3.5 px-4 font-mono tabular-nums text-xs text-slate-500 whitespace-nowrap">
                        {new Date(p.paidAt).toLocaleString('en-IN')}
                      </td>
                      <td className="py-3.5 px-5 text-right font-mono tabular-nums font-bold text-emerald-700">
                        {formatCurrency(p.amount, sym)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      )}

      {/* Professional Invoice Preview / Print / PDF Modal */}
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
