import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { Download, Printer, QrCode, X } from 'lucide-react';
import { formatCurrency } from '../lib/domainRules';
import {
  downloadInvoicePdf,
  type InvoiceData,
  type InvoicePaperFormat,
  validateInvoiceIntegrity,
} from '../lib/invoiceUtils';
import { AlertBanner, Button } from './ui';

interface InvoiceModalProps {
  invoice: InvoiceData | null;
  initialFormat?: InvoicePaperFormat;
  autoPrint?: boolean;
  onClose: () => void;
}

const FORMAT_OPTIONS: Array<{ id: InvoicePaperFormat; label: string; widthNote: string }> = [
  { id: 'A4', label: 'A4 Invoice', widthNote: '210 mm standard sheet' },
  { id: 'THERMAL_80', label: '80mm Thermal', widthNote: 'Standard POS roll' },
  { id: 'THERMAL_58', label: '58mm Thermal', widthNote: 'Compact POS roll' },
];

export function InvoiceModal({
  invoice,
  initialFormat = 'A4',
  autoPrint = false,
  onClose,
}: InvoiceModalProps) {
  const [format, setFormat] = useState<InvoicePaperFormat>(initialFormat);

  useEffect(() => {
    setFormat(initialFormat);
  }, [initialFormat, invoice?.invoiceNumber]);

  useEffect(() => {
    if (!invoice) return;
    document.body.classList.add('qs-printing-invoice');
    function onKey(e: KeyboardEvent) {
      if (e.key === 'Escape') onClose();
    }
    window.addEventListener('keydown', onKey);
    return () => {
      document.body.classList.remove('qs-printing-invoice');
      window.removeEventListener('keydown', onKey);
    };
  }, [invoice, onClose]);

  useEffect(() => {
    if (!invoice || !autoPrint) return;
    const t = window.setTimeout(() => {
      window.print();
    }, 220);
    return () => window.clearTimeout(t);
  }, [invoice, autoPrint]);

  if (!invoice) return null;

  const sym = invoice.currencySymbol;
  const validation = validateInvoiceIntegrity(invoice);
  const paperWidthClass =
    format === 'A4'
      ? 'max-w-[720px] p-6 sm:p-10 text-sm'
      : format === 'THERMAL_80'
      ? 'max-w-[320px] p-4 text-[12px] font-mono'
      : 'max-w-[235px] p-3 text-[10.5px] font-mono';
  const printFormatClass =
    format === 'A4'
      ? 'qs-print-a4'
      : format === 'THERMAL_80'
      ? 'qs-print-80mm'
      : 'qs-print-58mm';
  const pageRule =
    format === 'A4'
      ? '@page { size: A4 portrait; margin: 12mm; }'
      : format === 'THERMAL_80'
      ? '@page { size: 80mm auto; margin: 3mm; }'
      : '@page { size: 58mm auto; margin: 2mm; }';

  return createPortal(
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-5 bg-navy-950/65 backdrop-blur-[2px] qs-invoice-portal qs-invoice-overlay"
      role="dialog"
      aria-modal="true"
      aria-label={`Invoice ${invoice.invoiceNumber}`}
    >
      {/* Dynamic @page rule scoped strictly to active invoice format */}
      <style>{`@media print { ${pageRule} }`}</style>

      <div className="bg-white border border-slate-200 rounded-2xl shadow-2xl w-full max-w-4xl max-h-[92vh] flex flex-col overflow-hidden qs-invoice-shell">
        {/* Non-printable Action Bar */}
        <div className="print:hidden px-4 sm:px-6 py-3.5 border-b border-slate-200 bg-slate-50 flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0">
            <h2 className="font-display text-base font-bold text-navy-900 truncate">
              Invoice Preview · {invoice.invoiceNumber}
            </h2>
            <p className="text-xs text-slate-500">
              {FORMAT_OPTIONS.find((f) => f.id === format)?.widthNote} · Clean black-and-white print layout
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex items-center bg-white border border-slate-200 rounded-lg p-0.5 gap-0.5" role="group" aria-label="Invoice paper size">
              {FORMAT_OPTIONS.map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setFormat(opt.id)}
                  className={`px-2.5 py-1.5 text-xs font-semibold rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                    format === opt.id
                      ? 'bg-teal-700 text-white'
                      : 'text-slate-600 hover:bg-slate-100'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>

            <Button
              variant="secondary"
              size="sm"
              leftIcon={<Download className="w-3.5 h-3.5" />}
              onClick={() => downloadInvoicePdf(invoice, format)}
            >
              Download PDF
            </Button>
            <Button
              variant="primary"
              size="sm"
              leftIcon={<Printer className="w-3.5 h-3.5" />}
              onClick={() => window.print()}
            >
              Print Bill
            </Button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close invoice preview"
              className="p-2 text-slate-500 hover:text-navy-900 hover:bg-slate-200/70 rounded-lg cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {!validation.valid && (
          <div className="print:hidden px-6 pt-3">
            <AlertBanner
              tone="warning"
              title="Invoice Check Notice"
              message={validation.issues.join(' ')}
            />
          </div>
        )}

        {/* Printable Invoice Preview Canvas */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-6 bg-slate-100/80 qs-invoice-scroll">
          <article
            data-invoice-format={format}
            className={`qs-print-target ${printFormatClass} mx-auto bg-white text-black border border-slate-300 shadow-sm ${paperWidthClass}`}
          >
            {/* Centered Restaurant Branding */}
            <header className="text-center pb-3 border-b-2 border-black break-inside-avoid">
              <div className="inline-flex items-center justify-center w-9 h-9 rounded-lg border-2 border-black mb-2">
                <QrCode className="w-5 h-5 text-black" />
              </div>
              <h1 className={format === 'A4' ? 'text-2xl font-bold tracking-tight uppercase' : 'text-sm font-bold uppercase leading-tight'}>
                {invoice.restaurantName}
              </h1>
              {invoice.restaurantAddress && (
                <p className="text-black/80 mt-0.5 leading-snug">{invoice.restaurantAddress}</p>
              )}
              {invoice.restaurantPhone && (
                <p className="text-black/80 mt-0.5">Tel: {invoice.restaurantPhone}</p>
              )}
              <div className={`font-bold tracking-widest uppercase mt-2 ${format === 'A4' ? 'text-xs' : 'text-[10px]'}`}>
                Tax Invoice / Bill Receipt
              </div>
            </header>

            {/* Invoice Metadata */}
            <section className="py-3 border-b border-dashed border-black space-y-1">
              <div className="flex justify-between gap-2">
                <span className="font-semibold">Invoice No:</span>
                <span className="font-mono tabular-nums text-right">{invoice.invoiceNumber}</span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="font-semibold">Order No:</span>
                <span className="font-mono tabular-nums text-right">{invoice.orderCode}</span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="font-semibold">Table:</span>
                <span className="text-right font-semibold">Table {invoice.tableNumber}</span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="font-semibold">Date &amp; Time:</span>
                <span className="text-right tabular-nums">
                  {new Date(invoice.issuedAt).toLocaleString('en-IN')}
                </span>
              </div>
              {invoice.customerName && invoice.customerName !== 'Table Guest' && (
                <div className="flex justify-between gap-2">
                  <span className="font-semibold">Customer:</span>
                  <span className="text-right truncate">{invoice.customerName}</span>
                </div>
              )}
            </section>

            {/* Itemized Billing Table */}
            <section className="py-3 border-b border-dashed border-black">
              <table className="w-full border-collapse">
                <thead>
                  <tr className="border-b border-black text-left">
                    <th className="py-1 pr-2 font-bold">Item</th>
                    <th className="py-1 px-1 text-right font-bold whitespace-nowrap">Qty</th>
                    <th className="py-1 px-1 text-right font-bold whitespace-nowrap">Rate</th>
                    <th className="py-1 pl-1 text-right font-bold whitespace-nowrap">Total</th>
                  </tr>
                </thead>
                <tbody>
                  {invoice.items.map((line) => (
                    <tr key={line.id} className="border-b border-black/15 align-top break-inside-avoid">
                      <td className="py-1.5 pr-2 font-medium break-words">
                        {line.name}
                        {line.notes && (
                          <div className="text-[10px] opacity-75 italic">{line.notes}</div>
                        )}
                      </td>
                      <td className="py-1.5 px-1 text-right tabular-nums whitespace-nowrap">
                        {line.quantity}
                      </td>
                      <td className="py-1.5 px-1 text-right tabular-nums whitespace-nowrap">
                        {formatCurrency(line.unitPrice, sym)}
                      </td>
                      <td className="py-1.5 pl-1 text-right tabular-nums font-semibold whitespace-nowrap">
                        {formatCurrency(line.lineTotal, sym)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </section>

            {/* Totals Breakdown */}
            <section className="py-3 border-b-2 border-black space-y-1 break-inside-avoid">
              <div className="flex justify-between gap-2">
                <span>Subtotal</span>
                <span className="tabular-nums font-mono">{formatCurrency(invoice.subtotal, sym)}</span>
              </div>
              {invoice.discountAmount > 0 && (
                <div className="flex justify-between gap-2">
                  <span>Discount</span>
                  <span className="tabular-nums font-mono">-{formatCurrency(invoice.discountAmount, sym)}</span>
                </div>
              )}
              {(invoice.taxAmount > 0 || invoice.taxRate > 0) && (
                <div className="flex justify-between gap-2">
                  <span>Tax / GST ({invoice.taxRate}%)</span>
                  <span className="tabular-nums font-mono">{formatCurrency(invoice.taxAmount, sym)}</span>
                </div>
              )}
              {(invoice.serviceChargeAmount > 0 || invoice.serviceChargeRate > 0) && (
                <div className="flex justify-between gap-2">
                  <span>Service Charge ({invoice.serviceChargeRate}%)</span>
                  <span className="tabular-nums font-mono">
                    {formatCurrency(invoice.serviceChargeAmount, sym)}
                  </span>
                </div>
              )}
              <div className={`flex justify-between gap-2 font-bold pt-2 mt-1 border-t border-black ${format === 'A4' ? 'text-lg' : 'text-sm'}`}>
                <span>Grand Total</span>
                <span className="tabular-nums font-mono">{formatCurrency(invoice.grandTotal, sym)}</span>
              </div>
            </section>

            {/* Payment Details */}
            <section className="py-3 border-b border-dashed border-black space-y-1 break-inside-avoid">
              <div className="flex justify-between gap-2">
                <span className="font-semibold">Payment Method:</span>
                <span className="text-right font-semibold">{invoice.paymentMethodLabel}</span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="font-semibold">Payment Status:</span>
                <span className="text-right font-bold uppercase">{invoice.paymentStatus}</span>
              </div>
              {invoice.paidAmount > 0 && (
                <div className="flex justify-between gap-2">
                  <span>Amount Paid:</span>
                  <span className="tabular-nums font-mono">{formatCurrency(invoice.paidAmount, sym)}</span>
                </div>
              )}
              {invoice.balanceDue > 0 && (
                <div className="flex justify-between gap-2 font-bold">
                  <span>Balance Due:</span>
                  <span className="tabular-nums font-mono">{formatCurrency(invoice.balanceDue, sym)}</span>
                </div>
              )}
              {invoice.paymentReference && (
                <div className="flex justify-between gap-2">
                  <span>Transaction Ref:</span>
                  <span className="font-mono text-right break-all">{invoice.paymentReference}</span>
                </div>
              )}
            </section>

            {/* Thank You Footer */}
            <footer className="pt-3 text-center space-y-1 break-inside-avoid">
              <p className="font-medium leading-snug">{invoice.footerMessage}</p>
              <p className="text-[10px] opacity-75">Please retain this receipt for your records.</p>
              <p className="text-[10px] opacity-70 pt-1">Powered by Quick Serve QR</p>
            </footer>
          </article>
        </div>
      </div>
    </div>,
    document.body
  );
}
