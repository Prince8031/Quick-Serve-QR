import {
  ArrowRight,
  BarChart3,
  CheckCircle2,
  ChefHat,
  Clock,
  CreditCard,
  Layers,
  Lock,
  Package,
  QrCode,
  Receipt,
  ShieldCheck,
  Smartphone,
  Users,
  Utensils,
} from 'lucide-react';
import { BrandLogo, Button, SafeImage } from './ui';
import { formatCurrency } from '../lib/domainRules';

interface LandingPageProps {
  onOpenSignIn: () => void;
  onOpenRegister: () => void;
  onExploreQrOrdering: () => void;
  onOpenSetup: () => void;
}

const HERO_IMG = '/src/assets/images/hero_dining_room_1797245665732.jpg';
const QR_SCAN_IMG = '/src/assets/images/qr_table_ordering_1797245665373.jpg';
const KITCHEN_IMG = '/src/assets/images/kitchen_pass_service_1797245667844.jpg';

const HOW_IT_WORKS = [
  {
    step: '01',
    title: 'Scan Table QR',
    description:
      'Guests scan the unique QR stand at their table with any smartphone camera — no app download or account sign-in required.',
  },
  {
    step: '02',
    title: 'Browse Menu & Order',
    description:
      'Diners explore dish photos, filter categories, customize kitchen notes, and submit their order with instant INR total calculation.',
  },
  {
    step: '03',
    title: 'Kitchen Prepares Live',
    description:
      'Tickets land directly on the Kitchen Display with prep timers, ingredient auto-deduction, and one-tap stage updates.',
  },
  {
    step: '04',
    title: 'Settle Bill & Release Table',
    description:
      'Cashiers accept Cash, UPI, Card, or Split payments against server-verified balances and automatically mark the table available.',
  },
];

const MANAGEMENT_PILLARS = [
  {
    icon: Utensils,
    title: 'Menu & Category Studio',
    description:
      'Manage categories, authoritative INR dish pricing, dietary labels, prep times, instant availability toggles, and Google Drive dish photos.',
  },
  {
    icon: QrCode,
    title: 'Floor & Table QR Control',
    description:
      'Track Available, Occupied, Reserved, and Bill Requested tables across dining zones with downloadable, printable, and rotatable QR codes.',
  },
  {
    icon: Users,
    title: 'Role-Based Team Access',
    description:
      'Dedicated workspaces for Owners, Managers, Cashiers, Kitchen Chefs, and Floor Staff with strict server-verified permissions.',
  },
  {
    icon: BarChart3,
    title: 'Live Revenue & Sales Analytics',
    description:
      'Track gross revenue, collected payments, average order value, top-selling dishes, payment method mix, and reorder watchlists.',
  },
];

const SECURITY_PILLARS = [
  {
    title: 'Server-Verified Pricing & Totals',
    description:
      'Every order subtotal, tax, and service charge is recalculated on the backend from authoritative MenuItems pricing — never trusted from the browser.',
  },
  {
    title: 'Private Sheets, Public Customer QR',
    description:
      'Your operational Google Sheets stay strictly private while validated table QR tokens serve the public mobile ordering portal seamlessly.',
  },
  {
    title: 'Role Enforcement & Audit Trail',
    description:
      'Salted SHA-256 authentication, expiring sessions, login rate limiting, idempotent checkout keys, and immutable AuditLogs on every change.',
  },
  {
    title: 'Zero Heavy Infrastructure',
    description:
      'Powered by modular Google Apps Script V8, 13 structured Google Sheets tables, and restaurant-isolated Google Drive media storage.',
  },
];

