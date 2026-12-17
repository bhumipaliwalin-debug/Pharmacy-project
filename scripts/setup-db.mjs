// Creates the pharmacy POS schema and seeds realistic Indian pharmacy data.
// Run with: node scripts/setup-db.mjs   (DATABASE_URL must be set)
import pg from 'pg'
import crypto from 'node:crypto'

const connectionString = process.env.DATABASE_URL || 'postgres://localhost:5432/pharmacy_pos'
const isLocal = /localhost|127\.0\.0\.1/.test(connectionString)
const pool = new pg.Pool({
  connectionString,
  ...(isLocal ? {} : { ssl: { rejectUnauthorized: false } }),
})
const q = (text, params) => pool.query(text, params)

function hashPin(pin) {
  const salt = crypto.randomBytes(16).toString('hex')
  const hash = crypto.scryptSync(pin, salt, 32).toString('hex')
  return `${salt}:${hash}`
}

let seed = 42
function rand() {
  seed = (seed * 1664525 + 1013904223) % 4294967296
  return seed / 4294967296
}
const pick = (arr) => arr[Math.floor(rand() * arr.length)]
const randInt = (min, max) => Math.floor(rand() * (max - min + 1)) + min
const round2 = (n) => Math.round(n * 100) / 100

const DDL = [
  `CREATE TABLE IF NOT EXISTS users_cashiers (id serial PRIMARY KEY, name text NOT NULL, role text NOT NULL, password_pin text NOT NULL, password text, branch_name text NOT NULL DEFAULT 'Udaipur', is_active boolean NOT NULL DEFAULT true)`,
  `CREATE TABLE IF NOT EXISTS wholesalers_companies (id serial PRIMARY KEY, name text NOT NULL, entity_type text NOT NULL, gstin text, phone text, address text)`,
  `CREATE TABLE IF NOT EXISTS medicines (id serial PRIMARY KEY, product_code text NOT NULL UNIQUE, barcode text UNIQUE, brand_name text NOT NULL, salt_composition text NOT NULL, generic_id text, drug_type text NOT NULL, market_type text DEFAULT 'Ethical', rack_no text, purchase_price numeric(10,2) NOT NULL DEFAULT 0, is_patent boolean NOT NULL DEFAULT false, dosage_form text NOT NULL DEFAULT 'Tablet', pack_size text NOT NULL, company_id integer, manufacturer text, gst_rate numeric(5,2) NOT NULL DEFAULT 12, min_stock_alert integer NOT NULL DEFAULT 50, preferred_wholesaler_id integer, distributor_name text)`,
  `CREATE TABLE IF NOT EXISTS cdci_generics (generic_id text PRIMARY KEY, salt_composition text NOT NULL, dosage_form text, is_jan_aushadhi integer NOT NULL DEFAULT 0)`,
  `CREATE TABLE IF NOT EXISTS cdci_brands (brand_id text PRIMARY KEY, brand_name text NOT NULL, generic_id text NOT NULL REFERENCES cdci_generics(generic_id), supplier_name text)`,
  `CREATE TABLE IF NOT EXISTS stock_batches (id serial PRIMARY KEY, medicine_id integer NOT NULL, wholesaler_id integer, distributor_name text, batch_number text NOT NULL, expiry_date date NOT NULL, purchase_price numeric(10,2) NOT NULL, mrp numeric(10,2) NOT NULL, gst_rate numeric(5,2) NOT NULL DEFAULT 12, rack_no text, quantity integer NOT NULL DEFAULT 0, created_at timestamptz NOT NULL DEFAULT now())`,
  `CREATE TABLE IF NOT EXISTS customers (id serial PRIMARY KEY, patient_code text NOT NULL UNIQUE, name text NOT NULL, phone text NOT NULL, address text, customer_tier text DEFAULT NULL, wallet_cash numeric(10,2) NOT NULL DEFAULT 0, loyalty_coins integer DEFAULT 0)`,
  `CREATE TABLE IF NOT EXISTS pricing_rules (id serial PRIMARY KEY, name text NOT NULL, customer_tier text NOT NULL, drug_type text NOT NULL DEFAULT 'All', discount_percent numeric(5,2) NOT NULL DEFAULT 0, discount_flat numeric(10,2) NOT NULL DEFAULT 0, is_active boolean NOT NULL DEFAULT true)`,
  `CREATE TABLE IF NOT EXISTS discount_coupons (id serial PRIMARY KEY, code text NOT NULL UNIQUE, label text, discount_type text NOT NULL DEFAULT 'PERCENT' CHECK (discount_type IN ('PERCENT', 'FLAT')), discount_value numeric(10,2) NOT NULL, is_active integer NOT NULL DEFAULT 1, created_at timestamptz NOT NULL DEFAULT now())`,
  `CREATE TABLE IF NOT EXISTS bills (id serial PRIMARY KEY, bill_number text NOT NULL UNIQUE, customer_id integer, patient_name text, patient_phone text, cashier_id integer, cashier_name text, status text NOT NULL DEFAULT 'Billed', order_mode text NOT NULL DEFAULT 'Pickup', order_source text NOT NULL DEFAULT 'Walkin', order_slot text, delivery_slot text, coupon_code text, is_bulk boolean NOT NULL DEFAULT false, comment text, subtotal numeric(12,2) NOT NULL DEFAULT 0, discount_total numeric(12,2) NOT NULL DEFAULT 0, tax_total numeric(12,2) NOT NULL DEFAULT 0, taxable_amount numeric(12,2) NOT NULL DEFAULT 0, cgst_amount numeric(12,2) NOT NULL DEFAULT 0, sgst_amount numeric(12,2) NOT NULL DEFAULT 0, total_gst numeric(12,2) NOT NULL DEFAULT 0, grand_total numeric(12,2) NOT NULL DEFAULT 0, final_payable numeric(12,2) NOT NULL DEFAULT 0, generic_savings numeric(12,2) NOT NULL DEFAULT 0, payment_method text NOT NULL DEFAULT 'Cash', payment_ref text, payment_breakdown jsonb, created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz, edited_by text)`,
  `CREATE TABLE IF NOT EXISTS bill_items (id serial PRIMARY KEY, bill_id integer NOT NULL, medicine_id integer NOT NULL, batch_id integer, selected_type text NOT NULL, quantity integer NOT NULL, unit_mrp numeric(10,2) NOT NULL, unit_purchase_cost numeric(10,2) NOT NULL, purchase_price_at_sale numeric(10,2) NOT NULL DEFAULT 0, gst_rate numeric(5,2) NOT NULL DEFAULT 12, discount_amount numeric(10,2) NOT NULL DEFAULT 0, taxable_amount numeric(12,2) NOT NULL DEFAULT 0, cgst_amount numeric(12,2) NOT NULL DEFAULT 0, sgst_amount numeric(12,2) NOT NULL DEFAULT 0, total_gst numeric(12,2) NOT NULL DEFAULT 0, line_total numeric(12,2) NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS pos_sessions (token text PRIMARY KEY, cashier_id integer NOT NULL, price_unlocked boolean NOT NULL DEFAULT false, created_at timestamptz NOT NULL DEFAULT now())`,
  `CREATE TABLE IF NOT EXISTS pos_otp_codes (id serial PRIMARY KEY, cashier_id integer NOT NULL, code text NOT NULL, used boolean NOT NULL DEFAULT false, expires_at timestamptz NOT NULL DEFAULT now() + interval '10 minutes', created_at timestamptz NOT NULL DEFAULT now())`,
  `CREATE INDEX IF NOT EXISTS idx_pos_otp_codes_cashier_code ON pos_otp_codes (cashier_id, code, used, expires_at)`,
  `CREATE TABLE IF NOT EXISTS pso_orders (pso_id serial PRIMARY KEY, pso_number text NOT NULL UNIQUE, patient_id integer, patient_name text NOT NULL, patient_phone text, delivery_address text, cashier_id integer, cashier_name text NOT NULL, order_source text NOT NULL DEFAULT 'Walkin', order_slot text, delivery_slot text, coupon_code text, is_bulk boolean NOT NULL DEFAULT false, comment text, items_json jsonb NOT NULL, total_amount numeric(12,2) NOT NULL DEFAULT 0, payment_mode text NOT NULL DEFAULT 'Cash', status text NOT NULL DEFAULT 'PENDING', bill_id integer, created_at timestamptz NOT NULL DEFAULT now(), delivered_at timestamptz)`,
  `CREATE TABLE IF NOT EXISTS sync_queue (id serial PRIMARY KEY, target_table text NOT NULL, record_key text NOT NULL, payload_json jsonb NOT NULL, synced_primary integer NOT NULL DEFAULT 0, synced_secondary integer NOT NULL DEFAULT 0, created_at timestamptz NOT NULL DEFAULT now(), UNIQUE (target_table, record_key))`,
  `ALTER TABLE users_cashiers ADD COLUMN IF NOT EXISTS password text`,
  `ALTER TABLE medicines ADD COLUMN IF NOT EXISTS generic_id text`,
  `ALTER TABLE medicines ADD COLUMN IF NOT EXISTS market_type text DEFAULT 'Ethical'`,
  `ALTER TABLE medicines ADD COLUMN IF NOT EXISTS rack_no text`,
  `ALTER TABLE medicines ADD COLUMN IF NOT EXISTS purchase_price numeric(10,2) NOT NULL DEFAULT 0`,
  `ALTER TABLE medicines ADD COLUMN IF NOT EXISTS manufacturer text`,
  `ALTER TABLE medicines ADD COLUMN IF NOT EXISTS distributor_name text`,
  `ALTER TABLE stock_batches ADD COLUMN IF NOT EXISTS distributor_name text`,
  `ALTER TABLE stock_batches ADD COLUMN IF NOT EXISTS gst_rate numeric(5,2) NOT NULL DEFAULT 12`,
  `ALTER TABLE stock_batches ADD COLUMN IF NOT EXISTS rack_no text`,
  `ALTER TABLE customers ADD COLUMN IF NOT EXISTS address text`,
  `ALTER TABLE bills ADD COLUMN IF NOT EXISTS patient_name text`,
  `ALTER TABLE bills ADD COLUMN IF NOT EXISTS patient_phone text`,
  `ALTER TABLE bills ADD COLUMN IF NOT EXISTS cashier_name text`,
  `ALTER TABLE bills ADD COLUMN IF NOT EXISTS delivery_slot text`,
  `ALTER TABLE bills ADD COLUMN IF NOT EXISTS coupon_code text`,
  `ALTER TABLE bills ADD COLUMN IF NOT EXISTS taxable_amount numeric(12,2) NOT NULL DEFAULT 0`,
  `ALTER TABLE bills ADD COLUMN IF NOT EXISTS cgst_amount numeric(12,2) NOT NULL DEFAULT 0`,
  `ALTER TABLE bills ADD COLUMN IF NOT EXISTS sgst_amount numeric(12,2) NOT NULL DEFAULT 0`,
  `ALTER TABLE bills ADD COLUMN IF NOT EXISTS total_gst numeric(12,2) NOT NULL DEFAULT 0`,
  `ALTER TABLE bills ADD COLUMN IF NOT EXISTS final_payable numeric(12,2) NOT NULL DEFAULT 0`,
  `ALTER TABLE bills ADD COLUMN IF NOT EXISTS updated_at timestamptz`,
  `ALTER TABLE bills ADD COLUMN IF NOT EXISTS edited_by text`,
  `ALTER TABLE bill_items ADD COLUMN IF NOT EXISTS purchase_price_at_sale numeric(10,2) NOT NULL DEFAULT 0`,
  `ALTER TABLE bill_items ADD COLUMN IF NOT EXISTS gst_rate numeric(5,2) NOT NULL DEFAULT 12`,
  `ALTER TABLE bill_items ADD COLUMN IF NOT EXISTS taxable_amount numeric(12,2) NOT NULL DEFAULT 0`,
  `ALTER TABLE bill_items ADD COLUMN IF NOT EXISTS cgst_amount numeric(12,2) NOT NULL DEFAULT 0`,
  `ALTER TABLE bill_items ADD COLUMN IF NOT EXISTS sgst_amount numeric(12,2) NOT NULL DEFAULT 0`,
  `ALTER TABLE bill_items ADD COLUMN IF NOT EXISTS total_gst numeric(12,2) NOT NULL DEFAULT 0`,
  `ALTER TABLE pso_orders ADD COLUMN IF NOT EXISTS delivery_slot text`,
  `ALTER TABLE pso_orders ADD COLUMN IF NOT EXISTS coupon_code text`,
  `CREATE INDEX IF NOT EXISTS idx_pso_orders_slot_created ON pso_orders (delivery_slot, created_at DESC)`,
  `CREATE INDEX IF NOT EXISTS idx_bills_delivery_slot ON bills (delivery_slot)`,
  `CREATE INDEX IF NOT EXISTS idx_sync_queue_pending ON sync_queue (synced_primary, synced_secondary, id)`,
  `CREATE INDEX IF NOT EXISTS pso_orders_status_created_idx ON pso_orders (status, created_at DESC)`,
  `CREATE INDEX IF NOT EXISTS bills_created_at_idx ON bills (created_at)`,
  `CREATE INDEX IF NOT EXISTS bills_status_created_idx ON bills (status, created_at DESC)`,
  `CREATE INDEX IF NOT EXISTS bills_customer_idx ON bills (customer_id)`,
  `CREATE INDEX IF NOT EXISTS idx_bills_patient_phone ON bills (patient_phone text_pattern_ops, created_at DESC)`,
  `CREATE INDEX IF NOT EXISTS idx_bills_patient_name ON bills (lower(patient_name) text_pattern_ops, created_at DESC)`,
  `CREATE INDEX IF NOT EXISTS idx_customers_phone ON customers (phone text_pattern_ops)`,
  `CREATE INDEX IF NOT EXISTS idx_customers_name ON customers (lower(name) text_pattern_ops)`,
  `CREATE INDEX IF NOT EXISTS idx_bills_bill_number ON bills (bill_number text_pattern_ops)`,
  `CREATE INDEX IF NOT EXISTS idx_bills_bill_number_lower ON bills (LOWER(bill_number) text_pattern_ops, created_at DESC)`,
  `CREATE INDEX IF NOT EXISTS idx_bills_cashier_name ON bills (LOWER(cashier_name) text_pattern_ops, created_at DESC)`,
  `CREATE INDEX IF NOT EXISTS bill_items_bill_idx ON bill_items (bill_id)`,
  `CREATE INDEX IF NOT EXISTS bill_items_medicine_idx ON bill_items (medicine_id)`,
  `CREATE INDEX IF NOT EXISTS stock_batches_medicine_idx ON stock_batches (medicine_id)`,
  `CREATE INDEX IF NOT EXISTS medicines_salt_idx ON medicines (salt_composition)`,
  `CREATE INDEX IF NOT EXISTS idx_medicines_brand_lower ON medicines (LOWER(brand_name) text_pattern_ops)`,
  `CREATE INDEX IF NOT EXISTS idx_inventory_barcode ON medicines (barcode)`,
  `CREATE INDEX IF NOT EXISTS idx_inventory_expiry ON stock_batches (expiry_date)`,
  `CREATE INDEX IF NOT EXISTS idx_inventory_distributor ON medicines (LOWER(distributor_name) text_pattern_ops)`,
  `CREATE INDEX IF NOT EXISTS idx_batches_distributor ON stock_batches (LOWER(distributor_name) text_pattern_ops)`,
  `DROP VIEW IF EXISTS shop_inventory`,
  `CREATE VIEW shop_inventory AS
    SELECT m.id, m.product_code, m.barcode, m.brand_name, m.generic_id, m.salt_composition, m.market_type,
           m.dosage_form, m.pack_size, m.manufacturer, m.gst_rate::float AS gst_rate,
           COALESCE(SUM(s.quantity) FILTER (WHERE s.expiry_date >= current_date), 0)::int AS stock_qty,
           MIN(s.mrp) FILTER (WHERE s.quantity > 0 AND s.expiry_date >= current_date)::float AS mrp,
           m.rack_no, m.purchase_price::float AS purchase_price,
           to_char(MIN(s.expiry_date) FILTER (WHERE s.quantity > 0 AND s.expiry_date >= current_date), 'YYYY-MM-DD') AS expiry_date,
           COALESCE(
             m.distributor_name,
             MAX(s.distributor_name),
             (SELECT w.name FROM wholesalers_companies w WHERE w.id = m.preferred_wholesaler_id LIMIT 1)
           ) AS distributor_name
    FROM medicines m
    LEFT JOIN stock_batches s ON s.medicine_id = m.id
    GROUP BY m.id`,
]

