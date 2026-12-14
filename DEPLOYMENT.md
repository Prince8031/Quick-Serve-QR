# Quick Serve QR — Google Apps Script Backend Deployment Guide

This backend runs 100% on **Google Apps Script V8**, **Google Sheets**, and **Google Drive**—with zero Node.js, Express, Firebase, MongoDB, or manual Google Cloud project setup required.

---

## 1. Create the Google Apps Script Project
1. Open [https://script.google.com](https://script.google.com) signed into your Google account.
2. Click **New Project** and rename it to **Quick Serve QR Backend**.
3. Open **Project Settings** (gear icon) and enable **Show "appsscript.json" manifest file in editor**.
4. Replace `appsscript.json` with `/apps-script/appsscript.json`.
5. Delete the empty `Code.gs` file, then add each of the 14 `.gs` files from `/apps-script/` (`01_Config.gs` through `14_PublicQrPage.gs`).

## 2. Initialize the 13-Sheet Google Sheets Database (First-Time Setup Only)
1. Open `02_Database.gs` in the Apps Script Editor.
2. Select the function **`initializeDatabase`** from the toolbar dropdown and click **Run** (skip if your restaurant spreadsheet already exists — never create a duplicate database).
3. This automatically creates (or attaches to) a Google Spreadsheet named **Quick Serve QR Database**, generates all **13 required sheets** (`Users`, `Restaurants`, `Staff`, `Categories`, `MenuItems`, `Tables`, `Orders`, `OrderItems`, `Payments`, `Inventory`, `StockTransactions`, `Settings`, `AuditLogs`), styles and freezes row 1 headers, generates a server-only password pepper in `ScriptProperties`, and logs the Spreadsheet URL in Execution Log.

## 3. Security & Permission Boundaries (Fixing Google Error 403 on Mobile)
- **Why Error 403 happened**: Google AI Studio preview URLs (`ais-dev-*.run.app`) require Google AI Studio authentication and block external mobile browsers with **Error 403**.
- **Keep Google Sheets Private**: Leave your Google Spreadsheet **Restricted (Private)** in Google Drive. Never share the Sheet publicly.
- **Keep Owner & Staff Login Protected**: Keep your Google AI Studio workspace private. All staff/owner API routes remain locked behind salted SHA-256 credentials, server-verified sessions, RBAC, and tenant isolation.
- **Make Only the Customer QR Menu Public**: `14_PublicQrPage.gs` + `doGet(e)` in `13_Router.gs` serve a standalone, mobile-first Customer QR Ordering page directly at `https://script.google.com/macros/s/<DEPLOYMENT_ID>/exec?qr=<TABLE_QR_TOKEN>`. Every request strictly validates `qr` against active `Tables` and `Restaurants` rows on the backend and exposes zero staff views or Sheet IDs.
- **No New OAuth Scopes Required**: `HtmlService` is built into Apps Script, so `appsscript.json` keeps only `spreadsheets` and `drive.file`.

## 4. Deploy or Update Apps Script as a Web App (Existing Restaurant Safe)
1. In your **existing** Apps Script project, update `02_Database.gs` and `13_Router.gs`, and add `14_PublicQrPage.gs` (do not create a new project or delete any existing Sheet data).
2. Click **Deploy -> Manage deployments -> Edit (pencil icon)** (or **Deploy -> New deployment -> Web app** for first-time setup).
3. Select **Version: New version** and verify:
   - **Execute as**: `Me (your Google account)` — keeps Google Sheets private while letting the script read/write server-side.
   - **Who has access**: `Anyone` — allows customers to open `?qr=<token>` on mobile without signing into Google or Google AI Studio.
4. Click **Deploy** and keep your `/exec` Web App URL.

## 5. Configure the Frontend Backend URL
Option A (UI Configuration):
- Open the Quick Serve QR web app, go to **Apps Script Setup**, paste your `/exec` Web App URL, and click **Save & Test Live URL**.
- Open **Tables & QR Codes** — all table QR codes and **Copy Link** buttons now encode `https://script.google.com/macros/s/<DEPLOYMENT_ID>/exec?qr=<TABLE_QR_TOKEN>`.

Option B (Environment Variable):
- Set `VITE_APPS_SCRIPT_URL="https://script.google.com/macros/s/.../exec"` in your `.env` file and rebuild (`npm run build`).

## 6. Feature-by-Feature Verification Checklist
1. **Health & 13 Sheets Check**: Click **Save & Test Live URL** in Apps Script Setup (`system.health`) and confirm `spreadsheetReady: true` and `requiredTables: 13`.
2. **Public Mobile QR Check (Incognito / Mobile)**: Scan a table QR code from **Tables & QR Codes** on a mobile phone not signed into Google AI Studio. Confirm it opens `https://script.google.com/macros/s/.../exec?qr=<token>` with the restaurant's menu in INR (`₹`), and confirm an invalid token (`?qr=invalid_test`) displays `"Table Menu Unavailable"` without leaking any restaurant data.
3. **Owner Registration & Auth**: Register or sign in with your existing restaurant owner account. Verify `Users` sheet stores `passwordHash` + `passwordSalt` (never plaintext).
4. **Menu & Google Drive Upload**: Create a category, upload a JPEG/PNG/WebP dish photo (`drive.uploadImage`), verify the file appears in Google Drive under `QuickServeQR_Uploads/restaurant_<id>/`, and save the menu item.
5. **Customer Order & Idempotency**: Submit an order from the mobile Customer QR Menu (`qsPublicPlaceOrder`). Confirm `Orders` & `OrderItems` rows are written with server-calculated INR tax/service/total and duplicate retries return `duplicatePrevented: true`.
6. **Kitchen Display & Polling Tracker**: Open **Kitchen Display** (`kitchen.queue`), advance the order through `CONFIRMED -> PREPARING -> READY`, and confirm the customer's mobile tracker updates via polling.
7. **Billing & Inventory**: Record a payment in **Billing & Payments** (`payments.record`), confirm the order settles to `PAID`/`COMPLETED`, table releases to `AVAILABLE`, inventory deductions appear in `StockTransactions`, and metrics update in **Overview & Reports**.
