import 'server-only'
import { query } from './db'

export type CdciGeneric = {
  generic_id: string
  salt_composition: string
  dosage_form: string | null
  is_jan_aushadhi: number
}

export type InventoryAlternative = {
  id: number
  product_code: string
  brand_name: string
  generic_id: string | null
  salt_composition: string
  market_type: 'Ethical' | 'Generic'
  dosage_form: string
  pack_size: string
  stock_qty: number
  mrp: number
  rack_no: string | null
}

export type MarketBrandAlternative = {
  brand_id: string
  brand_name: string
  supplier_name: string | null
}

export type MedicineAlternativesResult = {
  exact_composition: CdciGeneric | null
  in_stock_ethical: InventoryAlternative[]
  in_stock_generic: InventoryAlternative[]
  market_alternatives: MarketBrandAlternative[]
}

const SALT_SYNONYMS: Record<string, string> = {
  paracetamol: 'acetaminophen',
  'vitamin d3': 'cholecalciferol',
}

function tokenize(raw: string, applySynonyms = false) {
  let text = raw.trim().toLowerCase()
  if (applySynonyms) {
    for (const [k, v] of Object.entries(SALT_SYNONYMS)) {
      text = text.replaceAll(k, v)
    }
  }
  return text
    .replace(/(\d+(?:\.\d+)?)\s*(mg|mcg|g|ml|iu|%)/gi, '$1 $2')
    .split(/[^a-z0-9.%]+/)
    .map((t) => t.trim())
    .filter((t) => t.length >= 2)
    .slice(0, 8)
}

function editDistance(a: string, b: string) {
  if (a === b) return 0
  if (Math.abs(a.length - b.length) > 3) return 99
  const dp = Array.from({ length: a.length + 1 }, (_, i) => i)
  for (let j = 1; j <= b.length; j++) {
    let prev = dp[0]
    dp[0] = j
    for (let i = 1; i <= a.length; i++) {
      const tmp = dp[i]
      dp[i] = a[i - 1] === b[j - 1] ? prev : 1 + Math.min(prev, dp[i], dp[i - 1])
      prev = tmp
    }
  }
  return dp[a.length]
}

async function fuzzyShopBrandFallback(clean: string): Promise<CdciGeneric | null> {
  const shopMeds = await query<{ id: number; brand_name: string; generic_id: string | null }>(
    'SELECT id, brand_name, generic_id FROM medicines WHERE generic_id IS NOT NULL',
  )
  const qLower = clean.toLowerCase()
  const qFirst = qLower.split(/\s+/)[0] ?? ''
  const qDigits = qLower.match(/\d+/)?.[0] ?? ''

  let best: { generic_id: string; score: number } | null = null
  for (const m of shopMeds) {
    if (!m.generic_id) continue
    const bLower = m.brand_name.toLowerCase()
    const bFirst = bLower.split(/[\s-]+/)[0] ?? ''
    const dist = Math.min(editDistance(qLower, bLower), editDistance(qFirst, bFirst))
    const hasDigits = qDigits ? bLower.includes(qDigits) : true
    const score = dist + (hasDigits ? 0 : 2)
    if (dist <= 2 && (!best || score < best.score)) {
      best = { generic_id: m.generic_id, score }
    }
  }
  if (!best) return null
  const rows = await query<CdciGeneric>(
    'SELECT generic_id, salt_composition, dosage_form, is_jan_aushadhi FROM cdci_generics WHERE generic_id = $1',
    [best.generic_id],
  )
  return rows[0] ?? null
}

/**
 * Fast indexed CDCI + shop inventory lookup by Brand Name or Salt Composition.
 * Multi-salt queries match all keywords independently of order using FTS / indexed LIKE + LIMIT 25.
 */
