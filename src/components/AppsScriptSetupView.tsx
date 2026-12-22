import React, { useState } from 'react';
import {
  Check,
  CheckCircle2,
  Cloud,
  Code2,
  Copy,
  Download,
  Play,
  RotateCcw,
  Server,
} from 'lucide-react';
import type { BackendMode } from '../types';
import { APPS_SCRIPT_FILES, SHEET_SCHEMA_SUMMARY } from '../lib/appsScriptBundle';
import {
  callBackend,
  getConfiguredAppsScriptUrl,
  setConfiguredAppsScriptUrl,
} from '../lib/apiClient';
import { isValidAppsScriptUrl } from '../lib/domainRules';
import { resetSandboxData } from '../lib/sandboxEngine';
import {
  AlertBanner,
  Button,
  Card,
  CardHeader,
  Input,
  PageHeader,
  StatusBadge,
} from './ui';

interface AppsScriptSetupViewProps {
  backendMode: BackendMode;
  onBackendUrlChanged: () => void;
  onBackToAuth?: () => void;
}

interface DiagnosticResult {
  name: string;
  passed: boolean;
  detail: string;
}

const UPDATED_AUDIT_FILES = new Set([
  '02_Database.gs',
  '03_Security.gs',
  '04_AuthService.gs',
  '05_MenuService.gs',
  '06_TableService.gs',
  '07_OrderService.gs',
  '09_BillingService.gs',
  '10_InventoryService.gs',
  '14_PublicQrPage.gs',
]);

const FEATURE_STATUS_MATRIX = [
  { module: '13-Sheet Database Initializer & CRUD Engine', code: 'Implemented', sandbox: 'Tested', live: 'Ready for your Apps Script deploy' },
  { module: 'Salted SHA-256 Auth, Sessions & Staff RBAC', code: 'Implemented', sandbox: 'Tested', live: 'Ready for your Apps Script deploy' },
  { module: 'Restaurant-Level Data Isolation Guards', code: 'Implemented', sandbox: 'Tested', live: 'Ready for your Apps Script deploy' },
  { module: 'Categories, MenuItems & Public QR Menu API', code: 'Implemented', sandbox: 'Tested', live: 'Ready for your Apps Script deploy' },
  { module: 'Public Mobile QR Menu Portal (No AI Studio Sign-In)', code: 'Implemented', sandbox: 'Tested', live: 'Served at /exec?qr=<token> on redeploy' },
  { module: 'Tables CRUD & Cryptographic QR Tokens', code: 'Implemented', sandbox: 'Tested', live: 'Ready for your Apps Script deploy' },
  { module: 'Customer Order Placement & Idempotency Guard', code: 'Implemented', sandbox: 'Tested', live: 'Ready for your Apps Script deploy' },
  { module: 'Kitchen Display Queue & 10s/15s Polling Sync', code: 'Implemented', sandbox: 'Tested', live: 'Ready for your Apps Script deploy' },
  { module: 'Server-Verified Billing & Payment Settlement', code: 'Implemented', sandbox: 'Tested', live: 'Ready for your Apps Script deploy' },
  { module: 'Inventory & StockTransactions Audit Ledger', code: 'Implemented', sandbox: 'Tested', live: 'Ready for your Apps Script deploy' },
  { module: 'Reports, Settings & AuditLogs Queries', code: 'Implemented', sandbox: 'Tested', live: 'Ready for your Apps Script deploy' },
  { module: 'Google Drive Base64 Image Upload & Retrieval', code: 'Implemented', sandbox: 'Tested (Local Preview)', live: 'Requires DriveApp permission on deploy' },
];

