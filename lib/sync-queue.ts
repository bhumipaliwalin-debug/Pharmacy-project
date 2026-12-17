import 'server-only'
import type { PoolClient } from 'pg'

export const LOW_STOCK_THRESHOLD = 5

const IST_TODAY_SQL = `(now() AT TIME ZONE 'Asia/Kolkata')::date`

export type SyncTargetTable = 'daily_reports' | 'bills_summary' | 'out_of_stock_items' | 'alerts'

export async function upsertSyncQueueInTx(
  client: PoolClient,
  targetTable: SyncTargetTable,
  recordKey: string,
  payload: Record<string, unknown>,
) {
  await client.query(
    `INSERT INTO sync_queue (target_table, record_key, payload_json, synced_primary, synced_secondary, created_at)
     VALUES ($1, $2, $3::jsonb, 0, 0, now())
     ON CONFLICT (target_table, record_key) DO UPDATE
     SET payload_json = EXCLUDED.payload_json,
         synced_primary = 0,
         synced_secondary = 0,
         created_at = now()`,
    [targetTable, recordKey, JSON.stringify(payload)],
  )
}

export async function enqueueDailyReportForDateInTx(client: PoolClient, istDateIso: string) {
  const [agg] = (
    await client.query<{
      bill_count: number
      total_sales: number
      total_discount: number
      total_gst: number
      cash_total: number
      card_total: number
      paytm_total: number
    }>(
      `SELECT
         COUNT(*)::int AS bill_count,
         COALESCE(ROUND(SUM(final_payable)::numeric, 2), 0)::float AS total_sales,
         COALESCE(ROUND(SUM(discount_total)::numeric, 2), 0)::float AS total_discount,
         COALESCE(ROUND(SUM(total_gst)::numeric, 2), 0)::float AS total_gst,
         COALESCE(ROUND(SUM(
           CASE WHEN payment_method = 'Cash' THEN final_payable
                WHEN payment_method = 'Split' THEN COALESCE((payment_breakdown->>'Cash')::numeric, 0)
                ELSE 0 END
         )::numeric, 2), 0)::float AS cash_total,
         COALESCE(ROUND(SUM(
           CASE WHEN payment_method = 'Card' THEN final_payable
                WHEN payment_method = 'Split' THEN COALESCE((payment_breakdown->>'Card')::numeric, 0)
                ELSE 0 END
         )::numeric, 2), 0)::float AS card_total,
         COALESCE(ROUND(SUM(
           CASE WHEN payment_method = 'Paytm' THEN final_payable
                WHEN payment_method = 'Split' THEN COALESCE((payment_breakdown->>'Paytm')::numeric, 0)
                ELSE 0 END
         )::numeric, 2), 0)::float AS paytm_total
       FROM bills
       WHERE status IN ('Billed', 'Completed')
         AND (created_at AT TIME ZONE 'Asia/Kolkata')::date = $1::date`,
      [istDateIso],
    )
  ).rows

  const [costRow] = (
    await client.query<{ total_cost: number }>(
      `SELECT COALESCE(ROUND(SUM(bi.quantity * bi.purchase_price_at_sale)::numeric, 2), 0)::float AS total_cost
       FROM bill_items bi
       JOIN bills b ON b.id = bi.bill_id
       WHERE b.status IN ('Billed', 'Completed')
         AND (b.created_at AT TIME ZONE 'Asia/Kolkata')::date = $1::date`,
      [istDateIso],
    )
  ).rows

  const totalSales = agg?.total_sales ?? 0
  const totalCost = costRow?.total_cost ?? 0
  const dailyProfit = Math.round((totalSales - totalCost) * 100) / 100

  await upsertSyncQueueInTx(client, 'daily_reports', istDateIso, {
    date: istDateIso,
    total_sales: totalSales,
    total_discount: agg?.total_discount ?? 0,
    total_gst: agg?.total_gst ?? 0,
    daily_profit: dailyProfit,
    cash_total: agg?.cash_total ?? 0,
    card_total: agg?.card_total ?? 0,
    paytm_total: agg?.paytm_total ?? 0,
    bill_count: agg?.bill_count ?? 0,
    updated_at: new Date().toISOString(),
  })
}