export function LandingPage({
  onOpenSignIn,
  onOpenRegister,
  onExploreQrOrdering,
  onOpenSetup,
}: LandingPageProps) {
  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 flex flex-col">
      {/* 1. Top Navigation Bar — 3-Zone Contract */}
      <header className="sticky top-0 z-30 bg-white/95 backdrop-blur-md border-b border-slate-200/80">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between gap-8">
          <a href="#top" aria-label="Quick Serve QR Home">
            <BrandLogo />
          </a>

          <nav
            aria-label="Landing Navigation"
            className="hidden md:flex items-center gap-7 text-sm font-medium text-slate-600"
          >
            <a href="#features" className="hover:text-navy-900 transition-colors whitespace-nowrap shrink-0">
              Features
            </a>
            <a href="#how-it-works" className="hover:text-navy-900 transition-colors whitespace-nowrap shrink-0">
              How It Works
            </a>
            <a href="#kitchen" className="hover:text-navy-900 transition-colors whitespace-nowrap shrink-0">
              Kitchen
            </a>
            <a href="#billing" className="hover:text-navy-900 transition-colors whitespace-nowrap shrink-0">
              Billing
            </a>
            <a href="#security" className="hover:text-navy-900 transition-colors whitespace-nowrap shrink-0">
              Security
            </a>
          </nav>

          <div className="shrink-0">
            <Button variant="primary" size="md" onClick={onOpenSignIn}>
              Staff Sign In
            </Button>
          </div>
        </div>
      </header>

      <main id="top" className="flex-1">
        {/* 2. Hero Section */}
        <section className="relative overflow-hidden bg-gradient-to-b from-white via-white to-slate-50 border-b border-slate-200/80">
          <div
            className="pointer-events-none absolute inset-x-0 top-0 h-[520px] bg-[radial-gradient(ellipse_at_top_right,rgba(15,118,110,0.09),transparent_55%),radial-gradient(ellipse_at_top_left,rgba(11,23,42,0.05),transparent_50%)]"
            aria-hidden="true"
          />

          <div className="relative max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pt-12 pb-16 lg:pt-20 lg:pb-24">
            <div className="grid lg:grid-cols-12 gap-10 lg:gap-12 items-stretch">
              {/* Left Narrative */}
              <div className="lg:col-span-6 flex flex-col justify-center space-y-7">
                <div className="space-y-4">
                  <p className="text-sm font-semibold text-teal-700 tracking-tight">
                    Quick Serve QR · Built for GIP Restaurant Operations
                  </p>
                  <h1 className="font-display text-4xl sm:text-5xl lg:text-[3.5rem] font-bold tracking-tight text-navy-900 leading-[1.08]">
                    Smart Restaurant Management. Simplified.
                  </h1>
                  <p className="text-base sm:text-lg text-slate-600 leading-relaxed max-w-xl">
                    Manage orders, tables, kitchen operations, billing and inventory from one powerful
                    platform.
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-3.5 pt-1">
                  <Button
                    variant="primary"
                    size="lg"
                    onClick={onOpenSignIn}
                    rightIcon={<ArrowRight className="w-4 h-4" />}
                  >
                    Staff Sign In
                  </Button>
                  <Button
                    variant="secondary"
                    size="lg"
                    onClick={onExploreQrOrdering}
                    leftIcon={<QrCode className="w-4 h-4 text-teal-700" />}
                  >
                    Explore Customer QR Ordering
                  </Button>
                </div>

                <div className="grid grid-cols-3 gap-6 pt-6 border-t border-slate-200">
                  <div>
                    <div className="font-mono tabular-nums text-2xl font-bold text-navy-900">13</div>
                    <div className="text-xs text-slate-500 mt-0.5">Structured Data Tables</div>
                  </div>
                  <div>
                    <div className="font-mono tabular-nums text-2xl font-bold text-navy-900">5 Roles</div>
                    <div className="text-xs text-slate-500 mt-0.5">Granular Access Control</div>
                  </div>
                  <div>
                    <div className="font-mono tabular-nums text-2xl font-bold text-teal-700">INR ₹</div>
                    <div className="text-xs text-slate-500 mt-0.5">Native Indian Billing</div>
                  </div>
                </div>
              </div>

              {/* Right Visual Composition: Photography + Structured Workspace Preview */}
              <div className="lg:col-span-6 flex flex-col justify-between gap-4">
                <div className="relative rounded-2xl overflow-hidden border border-slate-200/90 shadow-lg aspect-16/10 bg-navy-900">
                  <SafeImage
                    src={HERO_IMG}
                    alt="Modern dining room tables with minimalist QR stands at GIP Restaurant"
                    fallbackTitle="GIP Restaurant Dining Room"
                    priority
                    className="w-full h-full object-cover"
                  />
                  <div
                    className="absolute inset-0 bg-gradient-to-t from-navy-950/80 via-navy-950/20 to-transparent"
                    aria-hidden="true"
                  />
                  <div className="absolute bottom-4 left-4 right-4 flex items-end justify-between gap-4 text-white">
                    <div>
                      <p className="text-xs font-medium text-teal-300">GIP Restaurant · Dining Floor</p>
                      <p className="font-display text-lg font-bold leading-snug">
                        Instant table-side ordering without app friction
                      </p>
                    </div>
                  </div>
                </div>

                {/* Live-style Operations Dashboard Snapshot Card */}
                <div className="bg-navy-900 text-white rounded-2xl p-5 border border-navy-700/80 shadow-md space-y-4">
                  <div className="flex items-center justify-between gap-3 pb-3 border-b border-white/10">
                    <div>
                      <div className="font-display text-sm font-bold text-white">
                        Operations Command Preview
                      </div>
                      <div className="text-xs text-slate-400">
                        GIP Restaurant · Live Orders, KDS &amp; Settlement
                      </div>
                    </div>
                    <span className="font-mono text-xs text-teal-300">INR (₹)</span>
                  </div>

                  <div className="grid grid-cols-3 gap-3">
                    <div className="bg-white/5 rounded-xl p-3 border border-white/10">
                      <div className="text-[11px] text-slate-400">Order Flow</div>
                      <div className="font-mono tabular-nums text-base font-semibold text-white mt-1">
                        QR → KDS
                      </div>
                      <div className="text-[11px] text-teal-300 mt-0.5">15s kitchen sync</div>
                    </div>
                    <div className="bg-white/5 rounded-xl p-3 border border-white/10">
                      <div className="text-[11px] text-slate-400">Billing Ready</div>
                      <div className="font-mono tabular-nums text-base font-semibold text-white mt-1">
                        {formatCurrency(1850, '₹')}
                      </div>
                      <div className="text-[11px] text-slate-300 mt-0.5">Cash · UPI · Card</div>
                    </div>
                    <div className="bg-white/5 rounded-xl p-3 border border-white/10">
                      <div className="text-[11px] text-slate-400">Stock Guard</div>
                      <div className="font-mono tabular-nums text-base font-semibold text-white mt-1">
                        Auto-Deduct
                      </div>
                      <div className="text-[11px] text-amber-300 mt-0.5">Low-stock alerts</div>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* 3. Platform Features — Asymmetric Bento Grid */}
        <section id="features" className="py-16 lg:py-24 max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 space-y-12">
          <div className="max-w-2xl space-y-3">
            <p className="text-xs font-semibold text-teal-700 tracking-wide">Unified Platform</p>
            <h2 className="font-display text-3xl sm:text-4xl font-bold tracking-tight text-navy-900">
              Every service touchpoint connected in one operational workflow.
            </h2>
            <p className="text-base text-slate-600 leading-relaxed">
              Eliminate handwritten slips, manual price errors, and disconnected spreadsheets. Every
              table scan, kitchen ticket, payment, and stock movement stays synchronized.
            </p>
          </div>

          <div className="grid md:grid-cols-12 gap-6">
            <div className="md:col-span-7 bg-white border border-slate-200/90 rounded-2xl p-7 flex flex-col justify-between gap-6">
              <div className="space-y-3">
                <div className="w-10 h-10 rounded-xl bg-teal-50 text-teal-700 flex items-center justify-center">
                  <Smartphone className="w-5 h-5" />
                </div>
                <h3 className="font-display text-xl font-bold text-navy-900">
                  Frictionless Mobile QR Ordering
                </h3>
                <p className="text-sm text-slate-600 leading-relaxed max-w-lg">
                  Guests scan their table QR code to browse live dish photography, filter by category,
                  add allergies or spice preferences, and track preparation stages from their phone.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-6 pt-4 border-t border-slate-100 text-xs font-medium text-slate-600">
                <span>Unique per-table tokens</span>
                <span aria-hidden="true">·</span>
                <span>Idempotent order checkout</span>
                <span aria-hidden="true">·</span>
                <span>Live 10s order tracking</span>
              </div>
            </div>

            <div className="md:col-span-5 bg-navy-900 text-white rounded-2xl p-7 flex flex-col justify-between gap-6">
              <div className="space-y-3">
                <div className="w-10 h-10 rounded-xl bg-teal-500/20 text-teal-300 flex items-center justify-center">
                  <ChefHat className="w-5 h-5" />
                </div>
                <h3 className="font-display text-xl font-bold text-white">
                  High-Visibility Kitchen Display
                </h3>
                <p className="text-sm text-slate-300 leading-relaxed">
                  FIFO order tickets with elapsed preparation timers, overdue threshold alerts, and
                  one-tap status advancement from Confirmed to Served.
                </p>
              </div>
              <div className="text-xs font-mono text-teal-300 pt-4 border-t border-white/10">
                PENDING → CONFIRMED → PREPARING → READY → SERVED
              </div>
            </div>

            <div className="md:col-span-5 bg-white border border-slate-200/90 rounded-2xl p-7 space-y-3">
              <div className="w-10 h-10 rounded-xl bg-slate-100 text-navy-900 flex items-center justify-center">
                <Receipt className="w-5 h-5" />
              </div>
              <h3 className="font-display text-xl font-bold text-navy-900">
                Server-Verified INR Billing
              </h3>
              <p className="text-sm text-slate-600 leading-relaxed">
                Generate itemized bills with configurable GST/tax and service charge rates. Record
                full or partial Cash, UPI, Card, and Split payments with duplicate-charge protection.
              </p>
            </div>

            <div className="md:col-span-7 bg-white border border-slate-200/90 rounded-2xl p-7 space-y-3">
              <div className="w-10 h-10 rounded-xl bg-teal-50 text-teal-700 flex items-center justify-center">
                <Package className="w-5 h-5" />
              </div>
              <h3 className="font-display text-xl font-bold text-navy-900">
                Linked Ingredient Inventory &amp; Audit Ledger
              </h3>
              <p className="text-sm text-slate-600 leading-relaxed">
                Link menu items directly to ingredient SKUs for automatic stock deduction when orders
                are placed. Log restocks, kitchen usage, and waste with an immutable StockTransactions
                ledger and proactive low-stock watchlists.
              </p>
            </div>
          </div>
        </section>

        {/* 4. How QR Ordering Works */}
        <section id="how-it-works" className="py-16 lg:py-24 bg-white border-y border-slate-200/80">
          <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
            <div className="grid lg:grid-cols-12 gap-12 items-center">
              <div className="lg:col-span-5">
                <div className="rounded-2xl overflow-hidden border border-slate-200 shadow-sm aspect-4/3 bg-slate-100">
                  <SafeImage
                    src={QR_SCAN_IMG}
                    alt="Guest scanning tabletop QR stand to view the digital restaurant menu"
                    fallbackTitle="Table-Side QR Scanning"
                    className="w-full h-full object-cover"
                  />
                </div>
              </div>

              <div className="lg:col-span-7 space-y-8">
                <div className="space-y-3">
                  <p className="text-xs font-semibold text-teal-700">How QR Ordering Works</p>
                  <h2 className="font-display text-3xl sm:text-4xl font-bold tracking-tight text-navy-900">
                    From table scan to kitchen ticket in seconds.
                  </h2>
                </div>

                <div className="grid sm:grid-cols-2 gap-6">
                  {HOW_IT_WORKS.map((item) => (
                    <div key={item.step} className="space-y-2 pt-4 border-t border-slate-200">
                      <div className="font-mono text-xs font-semibold text-teal-700">
                        Step {item.step}
                      </div>
                      <h3 className="font-display text-lg font-bold text-navy-900">{item.title}</h3>
                      <p className="text-sm text-slate-600 leading-relaxed">{item.description}</p>
                    </div>
                  ))}
                </div>

                <div className="pt-2">
                  <Button
                    variant="subtle"
                    size="md"
                    onClick={onExploreQrOrdering}
                    rightIcon={<ArrowRight className="w-4 h-4" />}
                  >
                    Try Customer QR Ordering
                  </Button>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* 5. Restaurant Management Features */}
        <section id="operations" className="py-16 lg:py-24 max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 space-y-12">
          <div className="flex flex-wrap items-end justify-between gap-6">
            <div className="max-w-2xl space-y-3">
              <p className="text-xs font-semibold text-teal-700">Restaurant Management</p>
              <h2 className="font-display text-3xl sm:text-4xl font-bold tracking-tight text-navy-900">
                Built for daily service speed and multi-role clarity.
              </h2>
            </div>
            <Button variant="secondary" size="md" onClick={onOpenRegister}>
              Register a Restaurant
            </Button>
          </div>

          <div className="grid sm:grid-cols-2 gap-6">
            {MANAGEMENT_PILLARS.map((pillar) => {
              const Icon = pillar.icon;
              return (
                <div
                  key={pillar.title}
                  className="bg-white border border-slate-200/90 rounded-2xl p-6 space-y-3"
                >
                  <div className="w-10 h-10 rounded-xl bg-slate-100 text-teal-700 flex items-center justify-center">
                    <Icon className="w-5 h-5" />
                  </div>
                  <h3 className="font-display text-lg font-bold text-navy-900">{pillar.title}</h3>
                  <p className="text-sm text-slate-600 leading-relaxed">{pillar.description}</p>
                </div>
              );
            })}
          </div>
        </section>

        {/* 6. Kitchen Management Spotlight */}
        <section id="kitchen" className="py-16 lg:py-24 bg-white border-y border-slate-200/80">
          <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 grid lg:grid-cols-12 gap-12 items-center">
            <div className="lg:col-span-6 space-y-6">
              <div className="space-y-3">
                <p className="text-xs font-semibold text-teal-700">Kitchen Display System</p>
                <h2 className="font-display text-3xl sm:text-4xl font-bold tracking-tight text-navy-900">
                  Zero missed tickets. Clear prep timers on every pass.
                </h2>
                <p className="text-base text-slate-600 leading-relaxed">
                  Chefs see incoming table orders ordered strictly first-in, first-out. Guest notes
                  and dietary instructions stand out clearly, overdue dishes highlight automatically,
                  and every stage update reflects immediately for guests and floor staff.
                </p>
              </div>

              {/* Clean Realistic Kitchen Ticket Example */}
              <div className="bg-slate-50 border border-slate-200 rounded-2xl p-5 space-y-4">
                <div className="flex items-center justify-between pb-3 border-b border-slate-200">
                  <div>
                    <div className="font-mono text-sm font-bold text-navy-900">
                      Ticket Example · Table T4
                    </div>
                    <div className="text-xs text-slate-500">Main Dining · Kitchen Queue</div>
                  </div>
                  <div className="inline-flex items-center gap-1.5 font-mono text-xs font-semibold text-teal-800">
                    <Clock className="w-3.5 h-3.5" />
                    <span>06m · PREPARING</span>
                  </div>
                </div>
                <ul className="space-y-2 text-sm text-slate-700">
                  <li className="flex justify-between">
                    <span>
                      <strong className="font-mono text-teal-800 mr-2">2×</strong>Paneer Tikka Masala
                    </span>
                    <span className="text-xs text-amber-800 font-medium">Medium spice</span>
                  </li>
                  <li className="flex justify-between">
                    <span>
                      <strong className="font-mono text-teal-800 mr-2">3×</strong>Garlic Butter Naan
                    </span>
                    <span className="text-xs text-slate-500">Serve hot together</span>
                  </li>
                </ul>
              </div>
            </div>

            <div className="lg:col-span-6">
              <div className="rounded-2xl overflow-hidden border border-slate-200 shadow-sm aspect-4/3 bg-navy-900">
                <SafeImage
                  src={KITCHEN_IMG}
                  alt="Chefs plating dishes at a clean modern restaurant kitchen pass"
                  fallbackTitle="Kitchen Pass Service"
                  className="w-full h-full object-cover"
                />
              </div>
            </div>
          </div>
        </section>

        {/* 7. Billing and Inventory */}
        <section id="billing" className="py-16 lg:py-24 max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="grid lg:grid-cols-12 gap-8 items-stretch">
            <div className="lg:col-span-6 bg-white border border-slate-200/90 rounded-2xl p-7 flex flex-col justify-between space-y-6">
              <div className="space-y-3">
                <div className="w-10 h-10 rounded-xl bg-teal-50 text-teal-700 flex items-center justify-center">
                  <CreditCard className="w-5 h-5" />
                </div>
                <h2 className="font-display text-2xl font-bold text-navy-900">
                  Accurate Billing &amp; Multi-Mode Settlement
                </h2>
                <p className="text-sm text-slate-600 leading-relaxed">
                  Handle Cash, UPI, Card, and Split payments with real-time remaining balances. Every
                  invoice formats cleanly in Indian Rupees (₹) with automatic table release once
                  fully settled.
                </p>
              </div>

              <div className="bg-slate-50 border border-slate-200 rounded-xl p-4 space-y-2 text-sm">
                <div className="flex justify-between text-slate-600">
                  <span>Subtotal</span>
                  <span className="font-mono tabular-nums">{formatCurrency(1250, '₹')}</span>
                </div>
                <div className="flex justify-between text-slate-600">
                  <span>GST / Tax (5%)</span>
                  <span className="font-mono tabular-nums">{formatCurrency(62.5, '₹')}</span>
                </div>
                <div className="flex justify-between text-slate-600">
                  <span>Service Charge (5%)</span>
                  <span className="font-mono tabular-nums">{formatCurrency(62.5, '₹')}</span>
                </div>
                <div className="flex justify-between font-bold text-navy-900 pt-2 border-t border-slate-200">
                  <span>Server-Verified Total</span>
                  <span className="font-mono tabular-nums text-teal-800">
                    {formatCurrency(1375, '₹')}
                  </span>
                </div>
              </div>
            </div>

            <div className="lg:col-span-6 bg-white border border-slate-200/90 rounded-2xl p-7 flex flex-col justify-between space-y-6">
              <div className="space-y-3">
                <div className="w-10 h-10 rounded-xl bg-slate-100 text-navy-900 flex items-center justify-center">
                  <Layers className="w-5 h-5" />
                </div>
                <h2 className="font-display text-2xl font-bold text-navy-900">
                  Real-Time Stock &amp; Reorder Protection
                </h2>
                <p className="text-sm text-slate-600 leading-relaxed">
                  Monitor ingredient quantities, unit costs, and supplier reorder levels in real
                  time. Every restock (IN), usage (OUT), spoilage (WASTE), and dish sale records an
                  exact before-and-after balance.
                </p>
              </div>

              <div className="space-y-3 pt-2 border-t border-slate-100 text-sm">
                <div className="flex items-center justify-between py-1">
                  <span className="font-medium text-navy-900">Automatic Order Deduction</span>
                  <span className="text-xs font-semibold text-emerald-700">Linked to MenuItems</span>
                </div>
                <div className="flex items-center justify-between py-1 border-t border-slate-100">
                  <span className="font-medium text-navy-900">Low-Stock Watchlist</span>
                  <span className="text-xs font-semibold text-amber-700">Dashboard Alerts</span>
                </div>
                <div className="flex items-center justify-between py-1 border-t border-slate-100">
                  <span className="font-medium text-navy-900">StockTransactions History</span>
                  <span className="text-xs font-semibold text-teal-700">Immutable Ledger</span>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* 8. Security & Technology */}
        <section id="security" className="py-16 lg:py-24 bg-navy-900 text-white">
          <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 space-y-12">
            <div className="max-w-2xl space-y-3">
              <div className="inline-flex items-center gap-2 text-xs font-semibold text-teal-300">
                <ShieldCheck className="w-4 h-4" />
                <span>Security &amp; Architecture</span>
              </div>
              <h2 className="font-display text-3xl sm:text-4xl font-bold tracking-tight text-white">
                Enterprise-grade operational controls backed by your own workspace.
              </h2>
              <p className="text-base text-slate-300 leading-relaxed">
                Designed from day one to keep restaurant financial data private, block unauthorized
                modifications, and deliver fast customer ordering on any mobile network.
              </p>
            </div>

            <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-6">
              {SECURITY_PILLARS.map((item) => (
                <div
                  key={item.title}
                  className="bg-navy-800/80 border border-white/10 rounded-2xl p-6 space-y-2.5"
                >
                  <CheckCircle2 className="w-5 h-5 text-teal-400" />
                  <h3 className="font-display text-base font-bold text-white">{item.title}</h3>
                  <p className="text-sm text-slate-300 leading-relaxed">{item.description}</p>
                </div>
              ))}
            </div>

            <div className="pt-6 border-t border-white/10 flex flex-wrap items-center justify-between gap-6">
              <div className="space-y-1">
                <div className="font-display text-xl font-bold text-white">
                  Ready to open your service floor?
                </div>
                <p className="text-sm text-slate-300">
                  Sign in with your restaurant staff account or explore the mobile customer QR menu.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-3">
                <Button variant="primary" size="lg" onClick={onOpenSignIn} leftIcon={<Lock className="w-4 h-4" />}>
                  Staff Sign In
                </Button>
                <Button
                  variant="secondary"
                  size="lg"
                  onClick={onExploreQrOrdering}
                  className="bg-white/10 text-white border-white/20 hover:bg-white/15 hover:text-white"
                >
                  Explore Customer QR Ordering
                </Button>
              </div>
            </div>
          </div>
        </section>
      </main>

      {/* 9. Quiet Professional Footer */}
      <footer className="bg-white border-t border-slate-200">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-10 flex flex-col md:flex-row items-start md:items-center justify-between gap-6">
          <div className="space-y-1.5">
            <BrandLogo />
            <p className="text-xs text-slate-500">
              Restaurant Operations &amp; Table-Side QR Ordering · GIP Restaurant
            </p>
            <p className="text-xs font-medium text-slate-600">
              Developed by <span className="text-navy-900 font-semibold">Prince Kumar</span>
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-6 text-sm font-medium text-slate-600">
            <button type="button" onClick={onOpenSignIn} className="hover:text-navy-900 cursor-pointer">
              Staff Sign In
            </button>
            <button type="button" onClick={onOpenRegister} className="hover:text-navy-900 cursor-pointer">
              Register Restaurant
            </button>
            <button type="button" onClick={onExploreQrOrdering} className="hover:text-navy-900 cursor-pointer">
              Customer QR Menu
            </button>
            <button type="button" onClick={onOpenSetup} className="hover:text-navy-900 cursor-pointer">
              Backend Setup
            </button>
          </div>
        </div>
      </footer>
    </div>
  );
}
