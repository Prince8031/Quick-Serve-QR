import type { ApiEnvelope, BackendMode } from '../types';
import { isValidAppsScriptUrl } from './domainRules';
import { executeSandboxAction } from './sandboxEngine';

const ENDPOINT_STORAGE_KEY = 'qsqr_apps_script_url';
const LAST_TABLE_QR_KEY = 'qsqr_last_table_qr_token';

export function getSavedRestaurantQrToken(): string {
  if (typeof window === 'undefined') return '';
  return (window.localStorage.getItem(LAST_TABLE_QR_KEY) || '').trim();
}

export function setSavedRestaurantQrToken(token: string): void {
  if (typeof window === 'undefined') return;
  const trimmed = token.trim();
  if (!trimmed) {
    window.localStorage.removeItem(LAST_TABLE_QR_KEY);
  } else {
    window.localStorage.setItem(LAST_TABLE_QR_KEY, trimmed);
  }
}

// Session token is held strictly in JS memory — never written to localStorage or sessionStorage.
let activeSessionToken = '';
let sessionExpiredHandler: ((reason: string) => void) | null = null;

export function setSessionExpiredHandler(handler: ((reason: string) => void) | null): void {
  sessionExpiredHandler = handler;
}

export function setApiSessionToken(token: string): void {
  activeSessionToken = token;
}

export function getApiSessionToken(): string {
  return activeSessionToken;
}

export function clearApiSessionToken(): void {
  activeSessionToken = '';
}

export function getConfiguredAppsScriptUrl(): string {
  const envUrl = (import.meta.env?.VITE_APPS_SCRIPT_URL as string | undefined) || '';
  if (typeof window !== 'undefined') {
    const saved = window.localStorage.getItem(ENDPOINT_STORAGE_KEY);
    if (saved !== null) return saved.trim();
  }
  return envUrl.trim();
}

export function setConfiguredAppsScriptUrl(url: string): void {
  if (typeof window === 'undefined') return;
  const trimmed = url.trim();
  if (!trimmed) {
    window.localStorage.removeItem(ENDPOINT_STORAGE_KEY);
  } else {
    window.localStorage.setItem(ENDPOINT_STORAGE_KEY, trimmed);
  }
}

export function getBackendMode(): BackendMode {
  const url = getConfiguredAppsScriptUrl();
  return isValidAppsScriptUrl(url) ? 'LIVE_APPS_SCRIPT' : 'LOCAL_SANDBOX';
}

export class ApiClientError extends Error {
  code: string;
  constructor(message: string, code = 'API_ERROR') {
    super(message);
    this.name = 'ApiClientError';
    this.code = code;
  }
}

/**
 * Calls the deployed Google Apps Script Web App via CORS-safe text/plain POST,
 * or explicitly runs against the Local Sandbox when no Apps Script URL is configured.
 */
export async function callBackend<T>(
  action: string,
  payload: Record<string, unknown> = {},
  options?: { overrideUrl?: string; forceLive?: boolean; forceSandbox?: boolean }
): Promise<T> {
  const endpointUrl = options?.overrideUrl ?? getConfiguredAppsScriptUrl();
  const useLive = !options?.forceSandbox && (options?.forceLive || isValidAppsScriptUrl(endpointUrl));

  if (!useLive) {
    try {
      return await executeSandboxAction<T>(action, payload, activeSessionToken);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (
        activeSessionToken &&
        !action.startsWith('auth.') &&
        !action.startsWith('public.') &&
        /session|authentication required/i.test(msg)
      ) {
        activeSessionToken = '';
        sessionExpiredHandler?.('Your session expired. Please sign in again.');
      }
      throw new ApiClientError(msg, 'SANDBOX_ERROR');
    }
  }

  if (!isValidAppsScriptUrl(endpointUrl)) {
    throw new ApiClientError(
      'Invalid Google Apps Script Web App URL. It must start with https://script.google.com/macros/s/ and end with /exec.',
      'INVALID_URL'
    );
  }

  let response: Response;
  const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timeoutId = controller ? globalThis.setTimeout(() => controller.abort(), 25000) : null;
  try {
    response = await fetch(endpointUrl, {
      method: 'POST',
      mode: 'cors',
      redirect: 'follow',
      signal: controller?.signal,
      // text/plain avoids CORS OPTIONS preflight which Apps Script Web Apps do not serve
      headers: {
        'Content-Type': 'text/plain;charset=utf-8',
      },
      body: JSON.stringify({
        action,
        token: activeSessionToken,
        payload,
      }),
    });
  } catch (networkErr) {
    if (networkErr instanceof Error && networkErr.name === 'AbortError') {
      throw new ApiClientError(
        'Request timed out after 25 seconds. Please check your mobile connection and try again.',
        'TIMEOUT_ERROR'
      );
    }
    throw new ApiClientError(
      `Could not reach Apps Script Web App. Check deployment access ("Anyone") and network connection. (${
        networkErr instanceof Error ? networkErr.message : 'Network error'
      })`,
      'NETWORK_ERROR'
    );
  } finally {
    if (timeoutId !== null) {
      globalThis.clearTimeout(timeoutId);
    }
  }

  if (!response.ok) {
    throw new ApiClientError(
      `Apps Script returned HTTP ${response.status}. Ensure the Web App is deployed with "Execute as: Me" and "Who has access: Anyone".`,
      `HTTP_${response.status}`
    );
  }

  let envelope: ApiEnvelope<T>;
  try {
    envelope = (await response.json()) as ApiEnvelope<T>;
  } catch {
    throw new ApiClientError(
      'Apps Script returned non-JSON output (often an authorization screen). Re-deploy with "Who has access: Anyone".',
      'INVALID_RESPONSE'
    );
  }

  if (!envelope.ok) {
    if (
      envelope.code === 'UNAUTHORIZED' &&
      activeSessionToken &&
      !action.startsWith('auth.') &&
      !action.startsWith('public.')
    ) {
      activeSessionToken = '';
      sessionExpiredHandler?.(envelope.error || 'Your session expired. Please sign in again.');
    }
    throw new ApiClientError(envelope.error || 'Request failed on Apps Script backend.', envelope.code || 'BACKEND_ERROR');
  }

  return envelope.data as T;
}
