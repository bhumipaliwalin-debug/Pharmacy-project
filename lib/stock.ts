import 'server-only'
import { query } from './db'

export type StockRow = {
  id: number
  product_code: string
  brand_name: string
  salt_composition: string | null
  drug_type: string
  pack_size: string
  min_stock_alert: number
  on_hand: number
  batches: number
  value: number
  next_expiry: string | null
}

/**
 * Direct-only stock search (brand name, barcode, or product code) with LIMIT 25.
 * Never expands to cross-salt generic/ethical alternatives or calls external AI.
 */
export async function searchStockDirect({
  q = '',
  type = '',
  page = 1,
  pageSize = 25,
}: {
  q?: string
  type?: string
  page?: number
  pageSize?: number
}) {
  const clean = q.trim().slice(0, 60)
  const cleanType = type === 'Ethical' || type === 'Generic' ? type : ''
  const limit = Math.min(Math.max(pageSize, 1), 25)
  const offset = Math.max(0, (page - 1) * limit)

  const conditions: string[] = []
  const params: unknown[] = []
  if (clean) {
    params.push(clean)
    conditions.push(
      `(LOWER(m.brand_name) LIKE LOWER($${params.length}) || '%' OR LOWER(m.brand_name) LIKE '%' || LOWER($${params.length}) || '%' OR m.barcode = $${params.length} OR m.product_code ILIKE $${params.length} || '%')`,
    )
  }
  if (cleanType) {
    params.push(cleanType)
    conditions.push(`m.drug_type = $${params.length}`)
  }
  params.push(offset)
  const offsetParam = `$${params.length}`
  const whereClause = conditions.length ? `WHERE ${conditions.join(' AND ')}` : ''
  const orderPrefix = clean ? `(LOWER(m.brand_name) LIKE LOWER($1) || '%') DESC, ` : ''

  const rows = await query<StockRow>(
    `SELECT m.id, m.product_code, m.brand_name, m.salt_composition, m.drug_type, m.pack_size, m.min_stock_alert,
            COALESCE(SUM(s.quantity) FILTER (WHERE s.expiry_date >= current_date), 0)::int AS on_hand,
            COUNT(s.id) FILTER (WHERE s.quantity > 0)::int AS batches,
            COALESCE(SUM(s.quantity * s.purchase_price) FILTER (WHERE s.expiry_date >= current_date), 0)::float AS value,
            to_char(MIN(s.expiry_date) FILTER (WHERE s.quantity > 0 AND s.expiry_date >= current_date), 'YYYY-MM-DD') AS next_expiry
     FROM medicines m
     LEFT JOIN stock_batches s ON s.medicine_id = m.id
     ${whereClause}
     GROUP BY m.id
     ORDER BY ${orderPrefix}m.brand_name ASC
     LIMIT ${limit + 1} OFFSET ${offsetParam}`,
    params,
  )

  return {
    rows: rows.slice(0, limit),
    hasNext: rows.length > limit,
  }
}
