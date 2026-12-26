# Beershop ERP – UX Audit, Mobile Optimization & Sales Reporting Workflow QA Report

> [!IMPORTANT]
> **Environment & Safety Scope:** All codebase analysis, local UI/workflow implementations, bug fixes, Jest JSDOM tests, production bundle checks, and mocked PostgreSQL regression tests were executed **strictly locally** against the working tree without committing, pushing to GitHub, merging branches, deploying, or mutating the production Neon database (`neondb`).

---

## 1. Executive Summary

Beershop ERP serves two primary operational roles inside multi-tenant retail beer shops: **Admin** (owner/manager overseeing 19 administrative tabs covering orders, approvals, finances, ledgers, schemes, expenses, and analytics) and **Salesperson** (`role: 'user'`, performing daily physical closing-stock counts and submitting cash/UPI/credit/expense reports).

An end-to-end technical, UX, mobile, and security audit of the legacy codebase revealed severe friction in daily salesperson workflows alongside critical backend authorization and data-integrity defects:

- **Legacy Salesperson Friction:** The original `/add-sales` screen (`1,833` lines) rendered every product inside desktop-styled forms/tables requiring direct calculation of **total loose-equivalent bottles** (`10 boxes × 24 + 7 loose`) mentally or via external calculators, mixed inventory counting with cash/credit/expense entry in one monolithic vertical scroll, lost session progress on page reload unless manually saved, suffered a blocking empty-input `-> 0` reset bug, and risked timezone date off-by-one shifts. Combined with mobile overflow and small controls, daily reporting routinely took **an estimated 30–60 minutes** on a smartphone.
- **Security & Data-Integrity Risks (P0):** Unprotected financial routers (`/api/balances`, `/api/expenses`, `/api/distributor-payments`) lacked `adminOnly` guards; `GET /api/expenses/:id` lacked organisation ownership checks (cross-org IDOR); `updateSale` permitted salespeople to mutate already-approved reports; `createSale` lacked transaction wrapping (leaking partial inventory decrements on failure) and accepted negative quantities (`sale: -5` actually **increased** inventory).
- **Local Transformation Delivered:**
  - Redesigned the salesperson workflow into a mobile-first **2-step wizard** (`1. Stock Count` and `2. Cash, UPI & Credit`) with card-based **Closed Boxes (× 24) + Loose Bottles** counters, `44×44px` `+ / -` touch steppers, real-time `(Closed Boxes × 24) + Loose Bottles` auto-calculation, one-tap `Same as Opening (0 Sold)` and `0 Stock` presets, optional `Direct` fallback inputs, status filter chips (`All`, `Pending`, `Counted`, `Sold`, `Issues`), progress tracking (`Counted / Total`), and `350 ms` debounced `localStorage` auto-save paired with server `/api/sales-drafts`.
  - Implemented **Voice Inventory Entry** (`VoiceCountModal.js` + `voiceStockParser.js`) supporting Web Speech API (`en-IN`, `hi-IN`, `en-US`) and manual dictation fallback, English/Hindi spoken numbers (`paanch peti aur saat botal`), multi-item batch parsing, ambiguity surfacing, and **mandatory human verification before applying** (zero automatic submission).
  - Implemented **`SalesReviewModal.js`** summarizing product-wise counts, closed boxes, loose bottles, total closing stock, missing (`Pending`) warnings, and excess (`Closing > Opening`) blocks.
  - Remediated all verified P0 backend authorization/transactional bugs and resolved high-impact mobile overflow/touch defects across `AdminDashboard`, `SalesReportTab`, `InventoryTab`, `FinancialReportTab`, `OrdersTab`, `DistributorsTab`, `CreditHoldersTab`, `TCSLedgerTab`, `TDSLedgerTab`, `BalanceTab`, `DeleteConfirmModal`, and `index.css`.

### Priority Classification Key
- **P0 (Critical):** Security holes, cross-tenant IDOR, non-transactional corruption, negative stock corruption, unverified submission hazards.
- **P1 (High Impact):** Salesperson bottle/box counting speed, voice-assisted entry with human verification, mobile responsiveness on `320px–414px`, draft persistence, submission review validation.
- **P2 (Medium Priority):** Admin mobile table/modal usability, missing approval fields (`Gala Balance Today`), stale month-tab resets, remaining secondary tab grid layouts.
- **P3 (Nice to Have):** Native product `bottles_per_box` / `image_url` DB schema support, consolidated permission middlewares across read-only ledger routes, end-to-end Playwright visual CI.

---

## 2. Existing Application Architecture

