import React, { useEffect, useMemo, useState } from 'react';
import {
  Eye,
  EyeOff,
  RefreshCw,
  Search,
  Settings2,
  Shield,
  SlidersHorizontal,
  UserPlus,
  Users,
} from 'lucide-react';
import type { AuditLogEntry, RestaurantSettings, StaffMember, UserRole } from '../types';
import { callBackend } from '../lib/apiClient';
import { resolveCurrencySymbol } from '../lib/domainRules';
import { ConfirmDialog } from './ConfirmDialog';
import {
  AlertBanner,
  Button,
  Card,
  CardHeader,
  EmptyState,
  FormField,
  Input,
  ModalDialog,
  PageHeader,
  SegmentedTabs,
  Select,
  StatusBadge,
} from './ui';

interface TeamSettingsAuditViewProps {
  userRole: UserRole;
  currentUserId: string;
  settings: RestaurantSettings;
  onSettingsUpdated: (next: RestaurantSettings) => void;
  initialTab?: 'staff' | 'settings' | 'audit';
}

function roleBadgeTone(role: UserRole) {
  switch (role) {
    case 'OWNER':
    case 'SUPER_ADMIN':
      return 'navy' as const;
    case 'MANAGER':
      return 'teal' as const;
    case 'CASHIER':
      return 'sky' as const;
    case 'KITCHEN':
      return 'amber' as const;
    default:
      return 'slate' as const;
  }
}

