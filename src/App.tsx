import React, { useEffect, useRef, useState } from 'react';
import {
  BarChart3,
  Bell,
  ChefHat,
  ChevronDown,
  ClipboardList,
  Code2,
  CreditCard,
  FolderTree,
  LayoutDashboard,
  LayoutGrid,
  LogOut,
  Menu,
  Package,
  PanelLeftClose,
  PanelLeftOpen,
  QrCode,
  Receipt,
  Settings,
  Users,
  Utensils,
  X,
} from 'lucide-react';
import type {
  AuthSession,
  BackendMode,
  Order,
  ReportsPayload,
  RestaurantSettings,
  UserRole,
} from './types';
import {
  callBackend,
  clearApiSessionToken,
  getBackendMode,
  setSavedRestaurantQrToken,
  setSessionExpiredHandler,
} from './lib/apiClient';
import { canRolePerformAction, resolveCurrencySymbol } from './lib/domainRules';
import { BrandLogo } from './components/ui';
import { LandingPage } from './components/LandingPage';
import { AuthScreen } from './components/AuthScreen';
import { OverviewReportsView } from './components/OverviewReportsView';
import { OrdersAndKitchenView } from './components/OrdersAndKitchenView';
import { MenuManagerView } from './components/MenuManagerView';
import { TablesQrView } from './components/TablesQrView';
import { BillingPaymentsView } from './components/BillingPaymentsView';
import { RunningBillsView } from './components/RunningBillsView';
import { InventoryView } from './components/InventoryView';
import { TeamSettingsAuditView } from './components/TeamSettingsAuditView';
import { CustomerQrMenuView } from './components/CustomerQrMenuView';
import { AppsScriptSetupView } from './components/AppsScriptSetupView';

export type NavSection =
  | 'overview'
  | 'orders'
  | 'kitchen'
  | 'menu'
  | 'categories'
  | 'tables'
  | 'qrcodes'
  | 'staff'
  | 'inventory'
  | 'running-bills'
  | 'billing'
  | 'reports'
  | 'settings'
  | 'setup';

interface NavItem {
  id: NavSection;
  label: string;
  shortLabel: string;
  group: 'Operations' | 'Menu & Floor' | 'Finance & Stock' | 'Administration';
  icon: React.ComponentType<{ className?: string }>;
  allowedRoles: UserRole[];
}

const NAV_ITEMS: NavItem[] = [
  {
    id: 'overview',
    label: 'Overview',
    shortLabel: 'Overview',
    group: 'Operations',
    icon: LayoutDashboard,
    allowedRoles: ['OWNER', 'MANAGER'],
  },
  {
    id: 'orders',
    label: 'Orders',
    shortLabel: 'Orders',
    group: 'Operations',
    icon: ClipboardList,
    allowedRoles: ['OWNER', 'MANAGER', 'CASHIER', 'KITCHEN', 'STAFF'],
  },
  {
    id: 'kitchen',
    label: 'Kitchen Display',
    shortLabel: 'Kitchen',
    group: 'Operations',
    icon: ChefHat,
    allowedRoles: ['OWNER', 'MANAGER', 'KITCHEN', 'STAFF'],
  },
  {
    id: 'menu',
    label: 'Menu Management',
    shortLabel: 'Menu',
    group: 'Menu & Floor',
    icon: Utensils,
    allowedRoles: ['OWNER', 'MANAGER', 'KITCHEN'],
  },
  {
    id: 'categories',
    label: 'Categories',
    shortLabel: 'Categories',
    group: 'Menu & Floor',
    icon: FolderTree,
    allowedRoles: ['OWNER', 'MANAGER'],
  },
  {
    id: 'tables',
    label: 'Tables',
    shortLabel: 'Tables',
    group: 'Menu & Floor',
    icon: LayoutGrid,
    allowedRoles: ['OWNER', 'MANAGER', 'CASHIER', 'STAFF'],
  },
  {
    id: 'qrcodes',
    label: 'Table QR Codes',
    shortLabel: 'QR Codes',
    group: 'Menu & Floor',
    icon: QrCode,
    allowedRoles: ['OWNER', 'MANAGER'],
  },
  {
    id: 'inventory',
    label: 'Inventory',
    shortLabel: 'Inventory',
    group: 'Finance & Stock',
    icon: Package,
    allowedRoles: ['OWNER', 'MANAGER', 'KITCHEN'],
  },
  {
    id: 'running-bills',
    label: 'Running Bills',
    shortLabel: 'Bills',
    group: 'Finance & Stock',
    icon: Receipt,
    allowedRoles: ['OWNER', 'MANAGER', 'CASHIER', 'STAFF'],
  },
  {
    id: 'billing',
    label: 'Payments',
    shortLabel: 'Payments',
    group: 'Finance & Stock',
    icon: CreditCard,
    allowedRoles: ['OWNER', 'MANAGER', 'CASHIER'],
  },
  {
    id: 'reports',
    label: 'Reports & Analytics',
    shortLabel: 'Reports',
    group: 'Finance & Stock',
    icon: BarChart3,
    allowedRoles: ['OWNER', 'MANAGER'],
  },
  {
    id: 'staff',
    label: 'Staff Management',
    shortLabel: 'Staff',
    group: 'Administration',
    icon: Users,
    allowedRoles: ['OWNER', 'MANAGER'],
  },
  {
    id: 'settings',
    label: 'Settings',
    shortLabel: 'Settings',
    group: 'Administration',
    icon: Settings,
    allowedRoles: ['OWNER', 'MANAGER'],
  },
  {
    id: 'setup',
    label: 'Backend Setup',
    shortLabel: 'Setup',
    group: 'Administration',
    icon: Code2,
    allowedRoles: ['OWNER', 'MANAGER', 'CASHIER', 'KITCHEN', 'STAFF'],
  },
];