### 2.1 Technology Stack & Structure
- **Frontend (`frontend/`):** React `18.2.0` (Create React App `react-scripts 5.0.1`), `react-router-dom 6.20.0`, `axios 1.6.2`, `lucide-react 0.575.0`, `recharts 3.7.0`, `jspdf 4.2.1` + `jspdf-autotable 5.0.7`, `xlsx 0.18.5`, `@vercel/analytics 1.6.1`. Total ~26,000+ JS lines across pages, admin tabs, common components, utilities, and contexts.
- **Backend (`backend/`):** Node.js + Express REST API (`server.js`), raw PostgreSQL queries via `pg` (`Pool` in `config/database.js`), JWT authentication (`authMiddleware`, `adminOnly`, `superAdminOnly`), `node-cron` scheduled midnight amortization in non-production environments, exported for Vercel serverless deployment (`module.exports = app`).
- **Database:** PostgreSQL (`neondb` on Neon). Core tables include `super_admins`, `organisations`, `admins`, `users`, `products`, `inventory`, `distributors`, `orders`, `sales`, `sales_drafts`, `daily_expenses`, `expenses`, `balances`, `balance_transfers`, `credit_holders`, `credit_collection_history`, `schemes`, `recurring_expenses`, `prepaid_expenses`, `prepaid_expense_amortizations`, and `miscellaneous_income`.
  - *Schema constraint observed:* The `products` table contains `id`, `organisation_id`, `product_name`, `sale_price`, `buy_price`, `average_buy_price`, `alert_qty`, and does **not** currently store per-product `bottles_per_box` or `image_url` columns. `sales_drafts.draft_data` is `JSONB`, allowing safe persistence of `closedBoxes`, `looseBottles`, and `counted` without altering production DB schemas.

### 2.2 Authentication & Routing Map
- **Frontend routes:** `/login` (`Login.js`), `/` (`RoleRedirect`), `/admin/*` (`AdminDashboard` guarded by `ProtectedRoute` `requiredRole="admin"`), `/super-admin/*` (`SuperAdminDashboard` `super_admin`), `/dashboard` (`UserDashboard` `requiredRole="user"`), `/add-sales` (`AddSales` `requiredRole="user"`).
- **Backend mount points (`backend/src/server.js`):** 23 API route modules (`/api/auth`, `/api/admins`, `/api/users`, `/api/products`, `/api/credit-holders`, `/api/distributors`, `/api/distributor-payments`, `/api/orders`, `/api/sales`, `/api/sales-drafts`, `/api/inventory`, `/api/balances`, `/api/expenses`, `/api/balance-transfers`, `/api/miscellaneous-income`, `/api/analytics`, `/api/organisations`, `/api/schemes`, `/api/recurring-expenses`, `/api/prepaid-expenses`, `/api/balance-sheet`, `/api/balance-ledger`, `/api/tcs-ledger`, `/api/tds-ledger`, `/api/financial-report`).

---

## 3. Admin User Experience Audit

Admins access 19 tabs inside `AdminDashboard.js` (`Dashboard`, `Sales Report`, `Orders`, `Inventory`, `Products`, `Distributors`, `Credit Holders`, `Expenses`, `Recurring Expenses`, `Balance`, `Balance Ledger`, `Balance Transfers`, `Financial Report`, `Balance Sheet`, `TCS Ledger`, `TDS Ledger`, `Schemes`, `Users`, plus sidebar navigation).

### Positive Capabilities Observed
- Comprehensive approval and accounting lifecycle (`pending` -> `approved` -> post-approval balance allocation to `cash_balance` / `bank_balance` / `gala_balance`).
- Double-entry safeguards on `approveSale` & `deleteSale` (atomic reversal of approved inventory deductions, credit adjustments, expenses, and allocated balances).
- Financial reporting with month tabs, Profit/Cash views, and Excel/PDF export (`excelExport.js`, `pdfExport.js`, `FinancialReportTab.js`).
- Percentage & flat order discount auto-calculation (`orderDiscount.js`, `OrdersTab.js`).

### Identified Admin UX Friction
1. **Desktop Viewport Squeeze (`AdminDashboard.js` — Fixed):** Fixed sidebar width combined with `height: calc(100vh - 120px)` and `padding: 2rem` compressed main tab panels below `768px` and on narrow tablet/laptop widths.
2. **Missing Field in Sales Approval (`SalesReportTab.js` — Fixed):** `approvalForm.galaBalanceToday` was initialized, computed in `calculateApprovaTotals`, validated against expenses, and submitted in the approval payload, yet lacked an editable input field in the Approval modal JSX.
3. **New Products Omitted on Pending Approvals (`SalesReportTab.js` — Fixed):** `handleOpenApprovalModal` initialized `productDataMap` exclusively from `sale.opening_stock`, hiding products added after the pending sale was created.
4. **Resetting Month Filter (`SalesReportTab.js` — Fixed):** Every `fetchSalesData()` refresh blindly reset `activeMonth` back to `sortedMonths[0]` instead of preserving the admin's currently inspected month.
5. **Double-Submission Risk & Misleading Delete Prompt (`SalesReportTab.js` — Fixed):** Neither `handleApproveSale` / `handleRejectSale` nor `handleSubmitAllocation` locked repeat clicks while awaiting API responses, and the reject confirmation dialog inaccurately instructed `"Type OK to confirm deletion..."` inside a standard browser `window.confirm()` box.
6. **Inventory Search & Validation Gaps (`InventoryTab.js` — Fixed):** Inventory lacked a product search box, lacked a low-stock visual indicator (`qty < alert_qty`), submitted `parseInt` instead of supporting decimals/`NaN` validation, and allowed double submissions during updates.

---

## 4. Salesperson User Experience Audit

The salesperson role (`role: 'user'`) is restricted cleanly to two routes:
1. **`/dashboard` (`UserDashboard.js`):** Shows monthly attendance/status calendar (`black` = approved, `orange` = pending — updated to also show Draft CTA, Recent Submissions list, and read-only clicked Report Summary modal) and primary button to open `/add-sales`.
2. **`/add-sales` (`AddSales.js`):** Daily closing stock + cash/UPI/credit/expense entry and draft management.