const companies = [
  ['Cipla Ltd', '27AAACC1450B1ZB', '022-24826000', 'Mumbai Central, Mumbai, MH'],
  ['Micro Labs Ltd', '29AABCM1390R1Z7', '080-22370451', 'Race Course Road, Bengaluru, KA'],
  ['Mankind Pharma', '07AAACM9406C1ZM', '011-46541111', 'Okhla Phase 3, New Delhi'],
  ['Zydus Cadila', '24AAACC6253G1ZD', '079-26868100', 'SG Highway, Ahmedabad, GJ'],
  ['Sun Pharmaceutical', '24AAACS4487J1ZY', '022-43244324', 'Goregaon East, Mumbai, MH'],
  ['GlaxoSmithKline Pharma', '27AAACG4414B1Z2', '022-24959595', 'Worli, Mumbai, MH'],
  ['USV Pvt Ltd', '27AAACU1567H1ZF', '022-25564048', 'Govandi, Mumbai, MH'],
  ['Glenmark Pharma', '27AAACG2207L1ZE', '022-40189999', 'Andheri East, Mumbai, MH'],
  ['Alkem Laboratories', '27AABCA1592J1ZR', '022-39829999', 'Lower Parel, Mumbai, MH'],
  ['Abbott India', '27AAACA3364E1ZP', '022-38162000', 'Thane West, MH'],
  ['MSD Pharmaceuticals', '27AABCM6417P1ZK', '022-66789900', 'BKC, Mumbai, MH'],
  ['Sanofi India', '27AAACH1167R1ZT', '022-28032000', 'Powai, Mumbai, MH'],
  ['Torrent Pharma', '24AAACT2508Q1ZF', '079-26599000', 'Ashram Road, Ahmedabad, GJ'],
  ['Alembic Pharma', '24AAACA5493E1ZJ', '0265-2280550', 'Vadodara, GJ'],
  ['Dr. Reddy\'s Laboratories', '36AAACD7999Q1ZJ', '040-49002900', 'Banjara Hills, Hyderabad, TS'],
  ['Zeno Health Generics', '27AAFCZ2214M1Z3', '022-61418000', 'Andheri West, Mumbai, MH'],
]
const wholesalers = [
  ['Shree Ganesh Pharma Distributors', '27ABCPS1234F1Z5', '9822012345', 'Shivaji Nagar, Pune, MH'],
  ['Mahavir Medical Agencies', '27AAQFM5678K1Z2', '9890056789', 'Kasba Peth, Pune, MH'],
  ['Sai Medico Distributors', '27AAKFS9012L1Z9', '9765432109', 'Veeranagar, Pune, MH'],
]

