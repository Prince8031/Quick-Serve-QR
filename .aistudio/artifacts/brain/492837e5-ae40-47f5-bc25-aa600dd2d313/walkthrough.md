# Security Summary

A full-stack security review and end-to-end audit was performed across all 14 Google Apps Script backend files (`/apps-script/*.gs`), the React + TypeScript frontend (`/src/**`), and project dependencies (`bun audit`: 0 vulnerabilities across 291 packages).

## Resolved Findings

1. **Manager Privilege Escalation & Self-Lockout (High — Fixed)**
   - **Risk:** In `staff.update`, a `MANAGER` could promote another staff account to `MANAGER` or deactivate a peer `MANAGER`, and an administrator could accidentally deactivate their own active account.
   - **Fix:** Restricted `MANAGER` role assignment and modification strictly to `OWNER` / `SUPER_ADMIN` accounts in `04_AuthService.gs` (and aligned `TeamSettingsAuditView.tsx` + `sandboxEngine.ts`), and blocked users from changing their own role or deactivating themselves.

2. **Inactive Restaurant Order & Status Bypass (High — Fixed)**
   - **Risk:** `public.placeOrder` and `public.getOrderStatus` verified that the table row was active, but did not verify that the parent `Restaurants` row was still active (`isActive === true`). `public.getOrderStatus` also did not reject disabled tables.
   - **Fix:** Enforced active `Tables` and active `Restaurants` verification on all public QR routes (`doGet`, `public.getMenu`, `public.placeOrder`, and `public.getOrderStatus`) in `07_OrderService.gs`.

3. **Unpaid Order Completion Bypass (High — Fixed)**
   - **Risk:** Kitchen or Floor Staff could call `orders.updateStatus` to transition an `UNPAID` order directly to `COMPLETED`, bypassing billing and payment recording.
   - **Fix:** Enforced in `07_OrderService.gs` that an order can only transition to `COMPLETED` when `paymentStatus === 'PAID'` and the caller is `OWNER`, `MANAGER`, `CASHIER`, or `SUPER_ADMIN`. Updated `OrdersAndKitchenView.tsx` to guide unpaid served orders to Billing (`Settle Bill`) rather than showing a failing `Complete` button.

4. **Weak Payment Idempotency & Cross-Order Key Reuse (Medium — Fixed)**
   - **Risk:** The billing screen generated a fresh timestamp idempotency key on every form submit click (reducing double-click/retry protection on partial payments), and `payments.record` returned an existing payment record even if the same idempotency key was reused against a different order.
   - **Fix:** Persisted a stable per-attempt `paymentAttemptKey` in `BillingPaymentsView.tsx` (rotated only on order/amount/method change or successful payment) and rejected cross-order idempotency key reuse with `CONFLICT` in `09_BillingService.gs`.

5. **Unthrottled Login Attempts & Unbounded Session Storage (Medium — Fixed)**
   - **Risk:** Public `/exec` `auth.login` lacked brute-force throttling, `qsRequireAuth_` did not catch malformed JSON in `ScriptProperties`, and expired `SESSION_*` keys were never pruned from Apps Script's 500 KB `ScriptProperties` store.
   - **Fix:** Added per-email failed-login rate limiting (10 failed attempts per 10 minutes via `ScriptCache`, returning `TOO_MANY_REQUESTS`), guarded session parsing with `try/catch`, and added `qsPruneExpiredSessions_()` during session creation in `03_Security.gs` and `04_AuthService.gs`.

6. **Unsafe Image URLs & Cross-Tenant Reference Linking (Medium — Fixed)**
   - **Risk:** `menu.create` and `menu.update` did not validate `imageUrl` schemes (allowing `javascript:` links to be stored) or verify restaurant ownership on `categoryId` (during update) and `inventoryItemId` (during create/update).
   - **Fix:** Added `qsValidateSafeImageUrl_()` in `03_Security.gs` (allowing only `https://...`, local `/src/assets/images/...`, or empty string) and enforced same-restaurant ownership checks on `categoryId` and `inventoryItemId` in `05_MenuService.gs`.

