import React, { useEffect, useMemo, useState } from 'react';
import QRCode from 'qrcode';
import {
  CheckCircle2,
  Copy,
  Download,
  ExternalLink,
  Eye,
  Plus,
  Printer,
  QrCode,
  RefreshCw,
  ShieldAlert,
  Trash2,
  Users,
} from 'lucide-react';
import type { RestaurantTable, TableStatus, UserRole } from '../types';
import { callBackend, getConfiguredAppsScriptUrl, setSavedRestaurantQrToken } from '../lib/apiClient';
import { buildCustomerQrLink, canRolePerformAction } from '../lib/domainRules';
import { QrCodeGraphic } from './QrCodeGraphic';
import { ConfirmDialog } from './ConfirmDialog';
import {
  AlertBanner,
  Button,
  Card,
  EmptyState,
  FormField,
  Input,
  ModalDialog,
  PageHeader,
  SegmentedTabs,
  Select,
  StatusBadge,
  type StatusTone,
} from './ui';

interface TablesQrViewProps {
  userRole: UserRole;
  restaurantName: string;
  mode?: 'tables' | 'qr';
  onOpenCustomerQr: (qrToken: string) => void;
  onOpenQrSection?: () => void;
  onOpenSetup?: () => void;
}

const TABLE_STATUS_TONE: Record<TableStatus, StatusTone> = {
  AVAILABLE: 'emerald',
  OCCUPIED: 'teal',
  RESERVED: 'amber',
  BILL_REQUESTED: 'rose',
};

const TABLE_STATUS_LABEL: Record<TableStatus, string> = {
  AVAILABLE: 'Available',
  OCCUPIED: 'Occupied',
  RESERVED: 'Reserved',
  BILL_REQUESTED: 'Bill Requested',
};