// [salt, gst, ethicalList, genericList]; each item: [brand, form, pack, companyName, mrp, isPatent]
const catalog = [
  ['Amlodipine (5mg)', 12,
    [['Amlopres 5mg', 'Tablet', '15s', 'Cipla Ltd', 52.5], ['Amlokind 5', 'Tablet', '15s', 'Mankind Pharma', 38.0], ['Amdepin 5mg', 'Tablet', '30s', 'Zydus Cadila', 71.2]],
    [['Zeno Amlodipine 5mg', 'Tablet', '15s', 'Zeno Health Generics', 14.5], ['Amlozen 5', 'Tablet', '10s', 'Zeno Health Generics', 9.8], ['Amlodipine Besylate 5mg', 'Tablet', '30s', 'Zeno Health Generics', 26.0]]],
  ['Amlodipine (5mg) + Atenolol (50mg)', 12,
    [['Amlokind-AT', 'Tablet', '15s', 'Mankind Pharma', 64.0]],
    [['Zeno Amlo-AT', 'Tablet', '15s', 'Zeno Health Generics', 19.5], ['Amlodipine Atenolol 5/50', 'Tablet', '10s', 'Zeno Health Generics', 13.2]]],
  ['Paracetamol (650mg)', 12,
    [['Dolo 650', 'Tablet', '15s', 'Micro Labs Ltd', 33.6], ['Calpol 650', 'Tablet', '15s', 'GlaxoSmithKline Pharma', 31.9], ['Crocin 650 Advance', 'Tablet', '15s', 'GlaxoSmithKline Pharma', 34.5]],
    [['Zeno Paracetamol 650', 'Tablet', '15s', 'Zeno Health Generics', 12.0], ['Paracip 650', 'Tablet', '10s', 'Zeno Health Generics', 8.5], ['Pyrigesic 650', 'Tablet', '15s', 'Zeno Health Generics', 13.5]]],
  ['Metformin (500mg)', 12,
    [['Glycomet 500', 'Tablet', '20s', 'USV Pvt Ltd', 35.0], ['Glyciphage 500', 'Tablet', '20s', 'Sun Pharmaceutical', 32.4]],
    [['Zeno Metformin 500', 'Tablet', '20s', 'Zeno Health Generics', 11.0], ['Metfozen 500', 'Tablet', '15s', 'Zeno Health Generics', 8.0]]],
  ['Atorvastatin (10mg)', 12,
    [['Atorva 10', 'Tablet', '15s', 'Zydus Cadila', 128.0], ['Storvas 10', 'Tablet', '15s', 'Sun Pharmaceutical', 119.5]],
    [['Zeno Atorvastatin 10', 'Tablet', '15s', 'Zeno Health Generics', 32.0], ['Atorzen 10', 'Tablet', '10s', 'Zeno Health Generics', 21.0], ['Atorvastatin Calcium 10mg', 'Tablet', '30s', 'Zeno Health Generics', 58.0]]],
  ['Telmisartan (40mg)', 12,
    [['Telma 40', 'Tablet', '15s', 'Glenmark Pharma', 212.0], ['Telmikind 40', 'Tablet', '10s', 'Mankind Pharma', 74.0]],
    [['Zeno Telmisartan 40', 'Tablet', '15s', 'Zeno Health Generics', 38.0], ['Telmizen 40', 'Tablet', '10s', 'Zeno Health Generics', 24.5]]],
  ['Pantoprazole (40mg)', 12,
    [['Pan 40', 'Tablet', '15s', 'Alkem Laboratories', 155.0], ['Pantocid 40', 'Tablet', '15s', 'Sun Pharmaceutical', 168.2]],
    [['Zeno Pantoprazole 40', 'Tablet', '15s', 'Zeno Health Generics', 29.0], ['Pantozen 40', 'Tablet', '10s', 'Zeno Health Generics', 19.0], ['Pantoprazole Sodium 40mg', 'Tablet', '15s', 'Zeno Health Generics', 31.5]]],
  ['Azithromycin (500mg)', 12,
    [['Azithral 500', 'Tablet', '3s', 'Alembic Pharma', 119.5], ['Azee 500', 'Tablet', '3s', 'Cipla Ltd', 116.0]],
    [['Zeno Azithromycin 500', 'Tablet', '3s', 'Zeno Health Generics', 39.0], ['Azizen 500', 'Tablet', '5s', 'Zeno Health Generics', 58.0]]],
  ['Cetirizine (10mg)', 12,
    [['Cetzine 10', 'Tablet', '10s', 'Dr. Reddy\'s Laboratories', 21.5], ['Okacet 10', 'Tablet', '10s', 'Cipla Ltd', 18.9]],
    [['Zeno Cetirizine 10', 'Tablet', '10s', 'Zeno Health Generics', 5.5], ['Cetrizen 10', 'Tablet', '15s', 'Zeno Health Generics', 7.5]]],
  ['Amoxicillin (500mg) + Clavulanic Acid (125mg)', 12,
    [['Augmentin 625 Duo', 'Tablet', '10s', 'GlaxoSmithKline Pharma', 223.5], ['Moxikind-CV 625', 'Tablet', '10s', 'Mankind Pharma', 172.0]],
    [['Zeno Amoxyclav 625', 'Tablet', '10s', 'Zeno Health Generics', 68.0], ['Amoxyzen-CV 625', 'Tablet', '6s', 'Zeno Health Generics', 42.0]]],
  ['Rosuvastatin (10mg)', 12,
    [['Rosuvas 10', 'Tablet', '15s', 'Sun Pharmaceutical', 289.0], ['Rozavel 10', 'Tablet', '15s', 'Sun Pharmaceutical', 264.0]],
    [['Zeno Rosuvastatin 10', 'Tablet', '15s', 'Zeno Health Generics', 52.0], ['Rosuzen 10', 'Tablet', '10s', 'Zeno Health Generics', 36.0]]],
  ['Montelukast (10mg) + Levocetirizine (5mg)', 12,
    [['Montair LC', 'Tablet', '10s', 'Cipla Ltd', 198.0], ['Montek LC', 'Tablet', '10s', 'Sun Pharmaceutical', 182.5]],
    [['Zeno Montelukast LC', 'Tablet', '10s', 'Zeno Health Generics', 44.0], ['Montezen LC', 'Tablet', '15s', 'Zeno Health Generics', 62.0]]],
  ['Glimepiride (2mg)', 12,
    [['Amaryl 2mg', 'Tablet', '30s', 'Sanofi India', 312.0], ['Glimisave 2', 'Tablet', '15s', 'Torrent Pharma', 88.0]],
    [['Zeno Glimepiride 2', 'Tablet', '15s', 'Zeno Health Generics', 18.0], ['Glimizen 2', 'Tablet', '10s', 'Zeno Health Generics', 12.5]]],
  ['Levothyroxine (50mcg)', 5,
    [['Thyronorm 50mcg', 'Tablet', '100s', 'Abbott India', 168.0], ['Eltroxin 50mcg', 'Tablet', '100s', 'GlaxoSmithKline Pharma', 152.0]],
    [['Zeno Levothyroxine 50', 'Tablet', '100s', 'Zeno Health Generics', 62.0], ['Thyrozen 50', 'Tablet', '100s', 'Zeno Health Generics', 58.0]]],
  ['Sitagliptin (100mg)', 12,
    [['Januvia 100mg', 'Tablet', '7s', 'MSD Pharmaceuticals', 324.0, true], ['Istavel 100mg', 'Tablet', '7s', 'Sun Pharmaceutical', 296.0, true]],
    [['Zeno Sitagliptin 100', 'Tablet', '7s', 'Zeno Health Generics', 78.0], ['Sitazen 100', 'Tablet', '10s', 'Zeno Health Generics', 104.0]]],
  ['Ondansetron (4mg)', 12,
    [['Emeset 4', 'Tablet', '10s', 'Cipla Ltd', 58.9], ['Vomikind 4', 'Tablet', '10s', 'Mankind Pharma', 41.0]],
    [['Zeno Ondansetron 4', 'Tablet', '10s', 'Zeno Health Generics', 14.0], ['Ondazen 4', 'Tablet', '10s', 'Zeno Health Generics', 12.0]]],
  ['Losartan (50mg)', 12,
    [['Losar 50', 'Tablet', '15s', 'Torrent Pharma', 96.0], ['Repace 50', 'Tablet', '15s', 'Sun Pharmaceutical', 102.0]],
    [['Zeno Losartan 50', 'Tablet', '15s', 'Zeno Health Generics', 22.0], ['Losazen 50', 'Tablet', '10s', 'Zeno Health Generics', 15.0]]],
  ['Vitamin D3 (60000IU)', 18,
    [['Calcirol 60K', 'Capsule', '4s', 'Cadila', 132.0], ['Uprise-D3 60K', 'Capsule', '4s', 'Alkem Laboratories', 118.0]],
    [['Zeno Vitamin D3 60K', 'Capsule', '4s', 'Zeno Health Generics', 38.0]]],
]

