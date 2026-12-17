import 'server-only'
import { query } from './db'

export type BillDetail = {
  id: number
  bill_number: string
  status: string
  created_at: string
  updated_at: string | null
  edited_by: string | null
  order_mode: string
  order_source: string
  order_slot: string | null
  comment: string | null
  subtotal: number
  discount_total: number
  tax_total: number
  taxable_amount: number
  cgst_amount: number
  sgst_amount: number
  total_gst: number
  grand_total: number
  generic_savings: number
  payment_method: string | null
  payment_ref: string | null
  payment_breakdown: Record<string, number> | null
  coupon_code?: string | null
  coupon_type?: 'PERCENT' | 'FLAT' | null
  coupon_value?: number | null
  cashier_name: string | null
  customer: { id: number; name: string; phone: string; patient_code: string; address: string | null; customer_tier: string | null } | null
  items: {
    medicine_id: number
    brand_name: string
    pack_size: string
    dosage_form: string
    salt_composition: string
    selected_type: string
    batch_id: number | null
    batch_number: string | null
    expiry_date: string | null
    quantity: number
    unit_mrp: number
    discount_amount: number
    line_total: number
    gst_rate: number
    live_stock_qty?: number
    live_mrp?: number
    live_gst_rate?: number
    live_purchase_price?: number
    live_expiry_date?: string | null
    has_expired_stock?: boolean
  }[]
}

export type BillListItem = {
  id: number
  bill_number: string
  created_at: string
  updated_at: string | null
  edited_by: string | null
  status: string
  order_mode: string
  order_source: string
  payment_method: string | null
  grand_total: number
  generic_savings: number
  customer_name: string | null
  customer_phone: string | null
  cashier_name: string | null
  items: number
}

export function normalizePhonePrefix(raw: string) {
  return raw.trim().replace(/[\s-]+/g, '').replace(/^\+91(?=\d)/, '').replace(/\D/g, '').slice(0, 15)
}

/** Strips spaces, dashes, and leading +91 country code for phone/bill search. */
export function normalizeBillSearch(raw: string) {
  const trimmed = raw.trim().slice(0, 60)
  const noSpaceDash = trimmed.replace(/[\s-]+/g, '')
  const strippedPhone = noSpaceDash.replace(/^\+91(?=\d)/, '')
  const isDigits = /^\d+$/.test(strippedPhone)
  return {
    raw: trimmed,
    cleaned: isDigits ? strippedPhone : trimmed,
    isPhonePrefix: isDigits && strippedPhone.length > 0,
  }
}

export async function searchBills({
  q = '',
  name = '',
  phone = '',
  status = '',
  method = '',
  page = 1,
  pageSize = 50,
}: {
  q?: string
  name?: string
  phone?: string
  status?: string
  method?: string
  page?: number
  pageSize?: number
}) {
  const norm = normalizeBillSearch(q)
  const cleanName = name.trim().slice(0, 60)
  const cleanPhone = normalizePhonePrefix(phone)
  const limit = Math.min(Math.max(pageSize, 1), 50)
  const offset = Math.max(0, (page - 1) * limit)

  const conditions: string[] = []
  const params: unknown[] = []
  if (cleanName) {
    params.push(cleanName)
    conditions.push(`LOWER(COALESCE(NULLIF(b.patient_name, ''), c.name, '')) LIKE '%' || LOWER($${params.length}) || '%'`)
  }
  if (cleanPhone) {
    params.push(cleanPhone)
    conditions.push(`COALESCE(NULLIF(b.patient_phone, ''), c.phone, '') LIKE $${params.length} || '%'`)
  }
  if (norm.cleaned) {
    params.push(norm.cleaned)
    conditions.push(
      norm.isPhonePrefix
        ? `(COALESCE(NULLIF(b.patient_phone, ''), c.phone, '') LIKE $${params.length} || '%' OR b.bill_number LIKE '%' || $${params.length} || '%')`
        : `(LOWER(b.bill_number) LIKE '%' || LOWER($${params.length}) || '%' OR LOWER(COALESCE(NULLIF(b.patient_name, ''), c.name, '')) LIKE '%' || LOWER($${params.length}) || '%' OR LOWER(COALESCE(NULLIF(b.cashier_name, ''), u.name, '')) LIKE '%' || LOWER($${params.length}) || '%')`,
    )
  }
  if (status) {
    params.push(status)
    conditions.push(`b.status = $${params.length}`)
  }
  if (method) {
    params.push(method)
    conditions.push(`b.payment_method = $${params.length}`)
  }
  const whereClause = conditions.length ? `WHERE ${conditions.join(' AND ')}` : ''
  const countParams = [...params]
  params.push(offset)
  const offsetParam = `$${params.length}`

  const [rows, countRows] = await Promise.all([
    query<BillListItem>(
      `SELECT b.id, b.bill_number, b.created_at, b.updated_at, b.edited_by, b.status, b.order_mode, b.order_source, b.payment_method,
              b.grand_total::float AS grand_total, b.generic_savings::float AS generic_savings,
              COALESCE(NULLIF(b.patient_name, ''), c.name) AS customer_name,
              COALESCE(NULLIF(b.patient_phone, ''), c.phone) AS customer_phone,
              COALESCE(NULLIF(b.cashier_name, ''), u.name) AS cashier_name,
              (SELECT COUNT(*) FROM bill_items bi WHERE bi.bill_id = b.id)::int AS items
       FROM bills b
       LEFT JOIN customers c ON c.id = b.customer_id
       LEFT JOIN users_cashiers u ON u.id = b.cashier_id
       ${whereClause}
       ORDER BY b.created_at DESC
       LIMIT ${limit + 1} OFFSET ${offsetParam}`,
      params,
    ),
    query<{ total: number }>(
      `SELECT COUNT(*)::int AS total
       FROM bills b
       LEFT JOIN customers c ON c.id = b.customer_id
       LEFT JOIN users_cashiers u ON u.id = b.cashier_id
       ${whereClause}`,
      countParams,
    ),
  ])

  return {
    rows: rows.slice(0, limit),
    hasNext: rows.length > limit,
    total: countRows[0]?.total ?? rows.slice(0, limit).length,
  }
}

