'use server'

import { revalidatePath } from 'next/cache'
import { query, withTransaction } from '@/lib/db'
import { parseExpiryToIso } from '@/lib/expiry'
import { generateUniqueBarcode, type MasterInventoryRow } from '@/lib/inventory-entry'
import { CUSTOMER_TIERS, GST_RATES } from '@/lib/pricing'
import { requireSession } from '@/lib/session'
import { enqueueStockAlertsInTx } from '@/lib/sync-queue'
import { scheduleDebouncedSync } from '@/lib/sync-worker'

type Result = { ok: true; id?: number; mode?: 'created' | 'restocked'; item?: MasterInventoryRow } | { ok: false; error: string }

const text = (v: FormDataEntryValue | null, max = 120) => (typeof v === 'string' ? v.trim().slice(0, max) : '')

export async function addMedicine(_prev: Result | null, form: FormData): Promise<Result> {
  try {
    await requireSession()
    const existingMedicineId = Number(form.get('existing_medicine_id')) || null
    const brand = text(form.get('brand_name'))
    const salt = text(form.get('salt_composition'), 240)
    const genericId = text(form.get('generic_id'), 40) || null
    const manufacturer = text(form.get('manufacturer'), 120) || null
    const marketTypeRaw = text(form.get('market_type'), 20) || text(form.get('drug_type'), 20) || 'Ethical'
    const form_ = text(form.get('dosage_form'), 30) || 'Tablet'
    const pack = text(form.get('pack_size'), 20) || '1x10'
    const gst = Number(form.get('gst_rate') ?? 12)
    const mrp = Number(form.get('mrp'))
    const cost = Number(form.get('purchase_price'))
    const qty = Number(form.get('quantity'))
    const rawBatch = text(form.get('batch_no'), 30) || text(form.get('batch_number'), 30)
    const rawExpiry = text(form.get('expiry_date'), 20)
    const expiryIso = parseExpiryToIso(rawExpiry)
    const rackNo = text(form.get('rack_no'), 30) || null
    const rawBarcode = text(form.get('barcode'), 40)
    const distributorNameInput = text(form.get('distributor_name'), 120)
    const companyIdInput = Number(form.get('company_id')) || null
    const wholesalerIdInput = Number(form.get('wholesaler_id')) || null

    if (!brand || !salt) return { ok: false, error: 'Medicine brand name and salt composition are required.' }
    if (!['Ethical', 'Generic'].includes(marketTypeRaw)) return { ok: false, error: 'Choose Ethical or Generic.' }
    if (!GST_RATES.includes(gst)) return { ok: false, error: 'Invalid GST rate.' }
    if (!(mrp > 0) || !(cost >= 0) || cost > mrp) return { ok: false, error: 'Enter a valid MRP and purchase cost (cost cannot exceed MRP).' }
    if (!Number.isInteger(qty) || qty < 0 || qty > 100000) return { ok: false, error: 'Invalid stock quantity.' }
    if (!expiryIso) return { ok: false, error: 'Enter a valid expiry date (MM/YYYY or YYYY-MM-DD).' }

    const saved = await withTransaction(async (client) => {
      let wholesalerId = wholesalerIdInput
      let distributorName = distributorNameInput || null
      if (distributorName) {
        const wRows = (
          await client.query<{ id: number; name: string }>(
            `SELECT id, name FROM wholesalers_companies
             WHERE entity_type = 'Wholesaler/Distributor' AND LOWER(name) = LOWER($1) LIMIT 1`,
            [distributorName],
          )
        ).rows
        if (wRows[0]) {
          wholesalerId = wRows[0].id
          distributorName = wRows[0].name
        } else {
          const insertedW = (
            await client.query<{ id: number; name: string }>(
              `INSERT INTO wholesalers_companies (name, entity_type) VALUES ($1, 'Wholesaler/Distributor') RETURNING id, name`,
              [distributorName],
            )
          ).rows[0]
          wholesalerId = insertedW.id
          distributorName = insertedW.name
        }
      } else if (wholesalerId) {
        const wRows = (await client.query<{ name: string }>('SELECT name FROM wholesalers_companies WHERE id = $1 LIMIT 1', [wholesalerId])).rows
        distributorName = wRows[0]?.name ?? null
      }

      let companyId = companyIdInput
      if (!companyId && manufacturer) {
        const cRows = (
          await client.query<{ id: number }>(
            `SELECT id FROM wholesalers_companies WHERE entity_type = 'Company/Manufacturer' AND LOWER(name) = LOWER($1) LIMIT 1`,
            [manufacturer],
          )
        ).rows
        companyId = cRows[0]?.id ?? null
      }

      let targetId = existingMedicineId
      if (!targetId && rawBarcode) {
        const bRows = (await client.query<{ id: number }>('SELECT id FROM medicines WHERE barcode = $1 LIMIT 1', [rawBarcode])).rows
        targetId = bRows[0]?.id ?? null
      }

      let mode: 'created' | 'restocked' = 'created'
      if (targetId) {
        mode = 'restocked'
        await client.query(
          `UPDATE medicines
           SET brand_name = $1,
               salt_composition = $2,
               generic_id = COALESCE($3, generic_id),
               drug_type = $4,
               market_type = $4,
               dosage_form = $5,
               pack_size = $6,
               company_id = COALESCE($7, company_id),
               manufacturer = COALESCE($8, manufacturer),
               gst_rate = $9,
               purchase_price = $10,
               rack_no = COALESCE($11, rack_no),
               preferred_wholesaler_id = COALESCE($12, preferred_wholesaler_id),
               distributor_name = COALESCE($13, distributor_name)
           WHERE id = $14`,
          [brand, salt, genericId, marketTypeRaw, form_, pack, companyId, manufacturer, gst, cost, rackNo, wholesalerId, distributorName, targetId],
        )
      } else {
        const code = (
          await client.query<{ n: number }>("SELECT coalesce(max(substring(product_code from 3)::int), 100100) + 1 AS n FROM medicines WHERE product_code ~ '^ZP[0-9]+$'")
        ).rows[0].n
        const finalBarcode = rawBarcode || (await generateUniqueBarcode())
        const insertedMed = (
          await client.query<{ id: number }>(
            `INSERT INTO medicines (
               product_code, barcode, brand_name, salt_composition, generic_id,
               drug_type, market_type, purchase_price, rack_no, is_patent,
               dosage_form, pack_size, company_id, manufacturer, gst_rate,
               min_stock_alert, preferred_wholesaler_id, distributor_name
             )
             VALUES ($1,$2,$3,$4,$5,$6,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17)
             RETURNING id`,
            [
              `ZP${code}`,
              finalBarcode,
              brand,
              salt,
              genericId,
              marketTypeRaw,
              cost,
              rackNo,
              form.get('is_patent') === 'on',
              form_,
              pack,
              companyId,
              manufacturer,
              gst,
              Number(form.get('min_stock_alert')) || 50,
              wholesalerId,
              distributorName,
            ],
          )
        ).rows[0]
        targetId = insertedMed.id
      }

      const batchNumber = rawBatch || `B-${expiryIso.slice(2, 4)}${expiryIso.slice(5, 7)}-${targetId}`
      await client.query(
        `INSERT INTO stock_batches (medicine_id, wholesaler_id, distributor_name, batch_number, expiry_date, purchase_price, mrp, gst_rate, rack_no, quantity)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
        [targetId, wholesalerId, distributorName, batchNumber, expiryIso, cost, mrp, gst, rackNo, qty],
      )

      const row = (
        await client.query<MasterInventoryRow>(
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
           WHERE id = $1
           LIMIT 1`,
          [targetId],
        )
      ).rows[0]

      await enqueueStockAlertsInTx(client, [targetId], { expiryDateIso: expiryIso, addedQty: qty })

      return { id: targetId, mode, item: row }
    })

    scheduleDebouncedSync()
    revalidatePath('/')
    revalidatePath('/stock')
    revalidatePath('/alerts')
    return { ok: true, id: saved.id, mode: saved.mode, item: saved.item }
  } catch (e) {
    return { ok: false, error: e instanceof Error && e.message.includes('unique') ? 'Barcode already exists.' : 'Could not add medicine.' }
  }
}