export function AppsScriptSetupView({
  backendMode,
  onBackendUrlChanged,
  onBackToAuth,
}: AppsScriptSetupViewProps) {
  const [urlInput, setUrlInput] = useState(getConfiguredAppsScriptUrl());
  const [activeFileName, setActiveFileName] = useState(APPS_SCRIPT_FILES[1].fileName);
  const [copiedFile, setCopiedFile] = useState('');
  const [testing, setTesting] = useState(false);
  const [diagnostics, setDiagnostics] = useState<DiagnosticResult[]>([]);
  const [statusMessage, setStatusMessage] = useState('');
  const [error, setError] = useState('');

  const activeFile =
    APPS_SCRIPT_FILES.find((f) => f.fileName === activeFileName) || APPS_SCRIPT_FILES[0];

  async function handleCopyFile(content: string, label: string) {
    try {
      await navigator.clipboard.writeText(content);
      setCopiedFile(label);
      setTimeout(() => setCopiedFile(''), 2000);
    } catch {
      setError('Clipboard write blocked by browser permissions.');
    }
  }

  function handleDownloadAllGs() {
    const gsEntries = APPS_SCRIPT_FILES.filter((f) => f.fileName.endsWith('.gs'));
    const header = [
      '/**',
      ' * ============================================================================',
      ' * QUICK SERVE QR — COMPLETE COMBINED GOOGLE APPS SCRIPT V8 DEPLOYMENT BUNDLE',
      ' * ============================================================================',
      ' * Includes all 14 modular backend files (9 audit-updated + 5 unchanged):',
      ...gsEntries.map(
        (f) => ` *   - ${f.fileName}${UPDATED_AUDIT_FILES.has(f.fileName) ? '  [UPDATED - AUDIT FIX]' : '  [UNCHANGED]'}`
      ),
      ' *',
      ' * IMPORTANT FOR EXISTING DEPLOYMENTS:',
      ' *   1. If replacing individual files, update only the 9 [UPDATED] files.',
      ' *   2. If pasting this single Combined .gs file, put it in ONE .gs file and',
      ' *      remove the older split .gs files so strictly ONE doGet(e) exists.',
      ' *   3. DO NOT run initializeDatabase() on an existing spreadsheet.',
      ' *   4. Click Deploy -> Manage deployments -> Edit -> New version -> Deploy.',
      ' * ============================================================================',
      ' */',
      '',
    ].join('\n');
    const combined =
      header +
      '\n' +
      gsEntries
        .map(
          (f) =>
            `// ============================================================================\n// FILE: ${f.fileName}${
              UPDATED_AUDIT_FILES.has(f.fileName) ? ' (UPDATED)' : ' (UNCHANGED)'
            }\n// ============================================================================\n\n${f.content.trimEnd()}`
        )
        .join('\n\n') +
      '\n';
    const blob = new Blob([combined], { type: 'text/javascript;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'QuickServeQR_AppsScript_Bundle.gs';
    a.click();
    URL.revokeObjectURL(url);
  }

  async function handleSaveAndTest(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    setStatusMessage('');
    setDiagnostics([]);

    const trimmed = urlInput.trim();
    if (!trimmed) {
      setConfiguredAppsScriptUrl('');
      onBackendUrlChanged();
      setStatusMessage('Cleared custom endpoint. Frontend is running in Local Sandbox mode.');
      return;
    }

    if (!isValidAppsScriptUrl(trimmed)) {
      setError('Invalid URL. Must start with https://script.google.com/macros/s/ and end with /exec.');
      return;
    }

    setTesting(true);
    try {
      const health = await callBackend<{
        service: string;
        version: string;
        tablesCount?: number;
        serverTime: string;
      }>('system.health', {}, { overrideUrl: trimmed, forceLive: true });

      let publicQrReady: boolean | null = null;
      let publicQrDetail = 'Unable to verify GET health check from browser';
      try {
        const getRes = await fetch(`${trimmed}?action=health`, {
          method: 'GET',
          redirect: 'follow',
        });
        const getJson = (await getRes.json()) as {
          ok?: boolean;
          data?: { publicQrMenuReady?: boolean };
        };
        publicQrReady = Boolean(getJson?.ok && getJson?.data?.publicQrMenuReady === true);
        publicQrDetail = publicQrReady
          ? 'Live /exec deployment has updated ?qr= HTML routing (publicQrMenuReady: true)'
          : 'Old Apps Script version is still live (missing publicQrMenuReady). Delete duplicate doGet() and Deploy -> Manage deployments -> Edit -> New version.';
      } catch {
        publicQrReady = null;
      }

      setConfiguredAppsScriptUrl(trimmed);
      onBackendUrlChanged();

      if (publicQrReady === false) {
        setError(
          'Connected, but this /exec URL is still serving an older Apps Script deployment without ?qr= HTML routing. In script.google.com, press Ctrl+Shift+F to ensure only ONE function doGet(e) exists (in 13_Router.gs), then click Deploy -> Manage deployments -> Edit -> Version: New version -> Deploy.'
        );
      } else {
        setStatusMessage(
          `Connected to live Google Apps Script Web App (${health.service} v${health.version}).`
        );
      }

      const nextDiagnostics: DiagnosticResult[] = [
        { name: 'HTTPS /exec Endpoint Validation', passed: true, detail: trimmed },
        { name: 'POST text/plain CORS Handshake', passed: true, detail: 'Responded with valid JSON envelope' },
        {
          name: 'Backend Service Identity',
          passed: true,
          detail: `${health.service} · ${health.tablesCount || 13} tables`,
        },
      ];
      if (publicQrReady !== null) {
        nextDiagnostics.push({
          name: 'Public Mobile QR Menu (?qr= HTML Route)',
          passed: publicQrReady,
          detail: publicQrDetail,
        });
      }
      setDiagnostics(nextDiagnostics);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Live connection test failed.';
      setError(msg);
      setDiagnostics([{ name: 'Live Apps Script POST Health Check', passed: false, detail: msg }]);
    } finally {
      setTesting(false);
    }
  }

  async function runSandboxDiagnostics() {
    setTesting(true);
    setError('');
    const results: DiagnosticResult[] = [];
    try {
      const health = await callBackend<{ service: string; requiredTables: number }>('system.health');
      results.push({
        name: 'RPC Health Endpoint (system.health)',
        passed: true,
        detail: `${health.service} (${health.requiredTables} tables)`,
      });

      const pubMenu = await callBackend<{ table: { tableNumber: string }; menuItems: unknown[] }>(
        'public.getMenu',
        { qrToken: 'qsqr_bistro01_t1a8f92e' }
      );
      results.push({
        name: 'Public QR Menu Lookup (public.getMenu)',
        passed: pubMenu.menuItems.length > 0,
        detail: `Resolved Table ${pubMenu.table.tableNumber} with ${pubMenu.menuItems.length} menu items`,
      });
    } catch (err) {
      results.push({
        name: 'Diagnostic Probe',
        passed: false,
        detail: err instanceof Error ? err.message : 'Failed',
      });
    }
    setDiagnostics(results);
    setTesting(false);
  }

  return (
    <div className="space-y-7">
      <PageHeader
        title="Apps Script Backend & Deployment Studio"
        subtitle="15 modular V8 backend files · 13 private Google Sheets tables · Public mobile QR portal."
        actions={
          <>
            {onBackToAuth && (
              <Button variant="secondary" onClick={onBackToAuth}>
                Back to Sign In
              </Button>
            )}
            <Button onClick={handleDownloadAllGs} leftIcon={<Download className="w-4 h-4" />}>
              Download Combined .gs
            </Button>
          </>
        }
      />

      {/* Endpoint Configuration & Live Diagnostics */}
      <Card>
        <CardHeader
          title="Frontend Backend URL Configuration"
          subtitle="Connect your deployed Google Apps Script /exec endpoint"
          icon={<Cloud className="w-4 h-4" />}
          action={
            <StatusBadge
              tone={backendMode === 'LIVE_APPS_SCRIPT' ? 'emerald' : 'amber'}
              label={backendMode === 'LIVE_APPS_SCRIPT' ? 'Live Apps Script' : 'Local Sandbox'}
            />
          }
        />
        <div className="p-5 space-y-4">
          <form onSubmit={handleSaveAndTest} className="flex flex-col sm:flex-row gap-3">
            <Input
              type="url"
              aria-label="Google Apps Script Web App URL"
              value={urlInput}
              onChange={(e) => setUrlInput(e.target.value)}
              placeholder="https://script.google.com/macros/s/AKfycb.../exec"
              className="flex-1 font-mono bg-slate-50"
            />
            <Button type="submit" loading={testing}>
              {testing ? 'Testing...' : 'Save & Test Live URL'}
            </Button>
            <Button
              variant="secondary"
              onClick={runSandboxDiagnostics}
              disabled={testing}
              leftIcon={<Play className="w-4 h-4" />}
            >
              Test Active Backend
            </Button>
          </form>

          {error && <AlertBanner tone="error" message={error} onDismiss={() => setError('')} />}
          {statusMessage && (
            <AlertBanner tone="success" message={statusMessage} onDismiss={() => setStatusMessage('')} />
          )}

          {diagnostics.length > 0 && (
            <div className="divide-y divide-slate-100 border border-slate-200 rounded-xl overflow-hidden">
              {diagnostics.map((d) => (
                <div key={d.name} className="px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-xs">
                  <span className="font-semibold text-navy-900">{d.name}</span>
                  <div className="flex flex-wrap items-center gap-2 min-w-0">
                    <StatusBadge tone={d.passed ? 'emerald' : 'rose'} label={d.passed ? 'PASS' : 'FAIL'} />
                    <span className="font-mono text-slate-600 break-all">{d.detail}</span>
                  </div>
                </div>
              ))}
            </div>
          )}

          {backendMode === 'LOCAL_SANDBOX' && (
            <div className="pt-2 flex flex-wrap items-center justify-between gap-3 text-xs text-slate-500">
              <span>
                Running in Local Sandbox mode until a live <span className="font-mono">/exec</span> URL is saved.
              </span>
              <Button
                variant="ghost"
                size="sm"
                leftIcon={<RotateCcw className="w-3.5 h-3.5" />}
                onClick={() => {
                  resetSandboxData();
                  setStatusMessage('Local Sandbox data reset to initial seed state.');
                }}
              >
                Reset Sandbox Data
              </Button>
            </div>
          )}
        </div>
      </Card>

      {/* Deployment Instructions */}
      <Card>
        <CardHeader
          title="Google Apps Script Deployment Guide"
          subtitle="Safe update procedure that preserves your existing spreadsheet and restaurant records"
        />
        <ol className="p-6 grid md:grid-cols-2 gap-x-8 gap-y-5 text-sm text-slate-600">
          <li className="space-y-1">
            <div className="font-display font-bold text-navy-900">01. Open Existing Apps Script Project</div>
            <p>
              Open <span className="font-mono text-xs text-navy-900">script.google.com</span> and enable
              &ldquo;Show appsscript.json manifest file in editor&rdquo; in Project Settings.
            </p>
          </li>
          <li className="space-y-1">
            <div className="font-display font-bold text-navy-900">02. Paste Modular V8 Files</div>
            <p>
              Update the marked files below or paste the single Combined <span className="font-mono text-xs">.gs</span>{' '}
              bundle (ensuring strictly one <span className="font-mono text-xs">doGet(e)</span> function exists).
            </p>
          </li>
          <li className="space-y-1">
            <div className="font-display font-bold text-navy-900">03. Preserve Existing Database</div>
            <p>
              Do <strong>not</strong> run <span className="font-mono text-xs">initializeDatabase()</span> on an
              existing restaurant spreadsheet. It is only needed once for brand-new setups.
            </p>
          </li>
          <li className="space-y-1">
            <div className="font-display font-bold text-navy-900">04. Keep Google Sheets Private</div>
            <p>
              Leave your Google Sheet <strong>Restricted (Private)</strong>. Only Apps Script reads it server-side.
            </p>
          </li>
          <li className="space-y-1">
            <div className="font-display font-bold text-navy-900">05. Deploy New Web App Version</div>
            <p>
              Click Deploy → Manage deployments → Edit → <strong>Version: New version</strong>. Keep{' '}
              <strong>Execute as: Me</strong> and <strong>Who has access: Anyone</strong> so mobile table QRs open
              without Google sign-in.
            </p>
          </li>
          <li className="space-y-1">
            <div className="font-display font-bold text-navy-900">06. Verify /exec URL</div>
            <p>
              Save your <span className="font-mono text-xs">/exec</span> URL above and verify{' '}
              <span className="font-mono text-xs">?qr=&lt;token&gt;</span> serves the public customer menu.
            </p>
          </li>
        </ol>
      </Card>

      {/* Modular Apps Script Code Explorer */}
      <Card className="overflow-hidden">
        <CardHeader
          title={`Modular Apps Script Source Files (${APPS_SCRIPT_FILES.length} files)`}
          icon={<Code2 className="w-4 h-4" />}
          action={
            <Button
              variant="secondary"
              size="sm"
              onClick={() => handleCopyFile(activeFile.content, activeFile.fileName)}
              leftIcon={
                copiedFile === activeFile.fileName ? (
                  <Check className="w-3.5 h-3.5 text-emerald-700" />
                ) : (
                  <Copy className="w-3.5 h-3.5" />
                )
              }
            >
              {copiedFile === activeFile.fileName
                ? `Copied ${activeFile.fileName}`
                : `Copy ${activeFile.fileName}`}
            </Button>
          }
        />

        <div className="grid lg:grid-cols-12">
          <nav className="lg:col-span-4 border-b lg:border-b-0 lg:border-r border-slate-200 max-h-[480px] overflow-y-auto divide-y divide-slate-100">
            {APPS_SCRIPT_FILES.map((file) => (
              <button
                key={file.fileName}
                type="button"
                onClick={() => setActiveFileName(file.fileName)}
                className={`w-full text-left px-4 py-3 transition-colors cursor-pointer ${
                  activeFile.fileName === file.fileName ? 'bg-teal-50/80' : 'hover:bg-slate-50'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-mono text-xs font-semibold text-navy-900">{file.fileName}</span>
                  {UPDATED_AUDIT_FILES.has(file.fileName) && (
                    <span className="font-mono text-[10px] font-semibold text-teal-800">Updated</span>
                  )}
                </div>
                <div className="text-xs text-slate-500 mt-0.5">{file.title}</div>
              </button>
            ))}
          </nav>

          <div className="lg:col-span-8 flex flex-col">
            <div className="px-4 py-2.5 bg-slate-50 border-b border-slate-200 text-xs text-slate-600">
              {activeFile.description}
            </div>
            <pre className="p-4 text-xs font-mono text-slate-800 bg-slate-50/40 overflow-x-auto max-h-[430px] overflow-y-auto leading-relaxed">
              <code>{activeFile.content}</code>
            </pre>
          </div>
        </div>
      </Card>

      {/* 13 Google Sheets Schema + Honest Feature Status Matrix */}
      <div className="grid lg:grid-cols-12 gap-6">
        <Card className="lg:col-span-5 overflow-hidden">
          <CardHeader title="13 Google Sheets Tables" icon={<Server className="w-4 h-4" />} />
          <div className="divide-y divide-slate-100">
            {SHEET_SCHEMA_SUMMARY.map((s) => (
              <div key={s.name} className="px-4 sm:px-5 py-2.5 flex flex-wrap items-baseline justify-between gap-2 text-xs">
                <div className="min-w-0">
                  <span className="font-mono font-semibold text-navy-900">{s.name}</span>
                  <span className="text-slate-500 ml-2">{s.purpose}</span>
                </div>
                <span className="font-mono tabular-nums text-slate-400 whitespace-nowrap">{s.columns} cols</span>
              </div>
            ))}
          </div>
        </Card>

        <Card className="lg:col-span-7 overflow-hidden">
          <CardHeader title="Implementation & Verification Status" icon={<CheckCircle2 className="w-4 h-4" />} />
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-left text-slate-500">
                  <th className="py-2.5 px-4">Backend Module</th>
                  <th className="py-2.5 px-3">Code</th>
                  <th className="py-2.5 px-3">Local Test</th>
                  <th className="py-2.5 px-4">Live Google Sheets</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {FEATURE_STATUS_MATRIX.map((row) => (
                  <tr key={row.module}>
                    <td className="py-2.5 px-4 font-medium text-navy-900">{row.module}</td>
                    <td className="py-2.5 px-3 text-emerald-700 font-semibold whitespace-nowrap">{row.code}</td>
                    <td className="py-2.5 px-3 text-teal-800 font-semibold whitespace-nowrap">{row.sandbox}</td>
                    <td className="py-2.5 px-4 text-slate-600">{row.live}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      </div>
    </div>
  );
}
