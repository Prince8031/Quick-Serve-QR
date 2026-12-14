import React, { useEffect, useState } from 'react';
import {
  BarChart3,
  ChefHat,
  ClipboardList,
  Code2,
  CreditCard,
  LogOut,
  Menu,
  Package,
  QrCode,
  Shield,
  Utensils,
  X,
} from 'lucide-react';
import type { AuthSession, BackendMode, RestaurantSettings, UserRole } from './types';
import {
  callBackend,
  clearApiSessionToken,
  getBackendMode,
  setSessionExpiredHandler,
} from './lib/apiClient';
import { canRolePerformAction, resolveCurrencySymbol } from './lib/domainRules';
import { BrandLogo, Button } from './components/ui';
import { LandingPage } from './components/LandingPage';
import { AuthScreen } from './components/AuthScreen';
import { OverviewReportsView } from './components/OverviewReportsView';
import { OrdersAndKitchenView } from './components/OrdersAndKitchenView';
import { MenuManagerView } from './components/MenuManagerView';
import { TablesQrView } from './components/TablesQrView';
import { BillingPaymentsView } from './components/BillingPaymentsView';
import { InventoryView } from './components/InventoryView';
import { TeamSettingsAuditView } from './components/TeamSettingsAuditView';
import { CustomerQrMenuView } from './components/CustomerQrMenuView';
import { AppsScriptSetupView } from './components/AppsScriptSetupView';

export type NavSection =
  | 'overview'
  | 'orders'
  | 'kitchen'
  | 'menu'
  | 'tables'
  | 'billing'
  | 'inventory'
  | 'admin'
  | 'setup';

interface NavItem {
  id: NavSection;
  label: string;
  shortLabel: string;
  group: 'Operations' | 'Floor & Stock' | 'Administration';
  icon: React.ComponentType<{ className?: string }>;
  allowedRoles: UserRole[];
}