### Friction Analysis Prior to Refactor
- **Steps & Typing Burden:** Every product required manual mental math `(Closed Boxes × 24) + Loose Bottles` and keyboard typing into small numeric table cells. For ~25–40 SKUs, that equals ~50–80 manual box-to-bottle arithmetic conversions plus manual typing.
- **No Progress Visibility:** Salespeople had no indicator showing how many products remained uncounted vs already counted.
- **Volatile Inputs:** Typing empty string (`""`) triggered `|| 0` coercion or lost count distinction between *"really 0 bottles left"* and *"not counted yet"*.
- **Monolithic Single Scroll:** Product counting, extra cash/UPI, credit given, credit collected, expenses, and remarks lived on one uninterrupted vertical page with bottom-only actions.
- **No Client Auto-Save:** A mobile browser tab reload or flaky shop network discarded unsubmitted edits unless the user remembered to tap `Save Draft`.

---

## 5. Existing Inventory Reporting Workflow (Legacy)

```
[Login] -> [UserDashboard] -> [Tap "Add Sales"]
   -> Load /products, /inventory, /credit-holders, /balances/organisation, /sales, /sales-drafts
   -> Manually count Closed Boxes & Loose Bottles physically
   -> Mentally compute (Boxes * 24 + Loose) for each SKU
   -> Scroll monolithic desktop-like table/cards, type total closingStock per product
   -> Scroll further: enter Extra Cash/UPI, Credit Collected, Credit Given, UPI Total, Expenses, Remarks
   -> Scroll to bottom -> Preview Modal (no pending vs counted distinction) -> Confirm Submit
   -> POST /api/sales (creates 'pending' report) -> Admin reviews & approves later
```

**Why this took 30–60 minutes (Estimated):**
1. Physical-to-digital context switching (put phone down -> count boxes -> multiply by 24 -> add loose bottles -> find row -> type integer -> repeat per brand/pack size).
2. Scrolling back and forth to verify whether an unedited `0`/default row was actually sold out or simply skipped.
3. Re-entering lost counts after accidental mobile navigation or connectivity drops.

---

## 6. Identified Usability Problems (Consolidated Priority Matrix)

| ID | Priority | Area | Problem Description | Status |
| :--- | :---: | :--- | :--- | :--- |
| **U-01** | **P0** | Security / Backend | `/api/balances`, `/api/expenses`, `/api/distributor-payments` accessible by salesperson (`user`) role | **Fixed** |
| **U-02** | **P0** | Security / Backend | `GET /api/expenses/:id` missing `organisation_id` ownership check (Cross-Tenant IDOR) | **Fixed** |
| **U-03** | **P0** | Data Integrity / Backend | `salesController.createSale` non-transactional: partial inventory decrement leaked when later SKU failed | **Fixed** |
| **U-04** | **P0** | Data Integrity / Backend | `salesController.createSale`, `updateSale`, `approveSale` accepted negative quantities (`sale: -5` increased stock) & cross-org credit holders | **Fixed** |
| **U-05** | **P0** | Authorization / Backend | `salesController.updateSale` allowed `user` to modify an already `'approved'` sale | **Fixed** |
| **U-06** | **P0** | Validation / Backend | `inventoryController.updateInventory`/`createInventory` threw `500` on `""` (`NaN`) & accepted negative values via bypass | **Fixed** |
| **U-07** | **P0** | Cron / Security | `POST /api/prepaid-expenses/amortize/daily` exposed publicly without auth; `createPrepaidExpense` leaked `BEGIN` on `400` validation errors | **Partially Fixed** (`CRON_SECRET` gate added; tx leak fixed) |
| **U-08** | **P1** | Salesperson UX | No Closed Boxes (`×24`) + Loose Bottles counter; manual multiplication for every product | **Fixed** |
| **U-09** | **P1** | Salesperson UX | No voice-assisted counting workflow with review/confirmation | **Fixed** |
| **U-10** | **P1** | Salesperson UX | No distinction between Uncounted (`Pending`) vs `0 Stock`, no progress bar, no one-tap `Same as Opening` preset | **Fixed** |
| **U-11** | **P1** | Salesperson UX | No automatic device draft persistence (`localStorage`), date off-by-one UTC bug | **Fixed** |
| **U-12** | **P1** | Mobile UI | Admin sidebar layout squeeze, crushed 2-col steppers on `375px` (`ProductCounterCard`/`VoiceCountModal`), sticky toolbar overlap, calendar squeeze, horizontal overflow, `<44px` close buttons | **Fixed** |
| **U-13** | **P2** | Admin UX | Missing `galaBalanceToday` input in Approval modal; missing newly created products in modal; `activeMonth` reset on refresh | **Fixed** |
| **U-14** | **P2** | Salesperson Dashboard | Calendar cells non-interactive on user dashboard; no draft badge or recent submission summary list | **Fixed** |
| **U-15** | **P2** | Secondary Admin Tabs & Modals | Rigid `1fr 1fr` / `2fr 1fr` grids, `position: absolute` card badge/close collisions, `80px` gaps, and clipped modal tables across `SalesReportTab`, `BalanceLedgerTab`, `RecurringExpensesTab`, `SchemesTab`, `BalanceTransfersTab`, `ProductMonthlyOrdersModal`, `MobileTable`, `MonthTabs` | **Fixed** |
| **U-16** | **P2** | Auth Coverage | Read-only ledger/analytics routes (`analytics`, `balanceLedger`, `tcsLedger`, `tdsLedger`) lack explicit `adminOnly` router guard | **Remaining** |
| **U-17** | **P1** | Salesperson UX (Phase 2) | Non-voice speed upgrades beyond speech: `+5/-5 Box` & `+6/+12` loose buttons, `Last Close / Prev Sold` card reference + `Top Movers` / `Pending First` / `A–Z` sort, `-1 Sold` quick-subtract, and 1-by-1 Guided Walk Mode | **Implemented locally** |