const NAV_GROUPS: Array<NavItem['group']> = [
  'Operations',
  'Menu & Floor',
  'Finance & Stock',
  'Administration',
];

const DEFAULT_SETTINGS: RestaurantSettings = {
  restaurantId: '',
  taxRatePercent: 5,
  serviceChargePercent: 5,
  currencySymbol: '₹',
  autoConfirmOrders: false,
  kitchenAlertMinutes: 15,
  receiptFooter: 'Thank you for dining with us.',
};

function readInitialQrFromUrl(): string {
  if (typeof window === 'undefined') return '';
  const params = new URLSearchParams(window.location.search);
  return (params.get('qr') || '').trim();
}

export default function App() {
  const [session, setSession] = useState<AuthSession | null>(null);
  const [backendMode, setBackendMode] = useState<BackendMode>(() => getBackendMode());
  const [activeNav, setActiveNav] = useState<NavSection>('overview');
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [settings, setSettings] = useState<RestaurantSettings>(DEFAULT_SETTINGS);
  const [activeQrToken, setActiveQrToken] = useState<string>(() => readInitialQrFromUrl());
  const [openedQrFromPreview, setOpenedQrFromPreview] = useState(false);
  const [qrForceSandbox, setQrForceSandbox] = useState(false);
  const [guestView, setGuestView] = useState<'landing' | 'login' | 'register' | 'setup'>('landing');
  const [sessionNotice, setSessionNotice] = useState('');

  // Header popovers backed by real data
  const [notifOpen, setNotifOpen] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);
  const [pendingOrdersAlert, setPendingOrdersAlert] = useState(0);
  const [lowStockAlert, setLowStockAlert] = useState(0);
  const headerMenusRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    setSessionExpiredHandler((reason) => {
      setSession(null);
      setSessionNotice(reason);
      setGuestView('login');
    });
    return () => setSessionExpiredHandler(null);
  }, []);

  useEffect(() => {
    if (!mobileNavOpen) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    function onKey(e: KeyboardEvent) {
      if (e.key === 'Escape') setMobileNavOpen(false);
    }
    window.addEventListener('keydown', onKey);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', onKey);
    };
  }, [mobileNavOpen]);

  // Close header dropdowns on outside click / Escape
  useEffect(() => {
    if (!notifOpen && !profileOpen) return;
    function onDown(e: MouseEvent) {
      if (headerMenusRef.current && !headerMenusRef.current.contains(e.target as Node)) {
        setNotifOpen(false);
        setProfileOpen(false);
      }
    }
    function onKey(e: KeyboardEvent) {
      if (e.key === 'Escape') {
        setNotifOpen(false);
        setProfileOpen(false);
      }
    }
    window.addEventListener('mousedown', onDown);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('mousedown', onDown);
      window.removeEventListener('keydown', onKey);
    };
  }, [notifOpen, profileOpen]);

  // Sync settings and real alert counts from backend once signed in
  useEffect(() => {
    if (!session) return;
    let cancelled = false;
    setSettings((prev) => ({
      ...prev,
      restaurantId: session.restaurant.id,
      currencySymbol: resolveCurrencySymbol(undefined, session.restaurant.currency),
    }));
    callBackend<RestaurantSettings>('settings.get')
      .then((s) => {
        if (!cancelled) {
          setSettings({
            ...s,
            currencySymbol: resolveCurrencySymbol(s.currencySymbol, session.restaurant.currency),
          });
        }
      })
      .catch(() => {});

    const canSeeReports = canRolePerformAction(session.user.role, ['OWNER', 'MANAGER']);
    callBackend<Order[]>('orders.list', { status: 'ALL' })
      .then((list) => {
        if (!cancelled) {
          const activeCount = list.filter(
            (o) => o.status === 'PENDING' || o.status === 'CONFIRMED' || o.status === 'PREPARING'
          ).length;
          setPendingOrdersAlert(activeCount);
        }
      })
      .catch(() => {});

    if (canSeeReports) {
      callBackend<ReportsPayload>('reports.summary')
        .then((rep) => {
          if (!cancelled) setLowStockAlert(rep.lowStockCount || 0);
        })
        .catch(() => {});
    } else {
      setLowStockAlert(0);
    }

    return () => {
      cancelled = true;
    };
  }, [session, activeNav]);

  function handleBackendUrlChanged() {
    setBackendMode(getBackendMode());
    clearApiSessionToken();
    setSession(null);
  }

  function handleAuthenticated(nextSession: AuthSession) {
    setSessionNotice('');
    setSession(nextSession);
    if (nextSession.user.role === 'KITCHEN') {
      setActiveNav('kitchen');
    } else if (nextSession.user.role === 'CASHIER') {
      setActiveNav('billing');
    } else if (nextSession.user.role === 'STAFF') {
      setActiveNav('orders');
    } else {
      setActiveNav('overview');
    }
  }

  async function handleSignOut() {
    setProfileOpen(false);
    setNotifOpen(false);
    try {
      await callBackend('auth.logout');
    } catch {
      // Clear local session regardless
    }
    clearApiSessionToken();
    setSession(null);
    setGuestView('login');
  }

  function openQrMenu(qrToken: string, options?: { forceSandbox?: boolean }) {
    const useSandbox = Boolean(options?.forceSandbox);
    setOpenedQrFromPreview(true);
    setQrForceSandbox(useSandbox);
    setActiveQrToken(qrToken);
    if (!useSandbox && qrToken && qrToken !== 'qsqr_bistro01_t1a8f92e') {
      setSavedRestaurantQrToken(qrToken);
    }
    if (typeof window !== 'undefined') {
      const url = new URL(window.location.href);
      if (useSandbox) {
        url.searchParams.delete('qr');
      } else {
        url.searchParams.set('qr', qrToken);
      }
      window.history.replaceState({}, '', url.toString());
    }
  }

  function exitQrMenu() {
    setOpenedQrFromPreview(false);
    setQrForceSandbox(false);
    setActiveQrToken('');
    if (typeof window !== 'undefined') {
      const url = new URL(window.location.href);
      url.searchParams.delete('qr');
      window.history.replaceState({}, '', url.toString());
    }
  }

  // 1. Dedicated Customer QR Ordering Portal (?qr=<TOKEN>)
  if (activeQrToken) {
    return (
      <CustomerQrMenuView
        qrToken={activeQrToken}
        onExitQrView={exitQrMenu}
        showStaffReturn={Boolean(session) || openedQrFromPreview}
        isSignedIn={Boolean(session)}
        forceSandboxPreview={qrForceSandbox}
        onSwitchQrToken={(nextToken) => openQrMenu(nextToken, { forceSandbox: false })}
      />
    );
  }

  // 2. Unauthenticated Views: Landing Page, Auth Split Screen, or Backend Setup
  if (!session) {
    if (guestView === 'setup') {
      return (
        <div className="min-h-screen bg-slate-50">
          <main className="max-w-6xl mx-auto px-4 sm:px-6 py-8">
            <AppsScriptSetupView
              backendMode={backendMode}
              onBackendUrlChanged={handleBackendUrlChanged}
              onBackToAuth={() => setGuestView('login')}
            />
          </main>
        </div>
      );
    }

    if (guestView === 'login' || guestView === 'register') {
      return (
        <AuthScreen
          key={guestView}
          initialTab={guestView}
          backendMode={backendMode}
          sessionNotice={sessionNotice}
          onAuthenticated={handleAuthenticated}
          onBackendUrlChanged={handleBackendUrlChanged}
          onOpenSetupPreview={() => setGuestView('setup')}
          onBackToLanding={() => setGuestView('landing')}
        />
      );
    }

    return (
      <LandingPage
        onOpenSignIn={() => setGuestView('login')}
        onOpenRegister={() => setGuestView('register')}
        onOpenSetup={() => setGuestView('setup')}
      />
    );
  }

  // 3. Authenticated Workspace Shell
  const allowedNavItems = NAV_ITEMS.filter((item) =>
    canRolePerformAction(session.user.role, item.allowedRoles)
  );
  const activeItem = allowedNavItems.find((n) => n.id === activeNav) || allowedNavItems[0];
  const mobileBottomItems = allowedNavItems
    .filter((n) => n.id !== 'setup' && n.id !== 'categories' && n.id !== 'reports')
    .slice(0, 4);

  const initials = session.user.fullName
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() || '')
    .join('');

  const firstName = session.user.fullName.trim().split(/\s+/)[0] || session.user.fullName;
  const formattedToday = new Date().toLocaleDateString('en-IN', {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
  const totalAlerts = pendingOrdersAlert + lowStockAlert;
  const isQrAdmin = canRolePerformAction(session.user.role, ['OWNER', 'MANAGER']);

  return (
    <div className="min-h-screen bg-slate-50 flex overflow-x-clip">
      {/* Desktop Deep Forest Charcoal Sidebar (Collapsible) */}
      <aside
        className={`hidden lg:flex lg:flex-col lg:shrink-0 bg-navy-900 text-white border-r border-navy-800 sticky top-0 h-screen transition-[width] duration-200 ease-crisp ${
          sidebarCollapsed ? 'lg:w-[76px]' : 'lg:w-64'
        }`}
      >
        <div className="h-16 px-4 border-b border-white/10 flex items-center justify-between gap-2">
          <div className={`min-w-0 ${sidebarCollapsed ? 'mx-auto' : ''}`}>
            <BrandLogo variant="dark" compact={sidebarCollapsed} />
          </div>
          {!sidebarCollapsed && (
            <button
              type="button"
              onClick={() => setSidebarCollapsed(true)}
              aria-label="Collapse sidebar"
              className="p-1.5 text-slate-400 hover:text-white hover:bg-white/10 rounded-lg transition-colors cursor-pointer shrink-0"
            >
              <PanelLeftClose className="w-4 h-4" />
            </button>
          )}
        </div>

        <nav aria-label="Primary Workspace" className="flex-1 px-2.5 py-2.5 space-y-2.5 overflow-y-auto no-scrollbar">
          {sidebarCollapsed && (
            <div className="flex justify-center pb-0.5">
              <button
                type="button"
                onClick={() => setSidebarCollapsed(false)}
                aria-label="Expand sidebar"
                className="p-2 text-slate-400 hover:text-white hover:bg-white/10 rounded-lg transition-colors cursor-pointer"
              >
                <PanelLeftOpen className="w-4 h-4" />
              </button>
            </div>
          )}

          {NAV_GROUPS.map((group) => {
            const itemsInGroup = allowedNavItems.filter((i) => i.group === group);
            if (itemsInGroup.length === 0) return null;
            return (
              <div key={group} className="space-y-0.5">
                {!sidebarCollapsed && (
                  <div className="px-3 pb-0.5 text-[10px] font-semibold uppercase tracking-wider text-slate-400/90">
                    {group}
                  </div>
                )}
                {itemsInGroup.map((item) => {
                  const Icon = item.icon;
                  const selected = activeItem.id === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      title={sidebarCollapsed ? item.label : undefined}
                      aria-current={selected ? 'page' : undefined}
                      onClick={() => setActiveNav(item.id)}
                      className={`w-full flex items-center ${
                        sidebarCollapsed ? 'justify-center px-0' : 'gap-2.5 px-3'
                      } py-[7px] text-[13px] rounded-xl transition-all duration-150 cursor-pointer whitespace-nowrap ${
                        selected
                          ? 'bg-teal-700 text-white font-semibold shadow-sm'
                          : 'text-slate-300 hover:bg-white/8 hover:text-white'
                      }`}
                    >
                      <Icon className={`w-4 h-4 shrink-0 ${selected ? 'text-emerald-200' : 'text-slate-400'}`} />
                      {!sidebarCollapsed && <span className="truncate">{item.label}</span>}
                    </button>
                  );
                })}
              </div>
            );
          })}
        </nav>

        <div className="p-2.5 border-t border-white/10 space-y-2 bg-navy-950/40">
          {!sidebarCollapsed && (
            <div className="flex items-center gap-2.5 px-1 min-w-0">
              <div className="w-8 h-8 rounded-lg bg-teal-700/40 border border-emerald-400/30 text-emerald-200 font-display font-bold text-xs flex items-center justify-center shrink-0">
                {initials || 'QS'}
              </div>
              <div className="min-w-0 flex-1">
                <div className="text-xs font-semibold text-white truncate">{session.user.fullName}</div>
                <div className="text-[11px] text-slate-400 truncate">
                  {session.user.role} · {session.restaurant.name}
                </div>
              </div>
            </div>
          )}
          <button
            type="button"
            onClick={handleSignOut}
            title={sidebarCollapsed ? 'Logout' : undefined}
            className={`w-full inline-flex items-center justify-center gap-2 ${
              sidebarCollapsed ? 'px-0' : 'px-3'
            } py-1.5 text-xs font-semibold text-slate-200 bg-white/6 hover:bg-white/12 border border-white/10 rounded-lg transition-colors cursor-pointer`}
          >
            <LogOut className="w-3.5 h-3.5 shrink-0" />
            {!sidebarCollapsed && <span>Logout</span>}
          </button>
          {!sidebarCollapsed && (
            <p className="text-[10.5px] text-slate-400 text-center">
              Developed by <span className="text-slate-200 font-medium">Prince Kumar</span>
            </p>
          )}
        </div>
      </aside>

      {/* Mobile / Tablet Slide-Over Drawer */}
      {mobileNavOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div
            className="fixed inset-0 bg-navy-950/60 backdrop-blur-[2px]"
            onClick={() => setMobileNavOpen(false)}
            aria-hidden="true"
          />
          <aside className="relative z-50 w-72 max-w-[84vw] bg-navy-900 text-white h-full flex flex-col border-r border-navy-800 shadow-2xl">
            <div className="h-16 px-4 border-b border-white/10 flex items-center justify-between">
              <BrandLogo variant="dark" />
              <button
                type="button"
                aria-label="Close navigation"
                onClick={() => setMobileNavOpen(false)}
                className="min-w-[40px] min-h-[40px] flex items-center justify-center text-slate-300 hover:text-white hover:bg-white/10 rounded-lg cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <nav aria-label="Mobile Navigation" className="flex-1 p-3 space-y-4 overflow-y-auto">
              {NAV_GROUPS.map((group) => {
                const itemsInGroup = allowedNavItems.filter((i) => i.group === group);
                if (itemsInGroup.length === 0) return null;
                return (
                  <div key={group} className="space-y-1">
                    <div className="px-3 pb-1 text-[11px] font-semibold text-slate-400">{group}</div>
                    {itemsInGroup.map((item) => {
                      const Icon = item.icon;
                      const selected = activeItem.id === item.id;
                      return (
                        <button
                          key={item.id}
                          type="button"
                          aria-current={selected ? 'page' : undefined}
                          onClick={() => {
                            setActiveNav(item.id);
                            setMobileNavOpen(false);
                          }}
                          className={`w-full flex items-center gap-3 px-3 py-2.5 text-sm rounded-xl cursor-pointer ${
                            selected
                              ? 'bg-teal-700 text-white font-semibold'
                              : 'text-slate-300 hover:bg-white/8 hover:text-white'
                          }`}
                        >
                          <Icon className="w-4 h-4 shrink-0" />
                          <span>{item.label}</span>
                        </button>
                      );
                    })}
                  </div>
                );
              })}
            </nav>
            <div className="p-4 border-t border-white/10 space-y-3">
              <div className="text-xs">
                <div className="font-semibold text-white truncate">{session.user.fullName}</div>
                <div className="text-slate-400 truncate">
                  {session.user.role} · {session.restaurant.name}
                </div>
              </div>
              <button
                type="button"
                onClick={handleSignOut}
                className="w-full py-2.5 text-xs font-semibold text-white bg-white/10 hover:bg-white/15 border border-white/15 rounded-lg cursor-pointer"
              >
                Logout
              </button>
              <p className="text-[11px] text-slate-400 text-center">
                Developed by <span className="text-slate-200 font-medium">Prince Kumar</span>
              </p>
            </div>
          </aside>
        </div>
      )}

      {/* Main Workspace Column */}
      <div className="flex-1 min-w-0 flex flex-col">
        {/* Premium Workspace Header */}
        <header className="h-16 bg-white/95 backdrop-blur-md border-b border-slate-200/90 px-3 sm:px-6 lg:px-8 flex items-center justify-between gap-2.5 sm:gap-4 sticky top-0 z-20">
          <div className="flex items-center gap-2 sm:gap-3 min-w-0">
            <button
              type="button"
              aria-label="Open navigation menu"
              onClick={() => setMobileNavOpen(true)}
              className="lg:hidden min-w-[44px] min-h-[44px] -ml-1.5 flex items-center justify-center text-slate-700 hover:text-navy-900 hover:bg-slate-100 rounded-lg cursor-pointer shrink-0"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="min-w-0">
              <div className="flex items-center gap-2 text-sm min-w-0">
                <span className="font-display font-bold text-navy-900 truncate">
                  {session.restaurant.name}
                </span>
                <span className="hidden sm:inline text-slate-300" aria-hidden="true">
                  /
                </span>
                <span className="hidden sm:inline text-slate-600 font-medium truncate">
                  {activeItem.label}
                </span>
              </div>
              <div className="hidden md:flex items-center gap-2 text-[11px] text-slate-500">
                <span>Welcome back, {firstName}</span>
                <span aria-hidden="true">·</span>
                <span>{formattedToday}</span>
              </div>
            </div>
          </div>

          <div ref={headerMenusRef} className="flex items-center gap-2 sm:gap-2.5 shrink-0 relative">
            {/* Notifications Popover (Real Backend Alerts Only) */}
            <div className="relative">
              <button
                type="button"
                aria-label="Notifications"
                aria-expanded={notifOpen}
                onClick={() => {
                  setNotifOpen((v) => !v);
                  setProfileOpen(false);
                }}
                className="relative min-w-[40px] min-h-[40px] flex items-center justify-center rounded-xl text-slate-600 hover:text-navy-900 hover:bg-slate-100 transition-colors cursor-pointer"
              >
                <Bell className="w-[18px] h-[18px]" />
                {totalAlerts > 0 && (
                  <span className="absolute top-1.5 right-1.5 w-2 h-2 rounded-full bg-emerald-500 ring-2 ring-white" />
                )}
              </button>

              {notifOpen && (
                <div className="absolute right-0 mt-2 w-72 max-w-[calc(100vw-2rem)] bg-white border border-slate-200 rounded-2xl shadow-xl overflow-hidden z-40">
                  <div className="px-4 py-3 border-b border-slate-100 flex items-center justify-between">
                    <span className="font-display text-sm font-bold text-navy-900">Notifications</span>
                    <span className="text-[11px] font-mono text-slate-500">{totalAlerts} active</span>
                  </div>
                  <div className="divide-y divide-slate-100 text-xs">
                    {pendingOrdersAlert > 0 && (
                      <button
                        type="button"
                        onClick={() => {
                          setActiveNav('orders');
                          setNotifOpen(false);
                        }}
                        className="w-full text-left px-4 py-3 hover:bg-teal-50/70 transition-colors cursor-pointer"
                      >
                        <div className="font-semibold text-navy-900">
                          {pendingOrdersAlert} active order{pendingOrdersAlert === 1 ? '' : 's'}
                        </div>
                        <div className="text-slate-500 mt-0.5">Open Orders queue to review progress</div>
                      </button>
                    )}
                    {lowStockAlert > 0 && (
                      <button
                        type="button"
                        onClick={() => {
                          setActiveNav('inventory');
                          setNotifOpen(false);
                        }}
                        className="w-full text-left px-4 py-3 hover:bg-teal-50/70 transition-colors cursor-pointer"
                      >
                        <div className="font-semibold text-rose-700">
                          {lowStockAlert} low-stock item{lowStockAlert === 1 ? '' : 's'}
                        </div>
                        <div className="text-slate-500 mt-0.5">Review Inventory reorder thresholds</div>
                      </button>
                    )}
                    {totalAlerts === 0 && (
                      <div className="px-4 py-5 text-center text-slate-500">
                        All orders and stock levels look clear.
                      </div>
                    )}
                  </div>
                </div>
              )}
            </div>

            {/* Admin / Staff Profile Menu */}
            <div className="relative">
              <button
                type="button"
                aria-label="Account menu"
                aria-expanded={profileOpen}
                onClick={() => {
                  setProfileOpen((v) => !v);
                  setNotifOpen(false);
                }}
                className="inline-flex items-center gap-2 pl-1.5 pr-2 py-1 min-h-[40px] rounded-xl border border-slate-200 bg-white hover:bg-slate-50 transition-colors cursor-pointer"
              >
                <span className="w-7 h-7 rounded-lg bg-teal-50 text-teal-800 border border-teal-200/80 font-display font-bold text-[11px] flex items-center justify-center shrink-0">
                  {initials || 'QS'}
                </span>
                <span className="hidden sm:inline text-xs font-semibold text-navy-900 max-w-[120px] truncate">
                  {firstName}
                </span>
                <ChevronDown className="w-3.5 h-3.5 text-slate-400 hidden sm:inline shrink-0" />
              </button>

              {profileOpen && (
                <div className="absolute right-0 mt-2 w-60 max-w-[calc(100vw-2rem)] bg-white border border-slate-200 rounded-2xl shadow-xl overflow-hidden z-40">
                  <div className="px-4 py-3 border-b border-slate-100">
                    <div className="text-xs font-bold text-navy-900 truncate">{session.user.fullName}</div>
                    <div className="text-[11px] text-slate-500 truncate mt-0.5">{session.user.email}</div>
                    <div className="text-[11px] font-semibold text-teal-700 mt-1">{session.user.role}</div>
                  </div>
                  <div className="p-1.5 space-y-0.5 text-xs font-medium">
                    {isQrAdmin && (
                      <button
                        type="button"
                        onClick={() => {
                          setActiveNav('qrcodes');
                          setProfileOpen(false);
                        }}
                        className="w-full flex items-center gap-2 px-3 py-2 rounded-lg text-slate-700 hover:bg-teal-50 hover:text-teal-900 cursor-pointer"
                      >
                        <QrCode className="w-3.5 h-3.5 text-teal-700" />
                        <span>Table QR Codes</span>
                      </button>
                    )}
                    {isQrAdmin && (
                      <button
                        type="button"
                        onClick={() => {
                          setActiveNav('settings');
                          setProfileOpen(false);
                        }}
                        className="w-full flex items-center gap-2 px-3 py-2 rounded-lg text-slate-700 hover:bg-teal-50 hover:text-teal-900 cursor-pointer"
                      >
                        <Settings className="w-3.5 h-3.5 text-teal-700" />
                        <span>Settings</span>
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={handleSignOut}
                      className="w-full flex items-center gap-2 px-3 py-2 rounded-lg text-rose-700 hover:bg-rose-50 cursor-pointer"
                    >
                      <LogOut className="w-3.5 h-3.5" />
                      <span>Logout</span>
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>
        </header>

        <main className="flex-1 p-4 sm:p-6 lg:p-8 pb-24 lg:pb-10 max-w-[1440px] w-full mx-auto">
          {activeItem.id === 'overview' && (
            <OverviewReportsView
              mode="overview"
              settings={settings}
              restaurantName={session.restaurant.name}
              onNavigate={(section) => setActiveNav(section)}
            />
          )}
          {activeItem.id === 'reports' && (
            <OverviewReportsView
              mode="reports"
              settings={settings}
              restaurantName={session.restaurant.name}
              onNavigate={(section) => setActiveNav(section)}
            />
          )}
          {activeItem.id === 'orders' && (
            <OrdersAndKitchenView
              mode="orders"
              userRole={session.user.role}
              settings={settings}
              onNavigateBilling={
                allowedNavItems.some((n) => n.id === 'billing')
                  ? () => setActiveNav('billing')
                  : undefined
              }
            />
          )}
          {activeItem.id === 'kitchen' && (
            <OrdersAndKitchenView
              mode="kitchen"
              userRole={session.user.role}
              settings={settings}
              onNavigateBilling={
                allowedNavItems.some((n) => n.id === 'billing')
                  ? () => setActiveNav('billing')
                  : undefined
              }
            />
          )}
          {(activeItem.id === 'menu' || activeItem.id === 'categories') && (
            <MenuManagerView userRole={session.user.role} settings={settings} />
          )}
          {activeItem.id === 'tables' && (
            <TablesQrView
              mode="tables"
              userRole={session.user.role}
              restaurantName={session.restaurant.name}
              onOpenCustomerQr={openQrMenu}
              onOpenQrSection={isQrAdmin ? () => setActiveNav('qrcodes') : undefined}
              onOpenSetup={() => setActiveNav('setup')}
            />
          )}
          {activeItem.id === 'qrcodes' && isQrAdmin && (
            <TablesQrView
              mode="qr"
              userRole={session.user.role}
              restaurantName={session.restaurant.name}
              onOpenCustomerQr={openQrMenu}
              onOpenSetup={() => setActiveNav('setup')}
            />
          )}
          {activeItem.id === 'running-bills' && (
            <RunningBillsView
              userRole={session.user.role}
              settings={settings}
              restaurantName={session.restaurant.name}
              restaurant={session.restaurant}
              onNavigateBilling={
                allowedNavItems.some((n) => n.id === 'billing')
                  ? () => setActiveNav('billing')
                  : undefined
              }
            />
          )}
          {activeItem.id === 'billing' && (
            <BillingPaymentsView
              settings={settings}
              restaurantName={session.restaurant.name}
              restaurant={session.restaurant}
            />
          )}
          {activeItem.id === 'inventory' && (
            <InventoryView userRole={session.user.role} settings={settings} />
          )}
          {activeItem.id === 'staff' && (
            <TeamSettingsAuditView
              initialTab="staff"
              userRole={session.user.role}
              currentUserId={session.user.id}
              settings={settings}
              onSettingsUpdated={setSettings}
            />
          )}
          {activeItem.id === 'settings' && (
            <TeamSettingsAuditView
              initialTab="settings"
              userRole={session.user.role}
              currentUserId={session.user.id}
              settings={settings}
              onSettingsUpdated={setSettings}
            />
          )}
          {activeItem.id === 'setup' && (
            <AppsScriptSetupView
              backendMode={backendMode}
              onBackendUrlChanged={handleBackendUrlChanged}
            />
          )}
        </main>

        {/* Mobile Bottom Quick Navigation */}
        <nav
          aria-label="Quick Mobile Navigation"
          className="lg:hidden fixed bottom-0 inset-x-0 z-30 bg-white/95 backdrop-blur-md border-t border-slate-200 px-2 pt-1 pb-[max(0.25rem,env(safe-area-inset-bottom))] min-h-[60px] grid grid-cols-4 items-center"
        >
          {mobileBottomItems.map((item) => {
            const Icon = item.icon;
            const selected = activeItem.id === item.id;
            return (
              <button
                key={item.id}
                type="button"
                aria-current={selected ? 'page' : undefined}
                onClick={() => setActiveNav(item.id)}
                className={`flex flex-col items-center justify-center gap-0.5 min-h-[44px] py-1.5 rounded-lg text-[11px] font-semibold transition-colors cursor-pointer ${
                  selected ? 'text-teal-700' : 'text-slate-500 hover:text-navy-900'
                }`}
              >
                <Icon className="w-4 h-4" />
                <span className="truncate max-w-full px-1">{item.shortLabel}</span>
              </button>
            );
          })}
        </nav>
      </div>
    </div>
  );
}