const cashiers = [
  ['Megh', 'ADMIN', '1234'],
  ['Vipul Sir', 'CASHIER', '9999'],
  ['Jayshree', 'CASHIER', '2468'],
  ['Meenaxi', 'CASHIER', '1111'],
  ['Bhumi', 'CASHIER', '2222'],
  ['Zeel', 'CASHIER', '3333'],
]

const customerSeed = [
  ['495531426', 'Sunita Deshmukh', '9096782142', 'Patient', 250, 120],
  ['000000000', 'Walk-in Customer', '9999999999', 'Walk-in', 0, 0],
  ['495531427', 'Ramesh Kulkarni', '9096781123', 'Senior Citizen', 500, 340],
  ['495531428', 'Anjali Joshi', '9822345671', 'Patient', 0, 45],
  ['495531429', 'Vikram Patil', '9890123456', 'Walk-in', 0, 10],
  ['495531430', 'Meera Iyer', '9765012345', 'Senior Citizen', 120, 210],
  ['495531431', 'Suresh Pawar', '9096754321', 'Patient', 75, 88],
  ['495531432', 'Kavita Shinde', '9823456789', 'Walk-in', 0, 0],
  ['495531433', 'Arjun Mehta', '9900112233', 'Wholesale/Staff', 1000, 500],
  ['495531434', 'Lata Gaikwad', '9096723456', 'Senior Citizen', 0, 150],
  ['495531435', 'Nikhil Bhosale', '9822001122', 'Patient', 50, 60],
  ['495531436', 'Pooja Chavan', '9881234567', 'Walk-in', 0, 5],
  ['495531437', 'Ganesh More', '9096789012', 'Patient', 0, 95],
  ['495531438', 'Shalini Rao', '9765432198', 'Senior Citizen', 300, 410],
  ['495531439', 'Deepak Jadhav', '9850011223', 'Patient', 0, 30],
  ['495531440', 'Neha Kale', '9096700011', 'Walk-in', 0, 0],
  ['495531441', 'Prakash Naik', '9823098765', 'Senior Citizen', 0, 260],
  ['495531442', 'Swati Wagh', '9881122334', 'Patient', 150, 75],
]