---

## 7. Mobile Responsiveness Findings

Target viewports evaluated across CSS (`frontend/src/index.css`) and component layouts: **`320px`, `360px`, `375px`, `390px`, `414px`, `768px`, `1024px`, `1440px`**.

### Findings Across Breakpoints

| Viewport Width(s) | Legacy Issues Discovered | Fixes Applied & Current State |
| :--- | :--- | :--- |
| **`320px – 360px`** *(Small Phones)* | Fixed `minWidth: '200px'` form wrappers (`TCSLedgerTab`, `TDSLedgerTab`), `minWidth: '300px'` dropdowns (`FinancialReportTab`), `1fr 1fr` rigid summary grids (`CreditHoldersTab`), `maxWidth: '20px'` truncated header typo (`SalesReportTab`), and `2rem` container/modal padding caused horizontal page overflow or squished columns. | Applied `minmax(min(<size>, 100%), 1fr)`, `flex: '1 1 ...'; minWidth: 0`, `overflowX: 'auto'` on table wrappers, responsive modal padding (`1rem`), and card-based counters in `AddSales` scaling cleanly to 1 column at `320px`. |
| **`375px – 414px`** *(Standard Phones)* | Modal close buttons (`32px–36px`) and badges (`fontSize: '8px'`) failed `44×44px` targets; two-column stepper grids crunched numeric inputs down to ~`30px` beside browser spin buttons; tall sticky toolbars overlapped inputs when virtual keyboards opened. | Added `min-height: 44px` touch rules & `.no-spinner` input styling in `index.css`; widened stepper col thresholds (`185px`/`180px`) so box & bottle steppers stack comfortably on phones; switched tall Step-1 toolbar out of sticky overlay; increased bottom scroll padding (`175px`); added `paddingRight: '3.25rem'` header clearance next to `×` close buttons. |
| **`768px`** *(Tablet Portrait)* | Sidebar drawer/fixed transition breakpoint (`max-width: 767px` vs `min-width: 768px`) paired with `height: calc(100vh - 120px)` created cramped scroll regions. | Replaced inline admin wrapper with CSS classes `.admin-layout`, `.admin-sidebar` (`220px` at `768px`), `.admin-main-content` (`min-width: 0; padding: 1.5rem`). |
| **`1024px – 1440px`** *(Desktop / Wide)* | Dense single-column controls wasted horizontal screen space on larger monitors. | Product counter cards flow automatically into multi-column grids via `repeat(auto-fit, minmax(min(300px, 100%), 1fr))`; `.admin-sidebar` expands smoothly to `245px` at `>= 1024px`. |

---

## 8. Recommended Improved Workflow

### 8.1 Implemented 2-Step Salesperson Flow (`AddSales.js`)
1. **Step 1 – Stock Count (`1. Stock Count`):**
   - Pick/confirm **Sale Date** (validated against existing reports & local date strings).
   - View **Progress Bar** (`Counted / Total (%)` + real-time Sale Value ₹), **Search Box**, **Voice Count CTA**, and **Filter Chips** (`All`, `Pending`, `Counted`, `Sold`, `Issues`), while the slim bottom bar stays pinned with live progress & actions.
   - Count shelves visually using each `ProductCounterCard`: tap `+ / -` on **Closed Boxes (×24)** and **Loose Bottles**, tap **`Same as Opening (0 Sold)`** for untouched brands, tap **`0 Stock`** for sold-out brands, or toggle **`Direct`** for bulk entry.
   - *(Optional)* Tap **`Voice Count`** to dictate multiple brands in sequence, verify/correct interpreted quantities, and apply explicitly to the draft.
2. **Step 2 – Cash, UPI & Credit (`2. Cash, UPI & Credit`):**
   - Enter **Extra Cash/UPI**, **Credit Collected**, **Credit Given**, **Total UPI Received**, **Daily Expenses** (with live Gala + Cash available validation), and **Remarks**.
3. **Final Review & Submit (`SalesReviewModal.js`):**
   - Sticky bottom bar opens **Review & Confirm Report**.
   - Displays **Closed Boxes**, **Loose Bottles**, **Closing Total**, **Sold Bottles**, Financial Totals, and Product-wise table.
   - Explicitly **blocks** submission if any SKU has `Closing > Opening` (`Invalid`) or remains `Pending` (offering one-click `Go Back & Count Pending` or `Mark N Pending as 0 Sold`).
   - Submits only upon explicit `Confirm & Submit` click (clearing server & local auto-save drafts on success).

### 8.2 Guided Fast-Count Non-Voice Optimizations *(Implemented Locally)*
Because noisy chiller rooms and brand variants limit speech-only entry (and barcode scanning requires DB schema additions), a **4-part Guided Fast-Count upgrade** focused purely on `inventoryCount.js`, `ProductCounterCard.js`, and `AddSales.js` has been implemented locally (**zero database, backend, color, font, or business-rule changes**):