export function TablesQrView({
  userRole,
  restaurantName,
  mode = 'qr',
  onOpenCustomerQr,
  onOpenQrSection,
  onOpenSetup,
}: TablesQrViewProps) {
  const [tables, setTables] = useState<RestaurantTable[]>([]);
  const [statusFilter, setStatusFilter] = useState<'ALL' | TableStatus>('ALL');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const [showAddModal, setShowAddModal] = useState(false);
  const [tableNumber, setTableNumber] = useState('');
  const [label, setLabel] = useState('');
  const [capacity, setCapacity] = useState('4');
  const [zone, setZone] = useState('Main Dining');
  const [saving, setSaving] = useState(false);

  const [viewTable, setViewTable] = useState<RestaurantTable | null>(null);
  const [printTable, setPrintTable] = useState<RestaurantTable | null>(null);
  const [pendingRotateTable, setPendingRotateTable] = useState<RestaurantTable | null>(null);
  const [pendingDeleteTable, setPendingDeleteTable] = useState<RestaurantTable | null>(null);
  const [confirmBusy, setConfirmBusy] = useState(false);

  const canManage = canRolePerformAction(userRole, ['OWNER', 'MANAGER']);
  const appsScriptUrl = getConfiguredAppsScriptUrl();
  const currentOriginUrl =
    typeof window !== 'undefined' ? window.location.origin + window.location.pathname : '';
  const sampleLink = buildCustomerQrLink('sample_token', { appsScriptUrl, currentOriginUrl });

  async function loadTables() {
    setLoading(true);
    setError('');
    try {
      const list = await callBackend<RestaurantTable[]>('tables.list');
      setTables(list);
      const firstActive = list.find((t) => t.isActive && t.qrToken);
      if (firstActive) {
        setSavedRestaurantQrToken(firstActive.qrToken);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load tables.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    if (mode === 'qr' && !canManage) {
      setLoading(false);
      return;
    }
    loadTables();
  }, [canManage, mode]);

  function buildQrLink(token: string) {
    return buildCustomerQrLink(token, { appsScriptUrl, currentOriginUrl });
  }

  async function handleCreateTable(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    setNotice('');
    if (!tableNumber.trim()) {
      setError('Table number is required.');
      return;
    }
    setSaving(true);
    try {
      const created = await callBackend<RestaurantTable>('tables.create', {
        tableNumber: tableNumber.trim(),
        label: label.trim() || `Table ${tableNumber.trim()}`,
        capacity: Number(capacity) || 4,
        zone: zone.trim() || 'Main Dining',
      });
      setTables((prev) => [...prev, created]);
      setTableNumber('');
      setLabel('');
      setShowAddModal(false);
      setNotice(`Created ${created.tableNumber} with unique QR token.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not create table.');
    } finally {
      setSaving(false);
    }
  }

  async function handleStatusChange(table: RestaurantTable, status: TableStatus) {
    setError('');
    try {
      const updated = await callBackend<RestaurantTable>('tables.update', { id: table.id, status });
      setTables((prev) => prev.map((t) => (t.id === updated.id ? updated : t)));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update table status.');
    }
  }

  async function handleConfirmRegenerateQr() {
    if (!pendingRotateTable) return;
    setError('');
    setNotice('');
    setConfirmBusy(true);
    try {
      const updated = await callBackend<RestaurantTable>('tables.regenerateQr', {
        id: pendingRotateTable.id,
      });
      setTables((prev) => prev.map((t) => (t.id === updated.id ? updated : t)));
      setNotice(
        `Rotated QR token for ${pendingRotateTable.tableNumber}. Previous QR links are now invalidated.`
      );
      setPendingRotateTable(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not regenerate QR token.');
    } finally {
      setConfirmBusy(false);
    }
  }

  async function handleConfirmDeleteTable() {
    if (!pendingDeleteTable) return;
    setError('');
    setConfirmBusy(true);
    try {
      await callBackend('tables.delete', { id: pendingDeleteTable.id });
      setTables((prev) => prev.filter((t) => t.id !== pendingDeleteTable.id));
      setNotice(`Deleted table ${pendingDeleteTable.tableNumber}.`);
      setPendingDeleteTable(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not delete table.');
      setPendingDeleteTable(null);
    } finally {
      setConfirmBusy(false);
    }
  }

  async function handleCopyUrl(token: string, tableNum: string) {
    const link = buildQrLink(token);
    try {
      await navigator.clipboard.writeText(link.url);
      setNotice(
        `Copied ${link.isPublicMobileSafe ? 'public mobile' : 'preview'} QR ordering link for ${tableNum}.`
      );
    } catch {
      setNotice(`QR URL for ${tableNum}: ${link.url}`);
    }
  }

  async function handleDownloadQrPng(tbl: RestaurantTable) {
    const link = buildQrLink(tbl.qrToken);
    try {
      const dataUrl = await QRCode.toDataURL(link.url, {
        width: 800,
        margin: 2,
        color: { dark: '#0b172a', light: '#ffffff' },
      });
      const a = document.createElement('a');
      a.href = dataUrl;
      a.download = `${restaurantName.replace(/\s+/g, '_')}_Table_${tbl.tableNumber}_QR.png`;
      a.click();
      setNotice(`Downloaded high-resolution QR PNG for Table ${tbl.tableNumber}.`);
    } catch {
      setError('Could not generate downloadable QR PNG.');
    }
  }

  const counts = useMemo(
    () => ({
      AVAILABLE: tables.filter((t) => t.status === 'AVAILABLE').length,
      OCCUPIED: tables.filter((t) => t.status === 'OCCUPIED').length,
      RESERVED: tables.filter((t) => t.status === 'RESERVED').length,
      BILL_REQUESTED: tables.filter((t) => t.status === 'BILL_REQUESTED').length,
    }),
    [tables]
  );

  const visibleTables = useMemo(
    () => (statusFilter === 'ALL' ? tables : tables.filter((t) => t.status === statusFilter)),
    [tables, statusFilter]
  );

  if (mode === 'qr' && !canManage) {
    return (
      <div className="space-y-6">
        <PageHeader
          title="Table QR Codes"
          subtitle="Restricted administrative section"
        />
        <EmptyState
          icon={<ShieldAlert className="w-6 h-6 text-rose-600" />}
          title="Admin Access Required"
          description="Only authorized restaurant Owners and Managers can view, download, print, or manage table QR codes."
        />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title={mode === 'tables' ? 'Tables' : 'Table QR Codes'}
        subtitle={
          mode === 'tables'
            ? 'Monitor table numbers, seating capacity, dining zones, availability, and QR status'
            : `Dedicated QR code management for ${restaurantName} — view, download, or print scannable table QRs`
        }
        actions={
          <>
            <Button
              variant="secondary"
              size="sm"
              loading={loading}
              leftIcon={<RefreshCw className="w-3.5 h-3.5" />}
              onClick={loadTables}
            >
              Refresh
            </Button>
            {canManage && (
              <Button
                variant="primary"
                size="md"
                leftIcon={<Plus className="w-4 h-4" />}
                onClick={() => setShowAddModal(true)}
              >
                Add Table
              </Button>
            )}
          </>
        }
      />

      {/* Floor Status Summary Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <Card className="p-4">
          <div className="text-xs font-semibold text-slate-500">Available</div>
          <div className="font-mono tabular-nums text-2xl font-bold text-emerald-700 mt-1">
            {counts.AVAILABLE}
          </div>
        </Card>
        <Card className="p-4">
          <div className="text-xs font-semibold text-slate-500">Occupied</div>
          <div className="font-mono tabular-nums text-2xl font-bold text-teal-700 mt-1">
            {counts.OCCUPIED}
          </div>
        </Card>
        <Card className="p-4">
          <div className="text-xs font-semibold text-slate-500">Reserved</div>
          <div className="font-mono tabular-nums text-2xl font-bold text-amber-700 mt-1">
            {counts.RESERVED}
          </div>
        </Card>
        <Card className="p-4">
          <div className="text-xs font-semibold text-slate-500">Bill Requested</div>
          <div className="font-mono tabular-nums text-2xl font-bold text-rose-600 mt-1">
            {counts.BILL_REQUESTED}
          </div>
        </Card>
      </div>

      {/* Public Mobile QR Routing Status (admin QR Codes view only) */}
      {mode === 'qr' && (
        sampleLink.isPublicMobileSafe ? (
          <AlertBanner
            tone="success"
            title="Public Mobile QR Links Active"
            message="Scannable QR codes point directly to your deployed Google Apps Script customer portal — guests can order on any phone while Google Sheets and Staff Login remain protected."
          />
        ) : (
          <AlertBanner
            tone="warning"
            title="Connect Live Apps Script URL Before Printing Table QRs"
            message="QR links currently point to your private preview host. Save your deployed Apps Script /exec URL in Backend Setup so printed QRs open directly on customer mobile devices."
            action={
              onOpenSetup && (
                <Button variant="secondary" size="sm" onClick={onOpenSetup}>
                  Configure Endpoint
                </Button>
              )
            }
          />
        )
      )}

      {error && <AlertBanner tone="error" message={error} onDismiss={() => setError('')} />}
      {notice && <AlertBanner tone="success" message={notice} onDismiss={() => setNotice('')} />}

      <SegmentedTabs
        ariaLabel="Filter tables by status"
        value={statusFilter}
        onChange={setStatusFilter}
        options={[
          { id: 'ALL', label: 'All Tables', count: tables.length },
          { id: 'AVAILABLE', label: 'Available', count: counts.AVAILABLE },
          { id: 'OCCUPIED', label: 'Occupied', count: counts.OCCUPIED },
          { id: 'RESERVED', label: 'Reserved', count: counts.RESERVED },
          { id: 'BILL_REQUESTED', label: 'Bill Requested', count: counts.BILL_REQUESTED },
        ]}
      />

      {loading ? (
        <div className="grid md:grid-cols-2 xl:grid-cols-3 gap-5">
          {[1, 2, 3].map((n) => (
            <div key={n} className="h-56 bg-white border border-slate-200 rounded-2xl animate-pulse" />
          ))}
        </div>
      ) : visibleTables.length === 0 ? (
        <EmptyState
          icon={<QrCode className="w-5 h-5" />}
          title="No tables match this filter"
          description="Add a dining table to track floor availability and generate a unique QR code for guests."
          action={
            canManage ? (
              <Button variant="primary" size="sm" leftIcon={<Plus className="w-4 h-4" />} onClick={() => setShowAddModal(true)}>
                Add Table
              </Button>
            ) : undefined
          }
        />
      ) : mode === 'tables' ? (
        <div className="grid sm:grid-cols-2 xl:grid-cols-3 gap-5">
          {visibleTables.map((tbl) => (
            <Card key={tbl.id} className="p-5 flex flex-col justify-between gap-4">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <div className="font-mono text-xs font-semibold text-teal-700">
                    Table {tbl.tableNumber}
                  </div>
                  <h2 className="font-display text-lg font-bold text-navy-900 truncate mt-0.5">
                    {tbl.label}
                  </h2>
                  <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 mt-1">
                    <span>{tbl.zone}</span>
                    <span aria-hidden="true">·</span>
                    <span className="inline-flex items-center gap-1 font-mono tabular-nums">
                      <Users className="w-3.5 h-3.5" />
                      {tbl.capacity} seats
                    </span>
                  </div>
                </div>
                <StatusBadge
                  tone={TABLE_STATUS_TONE[tbl.status]}
                  label={TABLE_STATUS_LABEL[tbl.status]}
                />
              </div>

              <div className="flex items-center justify-between gap-3 py-3 border-y border-slate-100 text-xs">
                <span className="text-slate-500 font-medium">QR Availability</span>
                <span className={`font-semibold ${tbl.isActive ? 'text-emerald-700' : 'text-slate-400'}`}>
                  {tbl.isActive
                    ? canManage && tbl.qrToken
                      ? 'Active · Ready'
                      : 'Active (Admin Managed)'
                    : 'Inactive'}
                </span>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <div className="flex-1 min-w-[140px]">
                  <Select
                    aria-label={`Status for table ${tbl.tableNumber}`}
                    value={tbl.status}
                    onChange={(e) => handleStatusChange(tbl, e.target.value as TableStatus)}
                    className="py-2 text-base sm:text-xs"
                  >
                    <option value="AVAILABLE">Available</option>
                    <option value="OCCUPIED">Occupied</option>
                    <option value="RESERVED">Reserved</option>
                    <option value="BILL_REQUESTED">Bill Requested</option>
                  </Select>
                </div>
                {canManage && onOpenQrSection && (
                  <Button
                    variant="subtle"
                    size="sm"
                    leftIcon={<QrCode className="w-3.5 h-3.5" />}
                    onClick={onOpenQrSection}
                    className="min-h-[40px] sm:min-h-0"
                  >
                    QR Codes
                  </Button>
                )}
                {canManage && (
                  <button
                    type="button"
                    onClick={() => setPendingDeleteTable(tbl)}
                    aria-label={`Delete table ${tbl.tableNumber}`}
                    className="min-w-[40px] min-h-[40px] flex items-center justify-center text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-lg transition-colors cursor-pointer"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                )}
              </div>
            </Card>
          ))}
        </div>
      ) : (
        <div className="grid md:grid-cols-2 xl:grid-cols-3 gap-5">
          {visibleTables.map((tbl) => {
            const qrLink = buildQrLink(tbl.qrToken);
            return (
              <Card key={tbl.id} className="p-5 flex flex-col justify-between gap-4">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="text-[11px] font-semibold text-teal-700 tracking-wide truncate">
                      {restaurantName}
                    </div>
                    <h2 className="font-display text-lg font-bold text-navy-900 truncate mt-0.5">
                      Table {tbl.tableNumber} · {tbl.label}
                    </h2>
                    <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 mt-1">
                      <span>{tbl.zone}</span>
                      <span aria-hidden="true">·</span>
                      <span className="inline-flex items-center gap-1 font-mono tabular-nums">
                        <Users className="w-3 h-3" />
                        {tbl.capacity} seats
                      </span>
                    </div>
                  </div>

                  <StatusBadge
                    tone={TABLE_STATUS_TONE[tbl.status]}
                    label={TABLE_STATUS_LABEL[tbl.status]}
                  />
                </div>

                <div className="flex flex-col min-[380px]:flex-row items-center min-[380px]:items-start gap-4 py-3 border-y border-slate-100">
                  <div className="shrink-0">
                    <QrCodeGraphic value={qrLink.url} size={118} label={`Table ${tbl.tableNumber}`} />
                  </div>
                  <div className="min-w-0 w-full flex-1 space-y-2.5">
                    <div className="space-y-1">
                      <div className="text-[11px] font-semibold text-slate-500">
                        {qrLink.isPublicMobileSafe ? 'Public Mobile QR' : 'Preview QR'}
                      </div>
                      <Select
                        aria-label={`Status for table ${tbl.tableNumber}`}
                        value={tbl.status}
                        onChange={(e) => handleStatusChange(tbl, e.target.value as TableStatus)}
                        className="py-1.5 text-base sm:text-xs"
                      >
                        <option value="AVAILABLE">Available</option>
                        <option value="OCCUPIED">Occupied</option>
                        <option value="RESERVED">Reserved</option>
                        <option value="BILL_REQUESTED">Bill Requested</option>
                      </Select>
                    </div>

                    <div className="grid grid-cols-2 gap-2">
                      <button
                        type="button"
                        onClick={() => handleDownloadQrPng(tbl)}
                        aria-label={`Download QR for table ${tbl.tableNumber}`}
                        className="inline-flex items-center justify-center gap-1.5 px-2.5 min-h-[40px] sm:min-h-[34px] text-xs font-semibold text-navy-900 bg-slate-100 hover:bg-slate-200 border border-slate-200/80 rounded-lg transition-colors cursor-pointer"
                      >
                        <Download className="w-3.5 h-3.5 shrink-0" />
                        <span>Download</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setPrintTable(tbl)}
                        aria-label={`Print QR for table ${tbl.tableNumber}`}
                        className="inline-flex items-center justify-center gap-1.5 px-2.5 min-h-[40px] sm:min-h-[34px] text-xs font-semibold text-navy-900 bg-slate-100 hover:bg-slate-200 border border-slate-200/80 rounded-lg transition-colors cursor-pointer"
                      >
                        <Printer className="w-3.5 h-3.5 shrink-0" />
                        <span>Print</span>
                      </button>
                    </div>

                    <div className="flex flex-wrap items-center gap-3 text-xs">
                      <button
                        type="button"
                        onClick={() => handleCopyUrl(tbl.qrToken, tbl.tableNumber)}
                        className="inline-flex items-center gap-1 font-medium text-slate-600 hover:text-teal-700 cursor-pointer min-h-[34px] sm:min-h-0"
                      >
                        <Copy className="w-3.5 h-3.5" />
                        <span>Copy URL</span>
                      </button>
                      {canManage && (
                        <button
                          type="button"
                          onClick={() => setPendingRotateTable(tbl)}
                          className="inline-flex items-center gap-1 font-medium text-slate-600 hover:text-teal-700 cursor-pointer min-h-[34px] sm:min-h-0"
                        >
                          <RefreshCw className="w-3.5 h-3.5" />
                          <span>Rotate</span>
                        </button>
                      )}
                    </div>
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2">
                  {qrLink.isPublicMobileSafe ? (
                    <>
                      <a
                        href={qrLink.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="flex-1 inline-flex items-center justify-center gap-1.5 min-h-[40px] sm:min-h-[36px] px-3 text-xs font-semibold text-white bg-teal-700 hover:bg-teal-800 rounded-lg transition-colors whitespace-nowrap"
                      >
                        <ExternalLink className="w-3.5 h-3.5" />
                        <span>Open Table Menu</span>
                      </a>
                      <Button
                        variant="secondary"
                        size="sm"
                        onClick={() => setViewTable(tbl)}
                      >
                        View QR
                      </Button>
                    </>
                  ) : (
                    <Button
                      variant="primary"
                      size="sm"
                      leftIcon={<Eye className="w-3.5 h-3.5" />}
                      onClick={() => setViewTable(tbl)}
                      className="flex-1 min-h-[40px] sm:min-h-0"
                    >
                      View QR
                    </Button>
                  )}

                  {canManage && (
                    <button
                      type="button"
                      onClick={() => setPendingDeleteTable(tbl)}
                      aria-label={`Delete table ${tbl.tableNumber}`}
                      className="min-w-[40px] min-h-[40px] flex items-center justify-center text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-lg transition-colors cursor-pointer"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  )}
                </div>
              </Card>
            );
          })}
        </div>
      )}

      {/* Add Table Modal */}
      <ModalDialog
        open={showAddModal && canManage}
        title="Add Dining Table"
        subtitle="Creates a table record and generates a unique server-validated QR ordering token"
        maxWidthClass="max-w-lg"
        onClose={() => setShowAddModal(false)}
      >
        <form onSubmit={handleCreateTable} className="space-y-4">
          <div className="grid sm:grid-cols-2 gap-4">
            <FormField id="tbl-num" label="Table Number" required>
              <Input
                id="tbl-num"
                type="text"
                value={tableNumber}
                onChange={(e) => setTableNumber(e.target.value)}
                placeholder="T5"
              />
            </FormField>
            <FormField id="tbl-cap" label="Seating Capacity">
              <Input
                id="tbl-cap"
                type="number"
                min="1"
                max="30"
                value={capacity}
                onChange={(e) => setCapacity(e.target.value)}
                className="font-mono"
              />
            </FormField>
          </div>
          <div className="grid sm:grid-cols-2 gap-4">
            <FormField id="tbl-label" label="Table Label">
              <Input
                id="tbl-label"
                type="text"
                value={label}
                onChange={(e) => setLabel(e.target.value)}
                placeholder="Garden Corner"
              />
            </FormField>
            <FormField id="tbl-zone" label="Dining Zone">
              <Input
                id="tbl-zone"
                type="text"
                value={zone}
                onChange={(e) => setZone(e.target.value)}
                placeholder="Main Dining"
              />
            </FormField>
          </div>
          <div className="flex justify-end gap-2.5 pt-3 border-t border-slate-200">
            <Button variant="secondary" size="md" onClick={() => setShowAddModal(false)}>
              Cancel
            </Button>
            <Button type="submit" variant="primary" size="md" loading={saving}>
              Create Table &amp; Generate QR
            </Button>
          </div>
        </form>
      </ModalDialog>

      {/* View QR Modal */}
      <ModalDialog
        open={Boolean(viewTable)}
        title={viewTable ? `Table ${viewTable.tableNumber} QR Code` : 'View QR'}
        subtitle={viewTable ? `${viewTable.label} · ${viewTable.zone} · ${viewTable.capacity} seats` : undefined}
        maxWidthClass="max-w-md"
        onClose={() => setViewTable(null)}
      >
        {viewTable && (() => {
          const viewLink = buildQrLink(viewTable.qrToken);
          return (
            <div className="space-y-5">
              <div className="bg-slate-50 border border-slate-200 rounded-2xl p-5 sm:p-6 text-center space-y-3">
                <div className="text-xs font-semibold tracking-wide text-teal-700">
                  {viewLink.isPublicMobileSafe ? 'PUBLIC CUSTOMER QR ORDERING' : 'PREVIEW TABLE QR'}
                </div>
                <div className="flex justify-center py-1 max-w-full overflow-hidden">
                  <QrCodeGraphic
                    value={viewLink.url}
                    size={210}
                    label={`Table ${viewTable.tableNumber}`}
                  />
                </div>
                <div className="font-display text-xl font-bold text-navy-900">
                  Table {viewTable.tableNumber}
                </div>
                <div className="text-[11px] font-mono text-slate-500 break-all bg-white border border-slate-200 rounded-lg px-3 py-2">
                  {viewLink.url}
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-end gap-2">
                <Button
                  variant="secondary"
                  size="sm"
                  leftIcon={<Download className="w-3.5 h-3.5" />}
                  onClick={() => handleDownloadQrPng(viewTable)}
                >
                  Download QR
                </Button>
                <Button
                  variant="secondary"
                  size="sm"
                  leftIcon={<Printer className="w-3.5 h-3.5" />}
                  onClick={() => {
                    const target = viewTable;
                    setViewTable(null);
                    setPrintTable(target);
                  }}
                >
                  Print QR
                </Button>
                {viewLink.isPublicMobileSafe ? (
                  <a
                    href={viewLink.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center justify-center gap-1.5 min-h-[36px] px-3 text-xs font-semibold text-white bg-teal-700 hover:bg-teal-800 rounded-lg transition-colors whitespace-nowrap"
                  >
                    <ExternalLink className="w-3.5 h-3.5" />
                    <span>Open Table Menu</span>
                  </a>
                ) : (
                  <Button
                    variant="primary"
                    size="sm"
                    leftIcon={<ExternalLink className="w-3.5 h-3.5" />}
                    onClick={() => {
                      const tok = viewTable.qrToken;
                      setViewTable(null);
                      onOpenCustomerQr(tok);
                    }}
                  >
                    Open Table Menu
                  </Button>
                )}
              </div>
            </div>
          );
        })()}
      </ModalDialog>

      {/* Printable Table Tent QR Modal */}
      <ModalDialog
        open={Boolean(printTable)}
        title={printTable ? `Print QR Tent — Table ${printTable.tableNumber}` : 'Print QR'}
        subtitle="Ready for tabletop stands and laminated cards"
        maxWidthClass="max-w-md"
        onClose={() => setPrintTable(null)}
      >
        {printTable && (
          <div className="space-y-5">
            <div className="qs-print-target bg-white border-2 border-navy-900 rounded-2xl p-5 sm:p-8 text-center space-y-4">
              <div className="space-y-1">
                <div className="text-xs font-semibold tracking-wide text-teal-700">
                  SCAN TO VIEW MENU &amp; ORDER
                </div>
                <div className="font-display text-2xl font-bold text-navy-900">{restaurantName}</div>
              </div>
              <div className="flex justify-center py-2 max-w-full overflow-hidden">
                <QrCodeGraphic
                  value={buildQrLink(printTable.qrToken).url}
                  size={196}
                  label={`Table ${printTable.tableNumber}`}
                />
              </div>
              <div className="space-y-0.5 pt-2 border-t border-slate-200">
                <div className="font-display text-xl font-bold text-navy-900">
                  Table {printTable.tableNumber}
                </div>
                <div className="text-xs text-slate-500">
                  {printTable.label} · {printTable.zone}
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-end gap-2.5">
              <Button
                variant="secondary"
                size="md"
                leftIcon={<Download className="w-4 h-4" />}
                onClick={() => handleDownloadQrPng(printTable)}
              >
                Download PNG
              </Button>
              <Button
                variant="primary"
                size="md"
                leftIcon={<Printer className="w-4 h-4" />}
                onClick={() => window.print()}
              >
                Print Card
              </Button>
            </div>
          </div>
        )}
      </ModalDialog>

      <ConfirmDialog
        open={Boolean(pendingRotateTable)}
        title="Rotate Table QR Token?"
        description={
          pendingRotateTable
            ? `Generating a new QR token for ${pendingRotateTable.tableNumber} will immediately invalidate any previously printed or shared QR codes for this table.`
            : ''
        }
        confirmLabel="Rotate QR Token"
        tone="primary"
        busy={confirmBusy}
        onConfirm={handleConfirmRegenerateQr}
        onCancel={() => setPendingRotateTable(null)}
      />

      <ConfirmDialog
        open={Boolean(pendingDeleteTable)}
        title="Delete Table?"
        description={
          pendingDeleteTable
            ? `Permanently delete ${pendingDeleteTable.tableNumber} (${pendingDeleteTable.label}) and disable its QR link? Tables with open unpaid orders cannot be deleted.`
            : ''
        }
        confirmLabel="Delete Table"
        busy={confirmBusy}
        onConfirm={handleConfirmDeleteTable}
        onCancel={() => setPendingDeleteTable(null)}
      />
    </div>
  );
}
