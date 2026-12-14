import React, { useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  ChevronDown,
  ChevronUp,
  Cloud,
  Eye,
  EyeOff,
  Lock,
  QrCode,
  ShieldCheck,
} from 'lucide-react';
import type { AuthSession, BackendMode } from '../types';
import {
  callBackend,
  getConfiguredAppsScriptUrl,
  setApiSessionToken,
  setConfiguredAppsScriptUrl,
} from '../lib/apiClient';
import { isValidAppsScriptUrl } from '../lib/domainRules';
import { getSandboxDemoCredentials } from '../lib/sandboxEngine';
import {
  AlertBanner,
  BrandLogo,
  Button,
  FormField,
  Input,
  SafeImage,
  SegmentedTabs,
  Select,
} from './ui';

interface AuthScreenProps {
  initialTab?: 'login' | 'register';
  backendMode: BackendMode;
  sessionNotice?: string;
  onAuthenticated: (session: AuthSession) => void;
  onBackendUrlChanged: () => void;
  onOpenSetupPreview: () => void;
  onOpenQuickQrPreview: () => void;
  onBackToLanding: () => void;
}

const AUTH_IMG = '/src/assets/images/auth_hospitality_ambiance_1797245667129.jpg';

export function AuthScreen({
  initialTab = 'login',
  backendMode,
  sessionNotice,
  onAuthenticated,
  onBackendUrlChanged,
  onOpenSetupPreview,
  onOpenQuickQrPreview,
  onBackToLanding,
}: AuthScreenProps) {
  // Never prefill credentials in login or registration fields
  const [tab, setTab] = useState<'login' | 'register'>(initialTab);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [fullName, setFullName] = useState('');
  const [restaurantName, setRestaurantName] = useState('');
  const [currency, setCurrency] = useState('INR');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});

  const [scriptUrlInput, setScriptUrlInput] = useState(getConfiguredAppsScriptUrl());
  const [urlMessage, setUrlMessage] = useState('');
  const [showUrlConfig, setShowUrlConfig] = useState(false);
  const [showSandboxHelper, setShowSandboxHelper] = useState(false);

  const sandboxAccounts = getSandboxDemoCredentials();

  function validateForm(): boolean {
    const next: Record<string, string> = {};
    const trimmedEmail = email.trim();

    if (!trimmedEmail) {
      next.email = 'Work email is required.';
    } else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmedEmail)) {
      next.email = 'Enter a valid email address.';
    }

    if (!password) {
      next.password = 'Password is required.';
    } else if (tab === 'register' && password.length < 8) {
      next.password = 'Password must be at least 8 characters.';
    }

    if (tab === 'register') {
      if (restaurantName.trim().length < 2) {
        next.restaurantName = 'Restaurant name must be at least 2 characters.';
      }
      if (fullName.trim().length < 2) {
        next.fullName = 'Owner full name must be at least 2 characters.';
      }
    }

    setFieldErrors(next);
    return Object.keys(next).length === 0;
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    if (!validateForm()) return;

    setLoading(true);
    try {
      const action = tab === 'login' ? 'auth.login' : 'auth.registerOwner';
      const payload =
        tab === 'login'
          ? { email: email.trim(), password }
          : {
              email: email.trim(),
              password,
              fullName: fullName.trim(),
              restaurantName: restaurantName.trim(),
              currency,
            };
      const session = await callBackend<AuthSession>(action, payload);
      setApiSessionToken(session.token);
      onAuthenticated(session);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Authentication failed. Please check your credentials.');
    } finally {
      setLoading(false);
    }
  }

  function handleSaveScriptUrl(e: React.FormEvent) {
    e.preventDefault();
    setUrlMessage('');
    const trimmed = scriptUrlInput.trim();
    if (!trimmed) {
      setConfiguredAppsScriptUrl('');
      onBackendUrlChanged();
      setUrlMessage('Switched to Local Sandbox preview.');
      return;
    }
    if (!isValidAppsScriptUrl(trimmed)) {
      setUrlMessage('URL must start with https://script.google.com/macros/s/ and end with /exec.');
      return;
    }
    setConfiguredAppsScriptUrl(trimmed);
    onBackendUrlChanged();
    setUrlMessage('Live Apps Script URL saved. Sign in with your restaurant account.');
  }

  return (
    <div className="min-h-screen bg-slate-50 grid lg:grid-cols-12">
      {/* Left Split: Deep Navy Brand & Hospitality Photography Panel */}
      <aside className="hidden lg:flex lg:col-span-5 xl:col-span-5 relative bg-navy-900 text-white flex-col justify-between p-10 overflow-hidden">
        <div className="absolute inset-0">
          <SafeImage
            src={AUTH_IMG}
            alt="Upscale contemporary restaurant interior"
            fallbackTitle="Quick Serve QR"
            priority
            className="w-full h-full object-cover opacity-35"
          />
          <div
            className="absolute inset-0 bg-gradient-to-b from-navy-950/90 via-navy-900/75 to-navy-950/95"
            aria-hidden="true"
          />
        </div>

        <div className="relative z-10 flex items-center justify-between gap-4">
          <button
            type="button"
            onClick={onBackToLanding}
            className="cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-400 rounded-lg"
            aria-label="Return to Quick Serve QR Home"
          >
            <BrandLogo variant="dark" />
          </button>
          <button
            type="button"
            onClick={onBackToLanding}
            className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-300 hover:text-white transition-colors cursor-pointer whitespace-nowrap"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>Back to Home</span>
          </button>
        </div>

        <div className="relative z-10 space-y-6 my-auto py-12">
          <p className="text-xs font-semibold text-teal-300 tracking-wide">
            GIP Restaurant Operations Console
          </p>
          <h1 className="font-display text-3xl xl:text-4xl font-bold tracking-tight leading-[1.15] text-white">
            Precision hospitality from table QR scan to kitchen pass and billing.
          </h1>
          <p className="text-sm text-slate-300 leading-relaxed max-w-md">
            Sign in with your assigned staff role to manage live orders, kitchen tickets, table QR
            codes, INR payments, inventory stock, and sales reports.
          </p>

          <div className="space-y-3 pt-4 border-t border-white/10 text-xs text-slate-300">
            <div className="flex items-center gap-2.5">
              <ShieldCheck className="w-4 h-4 text-teal-400 shrink-0" />
              <span>Role-based workspace access verified against your backend</span>
            </div>
            <div className="flex items-center gap-2.5">
              <Cloud className="w-4 h-4 text-teal-400 shrink-0" />
              <span>
                Connected mode:{' '}
                <strong className="text-white">
                  {backendMode === 'LIVE_APPS_SCRIPT' ? 'Live Google Apps Script' : 'Local Sandbox Preview'}
                </strong>
              </span>
            </div>
          </div>
        </div>

        <div className="relative z-10 flex items-center justify-between gap-4 pt-6 border-t border-white/10 text-xs text-slate-400">
          <span>Developed by <span className="text-slate-200 font-medium">Prince Kumar</span></span>
          <button
            type="button"
            onClick={onOpenQuickQrPreview}
            className="inline-flex items-center gap-1.5 text-teal-300 hover:text-teal-200 font-medium cursor-pointer"
          >
            <QrCode className="w-3.5 h-3.5" />
            <span>Customer QR Menu</span>
          </button>
        </div>
      </aside>

      {/* Right Split: Clean Authentication Form */}
      <div className="lg:col-span-7 xl:col-span-7 flex flex-col min-h-screen">
        {/* Mobile / Tablet Top Header */}
        <header className="lg:hidden bg-white border-b border-slate-200 px-4 sm:px-6 h-16 flex items-center justify-between gap-4">
          <button type="button" onClick={onBackToLanding} className="cursor-pointer">
            <BrandLogo />
          </button>
          <button
            type="button"
            onClick={onBackToLanding}
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-600 hover:text-navy-900 cursor-pointer"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>Home</span>
          </button>
        </header>

        <main className="flex-1 flex flex-col justify-center px-4 sm:px-8 lg:px-14 xl:px-20 py-10">
          <div className="w-full max-w-md mx-auto space-y-7">
            <div className="space-y-2">
              <h2 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-navy-900">
                {tab === 'login' ? 'Sign in to Quick Serve QR' : 'Register your restaurant'}
              </h2>
              <p className="text-sm text-slate-500">
                {tab === 'login'
                  ? 'Enter your staff email and password to open your workspace.'
                  : 'Create an owner account and initialize your restaurant profile.'}
              </p>
            </div>

            <SegmentedTabs
              ariaLabel="Authentication mode"
              value={tab}
              onChange={(next) => {
                setTab(next);
                setError('');
                setFieldErrors({});
              }}
              options={[
                { id: 'login', label: 'Staff Sign In' },
                { id: 'register', label: 'Register Restaurant' },
              ]}
              className="w-full grid grid-cols-2"
            />

            {sessionNotice && <AlertBanner tone="warning" message={sessionNotice} />}
            {error && <AlertBanner tone="error" message={error} />}

            <form onSubmit={handleSubmit} className="space-y-4" noValidate>
              {tab === 'register' && (
                <>
                  <FormField
                    id="reg-restaurant"
                    label="Restaurant Name"
                    required
                    error={fieldErrors.restaurantName}
                  >
                    <Input
                      id="reg-restaurant"
                      type="text"
                      value={restaurantName}
                      onChange={(e) => {
                        setRestaurantName(e.target.value);
                        setFieldErrors((prev) => ({ ...prev, restaurantName: '' }));
                      }}
                      placeholder="GIP Restaurant"
                      autoComplete="organization"
                    />
                  </FormField>

                  <div className="grid sm:grid-cols-3 gap-3">
                    <FormField
                      id="reg-fullname"
                      label="Owner Full Name"
                      required
                      error={fieldErrors.fullName}
                      className="sm:col-span-2"
                    >
                      <Input
                        id="reg-fullname"
                        type="text"
                        value={fullName}
                        onChange={(e) => {
                          setFullName(e.target.value);
                          setFieldErrors((prev) => ({ ...prev, fullName: '' }));
                        }}
                        placeholder="Full name"
                        autoComplete="name"
                      />
                    </FormField>

                    <FormField id="reg-currency" label="Currency">
                      <Select
                        id="reg-currency"
                        value={currency}
                        onChange={(e) => setCurrency(e.target.value)}
                      >
                        <option value="INR">INR (₹)</option>
                        <option value="USD">USD ($)</option>
                        <option value="EUR">EUR (€)</option>
                        <option value="GBP">GBP (£)</option>
                      </Select>
                    </FormField>
                  </div>
                </>
              )}

              <FormField id="auth-email" label="Work Email" required error={fieldErrors.email}>
                <Input
                  id="auth-email"
                  type="email"
                  autoComplete="email"
                  value={email}
                  onChange={(e) => {
                    setEmail(e.target.value);
                    setFieldErrors((prev) => ({ ...prev, email: '' }));
                  }}
                  placeholder="name@restaurant.com"
                />
              </FormField>

              <FormField
                id="auth-password"
                label="Password"
                hint={tab === 'register' ? 'Minimum 8 characters' : undefined}
                required
                error={fieldErrors.password}
              >
                <div className="relative">
                  <Input
                    id="auth-password"
                    type={showPassword ? 'text' : 'password'}
                    autoComplete={tab === 'login' ? 'current-password' : 'new-password'}
                    value={password}
                    onChange={(e) => {
                      setPassword(e.target.value);
                      setFieldErrors((prev) => ({ ...prev, password: '' }));
                    }}
                    placeholder={tab === 'register' ? 'Create a strong password' : 'Enter your password'}
                    className="pr-11"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((v) => !v)}
                    aria-label={showPassword ? 'Hide password' : 'Show password'}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1.5 text-slate-400 hover:text-navy-900 rounded-md cursor-pointer"
                  >
                    {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </FormField>

              <div className="pt-2">
                <Button
                  type="submit"
                  variant="primary"
                  size="lg"
                  loading={loading}
                  leftIcon={<Lock className="w-4 h-4" />}
                  rightIcon={<ArrowRight className="w-4 h-4" />}
                  className="w-full"
                >
                  {loading
                    ? 'Verifying credentials...'
                    : tab === 'login'
                    ? 'Sign In to Workspace'
                    : 'Create Restaurant Account'}
                </Button>
              </div>
            </form>

            {/* Secondary Utilities: Backend Connection & Setup */}
            <div className="pt-5 border-t border-slate-200 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-3 text-xs font-medium text-slate-600">
                <button
                  type="button"
                  onClick={() => setShowUrlConfig((v) => !v)}
                  className="inline-flex items-center gap-1.5 hover:text-navy-900 cursor-pointer"
                >
                  <Cloud className="w-3.5 h-3.5 text-teal-700" />
                  <span>
                    {backendMode === 'LIVE_APPS_SCRIPT' ? 'Live Backend Connected' : 'Configure Backend URL'}
                  </span>
                  {showUrlConfig ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
                </button>

                <div className="flex items-center gap-4">
                  <button
                    type="button"
                    onClick={onOpenQuickQrPreview}
                    className="hover:text-teal-700 cursor-pointer"
                  >
                    Customer QR Menu
                  </button>
                  <button
                    type="button"
                    onClick={onOpenSetupPreview}
                    className="hover:text-teal-700 cursor-pointer"
                  >
                    Setup Guide
                  </button>
                </div>
              </div>

              {showUrlConfig && (
                <form
                  onSubmit={handleSaveScriptUrl}
                  className="bg-white border border-slate-200 rounded-xl p-4 space-y-3"
                >
                  <FormField
                    id="auth-script-url"
                    label="Google Apps Script Web App URL"
                    hint={backendMode === 'LIVE_APPS_SCRIPT' ? 'Live' : 'Sandbox'}
                  >
                    <Input
                      id="auth-script-url"
                      type="url"
                      value={scriptUrlInput}
                      onChange={(e) => setScriptUrlInput(e.target.value)}
                      placeholder="https://script.google.com/macros/s/.../exec"
                      className="font-mono text-xs"
                    />
                  </FormField>
                  {urlMessage && <p className="text-xs text-slate-600">{urlMessage}</p>}
                  <div className="flex items-center gap-2.5">
                    <Button type="submit" variant="navy" size="sm">
                      Save Endpoint
                    </Button>
                    {backendMode === 'LIVE_APPS_SCRIPT' && (
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        onClick={() => {
                          setScriptUrlInput('');
                          setConfiguredAppsScriptUrl('');
                          onBackendUrlChanged();
                          setUrlMessage('Switched to Local Sandbox preview.');
                        }}
                      >
                        Disconnect
                      </Button>
                    )}
                  </div>
                </form>
              )}

              {/* Optional collapsed sandbox helper — NEVER prefills credentials */}
              {backendMode === 'LOCAL_SANDBOX' && tab === 'login' && (
                <div className="pt-1">
                  <button
                    type="button"
                    onClick={() => setShowSandboxHelper((v) => !v)}
                    className="text-xs text-slate-500 hover:text-navy-900 inline-flex items-center gap-1 cursor-pointer"
                  >
                    <span>
                      {showSandboxHelper ? 'Hide local preview roles' : 'Previewing locally without a live backend?'}
                    </span>
                    {showSandboxHelper ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
                  </button>
                  {showSandboxHelper && (
                    <div className="mt-2.5 grid grid-cols-3 gap-2">
                      {sandboxAccounts.map((acc) => (
                        <button
                          key={acc.email}
                          type="button"
                          onClick={() => {
                            setEmail(acc.email);
                            setPassword(acc.pass);
                            setError('');
                            setFieldErrors({});
                          }}
                          className="text-left px-3 py-2 rounded-lg border border-slate-200 bg-white hover:border-teal-600 text-xs transition-colors cursor-pointer"
                        >
                          <div className="font-semibold text-navy-900">{acc.role}</div>
                          <div className="text-[11px] text-slate-500 truncate mt-0.5">{acc.email}</div>
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>
        </main>
        <footer className="lg:hidden px-6 py-4 border-t border-slate-200/80 text-center text-xs text-slate-500">
          Developed by <span className="font-semibold text-navy-900">Prince Kumar</span>
        </footer>
      </div>
    </div>
  );
}