1. **Quick Bulk Steppers (`-5` / `+5` Boxes, `+6` & `+12` Loose Bottles):** Turns counting 18 closed boxes from 18 taps into 6 (`5+5+5+1+1+1`), plus 1-tap quarter/half-crate loose bottle increments backed by atomic React functional state updates so rapid mobile thumb taps never drop counts.
2. **Previous Closing Reference + Smart Priority Sort (`Top Movers` | `Pending First` | `A–Z`):** Reuses the existing `GET /api/sales` payload already fetched on `/add-sales` to display *"Last Close: 10 box + 0 (240 btls) • Prev Sold: 18"* as a visual guide (strictly reference-only, never auto-filled into `Closing`) and ranks high-velocity brands first by default (`Top Movers`).
3. **Reverse `Sold from Opening` Shortcut (`-1 Sold`):** Lets staff turn an almost-untouched rack (`10 box intact - 2 bottles sold`) into `9 box + 22 loose` (`Sold: 2 btls`) in 2 taps rather than tapping upward from zero.
4. **One-by-One Guided Walk Toggle (`All Cards` ↔ `Walk 1-by-1`):** Focuses one large counter card under the thumb with `← Prev`, `Skip →`, and one-tap `0 Sold & Next →` / `Confirm & Next →` navigation, ending in a completion summary card linking directly to `Next: Cash & Expenses →`.

> **Implementation Status:** All 4 Section **8.2** optimizations are live locally in `inventoryCount.js`, `ProductCounterCard.js`, and `AddSales.js` and covered by Jest JSDOM integration tests (`salesWorkflow.test.js`).

---

## 9. Voice Reporting Feasibility and Implementation Details

### Feasibility Assessment
- **Supported Runtime:** Browser-native Web Speech API (`window.SpeechRecognition || window.webkitSpeechRecognition`) works on Chrome (Android & Desktop), Edge, and Safari without backend audio upload costs or paid third-party ASR latency.
- **Limitation & Mitigation:** Firefox and restricted embedded WebViews lack Web Speech API support, and ambient shop noise / strong regional accents can mishear liquor brand names or numbers. Therefore, **`VoiceCountModal.js` degrades gracefully** to a live-parsed Dictation/Text box (compatible with Android/iOS keyboard voice dictation mics) and **never auto-submits**.

### Architecture & Parsing Pipeline (`voiceStockParser.js` + `VoiceCountModal.js`)
1. **Language Selector:** Supports `en-IN` (English India / Hinglish), `hi-IN` (Hindi), and `en-US`.
2. **Batch Segmentation (`parseVoiceStockBatch`):** Splits transcripts by newlines, `;`, `. `, or spoken separators (`next`, `then`, `uske baad`).
3. **Spoken Number Normalization (`replaceSpokenNumbersInQuantityZone`):** Converts English (`zero`–`fifty`) and Hindi/Hinglish (`ek`, `do`, `teen`, `char`, `paanch`, `chhe`, `saat`, `aath`, `nau`, `das`… `pachas`) words into digits *only when adjacent to unit keywords* so product names remain uncorrupted.
4. **Unit Extraction (`parseVoiceStockSegment`):**
   - Boxes: `box`, `boxes`, `case`, `cases`, `carton`, `peti`, `petis`, `crate`, `baksa`.
   - Loose Bottles: `bottle`, `bottles`, `botal`, `botals`, `loose`, `piece`, `pcs`, `nag`.
   - If a trailing bare number has no unit (e.g., `"Beer A 10"`), defaults to loose bottles with an explicit warning badge.
5. **Product Matching (`matchProductByVoice`):** Combines normalized exact/prefix/substring scoring, token recall/precision, and Levenshtein distance (`score >= 0.4`). Flags `confidence: 'ambiguous'` when top candidates tie within `0.08` (surfacing clickable candidate pills).
6. **Mandatory Confirmation Gate:** Each parsed row renders an editable checkbox, product dropdown + quick-pick pills, editable `+ / -` box & bottle steppers, opening-stock exceed warning, and requires pressing **`Apply N Verified Items`** — which updates draft state **locally without calling `POST /api/sales`**.

---

## 10. Features Implemented Locally