export async function getMedicineAlternatives(
  rawQuery: string,
  searchBy: 'brand' | 'composition',
): Promise<MedicineAlternativesResult> {
  const clean = rawQuery.trim().slice(0, 100)
  if (!clean) {
    return { exact_composition: null, in_stock_ethical: [], in_stock_generic: [], market_alternatives: [] }
  }

  let generic: CdciGeneric | null = null
  const tokens = tokenize(clean, searchBy === 'composition')

  if (searchBy === 'brand') {
    const brandMatches = await query<CdciGeneric>(
      `SELECT g.generic_id, g.salt_composition, g.dosage_form, g.is_jan_aushadhi
       FROM cdci_brands b
       JOIN cdci_generics g ON g.generic_id = b.generic_id
       WHERE LOWER(b.brand_name) LIKE LOWER($1) || '%'
       ORDER BY length(b.brand_name) ASC
       LIMIT 1`,
      [clean],
    )
    if (brandMatches[0]) {
      generic = brandMatches[0]
    } else {
      const shopMatch = await query<{ generic_id: string | null }>(
        `SELECT generic_id
         FROM medicines
         WHERE brand_name ILIKE $1 || '%' OR brand_name ILIKE '%' || $1 || '%'
         ORDER BY (brand_name ILIKE $1 || '%') DESC, length(brand_name) ASC
         LIMIT 1`,
        [clean],
      )
      if (shopMatch[0]?.generic_id) {
        const gRows = await query<CdciGeneric>(
          'SELECT generic_id, salt_composition, dosage_form, is_jan_aushadhi FROM cdci_generics WHERE generic_id = $1',
          [shopMatch[0].generic_id],
        )
        generic = gRows[0] ?? null
      }
      if (!generic && tokens.length > 0) {
        const tsQuery = tokens.map((t) => `${t}:*`).join(' & ')
        const ftsBrands = await query<CdciGeneric>(
          `SELECT g.generic_id, g.salt_composition, g.dosage_form, g.is_jan_aushadhi
           FROM cdci_brands b
           JOIN cdci_generics g ON g.generic_id = b.generic_id
           WHERE to_tsvector('simple', b.brand_name) @@ to_tsquery('simple', $1)
           ORDER BY length(b.brand_name) ASC
           LIMIT 1`,
          [tsQuery],
        )
        generic = ftsBrands[0] ?? null
      }
      if (!generic) {
        generic = await fuzzyShopBrandFallback(clean)
      }
    }
  } else if (tokens.length > 0) {
    const tsQuery = tokens.map((t) => `${t}:*`).join(' & ')
    const candidates = await query<CdciGeneric & { has_shop: boolean }>(
      `SELECT g.generic_id, g.salt_composition, g.dosage_form, g.is_jan_aushadhi,
              EXISTS (SELECT 1 FROM medicines m WHERE m.generic_id = g.generic_id) AS has_shop
       FROM cdci_generics g
       WHERE to_tsvector('simple', g.salt_composition) @@ to_tsquery('simple', $1)
       ORDER BY has_shop DESC, (LOWER(COALESCE(g.dosage_form, '')) LIKE '%oral tablet%') DESC, length(g.salt_composition) ASC
       LIMIT 25`,
      [tsQuery],
    )
    generic = candidates[0]
      ? {
          generic_id: candidates[0].generic_id,
          salt_composition: candidates[0].salt_composition,
          dosage_form: candidates[0].dosage_form,
          is_jan_aushadhi: candidates[0].is_jan_aushadhi,
        }
      : null
  }

  if (!generic) {
    return { exact_composition: null, in_stock_ethical: [], in_stock_generic: [], market_alternatives: [] }
  }

  const [inStockRows, marketAlternatives] = await Promise.all([
    query<InventoryAlternative>(
      `SELECT id, product_code, brand_name, generic_id, salt_composition, market_type, dosage_form, pack_size, stock_qty,
              COALESCE(mrp, 0) AS mrp, rack_no
       FROM shop_inventory
       WHERE generic_id = $1 AND stock_qty > 0
       ORDER BY market_type, mrp ASC, brand_name ASC
       LIMIT 25`,
      [generic.generic_id],
    ),
    query<MarketBrandAlternative>(
      `SELECT brand_id, brand_name, supplier_name
       FROM cdci_brands
       WHERE generic_id = $1
       ORDER BY brand_name ASC
       LIMIT 15`,
      [generic.generic_id],
    ),
  ])

  return {
    exact_composition: generic,
    in_stock_ethical: inStockRows.filter((r) => r.market_type === 'Ethical'),
    in_stock_generic: inStockRows.filter((r) => r.market_type === 'Generic'),
    market_alternatives: marketAlternatives,
  }
}