const pricingRules = [
  ['Walk-in Ethical Base', 'Walk-in', 'Ethical', 5, 0],
  ['Walk-in Generic Base', 'Walk-in', 'Generic', 15, 0],
  ['Chronic Care Ethical', 'Patient', 'Ethical', 10, 0],
  ['Chronic Care Generic', 'Patient', 'Generic', 20, 0],
  ['Senior Citizen Ethical', 'Senior Citizen', 'Ethical', 12, 0],
  ['Senior Citizen Generic', 'Senior Citizen', 'Generic', 25, 0],
  ['Wholesale / Staff Flat', 'Wholesale/Staff', 'All', 18, 0],
]

async function ensureStaffAndCouponsAndBackfills() {
  const authorizedNames = cashiers.map(([name]) => name);

  for (const [name, role, pin] of cashiers) {
    // Match existing records case-insensitively to avoid creating duplicates.
    const found = await q(
      `SELECT id, password, role, is_active FROM users_cashiers
       WHERE lower(trim(name)) = lower(trim($1))
       ORDER BY id ASC LIMIT 1`,
      [name],
    );
    if (found.rows.length === 0) {
      await q(
        'INSERT INTO users_cashiers (name, role, password_pin, password, is_active) VALUES ($1,$2,$3,$4,true)',
        [name, role, hashPin(pin), name],
      );
    } else {
      const existing = found.rows[0];
      // Preserve the existing record's ID and role; only backfill missing fields.
      await q(
        `UPDATE users_cashiers
         SET role = COALESCE(NULLIF(trim($1), ''), role),
             password = COALESCE(password, $2),
             is_active = true
         WHERE id = $3`,
        [role, name, existing.id],
      );
    }
  }

  // Deactivate any cashier not in the authorized list (preserves historical bills).
  await q(
    `UPDATE users_cashiers
     SET is_active = false
     WHERE lower(trim(name)) <> ALL($1::text[])`,
    [authorizedNames],
  );

  // Deactivate duplicate records for authorized names; keep the lowest id active.
  await q(
    `UPDATE users_cashiers u1
     SET is_active = false
     WHERE lower(trim(u1.name)) = ANY($1::text[])
       AND EXISTS (
         SELECT 1 FROM users_cashiers u2
         WHERE lower(trim(u2.name)) = lower(trim(u1.name))
           AND u2.id < u1.id
       )`,
    [authorizedNames],
  );
}

  const couponCount = await q('SELECT count(*)::int AS c FROM discount_coupons')
  if (couponCount.rows[0].c === 0) {
    await q(`
      INSERT INTO discount_coupons (code, label, discount_type, discount_value, is_active)
      VALUES ('DISC10', '10% Off', 'PERCENT', 10, 1), ('DISC20', '20% Off', 'PERCENT', 20, 1)
      ON CONFLICT (code) DO NOTHING
    `)
  }

  await q(`UPDATE medicines SET market_type = drug_type WHERE market_type IS NULL`)
  await q(`
    UPDATE medicines m
    SET purchase_price = COALESCE((SELECT sb.purchase_price FROM stock_batches sb WHERE sb.medicine_id = m.id ORDER BY sb.id DESC LIMIT 1), 0)
    WHERE COALESCE(m.purchase_price, 0) = 0
  `)
  await q(`
    UPDATE bills b
    SET final_payable = CASE WHEN COALESCE(b.final_payable, 0) = 0 AND COALESCE(b.grand_total, 0) > 0 THEN b.grand_total ELSE b.final_payable END,
        total_gst = CASE WHEN COALESCE(b.total_gst, 0) = 0 AND COALESCE(b.tax_total, 0) > 0 THEN b.tax_total ELSE b.total_gst END,
        cashier_name = COALESCE(b.cashier_name, (SELECT u.name FROM users_cashiers u WHERE u.id = b.cashier_id LIMIT 1)),
        patient_name = COALESCE(b.patient_name, (SELECT c.name FROM customers c WHERE c.id = b.customer_id LIMIT 1)),
        patient_phone = COALESCE(b.patient_phone, (SELECT c.phone FROM customers c WHERE c.id = b.customer_id LIMIT 1))
  `)
  await q(`
    UPDATE bills
    SET taxable_amount = ROUND(final_payable - total_gst, 2),
        cgst_amount = ROUND(total_gst / 2.0, 2),
        sgst_amount = ROUND(total_gst - ROUND(total_gst / 2.0, 2), 2)
    WHERE taxable_amount = 0 AND final_payable > 0
  `)
  await q(`
    UPDATE bill_items bi
    SET purchase_price_at_sale = CASE WHEN COALESCE(bi.purchase_price_at_sale, 0) = 0 THEN COALESCE(bi.unit_purchase_cost, 0) ELSE bi.purchase_price_at_sale END,
        gst_rate = COALESCE((SELECT m.gst_rate FROM medicines m WHERE m.id = bi.medicine_id LIMIT 1), bi.gst_rate, 12)
  `)
  await q(`
    UPDATE bill_items
    SET total_gst = ROUND(line_total - (line_total / (1.0 + (gst_rate / 100.0))), 2)
    WHERE total_gst = 0 AND line_total > 0 AND gst_rate > 0
  `)
  await q(`
    UPDATE bill_items
    SET taxable_amount = ROUND(line_total - total_gst, 2),
        cgst_amount = ROUND(total_gst / 2.0, 2),
        sgst_amount = ROUND(total_gst - ROUND(total_gst / 2.0, 2), 2)
    WHERE taxable_amount = 0 AND line_total > 0
  `)
}