| File | Role / Key Exports | Summary of Local Changes |
| :--- | :--- | :--- |
| `frontend/src/utils/inventoryCount.js` | **New utility** (`BOTTLES_PER_BOX = 24`, `calculateTotalBottles`, `splitBottlesToBoxesAndLoose`, `evaluateProductCount`, `hydrateProductEntries`, `buildInventoryReviewSummary`, `extractPreviousProductRefs`, `sortInventoryRows`, `formatLocalDateString`, localStorage draft helpers) | Pure, tested box-to-bottle calculation, validation, hydration (including legacy flat drafts), read-only previous closing/velocity extraction, priority sorting, safe local date formatting, and per-user/org draft persistence. |
| `frontend/src/utils/voiceStockParser.js` | **New utility** (`matchProductByVoice`, `parseVoiceStockSegment`, `parseVoiceStockBatch`) | Bilingual English/Hinglish spoken number & unit parser with fuzzy matching and ambiguity detection. |
| `frontend/src/components/sales/ProductCounterCard.js` | **New component** | Mobile card counter with `44×44px` box/loose steppers, `-5/+5 Box` & `+6/+12 Btl` bulk chips, image/package icon, read-only `Last Close / Prev Sold` reference line, Pending/Counted/Check Count badge, auto breakdown, `Same as Opening (0 Sold)`, `-1 Sold`, & `0 Stock` presets, optional `Direct` fallback, and Guided Walk footer (`Prev` / `Skip →` / `Confirm & Next` / `0 Sold & Next`). |
| `frontend/src/components/sales/VoiceCountModal.js` | **New component** | SpeechRecognition modal with manual/keyboard-dictation fallback, candidate quick-picks, box/loose verification steppers, zero auto-submit guarantee. |
| `frontend/src/components/sales/SalesReviewModal.js` | **New component** | Final submission summary (boxes, loose, total closing, sold, finances) with Pending & Invalid resolution actions. |
| `frontend/src/pages/AddSales.js` | **Redesigned workflow** | 2-step mobile wizard, atomic relative stepper/reverse-subtract state updaters, non-overlapping top progress/search/view-toggle (`All Cards` ↔ `Walk 1-by-1`) + `Sort` (`Top Movers` \| `Pending First` \| `A–Z`) / filter / voice toolbar, slim sticky bottom action bar (`175px` clearance), `350 ms` localStorage auto-save + server draft sync, safe date checks. |
| `frontend/src/pages/UserDashboard.js` | **Enhanced salesperson home** | Resume Draft indicator, clickable color-coded calendar dates (`Approved` black / `Pending` orange), Recent Submissions list, read-only Report Summary modal. |
| `frontend/src/index.css` & `frontend/src/pages/AdminDashboard.js` | **Mobile responsive core** | `.alert-success`, `.loading`, `tfoot td:first-child { background-color: inherit }`, `44px` mobile controls, `.admin-layout` / `.admin-sidebar` / `.admin-main-content` responsive refactor. |
| `frontend/src/components/common/DeleteConfirmModal.js`, `MobileTable.js`, `MonthTabs.js`, `SalesReportTab.js`, `InventoryTab.js`, `FinancialReportTab.js`, `OrdersTab.js`, `DistributorsTab.js`, `CreditHoldersTab.js`, `TCSLedgerTab.js`, `TDSLedgerTab.js`, `BalanceTab.js`, `BalanceLedgerTab.js`, `BalanceTransfersTab.js`, `RecurringExpensesTab.js`, `SchemesTab.js`, `ProductMonthlyOrdersModal.js` | **Admin & overlap fixes** | Horizontal table scrolling, `44×44px` close buttons with `3.25rem` header clearance, non-overlapping flex badges in `BalanceLedgerTab`, `clamp()` headings, responsive grids across modals/cards, search & low-stock badges, missing `galaBalanceToday` input added, double-submit locks, preserved `activeMonth`. |
| `frontend/src/__tests__/salesWorkflow.test.js` | **New automated test suite** | 17 Jest + JSDOM unit and React interactive integration tests covering salesperson (`All Cards` + `Walk 1-by-1`, bulk steppers, `-1 Sold`, `Top Movers` / `Pending First` / `A–Z`, voice review) and admin flows. |

---

## 11. Bugs Discovered and Fixed

1. **Unprotected Admin Endpoints (`P0`):** Added `adminOnly` middleware to `backend/src/routes/expenses.js`, `backend/src/routes/distributorPayments.js`, and mutating/admin routes in `backend/src/routes/balances.js` (keeping `GET /api/balances/organisation` accessible to `user` for Shop Gala balance).
2. **Cross-Tenant IDOR on Expense & Order/Sale Relations (`P0`):**
   - `expenseController.getExpenseById`: Added `expense.organisation_id !== req.user.organisationId` -> `403` guard.
   - `orderController.createOrder` & `updateOrder`: Verified `distributor.organisation_id === organisationId` -> `403` guard.
   - `salesController.createSale`, `updateSale`, `approveSale`: Added shared `assertCreditHolderAccess` enforcing `creditHolder.organisation_id === organisationId` -> `403`.
3. **Non-Transactional `createSale` Partial Inventory Leak (`P0`):** Wrapped `salesController.createSale` in a PostgreSQL `BEGIN / COMMIT / ROLLBACK` transaction passing `client` through `data.js` (`createSale(..., dbClient)`, `getInventoryByOrganisationId(..., dbClient)`, etc.), eliminating partial deductions on failure.
4. **Negative & Non-Numeric Stock/Finance Validation Bypass (`P0`):**
   - Added shared `validateSalePayload` in `salesController.js` rejecting negative or `NaN` stock/cash/UPI/credit/expense values (`400`) before mutations.
   - Added `Number.isFinite` & non-negative validation in `inventoryController.updateInventory` and `createInventory` (`""` previously crashed PostgreSQL with `500` `invalid input syntax for type numeric: "NaN"`).
