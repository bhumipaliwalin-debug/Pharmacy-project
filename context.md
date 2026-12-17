# Udaipur Pharmacy POS — Project Context & Architecture

> **System**: Retail Pharmacy Point-of-Sale (POS), Inventory & GST Management Platform  
> **Branch**: Udaipur Pharmacy (`branch_name = 'Udaipur'`)  
> **Stack**: Next.js 16.4.6 (App Router, Turbopack), React 19, TypeScript, Tailwind CSS v4, PostgreSQL 17 (`pg`), SWR, Recharts, Google GenAI (`@google/genai`)

---

## 1. Domain & Core Capabilities

Udaipur Pharmacy POS is built for Indian retail pharmacy workflows with generic substitution, batch-level expiry safety, inclusive GST accounting, and fast keyboard-friendly billing:

1. **Ethical vs. Generic Comparison Billing** (`/`):
   - Selecting any medicine queries identical `salt_composition` alternatives (`compareBySalt`), showing MRP, available FEFO stock, generic savings, and (when Admin-unlocked) retail margin.
2. **Batch-Level FEFO & Expiry Controls**:
   - Picks earliest non-expired sellable batch (`quantity > 0 AND expiry_date >= current_date`), blocks expired stock for Cashiers, and lets Admin (`Megh`) override when appropriate.
3. **Immutable Historical Bills & Selective Previous-Order Quick-Add**:
   - Finalized bills in `/bills` (`status IN ('Billed', 'Completed')`) are read-only (`View / Print` and `Create New Bill` draft load; `updateBill` is disabled).
   - Customer **Previous Orders** in `PatientPanel` display individual medicines with a `+` button (`onQuickAddMedicine`) that checks live `shop_inventory` stock/MRP/expiry and adds 1 unit to the active cart.
4. **Discount Coupons Manager** (`/pricing` & POS Checkout):
   - Replaces legacy tier/drug-type discount rules with `discount_coupons` (`DISC10`, `DISC20`, plus Admin-created custom `%` or flat `₹` coupons).
   - Selecting a coupon on POS (`CheckoutBar`) proportionally distributes discount across cart items and recalculates inclusive GST (`taxable_amount`, `cgst_amount`, `sgst_amount`, `total_gst`), `final_payable`, printed receipts, and `/alerts` profit/GST totals.
5. **Delivery Orders (PSO) & Time Slots** (`12-3`, `3-6`, `6-9`):
   - Delivery mode requires a fixed delivery slot (`12-3`, `3-6`, `6-9` in `lib/delivery-slots.ts`), creates a `PENDING` `pso_orders` record (`PSO/...`) without deducting stock or revenue until marked delivered (`deliverPsoOrder`), and prints a `PsoSlip`.
6. **Password-Protected Staff Switching & POS Billing Lock**:
   - 6 authorized staff accounts (`AUTHORIZED_CASHIERS` in `lib/cashiers.ts`): `Megh` (`ADMIN`) and `Vipul Sir`, `Jayshree`, `Meenaxi`, `Bhumi`, `Zeel` (`CASHIER`), with default password equal to their name (case-insensitive, trimmed).
   - Switching users requires entering the target user's password; every new bill/PSO stamps the active session's `cashier_id` / `cashier_name`.
7. **Offline-First Background Sync to Supabase** (`instrumentation.ts`, `lib/sync-queue.ts`, `lib/sync-worker.ts`):
   - Local PostgreSQL (`pharmacy_pos`) is the primary source of truth. Bills, daily GST/profit summaries, low/out-of-stock items, and 90-day expiry alerts enqueue into `sync_queue` inside DB transactions and flush asynchronously to up to 2 Supabase targets (`SUPABASE_1_*`, optional `SUPABASE_2_*`) every 60s + 5s debounced after billing.
8. **AI Medicine Alternatives**:
   - `lib/gemini-alternatives.ts` + `/api/medicines/alternatives` uses `@google/genai` alongside local CDCI generic/brand tables (`cdci_generics`, `cdci_brands`).

---

## 2. Technology Stack

