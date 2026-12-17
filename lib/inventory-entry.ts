import 'server-only'
import { query } from './db'

export type CdciSuggestion = {
  brand_id: string
  brand_name: string
  generic_id: string
  salt_composition: string
  dosage_form: string | null
  supplier_name: string | null
}

export type BarcodeLookupResult = {
  id: number
  product_code: string
  barcode: string | null
  brand_name: string
  generic_id: string | null
  salt_composition: string
  market_type: 'Ethical' | 'Generic'
  dosage_form: string
  pack_size: string
  manufacturer: string | null
  gst_rate: number
  rack_no: string | null
  purchase_price: number
  mrp: number
  stock_qty: number
  distributor_name: string | null
  expiry_date: string | null
}

export type MasterInventoryRow = {
  id: number
  product_code: string
  barcode: string | null
  brand_name: string
  generic_id: string | null
  salt_composition: string
  market_type: 'Ethical' | 'Generic'
  dosage_form: string
  pack_size: string
  manufacturer: string | null
  gst_rate: number
  stock_qty: number
  mrp: number
  rack_no: string | null
  purchase_price: number
  expiry_date: string | null
  distributor_name: string | null
}

/**
 * Indexed prefix + FTS lookup against cdci_brands (90k+ rows) capped at LIMIT 15.
 */
export async function searchCdciBrands(rawQuery: string): Promise<CdciSuggestion[]> {
  const clean = rawQuery.trim().slice(0, 80)
  if (clean.length < 2) return []

  const prefixRows = await query<CdciSuggestion>(
    `SELECT b.brand_id, b.brand_name, b.generic_id, g.salt_composition, g.dosage_form, b.supplier_name
     FROM cdci_brands b
     JOIN cdci_generics g ON g.generic_id = b.generic_id
     WHERE LOWER(b.brand_name) LIKE LOWER($1) || '%'
     ORDER BY length(b.brand_name) ASC, b.brand_name ASC
     LIMIT 15`,
    [clean],
  )
  if (prefixRows.length >= 15) return prefixRows

  const tokens = clean
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((t) => t.length >= 2)
    .slice(0, 6)
  if (tokens.length === 0) return prefixRows

  const tsQuery = tokens.map((t) => `${t}:*`).join(' & ')
  const seen = new Set(prefixRows.map((r) => r.brand_id))
  const remaining = 15 - prefixRows.length

  const ftsRows = await query<CdciSuggestion>(
    `SELECT b.brand_id, b.brand_name, b.generic_id, g.salt_composition, g.dosage_form, b.supplier_name
     FROM cdci_brands b
     JOIN cdci_generics g ON g.generic_id = b.generic_id
     WHERE to_tsvector('simple', b.brand_name) @@ to_tsquery('simple', $1)
     ORDER BY length(b.brand_name) ASC, b.brand_name ASC
     LIMIT $2`,
    [tsQuery, remaining + seen.size],
  )

  for (const row of ftsRows) {
    if (!seen.has(row.brand_id) && prefixRows.length < 15) {
      seen.add(row.brand_id)
      prefixRows.push(row)
    }
  }
  return prefixRows
}

/**
 * Distinct distributor names from shop_inventory + master wholesalers, capped at LIMIT 15.
 */
export async function searchDistributors(rawQuery = ''): Promise<string[]> {
  const clean = rawQuery.trim().slice(0, 80)
  const rows = await query<{ distributor_name: string }>(
    `SELECT distributor_name
     FROM (
       SELECT DISTINCT distributor_name FROM shop_inventory WHERE NULLIF(trim(distributor_name), '') IS NOT NULL
       UNION
       SELECT DISTINCT name AS distributor_name FROM wholesalers_companies WHERE entity_type = 'Wholesaler/Distributor' AND NULLIF(trim(name), '') IS NOT NULL
     ) d
     WHERE ($1 = '' OR LOWER(distributor_name) LIKE '%' || LOWER($1) || '%')
     ORDER BY ($1 <> '' AND LOWER(distributor_name) LIKE LOWER($1) || '%') DESC, distributor_name ASC
     LIMIT 15`,
    [clean],
  )
  return rows.map((r) => r.distributor_name)
}

