// High-speed streaming CDCI Flat File (TSV) importer into PostgreSQL.
// Usage: DATABASE_URL=postgres://localhost:5432/pharmacy_pos node scripts/import-cdci.mjs <cdci_folder_path>
import fs from 'node:fs'
import path from 'node:path'
import readline from 'node:readline'
import pg from 'pg'

const CHUNK_SIZE = 5000

const DDL = [
  `CREATE TABLE IF NOT EXISTS cdci_generics (
    generic_id text PRIMARY KEY,
    salt_composition text NOT NULL,
    dosage_form text,
    is_jan_aushadhi integer NOT NULL DEFAULT 0
  )`,
  `CREATE TABLE IF NOT EXISTS cdci_brands (
    brand_id text PRIMARY KEY,
    brand_name text NOT NULL,
    generic_id text NOT NULL REFERENCES cdci_generics(generic_id),
    supplier_name text
  )`,
  `ALTER TABLE medicines ADD COLUMN IF NOT EXISTS generic_id text`,
  `ALTER TABLE medicines ADD COLUMN IF NOT EXISTS market_type text DEFAULT 'Ethical'`,
  `DO $$ BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'medicines_market_type_check') THEN
      ALTER TABLE medicines ADD CONSTRAINT medicines_market_type_check CHECK (market_type IN ('Ethical', 'Generic'));
    END IF;
  END $$`,
  `UPDATE medicines SET market_type = drug_type WHERE drug_type IN ('Ethical', 'Generic') AND (market_type IS NULL OR market_type <> drug_type)`,
  `CREATE INDEX IF NOT EXISTS idx_cdci_brands_name ON cdci_brands (LOWER(brand_name) text_pattern_ops)`,
  `CREATE INDEX IF NOT EXISTS idx_cdci_brands_generic ON cdci_brands (generic_id)`,
  `CREATE INDEX IF NOT EXISTS idx_cdci_brands_fts ON cdci_brands USING GIN (to_tsvector('simple', brand_name))`,
  `CREATE INDEX IF NOT EXISTS idx_cdci_generics_salt ON cdci_generics (LOWER(salt_composition) text_pattern_ops)`,
  `CREATE INDEX IF NOT EXISTS idx_cdci_generics_salt_fts ON cdci_generics USING GIN (to_tsvector('simple', salt_composition))`,
  `CREATE INDEX IF NOT EXISTS idx_medicines_generic ON medicines (generic_id)`,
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

function findCol(headers, candidates) {
  const norm = headers.map((h) => h.trim().toLowerCase().replace(/[^a-z0-9]+/g, '_'))
  for (const cand of candidates) {
    const idx = norm.indexOf(cand)
    if (idx !== -1) return idx
  }
  for (const cand of candidates) {
    const idx = norm.findIndex((h) => h.includes(cand))
    if (idx !== -1) return idx
  }
  return -1
}

async function streamTsv(filePath, onRow) {
  const rl = readline.createInterface({
    input: fs.createReadStream(filePath, { encoding: 'utf8' }),
    crlfDelay: Infinity,
  })
  let headers = null
  for await (const line of rl) {
    if (!line || !line.trim()) continue
    const cols = line.split('\t')
    if (!headers) {
      headers = cols
      continue
    }
    await onRow(cols, headers)
  }
  return headers ?? []
}

function resolveFile(dir, names) {
  const entries = fs.readdirSync(dir)
  for (const target of names) {
    const found = entries.find((e) => e.toLowerCase() === target.toLowerCase())
    if (found) return path.join(dir, found)
  }
  return null
}

const SALT_SYNONYMS = {
  paracetamol: 'acetaminophen',
  'vitamin d3': 'cholecalciferol',
  vitamind3: 'cholecalciferol',
}

function normalizeSaltTokens(salt, dosageForm) {
  let text = `${salt ?? ''}`.toLowerCase()
  for (const [k, v] of Object.entries(SALT_SYNONYMS)) {
    text = text.replaceAll(k, v)
  }
  const clean = text
    .replace(/(\d+(?:\.\d+)?)\s*(mg|mcg|g|ml|iu|%)/gi, '$1 $2')
    .replace(/[^a-z0-9.]+/g, ' ')
    .trim()
  const stop = new Set(['and', 'with', 'as', 'plus', 'equiv', 'equivalent', 'to', 'sodium', 'potassium', 'hydrochloride'])
  const tokens = clean.split(/\s+/).filter((t) => t.length >= 2 && !stop.has(t))
  const formWord = (dosageForm ?? '').toLowerCase().split(/\s+/)[0]
  return { tokens, formWord }
}

async function main() {
  const folder = process.argv[2]
  if (!folder || !fs.existsSync(folder)) {
    console.error('Usage: node scripts/import-cdci.mjs <cdci_tsv_folder>')
    process.exit(1)
  }
  const connStr = process.env.DATABASE_URL || 'postgres://localhost:5432/pharmacy_pos'
  const isLocal = /localhost|127\.0\.0\.1/.test(connStr)
  const pool = new pg.Pool({
    connectionString: connStr,
    ...(isLocal ? {} : { ssl: { rejectUnauthorized: false } }),
  })
  const t0 = performance.now()

  const drugFormFile = resolveFile(folder, ['DrugFormMaster.txt', 'DrugFormMaster.tsv'])
  const supplierFile = resolveFile(folder, ['SupplierMaster.txt', 'SupplierMaster.tsv'])
  const genericFile = resolveFile(folder, ['GenericMaster.txt', 'GenericMaster.tsv'])
  const brandFile = resolveFile(folder, ['BrandMaster.txt', 'BrandMaster.tsv'])

  if (!genericFile || !brandFile) {
    console.error('Missing GenericMaster or BrandMaster TSV file in:', folder)
    process.exit(1)
  }

  // 1. Load DrugFormMaster map (id -> Dose Form)
  const doseFormMap = new Map()
  if (drugFormFile) {
    let idIdx = -1
    let nameIdx = -1
    await streamTsv(drugFormFile, (cols, headers) => {
      if (idIdx === -1) {
        idIdx = findCol(headers, ['id', 'identifier', 'dose_form_id'])
        nameIdx = findCol(headers, ['dose_form', 'dosage_form', 'name'])
      }
      const id = cols[idIdx]?.trim()
      const name = cols[nameIdx]?.trim()
      if (id && name) doseFormMap.set(id, name)
    })
  }

  // 2. Load SupplierMaster map (supplier_id -> supplier_name)
  const supplierMap = new Map()
  if (supplierFile) {
    let idIdx = -1
    let nameIdx = -1
    await streamTsv(supplierFile, (cols, headers) => {
      if (idIdx === -1) {
        idIdx = findCol(headers, ['identifier', 'supplier_identifier', 'supplier_id', 'id'])
        nameIdx = findCol(headers, ['supplier_name', 'name'])
      }
      const id = cols[idIdx]?.trim()
      const name = cols[nameIdx]?.trim()
      if (id && name) supplierMap.set(id, name)
    })
  }

  const client = await pool.connect()
  let genericsImported = 0
  let brandsImported = 0

  try {
    for (const stmt of DDL) await client.query(stmt)

    await client.query('BEGIN')

    // 3. Stream & batch insert cdci_generics
    const genericIdsSet = new Set()
    let gIdIdx = -1
    let gNameIdx = -1
    let gFormIdx = -1
    let gRegIdx = -1
    let gBatch = [[], [], [], []]

    const flushGenerics = async () => {
      if (gBatch[0].length === 0) return
      await client.query(
        `INSERT INTO cdci_generics (generic_id, salt_composition, dosage_form, is_jan_aushadhi)
         SELECT * FROM UNNEST($1::text[], $2::text[], $3::text[], $4::int[])
         ON CONFLICT (generic_id) DO UPDATE SET
           salt_composition = EXCLUDED.salt_composition,
           dosage_form = EXCLUDED.dosage_form,
           is_jan_aushadhi = EXCLUDED.is_jan_aushadhi`,
        gBatch,
      )
      genericsImported += gBatch[0].length
      gBatch = [[], [], [], []]
    }

    await streamTsv(genericFile, async (cols, headers) => {
      if (gIdIdx === -1) {
        gIdIdx = findCol(headers, ['identifier', 'generic_identifier', 'generic_id', 'id'])
        gNameIdx = findCol(headers, ['generic_name', 'salt_composition', 'name'])
        gFormIdx = findCol(headers, ['dose_form', 'dosage_form', 'form'])
        gRegIdx = findCol(headers, ['source_regulatory', 'regulatory', 'source'])
      }
      const gid = cols[gIdIdx]?.trim()
      const salt = cols[gNameIdx]?.trim()
      if (!gid || !salt || genericIdsSet.has(gid)) return
      genericIdsSet.add(gid)
      const rawForm = gFormIdx >= 0 ? cols[gFormIdx]?.trim() : ''
      const dosageForm = (rawForm && doseFormMap.get(rawForm)) || rawForm || null
      const reg = gRegIdx >= 0 ? (cols[gRegIdx] ?? '') : ''
      const isJan = /janaushadhi|jan aushadhi/i.test(reg) ? 1 : 0
      gBatch[0].push(gid)
      gBatch[1].push(salt)
      gBatch[2].push(dosageForm)
      gBatch[3].push(isJan)
      if (gBatch[0].length >= CHUNK_SIZE) await flushGenerics()
    })
    await flushGenerics()

    // 4. Stream & batch insert cdci_brands (mapping supplier_id -> supplier_name during import)
    const brandIdsSet = new Set()
    let bIdIdx = -1
    let bNameIdx = -1
    let bSupIdx = -1
    let bGenIdx = -1
    let bBatch = [[], [], [], []]

    const flushBrands = async () => {
      if (bBatch[0].length === 0) return
      await client.query(
        `INSERT INTO cdci_brands (brand_id, brand_name, generic_id, supplier_name)
         SELECT * FROM UNNEST($1::text[], $2::text[], $3::text[], $4::text[])
         ON CONFLICT (brand_id) DO UPDATE SET
           brand_name = EXCLUDED.brand_name,
           generic_id = EXCLUDED.generic_id,
           supplier_name = EXCLUDED.supplier_name`,
        bBatch,
      )
      brandsImported += bBatch[0].length
      bBatch = [[], [], [], []]
    }

    await streamTsv(brandFile, async (cols, headers) => {
      if (bIdIdx === -1) {
        bIdIdx = findCol(headers, ['identifier', 'brand_identifier', 'brand_id', 'id'])
        bNameIdx = findCol(headers, ['brand_name', 'name'])
        bSupIdx = findCol(headers, ['supplier_identifier', 'supplier_id', 'supplier_name'])
        bGenIdx = findCol(headers, ['generic_identifier', 'generic_id'])
      }
      const bid = cols[bIdIdx]?.trim()
      const bname = cols[bNameIdx]?.trim()
      const gid = cols[bGenIdx]?.trim()
      if (!bid || !bname || !gid || !genericIdsSet.has(gid) || brandIdsSet.has(bid)) return
      brandIdsSet.add(bid)
      const rawSup = bSupIdx >= 0 ? cols[bSupIdx]?.trim() : ''
      const supplierName = (rawSup && supplierMap.get(rawSup)) || rawSup || null
      bBatch[0].push(bid)
      bBatch[1].push(bname)
      bBatch[2].push(gid)
      bBatch[3].push(supplierName)
      if (bBatch[0].length >= CHUNK_SIZE) await flushBrands()
    })
    await flushBrands()

    // 5. Auto-link existing shop medicines to cdci_generics.generic_id by active salt + strength + dosage form
    const shopMeds = (await client.query('SELECT id, salt_composition, dosage_form FROM medicines WHERE generic_id IS NULL')).rows
    let linkedCount = 0
    for (const m of shopMeds) {
      const { tokens, formWord } = normalizeSaltTokens(m.salt_composition, m.dosage_form)
      if (tokens.length === 0) continue
      const clauses = tokens.map((_, idx) => `LOWER(salt_composition) LIKE '%' || $${idx + 1} || '%'`)
      const params = [...tokens]
      let formBoost = '0'
      if (formWord) {
        params.push(formWord)
        formBoost = `CASE WHEN LOWER(COALESCE(dosage_form, salt_composition)) LIKE '%' || $${params.length} || '%' THEN 0 ELSE 1 END`
      }
      const match = (
        await client.query(
          `SELECT generic_id FROM cdci_generics
           WHERE ${clauses.join(' AND ')}
           ORDER BY ${formBoost}, length(salt_composition) ASC
           LIMIT 1`,
          params,
        )
      ).rows[0]
      if (match) {
        await client.query('UPDATE medicines SET generic_id = $1 WHERE id = $2', [match.generic_id, m.id])
        linkedCount++
      }
    }

    await client.query('COMMIT')

    const elapsedMs = Math.round(performance.now() - t0)
    console.log(
      JSON.stringify({
        ok: true,
        cdci_generics_imported: genericsImported,
        cdci_brands_imported: brandsImported,
        shop_medicines_linked: linkedCount,
        elapsed_ms: elapsedMs,
      }),
    )
  } catch (err) {
    await client.query('ROLLBACK')
    throw err
  } finally {
    client.release()
    await pool.end()
  }
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