export async function getBillDetail(id: number): Promise<BillDetail | null> {
  const rows = await query<BillDetail>(
    `SELECT b.id, b.bill_number, b.status, b.created_at, b.updated_at, b.edited_by, b.order_mode, b.order_source, b.order_slot, b.comment,
            b.subtotal::float AS subtotal, b.discount_total::float AS discount_total, b.tax_total::float AS tax_total,
            b.taxable_amount::float AS taxable_amount, b.cgst_amount::float AS cgst_amount,
            b.sgst_amount::float AS sgst_amount, b.total_gst::float AS total_gst,
            b.grand_total::float AS grand_total, b.generic_savings::float AS generic_savings,
            b.payment_method, b.payment_ref, b.payment_breakdown, b.coupon_code,
            dc.discount_type AS coupon_type, dc.discount_value::float AS coupon_value,
            COALESCE(NULLIF(b.cashier_name, ''), u.name) AS cashier_name,
            CASE WHEN c.id IS NULL THEN NULL ELSE json_build_object('id', c.id, 'name', c.name, 'phone', c.phone,
              'patient_code', c.patient_code, 'address', c.address, 'customer_tier', c.customer_tier) END AS customer,
            COALESCE((SELECT json_agg(json_build_object(
                'medicine_id', m.id, 'brand_name', m.brand_name, 'pack_size', m.pack_size, 'dosage_form', m.dosage_form,
                'salt_composition', m.salt_composition, 'selected_type', bi.selected_type, 'batch_id', bi.batch_id,
                'batch_number', sb.batch_number, 'expiry_date', to_char(sb.expiry_date, 'YYYY-MM-DD'),
                'quantity', bi.quantity, 'unit_mrp', bi.unit_mrp::float, 'discount_amount', bi.discount_amount::float,
                'line_total', bi.line_total::float, 'gst_rate', COALESCE(bi.gst_rate, m.gst_rate, 12)::float,
                'live_stock_qty', COALESCE(si.stock_qty, 0)::int,
                'live_mrp', COALESCE(si.mrp, 0)::float,
                'live_gst_rate', COALESCE(si.gst_rate, m.gst_rate, 12)::float,
                'live_purchase_price', COALESCE(si.purchase_price, m.purchase_price, 0)::float,
                'live_expiry_date', si.expiry_date,
                'has_expired_stock', EXISTS (
                  SELECT 1 FROM stock_batches xb
                  WHERE xb.medicine_id = m.id AND xb.quantity > 0
                    AND xb.expiry_date < (now() AT TIME ZONE 'Asia/Kolkata')::date
                )) ORDER BY bi.id)
              FROM bill_items bi JOIN medicines m ON m.id = bi.medicine_id
              LEFT JOIN shop_inventory si ON si.id = bi.medicine_id
              LEFT JOIN stock_batches sb ON sb.id = bi.batch_id WHERE bi.bill_id = b.id), '[]') AS items
     FROM bills b
     LEFT JOIN discount_coupons dc ON dc.code = b.coupon_code
     LEFT JOIN users_cashiers u ON u.id = b.cashier_id
     LEFT JOIN customers c ON c.id = b.customer_id
     WHERE b.id = $1`,
    [id],
  )
  return rows[0] ?? null
}
