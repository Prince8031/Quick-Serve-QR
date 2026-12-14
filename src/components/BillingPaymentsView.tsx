import React, { useEffect, useMemo, useState } from 'react';
import {
  Banknote,
  CheckCircle2,
  CreditCard,
  Printer,
  Receipt,
  RefreshCw,
  Search,
  Smartphone,
  SplitSquareVertical,
} from 'lucide-react';
import type { Order, PaymentMethod, PaymentRecord, RestaurantSettings } from '../types';
import { callBackend } from '../lib/apiClient';
import { formatCurrency, formatRelativeTime, resolveCurrencySymbol, roundMoney } from '../lib/domainRules';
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
  StatusBadge,
} from './ui';

interface BillingPaymentsViewProps {
  settings: RestaurantSettings;
  restaurantName?: string;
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

export function BillingPaymentsView({ settings, restaurantName }: BillingPaymentsViewProps) {
  const [orders, setOrders] = useState<Order[]>([]);
  const [payments, setPayments] = useState<PaymentRecord[]>([]);
  const [selectedOrderId, setSelectedOrderId] = useState<string>('');
  const [searchTerm, setSearchTerm] = useState<string>('');
  const [method, setMethod] = useState<PaymentMethod>('UPI');
  const [amountInput, setAmountInput] = useState<string>('');
  const [reference, setReference] = useState<string>('');
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [paymentAttemptKey, setPaymentAttemptKey] = useState(
    () => `pay_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`
  );

  const sym = resolveCurrencySymbol(settings.currencySymbol);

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
        o.tableNumber.toLowerCase().includes(q) ||
        o.customerName.toLowerCase().includes(q)
    );
  }, [openOrders, searchTerm]);

  const activeOrder = openOrders.find((o) => o.id === selectedOrderId) || openOrders[0] || null;

  const paidForActive = activeOrder
    ? payments
        .filter((p) => p.orderId === activeOrder.id && p.status === 'PAID')
        .reduce((s, p) => roundMoney(s + p.amount), 0)
    : 0;
  const remainingBalance = activeOrder ? roundMoney(activeOrder.grandTotal - paidForActive) : 0;

  const totalCollected = useMemo(
    () =>
      payments
        .filter((p) => p.status === 'PAID')
        .reduce((sum, p) => roundMoney(sum + p.amount), 0),
    [payments]
  );

  const totalOpenDue = useMemo(() => {
    return openOrders.reduce((sum, ord) => {
      const paid = payments
        .filter((p) => p.orderId === ord.id && p.status === 'PAID')
        .reduce((s, p) => roundMoney(s + p.amount), 0);
      return roundMoney(sum + Math.max(0, roundMoney(ord.grandTotal - paid)));
    }, 0);
  }, [openOrders, payments]);

  async function handleRecordPayment(e: React.FormEvent) {
    e.preventDefault();
    if (!activeOrder) return;
    setError('');
    setSuccess('');

    const payAmount = amountInput.trim() ? Number(amountInput) : remainingBalance;
    if (!Number.isFinite(payAmount) || payAmount <= 0 || payAmount > remainingBalance) {
      setError(
        `Payment amount must be between ${formatCurrency(0.01, sym)} and ${formatCurrency(remainingBalance, sym)}.`
      );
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
        idempotencyKey: paymentAttemptKey,
      });
      setReference('');
      setAmountInput('');
      rotatePaymentKey();
      setSuccess(
        res.duplicatePrevented
          ? `Duplicate payment prevented for ${activeOrder.orderCode}. Existing payment already recorded.`
          : res.fullyPaid
          ? `Recorded ${method} payment of ${formatCurrency(res.payment.amount, sym)} for ${activeOrder.orderCode}. Order settled & table freed.`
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
        subtitle="Server-validated invoices, partial or full settlement across Cash, UPI, Card, and Split tender."
        actions={
          <Button
            variant="secondary"
            onClick={loadBilling}
            leftIcon={<RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />}
          >
            Refresh Bills
          </Button>
        }
      />

      {/* Billing KPI Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <Card className="p-4">
          <div className="text-xs font-semibold text-slate-500 uppercase tracking-wider">Open Bills</div>
          <div className="mt-1.5 flex items-baseline justify-between gap-2">
            <span className="font-mono tabular-nums text-2xl font-bold text-navy-900">
              {openOrders.length}
            </span>
            <span className="text-xs text-slate-500">Awaiting checkout</span>
          </div>
        </Card>
        <Card className="p-4">
          <div className="text-xs font-semibold text-slate-500 uppercase tracking-wider">Outstanding Balance</div>
          <div className="mt-1.5 flex items-baseline justify-between gap-2">
            <span className="font-mono tabular-nums text-2xl font-bold text-amber-700">
              {formatCurrency(totalOpenDue, sym)}
            </span>
            <span className="text-xs text-slate-500">Across open tables</span>
          </div>
        </Card>
        <Card className="p-4">
          <div className="text-xs font-semibold text-slate-500 uppercase tracking-wider">Settled Ledger Total</div>
          <div className="mt-1.5 flex items-baseline justify-between gap-2">
            <span className="font-mono tabular-nums text-2xl font-bold text-teal-800">
              {formatCurrency(totalCollected, sym)}
            </span>
            <span className="font-mono tabular-nums text-xs text-slate-500">{payments.length} entries</span>
          </div>
        </Card>
      </div>

      {error && <AlertBanner tone="error" message={error} onDismiss={() => setError('')} />}
      {success && <AlertBanner tone="success" message={success} onDismiss={() => setSuccess('')} />}

      <div className="grid lg:grid-cols-12 gap-6 items-start">
        {/* Open Bills List */}
        <Card className="lg:col-span-5 overflow-hidden">
          <CardHeader
            title="Open Unpaid Orders"
            subtitle={`${openOrders.length} ${openOrders.length === 1 ? 'bill' : 'bills'} ready for settlement`}
            icon={<Receipt className="w-4 h-4" />}
          />
          {openOrders.length > 0 && (
            <div className="px-4 py-3 border-b border-slate-100 bg-slate-50/70">
              <div className="relative">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <Input
                  type="search"
                  aria-label="Search open bills"
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                  placeholder="Filter by order code, table, or guest..."
                  className="pl-9 py-2 text-xs"
                />
              </div>
            </div>
          )}

          {loading && orders.length === 0 ? (
            <div className="p-5">
              <LoadingSkeleton rows={3} heightClass="h-16" />
            </div>
          ) : openOrders.length === 0 ? (
            <div className="p-8 text-center space-y-2">
              <div className="w-11 h-11 rounded-xl bg-emerald-50 text-emerald-700 flex items-center justify-center mx-auto">
                <CheckCircle2 className="w-5 h-5" />
              </div>
              <p className="font-display text-sm font-bold text-navy-900">All orders are settled</p>
              <p className="text-xs text-slate-500 max-w-xs mx-auto">
                Unpaid table orders will appear here automatically as guests place QR orders.
              </p>
            </div>
          ) : filteredOpenOrders.length === 0 ? (
            <div className="p-8 text-center text-sm text-slate-500">
              No open bills match “{searchTerm}”.
            </div>
          ) : (
            <div className="divide-y divide-slate-100 max-h-[540px] overflow-y-auto">
              {filteredOpenOrders.map((order) => {
                const isSelected = activeOrder?.id === order.id;
                const ordPaid = payments
                  .filter((p) => p.orderId === order.id && p.status === 'PAID')
                  .reduce((s, p) => roundMoney(s + p.amount), 0);
                const ordDue = roundMoney(order.grandTotal - ordPaid);
                return (
                  <button
                    key={order.id}
                    type="button"
                    onClick={() => {
                      setSelectedOrderId(order.id);
                      setAmountInput('');
                      setError('');
                      rotatePaymentKey();
                    }}
                    className={`w-full text-left px-5 py-4 flex items-center justify-between gap-3 transition-colors cursor-pointer ${
                      isSelected ? 'bg-teal-50/80' : 'hover:bg-slate-50'
                    }`}
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="font-mono font-semibold text-sm text-navy-900">
                          {order.orderCode}
                        </span>
                        <span className="text-xs font-semibold text-teal-800">Table {order.tableNumber}</span>
                      </div>
                      <div className="text-xs text-slate-500 mt-0.5 truncate">
                        {order.customerName} · {order.status}
                        {order.paymentStatus === 'PARTIAL' ? ' · Partial paid' : ''}
                      </div>
                    </div>
                    <div className="text-right shrink-0">
                      <div className="font-mono tabular-nums font-bold text-sm text-navy-900">
                        {formatCurrency(ordDue, sym)}
                      </div>
                      {ordPaid > 0 && (
                        <div className="font-mono tabular-nums text-[11px] text-emerald-700">
                          Paid {formatCurrency(ordPaid, sym)}
                        </div>
                      )}
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </Card>

        {/* Active Invoice & Checkout Panel */}
        <Card className="lg:col-span-7 overflow-hidden">
          {!activeOrder ? (
            <div className="p-10 text-center text-sm text-slate-500">
              Select an open order from the left panel to review the itemized invoice and record payment.
            </div>
          ) : (
            <div>
              {/* Printable Invoice Section */}
              <div className="qs-print-target p-6 space-y-5">
                <div className="flex flex-wrap items-start justify-between gap-4 pb-5 border-b border-slate-200">
                  <div>
                    <div className="text-xs font-semibold uppercase tracking-wider text-teal-800">
                      {restaurantName || 'Quick Serve QR'} · Tax Invoice
                    </div>
                    <h2 className="font-display text-xl font-bold text-navy-900 mt-1">
                      Bill {activeOrder.orderCode} · Table {activeOrder.tableNumber}
                    </h2>
                    <p className="text-xs text-slate-500 mt-1">
                      Guest: <span className="font-medium text-slate-700">{activeOrder.customerName}</span> · Opened{' '}
                      {formatRelativeTime(activeOrder.createdAt)}
                    </p>
                  </div>
                  <div className="flex items-start gap-3">
                    <div className="text-right">
                      <div className="text-xs font-medium text-slate-500">Balance Due</div>
                      <div className="font-mono tabular-nums text-2xl font-bold text-teal-800">
                        {formatCurrency(remainingBalance, sym)}
                      </div>
                      <StatusBadge
                        tone={activeOrder.paymentStatus === 'PARTIAL' ? 'amber' : 'navy'}
                        label={activeOrder.paymentStatus}
                        className="mt-1"
                      />
                    </div>
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => window.print()}
                      aria-label="Print invoice"
                      className="print:hidden"
                      leftIcon={<Printer className="w-4 h-4" />}
                    >
                      Print
                    </Button>
                  </div>
                </div>

                {/* Line Items */}
                <div className="border border-slate-200/80 rounded-xl overflow-hidden">
                  <table className="w-full text-sm">
                    <thead>
                      <tr className="bg-slate-50 border-b border-slate-200 text-left text-xs font-semibold text-slate-500">
                        <th className="py-2.5 px-4">Item</th>
                        <th className="py-2.5 px-3 text-right">Qty</th>
                        <th className="py-2.5 px-3 text-right">Rate</th>
                        <th className="py-2.5 px-4 text-right">Amount</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {activeOrder.items.map((line) => (
                        <tr key={line.id}>
                          <td className="py-2.5 px-4 font-medium text-navy-900">{line.itemName}</td>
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
                    <span className="font-mono tabular-nums">{formatCurrency(activeOrder.subtotal, sym)}</span>
                  </div>
                  <div className="flex justify-between text-slate-600">
                    <span>Tax ({activeOrder.taxRate}%)</span>
                    <span className="font-mono tabular-nums">{formatCurrency(activeOrder.taxAmount, sym)}</span>
                  </div>
                  <div className="flex justify-between text-slate-600">
                    <span>Service Charge ({activeOrder.serviceChargeRate}%)</span>
                    <span className="font-mono tabular-nums">
                      {formatCurrency(activeOrder.serviceChargeAmount, sym)}
                    </span>
                  </div>
                  {paidForActive > 0 && (
                    <div className="flex justify-between text-emerald-700 font-medium">
                      <span>Amount Already Paid</span>
                      <span className="font-mono tabular-nums">-{formatCurrency(paidForActive, sym)}</span>
                    </div>
                  )}
                  <div className="flex justify-between font-bold text-navy-900 text-base pt-2.5 mt-1 border-t border-slate-200">
                    <span>Grand Total</span>
                    <span className="font-mono tabular-nums">{formatCurrency(activeOrder.grandTotal, sym)}</span>
                  </div>
                  {settings.receiptFooter && (
                    <p className="text-[11px] text-slate-500 pt-2 text-center border-t border-slate-200/70">
                      {settings.receiptFooter}
                    </p>
                  )}
                </div>
              </div>

              {/* Payment Capture Form */}
              <form
                onSubmit={handleRecordPayment}
                className="px-6 pb-6 pt-5 border-t border-slate-200 bg-slate-50/40 space-y-5 print:hidden"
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
                    <div className="flex items-center gap-2 pt-1">
                      <button
                        type="button"
                        onClick={() => {
                          setAmountInput(roundMoney(remainingBalance / 2).toFixed(2));
                          rotatePaymentKey();
                        }}
                        className="text-xs font-semibold text-teal-800 hover:text-teal-900 bg-teal-50 hover:bg-teal-100 px-2.5 py-1 rounded-md cursor-pointer"
                      >
                        50% Split ({formatCurrency(roundMoney(remainingBalance / 2), sym)})
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setAmountInput(remainingBalance.toFixed(2));
                          rotatePaymentKey();
                        }}
                        className="text-xs font-semibold text-navy-900 hover:bg-slate-200 bg-slate-100 px-2.5 py-1 rounded-md cursor-pointer"
                      >
                        Full Balance
                      </button>
                    </div>
                  </FormField>

                  <FormField
                    id="pay-ref"
                    label="Receipt / Transaction Ref"
                    hint="Optional"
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

      {/* Payment Ledger */}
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
              description="Settled transactions will appear here with method, reference, and timestamp."
            />
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/90 text-left text-xs font-semibold text-slate-500">
                  <th className="py-3 px-5">Order</th>
                  <th className="py-3 px-4">Method</th>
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
                    <td className="py-3.5 px-4 font-mono text-xs text-slate-600">{p.reference || '—'}</td>
                    <td className="py-3.5 px-4 font-mono tabular-nums text-xs text-slate-500 whitespace-nowrap">
                      {new Date(p.paidAt).toLocaleString()}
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
    </div>
  );
}