| Layer | Technology | Notes |
| :--- | :--- | :--- |
| Framework | `next` `16.4.6` | App Router, Turbopack (`pnpm dev`, `pnpm build`, `pnpm start`) |
| UI & Styling | `react` `^19`, `tailwindcss` `^4.3.3`, `lucide-react` | `PosButton`, `Card`, `Badge`, `PageShell`, `Modal`, print CSS in `app/globals.css` |
| Data Fetching | `swr` `^2.5.1` + Custom Event Bus (`lib/events.ts`) | Targeted refresh via `emitDataUpdated` / `useDataRefresh` (`bills_updated`, `inventory_updated`, `pso_updated`, `coupons_updated`) |
| Database | PostgreSQL (`pg` `^8.23.1`) | Parameterized queries & `withTransaction` in `lib/db.ts` |
| Charts | `recharts` `^3.11.0` | Sales visualizations in `components/sales-charts.tsx` |
| AI | `@google/genai` `^3.6.1` | Alternative medicine lookup (`GEMINI_API_KEY`, `GEMINI_MODEL`) |

---

## 3. Repository Structure

```
pharmacy-project/
├── app/
│   ├── actions/
│   │   ├── bills.ts              # createBill, updateBill (disabled), addWalletCash
│   │   ├── master.ts             # addMedicine, addParty, addCustomer, updateCustomer
│   │   ├── pricing.ts            # createCoupon, toggleCoupon, deleteCoupon (Admin), setGstRate
│   │   ├── pso.ts                # createPsoOrder, deliverPsoOrder, cancelPsoOrder
│   │   └── session.ts            # loginCashier, logoutCashier, unlockPrices, lockPrices
│   ├── api/
│   │   ├── bills/[id]/route.ts           # GET single bill detail + items + coupon metadata
│   │   ├── bills/lookup/route.ts         # GET bill lookup by bill_number
│   │   ├── bills/search/route.ts         # GET paginated bill search (bill #, phone, name, cashier)
│   │   ├── coupons/route.ts              # GET active discount coupons
│   │   ├── customers/[id]/bills/route.ts # GET recent customer bills + item quick-add metadata
│   │   ├── customers/search/route.ts     # GET customer search
│   │   ├── inventory/barcode/route.ts    # GET lookup by barcode
│   │   ├── inventory/cdci-search/route.ts# GET CDCI brand autocomplete
│   │   ├── inventory/distributors/route.ts
│   │   ├── inventory/expiring/route.ts   # GET expiring/expired batch alerts
│   │   ├── inventory/item/route.ts       # GET single live shop_inventory item
│   │   ├── inventory/recent/route.ts     # GET recently added master inventory items
│   │   ├── medicines/alternatives/route.ts
│   │   ├── medicines/compare/route.ts    # GET Ethical vs Generic salt comparison
│   │   ├── medicines/search/route.ts     # GET POS medicine search
│   │   ├── orders/route.ts               # GET open/parked orders
│   │   ├── stock/search/route.ts        # GET stock register search
│   │   └── sync/route.ts                 # GET sync status / POST manual flushSyncQueue
│   ├── alerts/page.tsx           # 4th Dashboard: Restock, Expiry Alerts & GST/Profit Summary
│   ├── bills/page.tsx            # Previous Bills history & receipt viewer
│   ├── master/page.tsx           # Fast Medicine Entry, Wholesalers/Manufacturers & Customers
│   ├── pricing/page.tsx          # Discount Coupons Manager & GST Rate Settings
│   ├── sales/page.tsx            # Sales Analytics & Recharts dashboards
│   ├── stock/page.tsx            # Stock Register & 90-day velocity
│   ├── globals.css
│   ├── layout.tsx                # RootLayout, TopNav, SyncStatus, expiry badge count
│   └── page.tsx                  # Main POS & Comparison Billing Screen
├── components/
│   ├── pos/
│   │   ├── alternatives-panel.tsx
│   │   ├── batch-modal.tsx       # FEFO batch picker
│   │   ├── checkout-bar.tsx      # Delivery slot pills, Apply Coupon select, tender & Create Bill
│   │   ├── compare-table.tsx     # Side-by-side salt comparison cart table
│   │   ├── drug-search.tsx       # Barcode + debounced medicine combobox
│   │   ├── patient-panel.tsx     # Patient lookup, Previous Orders selective '+' quick-add, wallet
│   │   ├── pos-dialogs.tsx       # PriceUnlock, LoadBill, Orders, PendingPsos, Help modals
│   │   ├── pos-screen.tsx        # Main client POS state orchestrator
│   │   ├── pos-toolbar.tsx       # Pickup/Delivery, source, Bulk, Customer View, shortcuts
│   │   └── types.ts
│   ├── bill-viewer.tsx           # Read-only bill modal + Print + Create New Bill action
│   ├── bills-browser.tsx         # Paginated bills search table
│   ├── cashier-login.tsx         # Password-verified Switch-User modal
│   ├── dashboard-refresh.tsx     # Event-driven router.refresh() listener
│   ├── fast-medicine-entry.tsx   # Barcode/CDCI rapid medicine + batch intake form
│   ├── gst-summary.tsx           # Total Sales, Discount, GST slabs, Payment drawer & Admin Daily Profit
│   ├── master-forms.tsx
│   ├── master-inventory-table.tsx
│   ├── medicine-name.tsx
│   ├── modal.tsx
│   ├── patient-form-fields.tsx
│   ├── pos-ui.tsx
│   ├── pricing-forms.tsx         # CouponsManager & GstSelect
│   ├── pso-slip.tsx              # Printable Delivery PSO slip with delivery slot & coupon
│   ├── receipt.tsx               # Printable 80mm thermal invoice with GST & coupon breakdown
│   ├── sales-charts.tsx
│   ├── stock-register.tsx
│   ├── sync-status.tsx           # Footer/header sync indicator dot + manual Sync Now trigger
│   └── top-nav.tsx               # Navigation links, alert count, active staff switcher
├── lib/
│   ├── billing-tx.ts             # finalizeBillInTx (atomic bill + stock deduction + sync enqueue)
│   ├── bills.ts                  # searchBills, getBillDetail
│   ├── cashiers.ts               # AUTHORIZED_CASHIERS, isAdminRole, verifyStaffPassword
│   ├── cdci.ts                   # Local CDCI generic/brand alternative lookup
│   ├── coupons-shared.ts         # CouponType, DiscountCoupon, badge & receipt label formatters
│   ├── coupons.ts                # listCoupons, getActiveCouponByCode
│   ├── db.ts                     # pg.Pool + query() + withTransaction()
│   ├── delivery-slots.ts         # DELIVERY_SLOTS ('12-3', '3-6', '6-9'), validation & formatters
│   ├── events.ts                 # BroadcastChannel / window custom events for cross-tab sync
│   ├── expiry-alerts.ts          # 90-day expiry window alert counts & batch queries
│   ├── expiry.ts                 # IST date & MM/YY expiry parsing helpers
│   ├── format.ts                 # inr(), formatDateTime(), formatExpiry(), daysUntil()
│   ├── gemini-alternatives.ts    # Gemini API medicine alternative helper
│   ├── gst.ts                    # getGstReport (sales, slabs, COGS & Daily Profit after discount)
│   ├── inventory-entry.ts        # CDCI search, distributor autocomplete, barcode generation
│   ├── medicines.ts              # searchMedicines, compareBySalt
│   ├── pricing.ts                # computeInclusiveGst, computeLine, computeBillSummary
│   ├── pso-types.ts
│   ├── pso.ts                    # listPendingPsos
│   ├── session.ts                # Cookie-backed pos_sessions resolution (12h TTL)
│   ├── stock.ts                  # searchStockDirect
│   ├── sync-queue.ts             # Enqueue daily_reports, bills_summary, out_of_stock_items, alerts
│   ├── sync-worker.ts            # 60s background flush + 5s debounced flush to Supabase REST API
│   └── utils.ts                  # cn()
├── scripts/
│   ├── import-cdci.mjs           # Imports CDCI generics/brands reference catalog
│   └── setup-db.mjs              # Idempotent DDL, column migrations, staff/coupon/demo seed
├── instrumentation.ts            # Starts background sync worker on Node.js runtime boot
└── supabase_schema.sql           # Supabase SQL Editor schema for mobile dashboard & Realtime alerts
```