export async function addParty(_prev: Result | null, form: FormData): Promise<Result> {
  try {
    await requireSession()
    const name = text(form.get('name'))
    const type = text(form.get('entity_type'))
    if (!name) return { ok: false, error: 'Name is required.' }
    if (!['Company/Manufacturer', 'Wholesaler/Distributor'].includes(type)) return { ok: false, error: 'Invalid type.' }
    const gstin = text(form.get('gstin'), 15).toUpperCase()
    if (gstin && !/^[0-9A-Z]{15}$/.test(gstin)) return { ok: false, error: 'GSTIN must be 15 characters.' }
    await query('INSERT INTO wholesalers_companies (name, entity_type, gstin, phone, address) VALUES ($1,$2,$3,$4,$5)', [
      name, type, gstin || null, text(form.get('phone'), 15) || null, text(form.get('address'), 200) || null,
    ])
    revalidatePath('/', 'layout')
    return { ok: true }
  } catch {
    return { ok: false, error: 'Could not save.' }
  }
}

export type CustomerRecord = {
  id: number
  patient_code: string
  name: string
  phone: string
  address: string | null
  customer_tier: string | null
  wallet_cash: number
}

export type CustomerResult = { ok: true; id: number; customer: CustomerRecord } | { ok: false; error: string }