async function main() {
  for (const stmt of DDL) await q(stmt)
  await ensureStaffAndCouponsAndBackfills()

  const existing = await q('SELECT count(*)::int AS c FROM medicines')
  if (existing.rows[0].c > 0) {
    console.log('Seed data already present, schema migration and backfills applied.')
    await pool.end()
    return
  }

  const cashierIds = []
  for (const [name, role, pin] of cashiers) {
    const r = await q('INSERT INTO users_cashiers (name, role, password_pin, password) VALUES ($1,$2,$3,$4) RETURNING id', [name, role, hashPin(pin), name])
    cashierIds.push(r.rows[0].id)
  }

  const companyIds = {}
  for (const [name, gstin, phone, address] of companies) {
    const r = await q("INSERT INTO wholesalers_companies (name, entity_type, gstin, phone, address) VALUES ($1,'Company/Manufacturer',$2,$3,$4) RETURNING id", [name, gstin, phone, address])
    companyIds[name] = r.rows[0].id
  }
  const wholesalerIds = []
  for (const [name, gstin, phone, address] of wholesalers) {
    const r = await q("INSERT INTO wholesalers_companies (name, entity_type, gstin, phone, address) VALUES ($1,'Wholesaler/Distributor',$2,$3,$4) RETURNING id", [name, gstin, phone, address])
    wholesalerIds.push(r.rows[0].id)
  }

  const today = new Date()
  const addDays = (d) => {
    const x = new Date(today)
    x.setDate(x.getDate() + d)
    return x.toISOString().slice(0, 10)
  }

  const meds = []
  let codeCounter = 100100
  let saltIdx = 0
  for (const [salt, gst, ethical, generic] of catalog) {
    for (const [type, list] of [['Ethical', ethical], ['Generic', generic]]) {
      for (const [brand, form, pack, company, mrp, patent] of list) {
        codeCounter++
        const companyId = companyIds[company] ?? companyIds['Zydus Cadila']
        const r = await q(
          'INSERT INTO medicines (product_code, barcode, brand_name, salt_composition, drug_type, is_patent, dosage_form, pack_size, company_id, gst_rate, min_stock_alert, preferred_wholesaler_id) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12) RETURNING id',
          [`ZP${codeCounter}`, `890${String(codeCounter).padStart(10, '0')}`, brand, salt, type, !!patent, form, pack, companyId, gst, type === 'Generic' ? 60 : 40, wholesalerIds[saltIdx % 3]],
        )
        meds.push({ id: r.rows[0].id, brand, salt, type, mrp, gst })
      }
    }
    saltIdx++
  }

  // Batches: mix of healthy, near-expiry, expired and low stock.
  const batchByMed = {}
  for (const [i, m] of meds.entries()) {
    const prefix = m.brand.replace(/[^A-Za-z]/g, '').slice(0, 2).toUpperCase()
    const costRatio = m.type === 'Generic' ? 0.45 : 0.72
    const isDolo = m.brand === 'Dolo 650'
    const plans = isDolo
      ? [{ batch: 'DL650-A123', days: 420, qty: 100, cost: 20.0 }, { batch: 'DL650-B207', days: 24, qty: 18 }, { batch: 'DL650-Z019', days: -12, qty: 6 }]
      : [
          { days: pick([200, 320, 480, 600]), qty: i % 7 === 3 ? randInt(5, 20) : randInt(60, 220) },
          { days: pick([-20, 18, 55, 85, 150, 170]), qty: randInt(4, 40) },
          ...(i % 3 === 0 ? [{ days: pick([-45, 10, 26, 70, 140]), qty: randInt(3, 25) }] : []),
        ]
    batchByMed[m.id] = []
    for (const [j, p] of plans.entries()) {
      const batchNo = p.batch ?? `${prefix}${randInt(100, 999)}-${String.fromCharCode(65 + j)}${randInt(100, 999)}`
      const cost = p.cost ?? round2(m.mrp * costRatio)
      const r = await q(
        'INSERT INTO stock_batches (medicine_id, wholesaler_id, batch_number, expiry_date, purchase_price, mrp, quantity, created_at) VALUES ($1,$2,$3,$4,$5,$6,$7, now() - interval \'60 days\') RETURNING id',
        [m.id, wholesalerIds[(i + j) % 3], batchNo, addDays(p.days), cost, m.mrp, p.qty],
      )
      batchByMed[m.id].push({ id: r.rows[0].id, cost, mrp: m.mrp })
    }
  }

  const customerRows = []
  for (const c of customerSeed) {
    const r = await q('INSERT INTO customers (patient_code, name, phone, customer_tier, wallet_cash, loyalty_coins) VALUES ($1,$2,$3,$4,$5,$6) RETURNING id, customer_tier', c)
    customerRows.push(r.rows[0])
  }

  for (const r of pricingRules) {
    await q('INSERT INTO pricing_rules (name, customer_tier, drug_type, discount_percent, discount_flat) VALUES ($1,$2,$3,$4,$5)', r)
  }
  await q(`
    INSERT INTO discount_coupons (code, label, discount_type, discount_value, is_active)
    VALUES ('DISC10', '10% Off', 'PERCENT', 10, 1), ('DISC20', '20% Off', 'PERCENT', 20, 1)
    ON CONFLICT (code) DO NOTHING
  `)
  const ruleFor = (tier, type) => {
    const matches = pricingRules.filter((r) => r[1] === tier && (r[2] === type || r[2] === 'All'))
    return matches.reduce((best, r) => Math.max(best, r[3]), 0)
  }

  // Ethical average MRP per salt for generic savings.
  const ethicalAvg = {}
  for (const m of meds.filter((m) => m.type === 'Ethical')) {
    ethicalAvg[m.salt] ??= []
    ethicalAvg[m.salt].push(m.mrp)
  }

  // 12 months of historical bills with gentle growth and seasonality.
  const payMethods = ['Cash', 'Cash', 'UPI', 'UPI', 'UPI', 'Card', 'Wallet', 'Split']
  const sources = ['Walkin', 'Walkin', 'Walkin', 'Phone', 'Online']
  const popular = meds.filter((m) => /Dolo|Paracetamol|Amlo|Pan|Metformin|Glycomet|Telma|Cetzine|Cetirizine|Azith/.test(m.brand))
  let billCounter = 0
  const billRows = []
  const itemRows = []
  for (let d = 365; d >= 1; d--) {
    const day = new Date(today)
    day.setDate(day.getDate() - d)
    const month = day.getMonth()
    const seasonal = [6, 7, 8, 9].includes(month) ? 3 : 0
    const growth = Math.floor((365 - d) / 90)
    const count = randInt(3, 6) + seasonal + growth
    for (let b = 0; b < count; b++) {
      billCounter++
      const cust = rand() < 0.35 ? customerRows[1] : pick(customerRows)
      const created = new Date(day)
      created.setHours(randInt(9, 21), randInt(0, 59), randInt(0, 59))
      const nItems = randInt(1, 4)
      let subtotal = 0, discount = 0, tax = 0, savings = 0
      const used = new Set()
      for (let k = 0; k < nItems; k++) {
        const m = rand() < 0.55 ? pick(popular) : pick(meds)
        if (used.has(m.id)) continue
        used.add(m.id)
        const batch = batchByMed[m.id][0]
        const qty = randInt(1, m.type === 'Generic' ? 4 : 3)
        const gross = round2(m.mrp * qty)
        const pct = ruleFor(cust.customer_tier, m.type)
        const disc = round2((gross * pct) / 100)
        const net = round2(gross - disc)
        const lineTax = round2(net - net / (1 + m.gst / 100))
        subtotal += gross; discount += disc; tax += lineTax
        if (m.type === 'Generic' && ethicalAvg[m.salt]) {
          const avg = ethicalAvg[m.salt].reduce((a, x) => a + x, 0) / ethicalAvg[m.salt].length
          savings += Math.max(0, round2((avg - m.mrp) * qty))
        }
        itemRows.push([billCounter, m.id, batch.id, m.type, qty, m.mrp, batch.cost, disc, net])
      }
      const grand = round2(subtotal - discount)
      let method = pick(payMethods)
      if (method === 'Wallet' && cust.customer_tier === 'Walk-in') method = 'UPI'
      let breakdown = { [method]: grand }
      let ref = method === 'Cash' ? null : `TXN${created.getTime().toString().slice(-9)}`
      if (method === 'Split') {
        const cash = Math.round(grand * 0.4)
        breakdown = { Cash: cash, UPI: round2(grand - cash) }
      }
      const billNo = `VN/${created.getFullYear().toString().slice(-2)}${String(created.getMonth() + 1).padStart(2, '0')}/${String(billCounter).padStart(5, '0')}`
      billRows.push([billCounter, billNo, cust.id, pick(cashierIds), rand() < 0.85 ? 'Pickup' : 'Delivery', pick(sources), round2(subtotal), round2(discount), round2(tax), grand, round2(savings), method, ref, JSON.stringify(breakdown), created.toISOString()])
    }
  }

  async function bulkInsert(table, cols, rows, chunk = 500) {
    for (let i = 0; i < rows.length; i += chunk) {
      const slice = rows.slice(i, i + chunk)
      const params = []
      const values = slice.map((row) => `(${row.map((v) => { params.push(v); return `$${params.length}` }).join(',')})`)
      await q(`INSERT INTO ${table} (${cols.join(',')}) VALUES ${values.join(',')}`, params)
    }
  }
  await bulkInsert('bills', ['id', 'bill_number', 'customer_id', 'cashier_id', 'order_mode', 'order_source', 'subtotal', 'discount_total', 'tax_total', 'grand_total', 'generic_savings', 'payment_method', 'payment_ref', 'payment_breakdown', 'created_at'], billRows)
  await q("SELECT setval(pg_get_serial_sequence('bills','id'), (SELECT max(id) FROM bills))")
  await bulkInsert('bill_items', ['bill_id', 'medicine_id', 'batch_id', 'selected_type', 'quantity', 'unit_mrp', 'unit_purchase_cost', 'discount_amount', 'line_total'], itemRows, 800)

  console.log(`Seeded ${meds.length} medicines, ${billRows.length} bills, ${itemRows.length} bill items.`)
  await pool.end()
}

main().catch(async (e) => {
  console.error(e)
  await pool.end()
  process.exit(1)
})