export function TeamSettingsAuditView({
  userRole,
  currentUserId,
  settings,
  onSettingsUpdated,
  initialTab = 'staff',
}: TeamSettingsAuditViewProps) {
  const [subTab, setSubTab] = useState<'staff' | 'settings' | 'audit'>(initialTab);
  useEffect(() => {
    setSubTab(initialTab);
  }, [initialTab]);
  const [staff, setStaff] = useState<StaffMember[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLogEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [pendingDeactivate, setPendingDeactivate] = useState<StaffMember | null>(null);
  const [togglingStaff, setTogglingStaff] = useState(false);

  const [staffSearch, setStaffSearch] = useState('');
  const [showAddStaff, setShowAddStaff] = useState(false);
  const [showStaffPassword, setShowStaffPassword] = useState(false);

  const [auditSearch, setAuditSearch] = useState('');
  const [auditRoleFilter, setAuditRoleFilter] = useState<string>('ALL');

  const isOwner = userRole === 'OWNER' || userRole === 'SUPER_ADMIN';

  // Staff create form
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [role, setRole] = useState<UserRole>('KITCHEN');
  const [shift, setShift] = useState('DAY');
  const [saving, setSaving] = useState(false);

  // Settings form
  const [taxRate, setTaxRate] = useState(String(settings.taxRatePercent));
  const [serviceRate, setServiceRate] = useState(String(settings.serviceChargePercent));
  const [currencySymbol, setCurrencySymbol] = useState(
    resolveCurrencySymbol(settings.currencySymbol)
  );
  const [autoConfirm, setAutoConfirm] = useState(settings.autoConfirmOrders);
  const [kitchenAlert, setKitchenAlert] = useState(String(settings.kitchenAlertMinutes));
  const [receiptFooter, setReceiptFooter] = useState(settings.receiptFooter);

  useEffect(() => {
    setTaxRate(String(settings.taxRatePercent));
    setServiceRate(String(settings.serviceChargePercent));
    setCurrencySymbol(resolveCurrencySymbol(settings.currencySymbol));
    setAutoConfirm(settings.autoConfirmOrders);
    setKitchenAlert(String(settings.kitchenAlertMinutes));
    setReceiptFooter(settings.receiptFooter);
  }, [settings]);

  async function loadAll() {
    setLoading(true);
    setError('');
    try {
      const [staffList, logs] = await Promise.all([
        callBackend<StaffMember[]>('staff.list'),
        callBackend<AuditLogEntry[]>('audit.list'),
      ]);
      setStaff(staffList);
      setAuditLogs(logs);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load admin records.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadAll();
  }, []);

  const filteredStaff = useMemo(() => {
    const q = staffSearch.trim().toLowerCase();
    if (!q) return staff;
    return staff.filter(
      (m) =>
        m.fullName.toLowerCase().includes(q) ||
        m.email.toLowerCase().includes(q) ||
        m.role.toLowerCase().includes(q)
    );
  }, [staff, staffSearch]);

  const auditRoles = useMemo(() => {
    const set = new Set<string>();
    auditLogs.forEach((l) => {
      if (l.actorRole) set.add(l.actorRole);
    });
    return ['ALL', ...Array.from(set)];
  }, [auditLogs]);

  const filteredAuditLogs = useMemo(() => {
    const q = auditSearch.trim().toLowerCase();
    return auditLogs.filter((log) => {
      if (auditRoleFilter !== 'ALL' && log.actorRole !== auditRoleFilter) return false;
      if (!q) return true;
      return (
        log.action.toLowerCase().includes(q) ||
        log.summary.toLowerCase().includes(q) ||
        log.actorRole.toLowerCase().includes(q)
      );
    });
  }, [auditLogs, auditSearch, auditRoleFilter]);

  async function handleCreateStaff(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    setSuccess('');
    const trimmedEmail = email.trim();
    if (fullName.trim().length < 2 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmedEmail) || password.length < 8) {
      setError('Full name, valid work email, and an 8+ character password are required.');
      return;
    }
    setSaving(true);
    try {
      const created = await callBackend<StaffMember>('staff.create', {
        fullName: fullName.trim(),
        email: email.trim(),
        password,
        role,
        shift,
      });
      setStaff((prev) => [...prev, created]);
      setFullName('');
      setEmail('');
      setPassword('');
      setShowAddStaff(false);
      setSuccess(`Created ${created.role} account for ${created.fullName} (password hashed server-side).`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not create staff member.');
    } finally {
      setSaving(false);
    }
  }

  async function handleToggleStaffActive(member: StaffMember) {
    setError('');
    setSuccess('');
    setTogglingStaff(true);
    try {
      const updated = await callBackend<StaffMember>('staff.update', {
        id: member.id,
        isActive: !member.isActive,
      });
      setStaff((prev) => prev.map((s) => (s.id === updated.id ? updated : s)));
      setSuccess(
        updated.isActive
          ? `Reactivated staff account for ${updated.fullName}.`
          : `Deactivated staff account for ${updated.fullName}.`
      );
      setPendingDeactivate(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not update staff account.');
    } finally {
      setTogglingStaff(false);
    }
  }

  async function handleSaveSettings(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    setSuccess('');
    setSaving(true);
    try {
      const symbolToSave = resolveCurrencySymbol(currencySymbol);
      const codeBySymbol: Record<string, string> = { '₹': 'INR', '$': 'USD', '€': 'EUR', '£': 'GBP' };
      const safeTax = Math.max(0, Math.min(50, Number(taxRate) || 0));
      const safeService = Math.max(0, Math.min(50, Number(serviceRate) || 0));
      const safeAlert = Math.max(1, Math.min(120, Math.round(Number(kitchenAlert) || 15)));
      const updated = await callBackend<RestaurantSettings>('settings.update', {
        taxRatePercent: safeTax,
        serviceChargePercent: safeService,
        currencySymbol: symbolToSave,
        currency: codeBySymbol[symbolToSave] || 'INR',
        autoConfirmOrders: autoConfirm,
        kitchenAlertMinutes: safeAlert,
        receiptFooter: receiptFooter.trim(),
      });
      onSettingsUpdated(updated);
      setSuccess('Settings saved to Settings sheet and logged in AuditLogs.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update settings.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Team, Settings & Audit Logs"
        subtitle="Role-based staff access control, tax & INR currency preferences, and immutable security activity timeline."
        actions={
          <>
            <Button
              variant="secondary"
              onClick={loadAll}
              leftIcon={<RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />}
            >
              Refresh
            </Button>
            {subTab === 'staff' && (
              <Button onClick={() => setShowAddStaff(true)} leftIcon={<UserPlus className="w-4 h-4" />}>
                Add Staff Member
              </Button>
            )}
          </>
        }
      />

      <SegmentedTabs
        ariaLabel="Administration section"
        value={subTab}
        onChange={(next) => {
          setSubTab(next);
          setError('');
          setSuccess('');
        }}
        options={[
          { id: 'staff', label: 'Staff & Roles', count: staff.length },
          { id: 'settings', label: 'Restaurant Settings' },
          { id: 'audit', label: 'Audit Logs', count: auditLogs.length },
        ]}
      />

      {error && <AlertBanner tone="error" message={error} onDismiss={() => setError('')} />}
      {success && <AlertBanner tone="success" message={success} onDismiss={() => setSuccess('')} />}

      {subTab === 'staff' && (
        <Card className="overflow-hidden">
          <CardHeader
            title="Staff Directory & Permissions"
            subtitle="Role-scoped accounts enforced on the backend for Owner, Manager, Cashier, Kitchen, and Floor Staff"
            icon={<Users className="w-4 h-4" />}
            action={
              <div className="relative w-full sm:w-auto">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <Input
                  type="search"
                  aria-label="Search staff members"
                  value={staffSearch}
                  onChange={(e) => setStaffSearch(e.target.value)}
                  placeholder="Search name, email, role..."
                  className="pl-8 py-1.5 text-base sm:text-xs w-full sm:w-52"
                />
              </div>
            }
          />
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/90 text-left text-xs font-semibold text-slate-500">
                  <th className="py-3 px-5">Staff Member</th>
                  <th className="py-3 px-4">Role</th>
                  <th className="py-3 px-4">Shift</th>
                  <th className="py-3 px-4">Status</th>
                  <th className="py-3 px-5 text-right">Access Control</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredStaff.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="py-10 px-5 text-center text-sm text-slate-500">
                      {loading ? 'Loading staff directory...' : 'No staff accounts match your filter.'}
                    </td>
                  </tr>
                ) : (
                  filteredStaff.map((m) => {
                    const isSelf = m.userId === currentUserId;
                    const canModify = m.role !== 'OWNER' && !isSelf && (isOwner || m.role !== 'MANAGER');
                    const initials = m.fullName
                      .split(/\s+/)
                      .slice(0, 2)
                      .map((p) => p[0]?.toUpperCase() || '')
                      .join('');
                    return (
                      <tr key={m.id} className="hover:bg-slate-50/70 transition-colors">
                        <td className="py-3.5 px-5">
                          <div className="flex items-center gap-3">
                            <span className="w-9 h-9 rounded-lg bg-navy-900 text-teal-300 font-display text-xs font-bold flex items-center justify-center shrink-0">
                              {initials || 'ST'}
                            </span>
                            <div className="min-w-0">
                              <div className="font-semibold text-navy-900">
                                {m.fullName}
                                {isSelf && (
                                  <span className="ml-2 text-xs font-medium text-teal-700">(You)</span>
                                )}
                              </div>
                              <div className="text-xs text-slate-500 truncate">{m.email}</div>
                            </div>
                          </div>
                        </td>
                        <td className="py-3.5 px-4">
                          <StatusBadge tone={roleBadgeTone(m.role)} label={m.role} />
                        </td>
                        <td className="py-3.5 px-4 text-slate-600">{m.shift}</td>
                        <td className="py-3.5 px-4">
                          <StatusBadge
                            tone={m.isActive ? 'emerald' : 'rose'}
                            label={m.isActive ? 'Active' : 'Disabled'}
                          />
                        </td>
                        <td className="py-3.5 px-5 text-right">
                          {canModify ? (
                            <Button
                              variant={m.isActive ? 'secondary' : 'subtle'}
                              size="sm"
                              disabled={togglingStaff}
                              onClick={() => {
                                if (m.isActive) {
                                  setPendingDeactivate(m);
                                } else {
                                  handleToggleStaffActive(m);
                                }
                              }}
                            >
                              {m.isActive ? 'Deactivate' : 'Reactivate'}
                            </Button>
                          ) : (
                            <span className="text-xs text-slate-400">
                              {m.role === 'OWNER'
                                ? 'Primary Owner'
                                : isSelf
                                ? 'Current Session'
                                : 'Owner Managed'}
                            </span>
                          )}
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      {subTab === 'settings' && (
        <form onSubmit={handleSaveSettings} className="grid lg:grid-cols-12 gap-6 items-start">
          <Card className="lg:col-span-7">
            <CardHeader
              title="Billing, Tax & Currency"
              subtitle="Saved directly to the Settings sheet and applied across menus, bills, and reports"
              icon={<Settings2 className="w-4 h-4" />}
            />
            <div className="p-4 sm:p-6 space-y-5">
              <div className="grid sm:grid-cols-3 gap-4">
                <FormField id="set-tax" label="Tax Rate (%)">
                  <Input
                    id="set-tax"
                    type="number"
                    step="0.1"
                    min="0"
                    max="50"
                    value={taxRate}
                    onChange={(e) => setTaxRate(e.target.value)}
                    className="font-mono"
                  />
                </FormField>
                <FormField id="set-svc" label="Service Charge (%)">
                  <Input
                    id="set-svc"
                    type="number"
                    step="0.1"
                    min="0"
                    max="50"
                    value={serviceRate}
                    onChange={(e) => setServiceRate(e.target.value)}
                    className="font-mono"
                  />
                </FormField>
                <FormField id="set-sym" label="Restaurant Currency">
                  <Select
                    id="set-sym"
                    value={currencySymbol}
                    onChange={(e) => setCurrencySymbol(e.target.value)}
                    className="font-mono"
                  >
                    <option value="₹">INR (₹)</option>
                    <option value="$">USD ($)</option>
                    <option value="€">EUR (€)</option>
                    <option value="£">GBP (£)</option>
                  </Select>
                </FormField>
              </div>

              <FormField
                id="set-footer"
                label="Receipt Footer Message"
                hint="Shown on bills & customer receipts"
              >
                <Input
                  id="set-footer"
                  type="text"
                  value={receiptFooter}
                  onChange={(e) => setReceiptFooter(e.target.value)}
                  placeholder="Thank you for dining with us!"
                />
              </FormField>
            </div>
          </Card>

          <Card className="lg:col-span-5">
            <CardHeader
              title="Kitchen & Order Workflow"
              subtitle="Control KDS overdue alerts and incoming QR order confirmation"
              icon={<SlidersHorizontal className="w-4 h-4" />}
            />
            <div className="p-4 sm:p-6 space-y-5">
              <FormField
                id="set-alert"
                label="KDS Overdue Alert (minutes)"
                hint="Highlights tickets on KDS"
              >
                <Input
                  id="set-alert"
                  type="number"
                  min="1"
                  max="120"
                  value={kitchenAlert}
                  onChange={(e) => setKitchenAlert(e.target.value)}
                  className="font-mono"
                />
              </FormField>

              <label className="flex items-start gap-3 p-3.5 rounded-xl bg-slate-50 border border-slate-200/80 cursor-pointer">
                <input
                  type="checkbox"
                  checked={autoConfirm}
                  onChange={(e) => setAutoConfirm(e.target.checked)}
                  className="mt-0.5 rounded border-slate-300 text-teal-700 focus:ring-teal-700"
                />
                <span className="text-sm">
                  <span className="font-semibold text-navy-900 block">Auto-confirm incoming QR orders</span>
                  <span className="text-xs text-slate-500">
                    Send table QR orders straight to Confirmed status in the Kitchen Display queue.
                  </span>
                </span>
              </label>

              <Button type="submit" loading={saving} size="lg" className="w-full">
                {saving ? 'Saving to Settings Sheet...' : 'Save Restaurant Settings'}
              </Button>
            </div>
          </Card>
        </form>
      )}

      {subTab === 'audit' && (
        <Card className="overflow-hidden">
          <CardHeader
            title="Security & Operations Activity Timeline"
            subtitle="Append-only trail recorded in the AuditLogs sheet"
            icon={<Shield className="w-4 h-4" />}
            action={
              <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
                <div className="relative flex-1 sm:flex-none min-w-[160px]">
                  <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <Input
                    type="search"
                    aria-label="Search audit logs"
                    value={auditSearch}
                    onChange={(e) => setAuditSearch(e.target.value)}
                    placeholder="Filter action or details..."
                    className="pl-8 py-1.5 text-base sm:text-xs w-full sm:w-48"
                  />
                </div>
                <Select
                  aria-label="Filter by actor role"
                  value={auditRoleFilter}
                  onChange={(e) => setAuditRoleFilter(e.target.value)}
                  className="py-1.5 text-base sm:text-xs w-full sm:w-36"
                >
                  {auditRoles.map((r) => (
                    <option key={r} value={r}>
                      {r === 'ALL' ? 'All Roles' : r}
                    </option>
                  ))}
                </Select>
              </div>
            }
          />
          {filteredAuditLogs.length === 0 ? (
            <div className="p-6">
              <EmptyState
                icon={<Shield className="w-5 h-5" />}
                title={loading ? 'Loading audit trail...' : 'No matching audit events'}
                description="Administrative actions, logins, settings updates, and payments are logged automatically."
              />
            </div>
          ) : (
            <div className="divide-y divide-slate-100">
              {filteredAuditLogs.map((log) => (
                <div
                  key={log.id}
                  className="px-5 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2 hover:bg-slate-50/70 transition-colors"
                >
                  <div className="space-y-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono text-xs font-bold text-navy-900">{log.action}</span>
                      <StatusBadge tone="slate" label={log.actorRole} />
                    </div>
                    <p className="text-sm text-slate-600">{log.summary}</p>
                  </div>
                  <div className="font-mono tabular-nums text-xs text-slate-400 whitespace-nowrap shrink-0">
                    {new Date(log.createdAt).toLocaleString()}
                  </div>
                </div>
              ))}
            </div>
          )}
        </Card>
      )}

      {/* Add Staff Modal */}
      <ModalDialog
        open={showAddStaff}
        title="Add Staff Member"
        subtitle="Passwords are salted and hashed server-side before saving to the Users sheet."
        onClose={() => setShowAddStaff(false)}
      >
        <form onSubmit={handleCreateStaff} className="space-y-4">
          <div className="grid sm:grid-cols-2 gap-4">
            <FormField id="stf-name" label="Full Name" required>
              <Input
                id="stf-name"
                type="text"
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                placeholder="Priya Sharma"
              />
            </FormField>
            <FormField id="stf-email" label="Work Email" required>
              <Input
                id="stf-email"
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="priya@restaurant.com"
              />
            </FormField>
          </div>

          <div className="grid sm:grid-cols-2 gap-4">
            <FormField id="stf-role" label="Assigned Role" required>
              <Select
                id="stf-role"
                value={role}
                onChange={(e) => setRole(e.target.value as UserRole)}
              >
                {isOwner && <option value="MANAGER">Manager</option>}
                <option value="CASHIER">Cashier</option>
                <option value="KITCHEN">Kitchen</option>
                <option value="STAFF">Floor Staff</option>
              </Select>
            </FormField>
            <FormField id="stf-shift" label="Shift Schedule">
              <Input
                id="stf-shift"
                type="text"
                value={shift}
                onChange={(e) => setShift(e.target.value)}
                placeholder="DAY / EVENING"
              />
            </FormField>
          </div>

          <FormField
            id="stf-pass"
            label="Initial Password"
            hint="Minimum 8 characters"
            required
          >
            <div className="relative">
              <Input
                id="stf-pass"
                type={showStaffPassword ? 'text' : 'password'}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Create a strong initial password"
                className="pr-10"
              />
              <button
                type="button"
                onClick={() => setShowStaffPassword((v) => !v)}
                aria-label={showStaffPassword ? 'Hide password' : 'Show password'}
                className="absolute right-1 top-1/2 -translate-y-1/2 min-w-[40px] min-h-[40px] flex items-center justify-center text-slate-400 hover:text-navy-900 cursor-pointer"
              >
                {showStaffPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
          </FormField>

          <div className="flex flex-wrap items-center justify-end gap-2.5 pt-3 border-t border-slate-200">
            <Button variant="secondary" onClick={() => setShowAddStaff(false)}>
              Cancel
            </Button>
            <Button type="submit" loading={saving} leftIcon={<UserPlus className="w-4 h-4" />}>
              Create Staff Account
            </Button>
          </div>
        </form>
      </ModalDialog>

      <ConfirmDialog
        open={Boolean(pendingDeactivate)}
        title="Deactivate Staff Account?"
        description={
          pendingDeactivate
            ? `Disable sign-in access for ${pendingDeactivate.fullName} (${pendingDeactivate.role})? You can reactivate their account anytime.`
            : ''
        }
        confirmLabel="Deactivate Account"
        busy={togglingStaff}
        onConfirm={() => {
          if (pendingDeactivate) {
            handleToggleStaffActive(pendingDeactivate);
          }
        }}
        onCancel={() => setPendingDeactivate(null)}
      />
    </div>
  );
}
