import 'server-only'
import { query } from './db'
import { GST_RATES, round2 } from './pricing'

export type GstSlabRow = {
  gst_rate: number
  taxable_amount: number
  cgst_amount: number
  sgst_amount: number
  total_gst: number
  line_total: number
}

export type PaymentDrawerItem = {
  mode: string
  amount: number
}

export type GstReport = {
  from: string
  to: string
  today: string
  yesterday: string
  bill_count: number
  gross_sales: number
  total_discount: number
  final_payable: number
  taxable_amount: number
  cgst_amount: number
  sgst_amount: number
  total_gst: number
  payment_drawer: PaymentDrawerItem[]
  total_cost: number | null
  daily_profit: number | null
  profit_margin_pct: number | null
  missing_cost_count: number
  slabs: GstSlabRow[]
}

export function todayIstDate() {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date())
}

export function yesterdayIstDate() {
  const d = new Date(Date.now() - 86400000)
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(d)
}

/**
 * Pure SQL aggregation of finalized bills (`status IN ('Billed', 'Completed')`, excluding PSOs/Open orders)
 * filtered by indexed `created_at` range in Asia/Kolkata timezone.
 * Profit & COGS are computed ONLY when `includeProfit` (isAdmin) is true.
 */
export async function getGstReport(rawFrom?: string, rawTo?: string, includeProfit = false): Promise<GstReport> {
  const today = todayIstDate()
  const yesterday = yesterdayIstDate()
  const iso = /^\d{4}-\d{2}-\d{2}$/
  const from = rawFrom && iso.test(rawFrom) ? rawFrom : today
  const to = rawTo && iso.test(rawTo) ? (rawTo >= from ? rawTo : from) : from

  const [totalsRows, slabRows, drawerRows, profitRows] = await Promise.all([
    query<{
      bill_count: number
      gross_sales: number
      total_discount: number
      final_payable: number
      taxable_amount: number
      cgst_amount: number
      sgst_amount: number
      total_gst: number
    }>(
      `SELECT COUNT(*)::int AS bill_count,
              COALESCE(ROUND(SUM(subtotal), 2), 0)::float AS gross_sales,
              COALESCE(ROUND(SUM(discount_total), 2), 0)::float AS total_discount,
              COALESCE(ROUND(SUM(final_payable), 2), 0)::float AS final_payable,
              COALESCE(ROUND(SUM(taxable_amount), 2), 0)::float AS taxable_amount,
              COALESCE(ROUND(SUM(cgst_amount), 2), 0)::float AS cgst_amount,
              COALESCE(ROUND(SUM(sgst_amount), 2), 0)::float AS sgst_amount,
              COALESCE(ROUND(SUM(total_gst), 2), 0)::float AS total_gst
       FROM bills
       WHERE status IN ('Billed', 'Completed')
         AND created_at >= ($1::date)::timestamp AT TIME ZONE 'Asia/Kolkata'
         AND created_at < (($2::date + 1)::timestamp AT TIME ZONE 'Asia/Kolkata')`,
      [from, to],
    ),
    query<GstSlabRow>(
      `SELECT COALESCE(bi.gst_rate, m.gst_rate, 12)::float AS gst_rate,
              COALESCE(ROUND(SUM(bi.taxable_amount), 2), 0)::float AS taxable_amount,
              COALESCE(ROUND(SUM(bi.cgst_amount), 2), 0)::float AS cgst_amount,
              COALESCE(ROUND(SUM(bi.sgst_amount), 2), 0)::float AS sgst_amount,
              COALESCE(ROUND(SUM(bi.total_gst), 2), 0)::float AS total_gst,
              COALESCE(ROUND(SUM(bi.line_total), 2), 0)::float AS line_total
       FROM bill_items bi
       JOIN bills b ON b.id = bi.bill_id
       LEFT JOIN medicines m ON m.id = bi.medicine_id
       WHERE b.status IN ('Billed', 'Completed')
         AND b.created_at >= ($1::date)::timestamp AT TIME ZONE 'Asia/Kolkata'
         AND b.created_at < (($2::date + 1)::timestamp AT TIME ZONE 'Asia/Kolkata')
       GROUP BY 1
       ORDER BY 1 ASC`,
      [from, to],
    ),
    query<PaymentDrawerItem>(
      `SELECT COALESCE(NULLIF(trim(payment_method), ''), 'Not Recorded') AS mode,
              COALESCE(ROUND(SUM(final_payable), 2), 0)::float AS amount
       FROM bills
       WHERE status IN ('Billed', 'Completed')
         AND created_at >= ($1::date)::timestamp AT TIME ZONE 'Asia/Kolkata'
         AND created_at < (($2::date + 1)::timestamp AT TIME ZONE 'Asia/Kolkata')
       GROUP BY 1
       ORDER BY amount DESC`,
      [from, to],
    ),
    includeProfit
      ? query<{ total_cogs: number; missing_cost_count: number }>(
          `SELECT COALESCE(ROUND(SUM(bi.quantity * COALESCE(NULLIF(bi.purchase_price_at_sale, 0), bi.unit_purchase_cost, 0)), 2), 0)::float AS total_cogs,
                  COUNT(*) FILTER (WHERE COALESCE(NULLIF(bi.purchase_price_at_sale, 0), bi.unit_purchase_cost, 0) <= 0)::int AS missing_cost_count
           FROM bill_items bi
           JOIN bills b ON b.id = bi.bill_id
           WHERE b.status IN ('Billed', 'Completed')
             AND b.created_at >= ($1::date)::timestamp AT TIME ZONE 'Asia/Kolkata'
             AND b.created_at < (($2::date + 1)::timestamp AT TIME ZONE 'Asia/Kolkata')`,
          [from, to],
        )
      : Promise.resolve([]),
  ])

  const bySlab = new Map(slabRows.map((s) => [Number(s.gst_rate), s]))
  const slabs: GstSlabRow[] = GST_RATES.map((rate) => {
    const found = bySlab.get(rate)
    return found ?? { gst_rate: rate, taxable_amount: 0, cgst_amount: 0, sgst_amount: 0, total_gst: 0, line_total: 0 }
  })
  for (const s of slabRows) {
    if (!GST_RATES.includes(Number(s.gst_rate))) slabs.push(s)
  }

  const tot = totalsRows[0]
  const finalPayable = round2(tot?.final_payable ?? 0)
  const totalCost = includeProfit ? round2(profitRows[0]?.total_cogs ?? 0) : null
  const dailyProfit = includeProfit && totalCost !== null ? round2(finalPayable - totalCost) : null
  const profitMarginPct =
    includeProfit && dailyProfit !== null ? (finalPayable > 0 ? round2((dailyProfit / finalPayable) * 100) : 0) : null

  return {
    from,
    to,
    today,
    yesterday,
    bill_count: tot?.bill_count ?? 0,
    gross_sales: round2(tot?.gross_sales ?? 0),
    total_discount: round2(tot?.total_discount ?? 0),
    final_payable: finalPayable,
    taxable_amount: round2(tot?.taxable_amount ?? 0),
    cgst_amount: round2(tot?.cgst_amount ?? 0),
    sgst_amount: round2(tot?.sgst_amount ?? 0),
    total_gst: round2(tot?.total_gst ?? 0),
    payment_drawer: drawerRows,
    total_cost: totalCost,
    daily_profit: dailyProfit,
    profit_margin_pct: profitMarginPct,
    missing_cost_count: includeProfit ? (profitRows[0]?.missing_cost_count ?? 0) : 0,
    slabs,
  }
}