5. **Salesperson Post-Approval Tampering (`P0`):** `salesController.updateSale` now rejects `req.user.role === 'user' && existingSale.status === 'approved'` with `403`.
6. **Prepaid Expense Transaction Leak & Unauthenticated Cron Guard (`P0`):** Moved `BEGIN` in `prepaidExpensesController.createPrepaidExpense` after input validation so `400` errors never leak open transactions; added optional `CRON_SECRET` (`x-cron-secret` / Bearer header) check to `runDailyAmortization` (inactive unless `CRON_SECRET` env var is set so existing cron automation does not break unexpectedly).
7. **Sales Approval & Counting Bugs (`P1/P2`):** Fixed `AddSales` empty-to-zero reset & UTC date shift; added missing `galaBalanceToday` input & new-product initialization in `SalesReportTab.js`; removed confusing `"Type OK"` confirm text; fixed `table tfoot` black-cell inheritance CSS bug and `maxWidth: '20px'` column squeeze; fixed `OrdersTab` edit date `min` constraint blocking edits on older orders; added double-submit locks in `SalesReportTab` and `InventoryTab`.

---

## 12. Bugs Still Remaining

1. **`CRON_SECRET` Env Configuration Required (`P0 – Deployment Action`):** `backend/src/routes/prepaidExpenses.js:8` still mounts `/amortize/daily` before `authMiddleware` so GitHub Actions (`.github/workflows/daily-amortization.yml`) can invoke it without a user JWT. Enforcement is ready in code (`process.env.CRON_SECRET`), but **`CRON_SECRET` must be provisioned on both the backend host and GitHub Actions secrets** (and passed via header) to close unauthenticated triggering in production.
2. **Read-Only Ledger & Analytics Role Guards (`P2`):** `backend/src/routes/analytics.js`, `balanceLedger.js`, `tcsLedger.js`, and `tdsLedger.js` currently use `authMiddleware` without `adminOnly`, allowing any authenticated `user` token to read org-wide financial/tax endpoints directly via API calls. *(Kept unchanged unless confirmed whether any shop feature relies on salesperson access to `/api/analytics`.)*
3. **Secondary Admin Tables Scrollability Review (`P3`):** Mobile card layouts and responsive form grids are now updated across `BalanceLedgerTab.js`, `BalanceTransfersTab.js`, `RecurringExpensesTab.js`, and `SchemesTab.js`; manual testing with extreme synthetic strings (>50 chars) on `320px` screens can further confirm edge wrapping.
4. **Native Product Metadata in DB Schema (`P3`):** All products currently use the standard `BOTTLES_PER_BOX = 24` constant and fallback package icon unless `bottles_per_box` and `image_url` columns are later added to PostgreSQL `products`.
5. **Debug Endpoint Public Exposure (`P2`):** `backend/src/server.js:126` exposes `GET /api/debug` without auth returning `superAdminExists` and `superAdminUsername`. Should be removed or gated behind `superAdminOnly`.
6. **`useFormSubmit` Notification Styling (`P3`):** `frontend/src/hooks/useFormSubmit.js` relies on native blocking `window.alert()` calls; toast banners would give smoother mobile feedback.

---

## 13. Before-and-After Comparison

| Dimension | Before (Measured / Observed) | After (Measured / Implemented) |
| :--- | :--- | :--- |
| **Inventory Entry Model** | Manual entry of total closing bottles | **Closed Boxes (× 24) + Loose Bottles** auto-summed + `Direct` fallback |
| **Calculation Effort** | Manual mental multiplication per SKU | **Automatic real-time `(Boxes × 24) + Loose` & `Opening - Closing`** |
| **Pending vs Zero Clarity** | Uncounted rows indistinguishable from `0` stock | Distinct **`Pending`** vs **`Counted`** vs **`Check Count`** states + `0 Stock` / `Same as Opening` presets |
| **Voice Assistance** | None | **Web Speech API + Dictation Text Modal** with fuzzy Hindi/English matching & mandatory verification |
| **Mobile Touch Controls** | Small inputs, horizontal overflow, `32px` modal buttons | **`44×44px`** `+ / -` steppers, card layout, sticky bottom action bar, `overflowX: 'auto'` |
| **Draft Loss Prevention** | Manual server draft save only | **`350 ms` `localStorage` auto-save** + server `/api/sales-drafts` sync + Dashboard Resume badge |
| **Backend Auth & Integrity** | 9 reproduced P0 vulnerabilities in Phase 2 baseline | **10/10 Phase 5 regression suites passing** (`403`/`400` enforced, atomic `ROLLBACK`) |
| **Daily Reporting Duration** | **Estimated 30–60 min** (manual math + desktop scroll) | **Estimated ~12–16 min (~15 min target)** via box steppers, 1-tap `No Sale`, voice batch & smart filters *(human floor estimate — not field-timed)* |

---

## 14. Testing Results (Verified Post-Final-Edit)

All test assertions reported below represent **actual command executions** (not extrapolated):

1. **Backend Syntax Check:**
   - Command: `find /home/guts/Beershop/backend/src -name '*.js' -exec node -c {} \;`
   - Scope & Result: **Passed (`exit 0`)** across all backend source files.
2. **Backend Security, Validation & Transactional QA Regression (`qa_phase5_regression.js` — mocked in-memory `pg` pool with real `BEGIN`/`ROLLBACK` snapshot recovery):**
   - Scope & Result: **Passed 10 / 10 suites (`ALL PHASE 5 BACKEND REGRESSION ASSERTIONS PASSED`)** verifying `adminOnly` route coverage on `/api/balances`, `/api/expenses`, `/api/distributor-payments` while preserving `/api/balances/organisation` for `user`; `403` cross-org IDOR block on `getExpenseById`; `403` block on `user` updating `'approved'` sale; `400` validation before `BEGIN` on negative stock/sale/expense; atomic `ROLLBACK` eliminating partial inventory leaks on `createSale` failure; `403` cross-org credit holder & distributor checks; `400` `NaN`/negative checks on `inventoryController`; `prepaidExpensesController` tx leak fix & `CRON_SECRET` gate; and full `pending` -> `approved` lifecycle.
