import 'server-only'
import { query } from './db'

export type ExpiryStatus = 'EXPIRED' | 'EXPIRING_SOON' | 'SAFE'

export type ExpiringBatchRow = {
  batch_id: number
  medicine_id: number
  product_code: string
  barcode: string | null
  brand_name: string
  salt_composition: string
  pack_size: string
  batch_number: string
  expiry_date: string
  days_left: number
  stock_qty: number
  purchase_price: number
  value_at_risk: number
  distributor_name: string | null
  rack_no: string | null
  expiry_status: ExpiryStatus
}

export type ExpiringAlertCounts = {
  expired_count: number
  expiring_soon_count: number
  total_alert_count: number
}

const IST_TODAY_SQL = `(now() AT TIME ZONE 'Asia/Kolkata')::date`

/**
 * Lightweight SQL count of active batches that are expired or expiring within 90 days.
 * Uses stock_batches.expiry_date index without loading inventory rows into JS.
 */
export async function getExpiringAlertCounts(): Promise<ExpiringAlertCounts> {
  const rows = await query<{ expired_count: number; expiring_soon_count: number }>(
    `SELECT
       COUNT(*) FILTER (WHERE s.expiry_date < ${IST_TODAY_SQL})::int AS expired_count,
       COUNT(*) FILTER (WHERE s.expiry_date >= ${IST_TODAY_SQL} AND s.expiry_date <= ${IST_TODAY_SQL} + 90)::int AS expiring_soon_count
     FROM stock_batches s
     WHERE s.quantity > 0
       AND s.expiry_date IS NOT NULL
       AND s.expiry_date <= ${IST_TODAY_SQL} + 90`,
  )
  const expired_count = rows[0]?.expired_count ?? 0
  const expiring_soon_count = rows[0]?.expiring_soon_count ?? 0
  return {
    expired_count,
    expiring_soon_count,
    total_alert_count: expired_count + expiring_soon_count,
  }
}

/**
 * Queries expiring batches directly in PostgreSQL via indexed expiry_date (LIMIT 50),
 * sorted soonest expiry first for quick distributor return processing.
 */
export async function getExpiringBatches({
  includeExpired = true,
  distributor = '',
  q = '',
  limit = 50,
}: {
  includeExpired?: boolean
  distributor?: string
  q?: string
  limit?: number
} = {}) {
  const safeLimit = Math.min(Math.max(limit, 1), 100)
  const cleanDist = distributor.trim().slice(0, 100)
  const cleanQ = q.trim().slice(0, 60)

  const params: unknown[] = []
  const conditions: string[] = [
    's.quantity > 0',
    's.expiry_date IS NOT NULL',
    `s.expiry_date <= ${IST_TODAY_SQL} + 90`,
  ]

  if (!includeExpired) {
    conditions.push(`s.expiry_date >= ${IST_TODAY_SQL}`)
  }

  if (cleanDist) {
    params.push(cleanDist)
    conditions.push(
      `LOWER(COALESCE(NULLIF(trim(s.distributor_name), ''), w.name, NULLIF(trim(m.distributor_name), ''), '')) = LOWER($${params.length})`,
    )
  }

  if (cleanQ) {
    params.push(cleanQ)
    conditions.push(
      `(LOWER(m.brand_name) LIKE '%' || LOWER($${params.length}) || '%' OR m.barcode = $${params.length} OR LOWER(s.batch_number) LIKE '%' || LOWER($${params.length}) || '%' OR LOWER(COALESCE(s.distributor_name, m.distributor_name, '')) LIKE '%' || LOWER($${params.length}) || '%')`,
    )
  }

  params.push(safeLimit)
  const limitParam = `$${params.length}`

  const rows = await query<ExpiringBatchRow>(
    `SELECT s.id AS batch_id,
            m.id AS medicine_id,
            m.product_code,
            m.barcode,
            m.brand_name,
            m.salt_composition,
            m.pack_size,
            s.batch_number,
            to_char(s.expiry_date, 'YYYY-MM-DD') AS expiry_date,
            (s.expiry_date - ${IST_TODAY_SQL})::int AS days_left,
            s.quantity AS stock_qty,
            COALESCE(NULLIF(s.purchase_price, 0), m.purchase_price, 0)::float AS purchase_price,
            ROUND((s.quantity * COALESCE(NULLIF(s.purchase_price, 0), m.purchase_price, 0))::numeric, 2)::float AS value_at_risk,
            COALESCE(NULLIF(trim(s.distributor_name), ''), w.name, NULLIF(trim(m.distributor_name), '')) AS distributor_name,
            COALESCE(NULLIF(trim(s.rack_no), ''), NULLIF(trim(m.rack_no), '')) AS rack_no,
            CASE
              WHEN s.expiry_date < ${IST_TODAY_SQL} THEN 'EXPIRED'
              WHEN s.expiry_date <= ${IST_TODAY_SQL} + 90 THEN 'EXPIRING_SOON'
              ELSE 'SAFE'
            END AS expiry_status
     FROM stock_batches s
     JOIN medicines m ON m.id = s.medicine_id
     LEFT JOIN wholesalers_companies w ON w.id = COALESCE(s.wholesaler_id, m.preferred_wholesaler_id)
     WHERE ${conditions.join(' AND ')}
     ORDER BY s.expiry_date ASC, s.id ASC
     LIMIT ${limitParam}`,
    params,
  )

  return rows
}