/**
 * Exact indexed barcode lookup on medicines + shop_inventory.
 */
export async function lookupBarcodeInInventory(rawCode: string): Promise<BarcodeLookupResult | null> {
  const code = rawCode.trim().slice(0, 40)
  if (!code) return null
  const rows = await query<BarcodeLookupResult>(
    `SELECT s.id, s.product_code, s.barcode, s.brand_name, s.generic_id, s.salt_composition,
            COALESCE(s.market_type, 'Ethical') AS market_type, s.dosage_form, s.pack_size, s.manufacturer,
            COALESCE(s.gst_rate, 12)::float AS gst_rate, s.rack_no,
            COALESCE(s.purchase_price, 0)::float AS purchase_price,
            COALESCE(s.mrp, (SELECT b.mrp::float FROM stock_batches b WHERE b.medicine_id = s.id ORDER BY b.id DESC LIMIT 1), 0)::float AS mrp,
            COALESCE(s.stock_qty, 0)::int AS stock_qty,
            s.distributor_name,
            s.expiry_date
     FROM shop_inventory s
     WHERE s.barcode = $1
     LIMIT 1`,
    [code],
  )
  return rows[0] ?? null
}

/**
 * Generates an unused internal barcode (e.g. MED-10042) safe from collisions.
 */
export async function generateUniqueBarcode(): Promise<string> {
  const [seq] = await query<{ n: number }>(
    `SELECT COALESCE(MAX(SUBSTRING(barcode FROM 5)::int), 10041) + 1 AS n
     FROM medicines
     WHERE barcode ~ '^MED-[0-9]+$'`,
  )
  let candidateNum = seq?.n ?? 10042
  for (let i = 0; i < 10; i++) {
    const candidate = `MED-${candidateNum}`
    const existing = await query<{ id: number }>('SELECT id FROM medicines WHERE barcode = $1 LIMIT 1', [candidate])
    if (existing.length === 0) return candidate
    candidateNum++
  }
  return `MED-${Date.now().toString().slice(-8)}`
}

/**
 * Paginated master inventory slice (LIMIT 25) so adding rows stays lightweight.
 */
export async function getRecentMasterInventory({
  q = '',
  page = 1,
  pageSize = 25,
}: {
  q?: string
  page?: number
  pageSize?: number
}) {
  const clean = q.trim().slice(0, 60)
  const limit = Math.min(Math.max(pageSize, 1), 25)
  const offset = Math.max(0, (page - 1) * limit)

  const params: unknown[] = []
  let where = ''
  if (clean) {
    params.push(clean)
    where = `WHERE LOWER(brand_name) LIKE LOWER($1) || '%' OR LOWER(brand_name) LIKE '%' || LOWER($1) || '%' OR barcode = $1 OR LOWER(COALESCE(distributor_name, '')) LIKE '%' || LOWER($1) || '%'`
  }
  params.push(offset)
  const offsetParam = `$${params.length}`

  const rows = await query<MasterInventoryRow>(
    `SELECT id, product_code, barcode, brand_name, generic_id, salt_composition,
            COALESCE(market_type, 'Ethical') AS market_type, dosage_form, pack_size, manufacturer,
            COALESCE(gst_rate, 12)::float AS gst_rate,
            COALESCE(stock_qty, 0)::int AS stock_qty,
            COALESCE(mrp, (SELECT b.mrp::float FROM stock_batches b WHERE b.medicine_id = shop_inventory.id ORDER BY b.id DESC LIMIT 1), 0)::float AS mrp,
            rack_no,
            COALESCE(purchase_price, 0)::float AS purchase_price,
            expiry_date,
            distributor_name
     FROM shop_inventory
     ${where}
     ORDER BY id DESC
     LIMIT ${limit + 1} OFFSET ${offsetParam}`,
    params,
  )

  return {
    rows: rows.slice(0, limit),
    hasNext: rows.length > limit,
  }
}