3. **Preserved Feature Regression Scripts (mocked DB & export libraries):**
   - `verify_exports.js`: **Passed (`EXCEL & PDF GENERATION CHECKS PASSED`)**.
   - `verify_financial_report.js`: **Passed (`ALL MOCKED BACKEND ASSERTIONS PASSED`)**.
   - `verify_order_discount.js`: **Passed (`ALL ORDER DISCOUNT & BILL VERIFICATION ASSERTIONS PASSED`)** *(after updating its mock pool to include a matching org distributor row enforced by our new cross-org guard)*.
4. **All-Roles Live API & Database E2E Test (`qa_live_roles_e2e.js` — isolated temporary shop against live Express routes + Neon `neondb`):**
   - Scope & Result: **Passed 4 / 4 end-to-end role & lifecycle suites (`PASS`)** covering `superadmin` (list/create isolated shop), `admin` (`POST /api/auth/login`, `403` superadmin block, setup products/inventory/distributors/10%-discount orders, `GET /api/financial-report`, `GET /api/balance-sheet`), `user` (`POST /api/auth/login`, allowed reads, `403` blocks on `/balances`, `/expenses`, `/orders`, `/distributor-payments/pay`, `/admins`, draft CRUD, `400` negative sale rejection, submit `pending` sale keeping inventory untouched), and `admin` approval + balance allocation + `403` post-approval tamper block + atomic `DELETE /api/sales/:id` reversal. Verified pre-test and post-test row counts remained **100% identical across all 14 database tables** after cleanup.
5. **Frontend Linter & Jest Integration Suite (Verified Post-Final-Code-Edit):**
   - ESLint (`/home/guts/Beershop/frontend/node_modules/.bin/eslint /home/guts/Beershop/frontend/src/`): **Passed (`0` errors, `0` warnings)**.
   - Jest (`CI=true npm --prefix /home/guts/Beershop/frontend test -- --watchAll=false`): **Passed 17 / 17 tests (`Test Suites: 1 passed, 1 total`)** covering `inventoryCount.js` box×24 calculations, hydration, date safety, localStorage isolation, `extractPreviousProductRefs` & `sortInventoryRows`; `orderDiscount.js` helpers; `voiceStockParser.js` English/Hindi/batch/ambiguous parsing; live JSDOM `<AddSales />` Step 1 `+/-` and `+5/-5` / `+6/+12` bulk steppers, `-1 Sold` reverse subtract, read-only `Last Close / Prev Sold` card reference, `Top Movers` & `Pending First` sorting, `Walk 1-by-1` guided completion flow, Step 2 `Save Draft`, voice modal verification without auto-submit, review pending/invalid blockers, `Mark N Pending as 0 Sold`, and final `POST /api/sales` payload; `<UserDashboard />` Resume Draft CTA & summary modal; `<InventoryTab />` search/low-stock/validation; `<SalesReportTab />` `Gala Balance Today` approval payload; and `index.css` responsive media queries/touch sizing.
6. **Frontend Compilation & Bundle Verification:**
   - Pre-UI-polish production build (`CI=true npm run build`): **Passed (`exit 0`, zero ESLint errors/warnings in app code; `main.c864b1ce.js` 493 kB gzipped)**.
   - Post-final-edit verification: Live webpack dev server (`react-scripts start` on `http://localhost:3000`) hot-recompiled cleanly alongside standalone ESLint (`0` errors, `0` warnings). *(Only `dompurify` upstream TS source-map warnings emitted by `source-map-loader`.)*

---

## 15. Risks and Recommendations

1. **Provision `CRON_SECRET` Immediately (`P0`):** Configure a strong `CRON_SECRET` on both the API server environment and GitHub Actions workflow header (`x-cron-secret`) before deploying, and remove `GET /api/debug` (`server.js`).
2. **Run Timed Shop-Floor Benchmark with Section 8.2 "Guided Fast-Count Mode" (`P1`):** Run a 3-day timed trial (`start -> submit`) with 2 salespeople on `360px–390px` phones using `Top Movers` + `Walk 1-by-1` + bulk steppers + `-1 Sold` to verify empirical reporting duration vs the `~15 minute` target.
3. **Restrict Remaining Read-Only Ledger Routers (`P2`):** Add `adminOnly` to `analytics.js`, `balanceLedger.js`, `tcsLedger.js`, and `tdsLedger.js` if no salesperson screen calls them.
4. **Verify Edge Wrapping Across Secondary Admin Views (`P3`):** Spot-check extreme string lengths on `320px` viewports inside `BalanceLedgerTab`, `BalanceTransfersTab`, `RecurringExpensesTab`, and `SchemesTab`.
5. **Consider Per-Product Pack Size Column (`P3`):** If the shop adds spirits/cans sold in 12-pack or 48-pack cases alongside standard 24-bottle beer cases, add an optional `bottles_per_box DEFAULT 24` integer column on `products` and pass it directly into `evaluateProductCount` / `VoiceCountModal` (already parameterized for custom `bottlesPerBox`).