7. **Automatic Database Initialization Guard & Data Integrity Hardening (Medium — Fixed)**
   - **Risk:** `qsGetSheet_()` previously invoked `initializeDatabase()` automatically if a sheet lookup returned null; tables with open unpaid orders could be deleted; duplicate SKUs were permitted; and stock deductions clamped at zero logged an overstated negative delta.
   - **Fix:** Removed automatic `initializeDatabase()` from `02_Database.gs` (now fails safely with `DATABASE_NOT_INITIALIZED`), blocked deleting tables with open unpaid orders in `06_TableService.gs`, rejected duplicate SKUs and corrected clamped stock ledger deltas in `10_InventoryService.gs`, and added order-line cap (50 items) + `orderCode` collision guard in `07_OrderService.gs`.

## Remaining Operational Notes
- **Live Apps Script Deployment:** All backend fixes are verified in the repository's `/apps-script/*.gs` files, and must be copied into your live Google Apps Script project and published as a **New version** (`Deploy → Manage deployments → Edit → New version → Deploy`) without running `initializeDatabase()`.
- **Session Persistence Model:** Staff session tokens remain strictly in browser memory (never written to `localStorage` or `sessionStorage`), and expired sessions now cleanly redirect back to Sign In with a clear notice.

---

# PoC Verification

All 15 automated tests (10 pure domain tests + 5 full Apps Script V8 VM end-to-end & security PoC tests) and Playwright desktop/mobile browser checks passed after applying the fixes.

| Verification Check | Attack / Test Vector | Expected Result | Observed Result |
| --- | --- | --- | --- |
| **Privilege Escalation Blocked** | `MANAGER` calls `staff.update` to promote `CASHIER` to `MANAGER` or deactivate self | Rejected (`FORBIDDEN`) | Passed — blocked by `04_AuthService.gs` |
| **Admin Route Isolation** | `KITCHEN` calls `staff.list` / `payments.record`; `CASHIER` calls `settings.update`; unauthenticated caller calls `orders.list` | Rejected (`FORBIDDEN` / `UNAUTHORIZED`) | Passed — all unauthorized calls rejected |
| **Unpaid Order Completion Bypass** | `KITCHEN` and `OWNER` attempt `orders.updateStatus` → `COMPLETED` while `paymentStatus === 'UNPAID'` | Rejected (`FORBIDDEN` / `CONFLICT`) | Passed — cannot complete without settlement |
| **Server-Authoritative Pricing** | Customer submits `public.placeOrder` with tampered `price: 1` on ₹350 Paneer Tikka Masala | Server ignores client price and computes ₹925 subtotal + 5% tax + 5% service = ₹1,017.50 | Passed — server totals enforced |
| **Duplicate Order & Payment Protection** | Repeat `public.placeOrder` & `payments.record` with same `idempotencyKey`; reuse key on another order; overpay settled order | Same-order retry returns `duplicatePrevented: true`; cross-order reuse & overpayment return `CONFLICT` | Passed — zero double charges |
| **Invalid / Inactive QR Tokens** | `doGet`, `public.getMenu`, `public.placeOrder`, and `public.getOrderStatus` with invalid token, inactive table, and inactive restaurant | Safe HTML error on `doGet`; rejected on JSON APIs; zero spreadsheet ID or staff email leakage | Passed — all vectors rejected |
| **Unsafe Image URL & Cross-Tenant Linking** | `menu.create` with `javascript:alert(1)`; `menu.update` with another restaurant's `categoryId` or `inventoryItemId` | Rejected (`VALIDATION_ERROR` / `FORBIDDEN`) | Passed — blocked before sheet write |
| **Login Brute-Force Throttling** | 10 failed `auth.login` attempts followed by valid credentials | 11th attempt blocked with `TOO_MANY_REQUESTS` | Passed — throttled via `ScriptCache` |
| **No Auto `initializeDatabase()`** | Missing `Orders` sheet probed via `doGet({})` health check | Reports `spreadsheetReady: false`, `missingTables: ['Orders']`, does NOT create sheets | Passed — zero unintended schema writes |
| **Clamped Inventory Deduction & Open Table Delete** | Order requiring 12 units against 10 on hand; delete table with open unpaid order | Stock drops `10 -> 0` with `quantityChange: -10`; table delete rejected (`CONFLICT`) | Passed — ledger and table integrity preserved |
| **Live Browser E2E (Desktop 1440×900 & Mobile 390×844)** | Guest places QR order → Owner logs in → Kitchen advances Confirmed→Preparing→Ready→Served → Cashier settles bill → Menu Edit + ConfirmDialogs → Mobile sticky cart bar | 0 console errors, 0 page errors, 0 horizontal overflow | Passed (`DESKTOP_E2E_OK`, `MOBILE_QR_OK`) |