const NAV_ITEMS: NavItem[] = [
  {
    id: 'overview',
    label: 'Dashboard & Reports',
    shortLabel: 'Dashboard',
    group: 'Operations',
    icon: BarChart3,
    allowedRoles: ['OWNER', 'MANAGER'],
  },
  {
    id: 'orders',
    label: 'Live Orders',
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
    group: 'Floor & Stock',
    icon: Utensils,
    allowedRoles: ['OWNER', 'MANAGER', 'KITCHEN'],
  },
  {
    id: 'tables',
    label: 'Tables & QR Codes',
    shortLabel: 'Tables',
    group: 'Floor & Stock',
    icon: QrCode,
    allowedRoles: ['OWNER', 'MANAGER', 'CASHIER', 'STAFF'],
  },
  {
    id: 'billing',
    label: 'Billing & Payments',
    shortLabel: 'Billing',
    group: 'Floor & Stock',
    icon: CreditCard,
    allowedRoles: ['OWNER', 'MANAGER', 'CASHIER'],
  },
  {
    id: 'inventory',
    label: 'Inventory & Stock',
    shortLabel: 'Inventory',
    group: 'Floor & Stock',
    icon: Package,
    allowedRoles: ['OWNER', 'MANAGER', 'KITCHEN'],
  },
  {
    id: 'admin',
    label: 'Staff, Settings & Audit',
    shortLabel: 'Admin',
    group: 'Administration',
    icon: Shield,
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

const NAV_GROUPS: Array<NavItem['group']> = ['Operations', 'Floor & Stock', 'Administration'];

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
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [settings, setSettings] = useState<RestaurantSettings>(DEFAULT_SETTINGS);
  const [activeQrToken, setActiveQrToken] = useState<string>(() => readInitialQrFromUrl());
  const [openedQrFromPreview, setOpenedQrFromPreview] = useState(false);
  const [guestView, setGuestView] = useState<'landing' | 'login' | 'register' | 'setup'>('landing');
  const [sessionNotice, setSessionNotice] = useState('');

  // Auto-sign out gracefully when backend reports UNAUTHORIZED (e.g. expired session)
  useEffect(() => {
    setSessionExpiredHandler((reason) => {
      setSession(null);
      setSessionNotice(reason);
      setGuestView('login');
    });
    return () => setSessionExpiredHandler(null);
  }, []);

  // Allow closing mobile navigation drawer with Escape
  useEffect(() => {
    if (!mobileNavOpen) return;
    function onKey(e: KeyboardEvent) {
      if (e.key === 'Escape') setMobileNavOpen(false);
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [mobileNavOpen]);

  // Sync settings from Google Sheets once signed in
  useEffect(() => {
    if (!session) return;
    setSettings((prev) => ({
      ...prev,
      restaurantId: session.restaurant.id,
      currencySymbol: resolveCurrencySymbol(undefined, session.restaurant.currency),
    }));
    callBackend<RestaurantSettings>('settings.get')
      .then((s) =>
        setSettings({
          ...s,
          currencySymbol: resolveCurrencySymbol(s.currencySymbol, session.restaurant.currency),
        })
      )
      .catch(() => {});
  }, [session]);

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
    try {
      await callBackend('auth.logout');
    } catch {
      // Clear local session regardless
    }
    clearApiSessionToken();
    setSession(null);
    setGuestView('login');
  }

  function openQrMenu(qrToken: string) {
    setOpenedQrFromPreview(true);
    setActiveQrToken(qrToken);
    if (typeof window !== 'undefined') {
      const url = new URL(window.location.href);
      url.searchParams.set('qr', qrToken);
      window.history.replaceState({}, '', url.toString());
    }
  }

  function exitQrMenu() {
    setOpenedQrFromPreview(false);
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
          onOpenQuickQrPreview={() => openQrMenu('qsqr_bistro01_t1a8f92e')}
          onBackToLanding={() => setGuestView('landing')}
        />
      );
    }

    return (
      <LandingPage
        onOpenSignIn={() => setGuestView('login')}
        onOpenRegister={() => setGuestView('register')}
        onExploreQrOrdering={() => openQrMenu('qsqr_bistro01_t1a8f92e')}
        onOpenSetup={() => setGuestView('setup')}
      />
    );
  }

  // 3. Authenticated Workspace Shell
  const allowedNavItems = NAV_ITEMS.filter((item) =>
    canRolePerformAction(session.user.role, item.allowedRoles)
  );
  const activeItem = allowedNavItems.find((n) => n.id === activeNav) || allowedNavItems[0];
  const mobileBottomItems = allowedNavItems.filter((n) => n.id !== 'setup').slice(0, 4);

  const initials = session.user.fullName
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() || '')
    .join('');

  return (
    <div className="min-h-screen bg-slate-50 flex">
      {/* Desktop Deep Navy Sidebar */}
      <aside className="hidden lg:flex lg:flex-col lg:w-64 lg:shrink-0 bg-navy-900 text-white border-r border-navy-800 sticky top-0 h-screen">
        <div className="h-16 px-5 border-b border-white/10 flex items-center justify-between">
          <BrandLogo variant="dark" />
        </div>

        <nav aria-label="Primary Workspace" className="flex-1 px-3 py-4 space-y-5 overflow-y-auto">
          {NAV_GROUPS.map((group) => {
            const itemsInGroup = allowedNavItems.filter((i) => i.group === group);
            if (itemsInGroup.length === 0) return null;
            return (
              <div key={group} className="space-y-1">
                <div className="px-3 pb-1 text-[11px] font-semibold tracking-wide text-slate-400">
                  {group}
                </div>
                {itemsInGroup.map((item) => {
                  const Icon = item.icon;
                  const selected = activeItem.id === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      aria-current={selected ? 'page' : undefined}
                      onClick={() => setActiveNav(item.id)}
                      className={`w-full flex items-center gap-3 px-3 py-2.5 text-sm rounded-xl transition-all duration-150 cursor-pointer whitespace-nowrap ${
                        selected
                          ? 'bg-teal-700 text-white font-semibold shadow-sm'
                          : 'text-slate-300 hover:bg-white/8 hover:text-white'
                      }`}
                    >
                      <Icon className={`w-4 h-4 shrink-0 ${selected ? 'text-white' : 'text-slate-400'}`} />
                      <span className="truncate">{item.label}</span>
                    </button>
                  );
                })}
              </div>
            );
          })}
        </nav>

        <div className="p-4 border-t border-white/10 space-y-3 bg-navy-950/40">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-9 h-9 rounded-lg bg-teal-700/30 border border-teal-500/30 text-teal-200 font-display font-bold text-xs flex items-center justify-center shrink-0">
              {initials || 'QS'}
            </div>
            <div className="min-w-0 flex-1">
              <div className="text-xs font-semibold text-white truncate">{session.user.fullName}</div>
              <div className="text-[11px] text-slate-400 truncate">
                {session.user.role} · {session.restaurant.name}
              </div>
            </div>
          </div>
          <button
            type="button"
            onClick={handleSignOut}
            className="w-full inline-flex items-center justify-center gap-2 px-3 py-2 text-xs font-semibold text-slate-200 bg-white/5 hover:bg-white/12 border border-white/10 rounded-lg transition-colors cursor-pointer"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span>Sign Out</span>
          </button>
          <p className="text-[11px] text-slate-400 text-center pt-1">
            Developed by <span className="text-slate-200 font-medium">Prince Kumar</span>
          </p>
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
                className="p-2 text-slate-300 hover:text-white hover:bg-white/10 rounded-lg cursor-pointer"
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
                Sign Out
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
        {/* Top Bar — Clean 3-Zone Header */}
        <header className="h-16 bg-white/95 backdrop-blur-md border-b border-slate-200/90 px-4 sm:px-6 lg:px-8 flex items-center justify-between gap-4 sticky top-0 z-20">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              aria-label="Open navigation menu"
              onClick={() => setMobileNavOpen(true)}
              className="lg:hidden p-2 -ml-2 text-slate-700 hover:text-navy-900 hover:bg-slate-100 rounded-lg cursor-pointer"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="text-sm text-slate-500 truncate flex items-center gap-2">
              <span className="font-display font-bold text-navy-900 truncate">
                {session.restaurant.name}
              </span>
              <span className="text-slate-300" aria-hidden="true">
                /
              </span>
              <span className="text-slate-600 font-medium truncate">{activeItem.label}</span>
            </div>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            <span className="hidden md:inline text-xs font-medium text-slate-500 whitespace-nowrap">
              {backendMode === 'LIVE_APPS_SCRIPT' ? 'Live Google Sheets' : 'Local Sandbox'}
            </span>
            {activeItem.id === 'setup' ? (
              <Button
                variant="secondary"
                size="sm"
                onClick={() => {
                  const hasTables = allowedNavItems.some((n) => n.id === 'tables');
                  setActiveNav(hasTables ? 'tables' : allowedNavItems[0].id);
                }}
              >
                {allowedNavItems.some((n) => n.id === 'tables') ? 'Tables & QR' : 'Back to Workspace'}
              </Button>
            ) : allowedNavItems.some((n) => n.id === 'tables') && activeItem.id !== 'tables' ? (
              <Button
                variant="primary"
                size="sm"
                leftIcon={<QrCode className="w-3.5 h-3.5" />}
                onClick={() => setActiveNav('tables')}
              >
                Table QRs
              </Button>
            ) : (
              <Button variant="secondary" size="sm" onClick={() => setActiveNav('setup')}>
                Backend Setup
              </Button>
            )}
          </div>
        </header>

        <main className="flex-1 p-4 sm:p-6 lg:p-8 pb-24 lg:pb-10 max-w-[1440px] w-full mx-auto">
          {activeItem.id === 'overview' && (
            <OverviewReportsView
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
          {activeItem.id === 'menu' && (
            <MenuManagerView userRole={session.user.role} settings={settings} />
          )}
          {activeItem.id === 'tables' && (
            <TablesQrView
              userRole={session.user.role}
              restaurantName={session.restaurant.name}
              onOpenCustomerQr={openQrMenu}
              onOpenSetup={() => setActiveNav('setup')}
            />
          )}
          {activeItem.id === 'billing' && (
            <BillingPaymentsView settings={settings} restaurantName={session.restaurant.name} />
          )}
          {activeItem.id === 'inventory' && (
            <InventoryView userRole={session.user.role} settings={settings} />
          )}
          {activeItem.id === 'admin' && (
            <TeamSettingsAuditView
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

        {/* Mobile Bottom Quick Navigation (<= 60px, well under 15% mobile height cap) */}
        <nav
          aria-label="Quick Mobile Navigation"
          className="lg:hidden fixed bottom-0 inset-x-0 z-30 bg-white/95 backdrop-blur-md border-t border-slate-200 px-2 h-15 grid grid-cols-4 items-center"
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
                className={`flex flex-col items-center justify-center gap-0.5 py-1.5 rounded-lg text-[11px] font-semibold transition-colors cursor-pointer ${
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
