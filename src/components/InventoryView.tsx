import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowDownUp,
  Boxes,
  History,
  Plus,
  RefreshCw,
  Search,
} from 'lucide-react';
import type { InventoryItem, RestaurantSettings, StockTransaction, StockTxType, UserRole } from '../types';
import { callBackend } from '../lib/apiClient';
import { canRolePerformAction, formatCurrency, resolveCurrencySymbol, roundMoney } from '../lib/domainRules';
import {
  AlertBanner,
  Button,
  Card,
  CardHeader,
  EmptyState,
  FormField,
  Input,
  LoadingSkeleton,
  ModalDialog,
  PageHeader,
  SegmentedTabs,
  Select,
  StatusBadge,
} from './ui';

interface InventoryViewProps {
  userRole: UserRole;
  settings: RestaurantSettings;
}

export function InventoryView({ userRole, settings }: InventoryViewProps) {
  const [items, setItems] = useState<InventoryItem[]>([]);
  const [txs, setTxs] = useState<StockTransaction[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [searchTerm, setSearchTerm] = useState('');
  const [stockFilter, setStockFilter] = useState<'ALL' | 'LOW'>('ALL');

  // Create modal
  const [showCreate, setShowCreate] = useState(false);
  const [sku, setSku] = useState('');
  const [name, setName] = useState('');
  const [unit, setUnit] = useState('pcs');
  const [currentStock, setCurrentStock] = useState('20');
  const [reorderLevel, setReorderLevel] = useState('10');
  const [unitCost, setUnitCost] = useState('120');
  const [supplier, setSupplier] = useState('');

  // Adjustment form
  const [adjustItemId, setAdjustItemId] = useState('');
  const [adjustType, setAdjustType] = useState<StockTxType>('IN');
  const [adjustQty, setAdjustQty] = useState('');
  const [adjustReason, setAdjustReason] = useState('');
  const [busy, setBusy] = useState(false);

  const canCreate = canRolePerformAction(userRole, ['OWNER', 'MANAGER']);
  const sym = resolveCurrencySymbol(settings.currencySymbol);

  async function loadInventory() {
    setLoading(true);
    setError('');
    try {
      const [invList, txList] = await Promise.all([
        callBackend<InventoryItem[]>('inventory.list'),
        callBackend<StockTransaction[]>('inventory.transactions'),
      ]);
      setItems(invList);
      setTxs(txList);
      if (!adjustItemId && invList.length > 0) setAdjustItemId(invList[0].id);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load inventory.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadInventory();
  }, []);

  const lowStockCount = useMemo(() => items.filter((i) => i.isLowStock).length, [items]);
  const totalValue = useMemo(
    () => items.reduce((sum, i) => roundMoney(sum + i.currentStock * i.unitCost), 0),
    [items]
  );

  const filteredItems = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return items.filter((inv) => {
      if (stockFilter === 'LOW' && !inv.isLowStock) return false;
      if (!q) return true;
      return (
        inv.name.toLowerCase().includes(q) ||
        inv.sku.toLowerCase().includes(q) ||
        inv.supplier.toLowerCase().includes(q)
      );
    });
  }, [items, searchTerm, stockFilter]);

  async function handleCreateItem(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    setSuccess('');
    if (sku.trim().length < 2 || name.trim().length < 2) {
      setError('SKU and item name are required.');
      return;
    }
    const safeStock = Number(currentStock);
    const safeReorder = Number(reorderLevel);
    const safeCost = Number(unitCost);
    if (!Number.isFinite(safeStock) || safeStock < 0 || !Number.isFinite(safeReorder) || safeReorder < 0 || !Number.isFinite(safeCost) || safeCost < 0) {
      setError('Stock level, reorder threshold, and unit cost cannot be negative.');
      return;
    }
    setBusy(true);
    try {
      const created = await callBackend<InventoryItem>('inventory.create', {
        sku: sku.trim(),
        name: name.trim(),
        unit: unit.trim() || 'pcs',
        currentStock: safeStock,
        reorderLevel: safeReorder,
        unitCost: safeCost,
        supplier: supplier.trim(),
      });
      setSku('');
      setName('');
      setSupplier('');
      setShowCreate(false);
      setSuccess(`Added ${created.name} (${created.sku}) to Inventory sheet.`);
      await loadInventory();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create inventory item.');
    } finally {
      setBusy(false);
    }
  }

  async function handleAdjust(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    setSuccess('');
    const qty = Number(adjustQty);
    if (!adjustItemId) {
      setError('Select an inventory item.');
      return;
    }
    if (!Number.isFinite(qty) || qty <= 0) {
      setError('Enter a positive quantity.');
      return;
    }
    setBusy(true);
    try {
      const res = await callBackend<{ item: InventoryItem; transaction: StockTransaction }>('inventory.adjust', {
        inventoryId: adjustItemId,
        type: adjustType,
        quantity: qty,
        reason: adjustReason.trim() || `${adjustType} stock update`,
      });
      setAdjustQty('');
      setAdjustReason('');
      setSuccess(
        `Updated ${res.item.name}: ${res.transaction.previousStock} → ${res.transaction.newStock} ${res.item.unit}.`
      );
      await loadInventory();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Stock adjustment failed.');
    } finally {
      setBusy(false);
    }
  }

  function txTone(type: StockTxType) {
    switch (type) {
      case 'IN':
        return 'emerald' as const;
      case 'WASTE':
        return 'rose' as const;
      case 'OUT':
        return 'amber' as const;
      default:
        return 'sky' as const;
    }
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Inventory & Stock Ledger"
        subtitle="Live ingredient balances, automatic order deductions, low-stock alerts, and audit movements."
        actions={
          <>
            <Button
              variant="secondary"
              onClick={loadInventory}
              leftIcon={<RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />}
            >
              Refresh
            </Button>
            {canCreate && (
              <Button onClick={() => setShowCreate(true)} leftIcon={<Plus className="w-4 h-4" />}>
                Add Stock SKU
              </Button>
            )}
          </>
        }
      />

      {/* Inventory KPI Summary */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <Card className="p-4">
          <div className="text-xs font-semibold text-slate-500 uppercase tracking-wider">Tracked SKUs</div>
          <div className="mt-1.5 flex items-baseline justify-between">
            <span className="font-mono tabular-nums text-2xl font-bold text-navy-900">{items.length}</span>
            <span className="text-xs text-slate-500">Active ingredients</span>
          </div>
        </Card>
        <Card className="p-4">
          <div className="text-xs font-semibold text-slate-500 uppercase tracking-wider">Low-Stock Alerts</div>
          <div className="mt-1.5 flex items-baseline justify-between">
            <span
              className={`font-mono tabular-nums text-2xl font-bold ${
                lowStockCount > 0 ? 'text-amber-700' : 'text-emerald-700'
              }`}
            >
              {lowStockCount}
            </span>
            <span className="text-xs text-slate-500">
              {lowStockCount > 0 ? 'At or below reorder' : 'All healthy'}
            </span>
          </div>
        </Card>
        <Card className="p-4">
          <div className="text-xs font-semibold text-slate-500 uppercase tracking-wider">Stock Valuation</div>
          <div className="mt-1.5 flex items-baseline justify-between">
            <span className="font-mono tabular-nums text-2xl font-bold text-teal-800">
              {formatCurrency(totalValue, sym)}
            </span>
            <span className="text-xs text-slate-500">Current on-hand value</span>
          </div>
        </Card>
      </div>

      {error && <AlertBanner tone="error" message={error} onDismiss={() => setError('')} />}
      {success && <AlertBanner tone="success" message={success} onDismiss={() => setSuccess('')} />}

      {/* Stock Movement Capture Card */}
      <Card>
        <CardHeader
          title="Log Stock Movement"
          subtitle="Record vendor restocks, kitchen usage, spoilage, or exact physical stock counts"
          icon={<ArrowDownUp className="w-4 h-4" />}
        />
        <form onSubmit={handleAdjust} className="p-4 sm:p-5 grid sm:grid-cols-12 gap-3.5 items-end">
          <FormField id="adj-item" label="Stock Item" className="sm:col-span-6 lg:col-span-4">
            <Select id="adj-item" value={adjustItemId} onChange={(e) => setAdjustItemId(e.target.value)}>
              {items.length === 0 && <option value="">No SKUs available</option>}
              {items.map((inv) => (
                <option key={inv.id} value={inv.id}>
                  {inv.name} ({inv.currentStock} {inv.unit})
                </option>
              ))}
            </Select>
          </FormField>

          <FormField id="adj-type" label="Movement Type" className="sm:col-span-3 lg:col-span-2">
            <Select
              id="adj-type"
              value={adjustType}
              onChange={(e) => setAdjustType(e.target.value as StockTxType)}
            >
              <option value="IN">Restock (IN)</option>
              <option value="OUT">Usage (OUT)</option>
              <option value="WASTE">Spoilage (WASTE)</option>
              <option value="ADJUSTMENT">Exact Count</option>
            </Select>
          </FormField>

          <FormField id="adj-qty" label="Quantity" className="sm:col-span-3 lg:col-span-2">
            <Input
              id="adj-qty"
              type="number"
              step="0.1"
              min="0.1"
              value={adjustQty}
              onChange={(e) => setAdjustQty(e.target.value)}
              placeholder="10"
              className="font-mono"
            />
          </FormField>

          <FormField id="adj-reason" label="Reason" className="sm:col-span-8 lg:col-span-2">
            <Input
              id="adj-reason"
              type="text"
              value={adjustReason}
              onChange={(e) => setAdjustReason(e.target.value)}
              placeholder="Vendor delivery"
            />
          </FormField>

          <div className="sm:col-span-4 lg:col-span-2">
            <Button
              type="submit"
              variant="navy"
              loading={busy}
              disabled={items.length === 0}
              className="w-full"
            >
              Log Movement
            </Button>
          </div>
        </form>
      </Card>

      {/* Current Stock Levels */}
      <Card className="overflow-hidden">
        <CardHeader
          title="Current Stock Levels"
          subtitle="Click any SKU to preselect it for quick movement entry above"
          icon={<Boxes className="w-4 h-4" />}
          action={
            <div className="flex flex-wrap items-center gap-2.5">
              <div className="relative w-full sm:w-auto">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <Input
                  type="search"
                  aria-label="Search inventory SKUs"
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                  placeholder="Search SKU or supplier..."
                  className="pl-8 py-1.5 text-base sm:text-xs w-full sm:w-48"
                />
              </div>
              <SegmentedTabs
                ariaLabel="Filter stock alerts"
                value={stockFilter}
                onChange={setStockFilter}
                options={[
                  { id: 'ALL', label: 'All SKUs', count: items.length },
                  { id: 'LOW', label: 'Low Stock', count: lowStockCount },
                ]}
              />
            </div>
          }
        />

        {loading && items.length === 0 ? (
          <div className="p-5">
            <LoadingSkeleton rows={4} heightClass="h-14" />
          </div>
        ) : filteredItems.length === 0 ? (
          <div className="p-6">
            <EmptyState
              icon={<Boxes className="w-5 h-5" />}
              title={items.length === 0 ? 'No inventory SKUs added yet' : 'No matching inventory items'}
              description={
                items.length === 0
                  ? 'Add a stock SKU to monitor balances, reorder alerts, and automatic order deductions.'
                  : 'Adjust your search query or filter tab to view other ingredients.'
              }
              action={
                items.length === 0 && canCreate ? (
                  <Button onClick={() => setShowCreate(true)} leftIcon={<Plus className="w-4 h-4" />}>
                    Add First SKU
                  </Button>
                ) : undefined
              }
            />
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/90 text-left text-xs font-semibold text-slate-500">
                  <th className="py-3 px-5">SKU &amp; Item</th>
                  <th className="py-3 px-4">Supplier</th>
                  <th className="py-3 px-4 text-right">Unit Cost</th>
                  <th className="py-3 px-4 text-right">Stock Value</th>
                  <th className="py-3 px-4 text-right">Reorder At</th>
                  <th className="py-3 px-5 text-right">On Hand</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredItems.map((inv) => {
                  const pct =
                    inv.reorderLevel > 0
                      ? Math.min(100, Math.round((inv.currentStock / (inv.reorderLevel * 2)) * 100))
                      : 100;
                  return (
                    <tr
                      key={inv.id}
                      onClick={() => setAdjustItemId(inv.id)}
                      className={`cursor-pointer transition-colors ${
                        adjustItemId === inv.id ? 'bg-teal-50/50' : 'hover:bg-slate-50/70'
                      }`}
                    >
                      <td className="py-3.5 px-5">
                        <div className="font-semibold text-navy-900 flex items-center gap-2">
                          {inv.isLowStock && <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />}
                          <span>{inv.name}</span>
                        </div>
                        <div className="font-mono text-xs text-slate-500 mt-0.5">{inv.sku}</div>
                      </td>
                      <td className="py-3.5 px-4 text-slate-600">{inv.supplier || '—'}</td>
                      <td className="py-3.5 px-4 text-right font-mono tabular-nums text-slate-700">
                        {formatCurrency(inv.unitCost, sym)}
                      </td>
                      <td className="py-3.5 px-4 text-right font-mono tabular-nums font-medium text-navy-900">
                        {formatCurrency(inv.currentStock * inv.unitCost, sym)}
                      </td>
                      <td className="py-3.5 px-4 text-right font-mono tabular-nums text-slate-600">
                        {inv.reorderLevel} {inv.unit}
                      </td>
                      <td className="py-3.5 px-5 text-right">
                        <div className="inline-flex flex-col items-end gap-1">
                          <div className="flex items-center gap-2">
                            <span className="font-mono tabular-nums font-bold text-navy-900">
                              {inv.currentStock} {inv.unit}
                            </span>
                            <StatusBadge
                              tone={inv.isLowStock ? 'amber' : 'emerald'}
                              label={inv.isLowStock ? 'Low' : 'Healthy'}
                            />
                          </div>
                          <div className="w-24 h-1.5 bg-slate-200 rounded-full overflow-hidden">
                            <div
                              className={`h-full rounded-full ${
                                inv.isLowStock ? 'bg-amber-500' : 'bg-teal-600'
                              }`}
                              style={{ width: `${Math.max(8, pct)}%` }}
                            />
                          </div>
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

      {/* Stock Transactions Ledger */}
      <Card className="overflow-hidden">
        <CardHeader
          title="Stock Transactions History"
          subtitle="Every restock, usage deduction, spoilage event, and count reconciliation"
          icon={<History className="w-4 h-4" />}
          action={
            <span className="font-mono tabular-nums text-xs font-semibold text-slate-500">
              {txs.length} logged
            </span>
          }
        />
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50/90 text-left text-xs font-semibold text-slate-500">
                <th className="py-3 px-5">Item</th>
                <th className="py-3 px-4">Type</th>
                <th className="py-3 px-4">Reason</th>
                <th className="py-3 px-4 text-right">Delta</th>
                <th className="py-3 px-5 text-right">Balance</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {loading && txs.length === 0 ? (
                <tr>
                  <td colSpan={5} className="py-8 px-5 text-center text-sm text-slate-500">
                    Loading stock movements...
                  </td>
                </tr>
              ) : txs.length === 0 ? (
                <tr>
                  <td colSpan={5} className="py-8 px-5 text-center text-sm text-slate-500">
                    No stock transactions logged yet. Restocks and automatic order deductions will appear here.
                  </td>
                </tr>
              ) : (
                txs.map((t) => (
                  <tr key={t.id} className="hover:bg-slate-50/70 transition-colors">
                    <td className="py-3 px-5 font-semibold text-navy-900">{t.itemName}</td>
                    <td className="py-3 px-4">
                      <StatusBadge tone={txTone(t.type)} label={t.type} />
                    </td>
                    <td className="py-3 px-4 text-slate-600">{t.reason}</td>
                    <td
                      className={`py-3 px-4 text-right font-mono tabular-nums font-semibold ${
                        t.quantityChange >= 0 ? 'text-emerald-700' : 'text-rose-700'
                      }`}
                    >
                      {t.quantityChange >= 0 ? `+${t.quantityChange}` : t.quantityChange}
                    </td>
                    <td className="py-3 px-5 text-right font-mono tabular-nums text-slate-700">
                      {t.previousStock} → <span className="font-semibold text-navy-900">{t.newStock}</span>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </Card>

      {/* Add Stock SKU Modal */}
      <ModalDialog
        open={showCreate && canCreate}
        title="Add Stock SKU"
        subtitle="Create a new ingredient record in the Inventory sheet."
        onClose={() => setShowCreate(false)}
      >
        <form onSubmit={handleCreateItem} className="space-y-4">
          <div className="grid sm:grid-cols-3 gap-4">
            <FormField id="inv-sku" label="SKU Code" required>
              <Input
                id="inv-sku"
                type="text"
                value={sku}
                onChange={(e) => setSku(e.target.value)}
                placeholder="ING-401"
                className="font-mono"
              />
            </FormField>
            <FormField id="inv-name" label="Ingredient Name" required className="sm:col-span-2">
              <Input
                id="inv-name"
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Basmati Rice (25kg Sack)"
              />
            </FormField>
          </div>

          <div className="grid sm:grid-cols-2 gap-4">
            <FormField id="inv-unit" label="Unit of Measure" required>
              <Input
                id="inv-unit"
                type="text"
                value={unit}
                onChange={(e) => setUnit(e.target.value)}
                placeholder="kg / pcs / tins / L"
              />
            </FormField>
            <FormField id="inv-supplier" label="Supplier Name" hint="Optional">
              <Input
                id="inv-supplier"
                type="text"
                value={supplier}
                onChange={(e) => setSupplier(e.target.value)}
                placeholder="Fresh Farms Wholesale"
              />
            </FormField>
          </div>

          <div className="grid sm:grid-cols-3 gap-4">
            <FormField id="inv-stock" label="Opening Stock">
              <Input
                id="inv-stock"
                type="number"
                min="0"
                step="0.1"
                value={currentStock}
                onChange={(e) => setCurrentStock(e.target.value)}
                className="font-mono"
              />
            </FormField>
            <FormField id="inv-reorder" label="Reorder Alert At">
              <Input
                id="inv-reorder"
                type="number"
                min="0"
                step="0.1"
                value={reorderLevel}
                onChange={(e) => setReorderLevel(e.target.value)}
                className="font-mono"
              />
            </FormField>
            <FormField id="inv-cost" label={`Unit Cost (${sym})`}>
              <Input
                id="inv-cost"
                type="number"
                step="0.01"
                min="0"
                value={unitCost}
                onChange={(e) => setUnitCost(e.target.value)}
                className="font-mono"
              />
            </FormField>
          </div>

          <div className="flex flex-wrap items-center justify-end gap-2.5 pt-3 border-t border-slate-200">
            <Button variant="secondary" onClick={() => setShowCreate(false)}>
              Cancel
            </Button>
            <Button type="submit" loading={busy}>
              Save Stock SKU
            </Button>
          </div>
        </form>
      </ModalDialog>
    </div>
  );
}