function parseCustomerInput(form: FormData) {
  const name = text(form.get('name'))
  const phone = text(form.get('phone'), 10)
  const address = text(form.get('address'), 300) || null
  const rawTier = text(form.get('customer_tier'), 40)
  const tier = rawTier || null
  if (!name || !/^[6-9]\d{9}$/.test(phone)) return { ok: false as const, error: 'Enter a name and a valid 10-digit mobile number.' }
  if (tier !== null && !CUSTOMER_TIERS.includes(tier as never)) return { ok: false as const, error: 'Invalid tier.' }
  return { ok: true as const, name, phone, address, tier }
}

const CUSTOMER_RETURNING =
  'id, patient_code, name, phone, address, customer_tier, wallet_cash::float AS wallet_cash'

export async function addCustomer(_prev: CustomerResult | null, form: FormData): Promise<CustomerResult> {
  try {
    await requireSession()
    const parsed = parseCustomerInput(form)
    if (!parsed.ok) return parsed
    const [row] = await query<CustomerRecord>(
      `INSERT INTO customers (patient_code, name, phone, address, customer_tier)
       VALUES ((SELECT (coalesce(max(patient_code::bigint), 495531425) + 1)::text FROM customers WHERE patient_code ~ '^[0-9]+$' AND patient_code <> '000000000'), $1, $2, $3, $4)
       RETURNING ${CUSTOMER_RETURNING}`,
      [parsed.name, parsed.phone, parsed.address, parsed.tier],
    )
    revalidatePath('/', 'layout')
    return { ok: true, id: row.id, customer: row }
  } catch {
    return { ok: false, error: 'Could not save customer.' }
  }
}

export async function updateCustomer(_prev: CustomerResult | null, form: FormData): Promise<CustomerResult> {
  try {
    await requireSession()
    const id = Number(form.get('id'))
    if (!Number.isInteger(id) || id <= 0) return { ok: false, error: 'Invalid patient ID.' }
    const parsed = parseCustomerInput(form)
    if (!parsed.ok) return parsed
    const [row] = await query<CustomerRecord>(
      `UPDATE customers
       SET name = $1, phone = $2, address = $3, customer_tier = $4
       WHERE id = $5 AND patient_code <> '000000000'
       RETURNING ${CUSTOMER_RETURNING}`,
      [parsed.name, parsed.phone, parsed.address, parsed.tier, id],
    )
    if (!row) return { ok: false, error: 'Patient not found or cannot be edited.' }
    revalidatePath('/', 'layout')
    return { ok: true, id: row.id, customer: row }
  } catch {
    return { ok: false, error: 'Could not update customer.' }
  }
}