---

## 4. Database Schema Highlights

Initialized and idempotently migrated via [scripts/setup-db.mjs](file:///Users/neev/Downloads/pharmacy-project/scripts/setup-db.mjs):

- **Core Inventory & Catalog**: `wholesalers_companies`, `medicines` (`product_code`, `barcode`, `brand_name`, `salt_composition`, `generic_id`, `drug_type`, `market_type`, `gst_rate`, `rack_no`, `purchase_price`, `distributor_name`, `min_stock_alert`), `stock_batches` (`batch_number`, `expiry_date`, `purchase_price`, `mrp`, `gst_rate`, `quantity`), `cdci_generics`, `cdci_brands`, and SQL view `shop_inventory` (live non-expired stock, min sellable MRP, earliest expiry, distributor).
- **Staff & Sessions**: `users_cashiers` (`name`, `role` `ADMIN`/`CASHIER`, `password_pin`, `password`, `branch_name`, `is_active`), `pos_sessions` (`token`, `cashier_id`, `price_unlocked`, `created_at`).
- **Customers & Coupons**: `customers` (`patient_code`, `name`, `phone`, `address`, `customer_tier`, `wallet_cash`, `loyalty_coins`), `discount_coupons` (`code`, `label`, `discount_type` `PERCENT`/`FLAT`, `discount_value`, `is_active`), plus legacy `pricing_rules`.
- **Billing & Delivery**: `bills` (`bill_number`, `customer_id`, `patient_name`, `patient_phone`, `cashier_id`, `cashier_name`, `status`, `order_mode`, `order_source`, `order_slot`, `delivery_slot`, `coupon_code`, `subtotal`, `discount_total`, `taxable_amount`, `cgst_amount`, `sgst_amount`, `total_gst`, `final_payable`, `grand_total`, `payment_method`, `payment_breakdown`), `bill_items` (stores `purchase_price_at_sale`, `gst_rate`, `discount_amount`, `taxable_amount`, `cgst_amount`, `sgst_amount`, `total_gst`, `line_total`), and `pso_orders` (`pso_number`, `delivery_slot`, `coupon_code`, `items_json`, `total_amount`, `status`, `bill_id`).
- **Offline-First Sync Queue**: `sync_queue` (`target_table`, `record_key`, `payload_json`, `synced_primary`, `synced_secondary`, `created_at`) targeting Supabase tables defined in [supabase_schema.sql](file:///Users/neev/Downloads/pharmacy-project/supabase_schema.sql) (`daily_reports`, `bills_summary`, `out_of_stock_items`, `alerts`).

---

## 5. Key Financial & GST Formulas (`lib/pricing.ts` & `lib/gst.ts`)

Indian retail MRP is GST-inclusive:
- **Coupon Discount**:
  - `PERCENT`: `discount = round2(gross * (value / 100))` (clamped `0–100`)
  - `FLAT`: `discount = round2(min(value, gross))` (clamped `>= 0`, never negative payable)
- **Proportional Line Allocation & Reverse GST**:
  - Each line receives its share of the bill discount (`lineTotal = round2(lineGross - lineDiscount)`, adjusted on the final line for rounding exactness).
  - For each line with `gstRate`:
    - `taxable = round2(lineTotal / (1 + gstRate / 100))`
    - `totalGst = round2(lineTotal - taxable)`
    - `cgst = round2(totalGst / 2)`, `sgst = round2(totalGst - cgst)`
- **Daily Profit (Admin Only, After Discount)** (`lib/gst.ts`):
  - `daily_profit = round2(final_payable - total_cogs)`, using `COALESCE(NULLIF(purchase_price_at_sale, 0), unit_purchase_cost, 0)` per sold item.

---

## 6. Environment & Running Locally

### Environment Variables (`.env` / `.env.local`)
- `DATABASE_URL`: PostgreSQL connection string (currently configured for local `postgresql://bhumi@localhost:5432/pharmacy_pos`; `lib/db.ts` disables SSL for `localhost`/`127.0.0.1` and enables `{ rejectUnauthorized: false }` for remote hosts).
- `SUPABASE_1_URL`, `SUPABASE_1_SERVICE_KEY` (optional primary Supabase sync target)
- `SUPABASE_2_URL`, `SUPABASE_2_SERVICE_KEY` (optional secondary Supabase sync target)
- `GEMINI_API_KEY`, `GEMINI_MODEL` (optional AI medicine alternatives)

### Common Commands
- **Install dependencies**: `pnpm install`
- **Initialize / migrate database**: `node --env-file=.env.local scripts/setup-db.mjs`
- **Development server**: `pnpm dev` (serves `http://localhost:3000`)
- **Type check & production build**: `./node_modules/.bin/tsc --noEmit && pnpm build`
- **Start production server**: `pnpm start`