export async function enqueueStockAlertsInTx(
  client: PoolClient,
  medicineIds: number[],
  opts?: { expiryDateIso?: string; addedQty?: number },
) {
  const uniqueIds = [...new Set(medicineIds.filter((id) => Number.isInteger(id) && id > 0))]
  if (uniqueIds.length === 0) return

  const rows = (
    await client.query<{
      id: number
      brand_name: string
      salt_composition: string
      stock_qty: number
      distributor_name: string | null
      rack_no: string | null
      has_expiring_soon: boolean
      soonest_expiry: string | null
    }>(
      `SELECT s.id, s.brand_name, s.salt_composition, COALESCE(s.stock_qty, 0)::int AS stock_qty,
              s.distributor_name, s.rack_no,
              EXISTS (
                SELECT 1 FROM stock_batches b
                WHERE b.medicine_id = s.id AND b.quantity > 0
                  AND b.expiry_date >= ${IST_TODAY_SQL}
                  AND b.expiry_date <= ${IST_TODAY_SQL} + 90
              ) AS has_expiring_soon,
              (
                SELECT to_char(MIN(b.expiry_date), 'YYYY-MM-DD')
                FROM stock_batches b
                WHERE b.medicine_id = s.id AND b.quantity > 0
                  AND b.expiry_date >= ${IST_TODAY_SQL}
                  AND b.expiry_date <= ${IST_TODAY_SQL} + 90
              ) AS soonest_expiry
       FROM shop_inventory s
       WHERE s.id = ANY($1::int[])`,
      [uniqueIds],
    )
  ).rows

  const nowIso = new Date().toISOString()
  const istToday = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' })
  const [y, m, d] = istToday.split('-').map(Number)
  const plus90Iso = new Date(Date.UTC(y, m - 1, d + 90)).toISOString().slice(0, 10)

  for (const row of rows) {
    if (row.stock_qty <= LOW_STOCK_THRESHOLD) {
      await upsertSyncQueueInTx(client, 'out_of_stock_items', String(row.id), {
        item_id: row.id,
        brand_name: row.brand_name,
        salt_composition: row.salt_composition,
        stock_qty: row.stock_qty,
        distributor_name: row.distributor_name,
        rack_no: row.rack_no,
        updated_at: nowIso,
      })

      const isZero = row.stock_qty === 0
      const distText = row.distributor_name || 'Unassigned'
      await upsertSyncQueueInTx(client, 'alerts', isZero ? `oos-${row.id}` : `low-${row.id}`, {
        id: isZero ? `oos-${row.id}` : `low-${row.id}`,
        type: 'OUT_OF_STOCK',
        title: isZero ? 'Out of Stock' : 'Low Stock Alert',
        message: isZero
          ? `${row.brand_name} is out of stock (Distributor: ${distText})`
          : `${row.brand_name} is low on stock (${row.stock_qty} left) (Distributor: ${distText})`,
        is_read: false,
        created_at: nowIso,
      })
    } else {
      await upsertSyncQueueInTx(client, 'out_of_stock_items', String(row.id), {
        _delete: true,
        item_id: row.id,
      })
    }

    const expToFlag =
      opts?.expiryDateIso && opts.expiryDateIso <= plus90Iso
        ? opts.expiryDateIso
        : row.has_expiring_soon && row.soonest_expiry
          ? row.soonest_expiry
          : null

    if (expToFlag) {
      const distText = row.distributor_name || 'Unassigned'
      const qtyInfo = opts?.addedQty ?? row.stock_qty
      await upsertSyncQueueInTx(client, 'alerts', `exp-${row.id}-${expToFlag}`, {
        id: `exp-${row.id}-${expToFlag}`,
        type: 'EXPIRING_SOON',
        title: 'Expiring Soon (< 3 Months)',
        message: `${row.brand_name} (Exp: ${expToFlag}, Qty: ${qtyInfo}) is in the 90-day expiry window (Distributor: ${distText})`,
        is_read: false,
        created_at: nowIso,
      })
    }
  }
}

export async function enqueueBillSyncInTx(client: PoolClient, billId: number, touchedMedicineIds: number[]) {
  const [bill] = (
    await client.query<{
      bill_number: string
      created_at: string
      status: string
      patient_name: string | null
      cashier_name: string | null
      payment_method: string
      final_payable: number
      total_gst: number
      ist_date: string
    }>(
      `SELECT bill_number,
              created_at::text AS created_at,
              status,
              patient_name,
              cashier_name,
              payment_method,
              final_payable::float AS final_payable,
              total_gst::float AS total_gst,
              to_char(created_at AT TIME ZONE 'Asia/Kolkata', 'YYYY-MM-DD') AS ist_date
       FROM bills
       WHERE id = $1
       LIMIT 1`,
      [billId],
    )
  ).rows

  if (!bill || !['Billed', 'Completed'].includes(bill.status)) return

  await upsertSyncQueueInTx(client, 'bills_summary', bill.bill_number, {
    bill_no: bill.bill_number,
    created_at: new Date(bill.created_at).toISOString(),
    patient_name: bill.patient_name ?? 'Walk-in Customer',
    cashier_name: bill.cashier_name ?? 'Staff',
    payment_mode: bill.payment_method,
    final_payable: bill.final_payable,
    total_gst: bill.total_gst,
  })

  await enqueueDailyReportForDateInTx(client, bill.ist_date)
  await enqueueStockAlertsInTx(client, touchedMedicineIds)
}
