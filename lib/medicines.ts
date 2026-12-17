import 'server-only'
import { query } from './db'

export type BatchInfo = {
  id: number
  batch_number: string
  expiry_date: string
  quantity: number
  mrp: number
  purchase_price: number | null
  wholesaler: string | null
}

export type CompareItem = {
  id: number
  product_code: string
  brand_name: string
  dosage_form: string
  pack_size: string
  salt_composition: string | null
  drug_type: 'Ethical' | 'Generic'
  is_patent: boolean
  gst_rate: number
  company: string | null
  price: number
  qty: number
  batches: BatchInfo[]
}

export type CompareResult = {
  salt: string
  searchedId: number
  ethical: CompareItem[]
  generic: CompareItem[]
  ethicalAvgMrp: number
}

type Row = {
  id: number
  product_code: string
  brand_name: string
  dosage_form: string
  pack_size: string
  salt_composition: string | null
  drug_type: 'Ethical' | 'Generic'
  is_patent: boolean
  gst_rate: string
  company: string | null
  batch_id: number | null
  batch_number: string | null
  expiry_date: string | null
  quantity: number | null
  mrp: string | null
  purchase_price: string | null
  wholesaler: string | null
}

export async function compareBySalt(medicineId: number, includeCost: boolean): Promise<CompareResult | null> {
  const rows = await query<Row>(
    `SELECT m.id, m.product_code, m.brand_name, m.dosage_form, m.pack_size, m.salt_composition, m.drug_type,
            m.is_patent, m.gst_rate, c.name AS company,
            b.id AS batch_id, b.batch_number, to_char(b.expiry_date, 'YYYY-MM-DD') AS expiry_date, b.quantity, b.mrp,
            b.purchase_price, w.name AS wholesaler
     FROM medicines m
     LEFT JOIN wholesalers_companies c ON c.id = m.company_id
     LEFT JOIN stock_batches b ON b.medicine_id = m.id AND b.quantity > 0
     LEFT JOIN wholesalers_companies w ON w.id = b.wholesaler_id
     WHERE m.id = $1
        OR (
          NULLIF(trim(m.salt_composition), '') IS NOT NULL
          AND m.salt_composition = (SELECT salt_composition FROM medicines WHERE id = $1)
        )
     ORDER BY m.drug_type, m.id, b.expiry_date ASC`,
    [medicineId],
  )
  if (rows.length === 0) return null

  const today = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' })
  const byId = new Map<number, CompareItem>()
  for (const r of rows) {
    let item = byId.get(r.id)
    if (!item) {
      item = {
        id: r.id,
        product_code: r.product_code,
        brand_name: r.brand_name,
        dosage_form: r.dosage_form,
        pack_size: r.pack_size,
        salt_composition: r.salt_composition,
        drug_type: r.drug_type,
        is_patent: r.is_patent,
        gst_rate: Number(r.gst_rate),
        company: r.company,
        price: 0,
        qty: 0,
        batches: [],
      }
      byId.set(r.id, item)
    }
    if (r.batch_id && r.expiry_date) {
      item.batches.push({
        id: r.batch_id,
        batch_number: r.batch_number ?? '',
        expiry_date: r.expiry_date,
        quantity: r.quantity ?? 0,
        mrp: Number(r.mrp),
        purchase_price: includeCost ? Number(r.purchase_price) : null,
        wholesaler: r.wholesaler,
      })
      if (r.expiry_date >= today) item.qty += r.quantity ?? 0
    }
  }
  for (const item of byId.values()) {
    const sellable = item.batches.find((b) => b.expiry_date >= today) ?? item.batches[0]
    item.price = sellable?.mrp ?? 0
  }

  const items = [...byId.values()]
  const ethical = items.filter((i) => i.drug_type === 'Ethical')
  const generic = items.filter((i) => i.drug_type === 'Generic').sort((a, b) => a.price - b.price)
  const ethicalPrices = ethical.map((e) => e.price).filter((p) => p > 0)
  return {
    salt: rows[0].salt_composition ?? '',
    searchedId: medicineId,
    ethical,
    generic,
    ethicalAvgMrp: ethicalPrices.length ? ethicalPrices.reduce((a, b) => a + b, 0) / ethicalPrices.length : 0,
  }
}

export type SearchHit = {
  id: number
  brand_name: string
  dosage_form: string
  pack_size: string
  salt_composition: string | null
  drug_type: string
  product_code: string
  barcode: string | null
}

export async function searchMedicines(term: string) {
  const like = `%${term.replace(/[%_]/g, '')}%`
  return query<SearchHit>(
    `SELECT id, brand_name, dosage_form, pack_size, salt_composition, drug_type, product_code, barcode
     FROM medicines
     WHERE brand_name ILIKE $1 OR COALESCE(salt_composition, '') ILIKE $1 OR replace(COALESCE(salt_composition, ''), ' ', '') ILIKE replace($1, ' ', '')
        OR product_code ILIKE $1 OR barcode = $2
     ORDER BY (barcode = $2) DESC, (brand_name ILIKE $3) DESC, drug_type, brand_name
     LIMIT 12`,
    [like, term, `${term.replace(/[%_]/g, '')}%`],
  )
}
