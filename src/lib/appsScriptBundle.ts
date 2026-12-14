import appsscriptJson from '../../apps-script/appsscript.json?raw';
import configGs from '../../apps-script/01_Config.gs?raw';
import databaseGs from '../../apps-script/02_Database.gs?raw';
import securityGs from '../../apps-script/03_Security.gs?raw';
import authServiceGs from '../../apps-script/04_AuthService.gs?raw';
import menuServiceGs from '../../apps-script/05_MenuService.gs?raw';
import tableServiceGs from '../../apps-script/06_TableService.gs?raw';
import orderServiceGs from '../../apps-script/07_OrderService.gs?raw';
import kitchenServiceGs from '../../apps-script/08_KitchenService.gs?raw';
import billingServiceGs from '../../apps-script/09_BillingService.gs?raw';
import inventoryServiceGs from '../../apps-script/10_InventoryService.gs?raw';
import reportsServiceGs from '../../apps-script/11_ReportsService.gs?raw';
import driveServiceGs from '../../apps-script/12_DriveService.gs?raw';
import routerGs from '../../apps-script/13_Router.gs?raw';
import publicQrPageGs from '../../apps-script/14_PublicQrPage.gs?raw';

export interface AppsScriptFileEntry {
  fileName: string;
  title: string;
  description: string;
  content: string;
}

export const APPS_SCRIPT_FILES: AppsScriptFileEntry[] = [
  {
    fileName: 'appsscript.json',
    title: 'Manifest & OAuth Scopes',
    description: 'V8 runtime configuration, Web App deployment flags, and Sheets/Drive scopes.',
    content: appsscriptJson,
  },
  {
    fileName: '01_Config.gs',
    title: 'Config & 13-Sheet Schema',
    description: 'Table headers for all 13 Google Sheets, valid roles, status state machine, and helpers.',
    content: configGs,
  },
  {
    fileName: '02_Database.gs',
    title: 'Sheets Database & CRUD Engine',
    description: 'Opens configured SPREADSHEET_ID without auto-creating spreadsheets, validates 13 sheets, and provides lock-safe CRUD.',
    content: databaseGs,
  },
  {
    fileName: '03_Security.gs',
    title: 'Auth, Hashing, RBAC & AuditLogs',
    description: 'Salted iterated SHA-256 hashing, server sessions, role guards, tenant isolation, and AuditLogs.',
    content: securityGs,
  },
  {
    fileName: '04_AuthService.gs',
    title: 'Owner Registration & Staff RBAC',
    description: 'Atomic restaurant + owner creation, login/logout, and isolated staff management.',
    content: authServiceGs,
  },
  {
    fileName: '05_MenuService.gs',
    title: 'Categories, Menu & Public QR API',
    description: 'Category and menu item CRUD plus public QR menu retrieval without leaking staff data.',
    content: menuServiceGs,
  },
  {
    fileName: '06_TableService.gs',
    title: 'Tables & Unique QR Tokens',
    description: 'Dining table CRUD, status transitions, and cryptographically unique QR token generation.',
    content: tableServiceGs,
  },
  {
    fileName: '07_OrderService.gs',
    title: 'Orders, Pricing & Idempotency',
    description: 'Server-side price validation, duplicate order blocking, inventory deduction, and status updates.',
    content: orderServiceGs,
  },
  {
    fileName: '08_KitchenService.gs',
    title: 'Kitchen Display System (KDS)',
    description: 'FIFO active kitchen queue with elapsed prep times and one-tap stage advancement.',
    content: kitchenServiceGs,
  },
  {
    fileName: '09_BillingService.gs',
    title: 'Billing & Payment Settlement',
    description: 'Server-verified balance checks, Cash/Card/UPI/Split payments, and automatic table release.',
    content: billingServiceGs,
  },
  {
    fileName: '10_InventoryService.gs',
    title: 'Inventory & StockTransactions',
    description: 'Stock item CRUD, IN/OUT/WASTE/ADJUSTMENT ledger, and automatic low-stock threshold flags.',
    content: inventoryServiceGs,
  },
  {
    fileName: '11_ReportsService.gs',
    title: 'Reports, Settings & AuditLogs',
    description: 'Revenue, tax, payment mix, top-selling items, low-stock reports, settings, and audit queries.',
    content: reportsServiceGs,
  },
  {
    fileName: '12_DriveService.gs',
    title: 'Google Drive Image Storage',
    description: 'Base64 upload into isolated restaurant Drive folder with MIME/size validation and view URLs.',
    content: driveServiceGs,
  },
  {
    fileName: '13_Router.gs',
    title: 'Web App Router (doGet / doPost)',
    description: 'Routes ?qr=<token> to the public Customer QR Menu portal and dispatches authenticated RPC actions.',
    content: routerGs,
  },
  {
    fileName: '14_PublicQrPage.gs',
    title: 'Public Mobile Customer QR Menu',
    description: 'Standalone HtmlService ordering page served directly from Apps Script without Google AI Studio sign-in.',
    content: publicQrPageGs,
  },
];

export const SHEET_SCHEMA_SUMMARY = [
  { name: 'Users', columns: 11, purpose: 'Salted password hashes, roles, restaurant binding' },
  { name: 'Restaurants', columns: 11, purpose: 'Tenant isolation profiles, currency, owner reference' },
  { name: 'Staff', columns: 11, purpose: 'Staff directory, shift schedules, RBAC roles' },
  { name: 'Categories', columns: 8, purpose: 'Menu sections and display sort order' },
  { name: 'MenuItems', columns: 15, purpose: 'Authoritative prices, Drive image URLs, inventory links' },
  { name: 'Tables', columns: 11, purpose: 'Seating zones, capacity, unique QR tokens, status' },
  { name: 'Orders', columns: 21, purpose: 'Order totals, tax, status, idempotencyKey protection' },
  { name: 'OrderItems', columns: 10, purpose: 'Line-item snapshots locked at server-side unit price' },
  { name: 'Payments', columns: 12, purpose: 'Cash/Card/UPI/Split payment settlement records' },
  { name: 'Inventory', columns: 11, purpose: 'Ingredient SKUs, stock balances, reorder thresholds' },
  { name: 'StockTransactions', columns: 12, purpose: 'Immutable IN/OUT/WASTE/ADJUSTMENT audit trail' },
  { name: 'Settings', columns: 9, purpose: 'Tax %, service charge %, KDS alert thresholds' },
  { name: 'AuditLogs', columns: 10, purpose: 'Security & operational trail for every mutation' },
];
