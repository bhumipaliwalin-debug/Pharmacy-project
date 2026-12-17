import 'server-only'
import type { AssistantVisual } from './ai-types'
import { query } from './db'
import { getExpiringAlertCounts, getExpiringBatches } from './expiry-alerts'
import { getGstReport, todayIstDate, yesterdayIstDate } from './gst'
import { round2 } from './pricing'

const IST_TODAY_SQL = `(now() AT TIME ZONE 'Asia/Kolkata')::date`
const PAID_FILTER = `b.status IN ('Billed', 'Completed')`
const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/

export type DatePreset =
  | 'today'
  | 'yesterday'
  | 'this_week'
  | 'this_month'
  | 'last_month'
  | 'last_7_days'
  | 'last_30_days'
  | 'last_90_days'
  | 'last_12_months'

export type AnalyticsToolResult = {
  data: Record<string, unknown>
  visuals: AssistantVisual[]
}

function parseIsoUtc(iso: string): Date {
  const [y, m, d] = iso.split('-').map(Number)
  return new Date(Date.UTC(y, m - 1, d))
}

function formatUtcIso(date: Date): string {
  return date.toISOString().slice(0, 10)
}

function shiftIsoDays(iso: string, deltaDays: number): string {
  const d = parseIsoUtc(iso)
  d.setUTCDate(d.getUTCDate() + deltaDays)
  return formatUtcIso(d)
}

function dayCountInclusive(from: string, to: string): number {
  const ms = parseIsoUtc(to).getTime() - parseIsoUtc(from).getTime()
  return Math.max(1, Math.round(ms / 86400000) + 1)
}

export function resolveDateRange(
  preset?: string,
  rawFrom?: string,
  rawTo?: string,
  defaultPreset: DatePreset = 'this_month',
): { from: string; to: string; label: string; days: number } {
  const today = todayIstDate()
  const yesterday = yesterdayIstDate()

  if (rawFrom && ISO_DATE_RE.test(rawFrom)) {
    const from = rawFrom
    const to = rawTo && ISO_DATE_RE.test(rawTo) && rawTo >= from ? rawTo : from
    return {
      from,
      to,
      label: from === to ? from : `${from} to ${to}`,
      days: dayCountInclusive(from, to),
    }
  }

  const chosen = (preset || defaultPreset) as DatePreset
  const todayUtc = parseIsoUtc(today)
  const year = todayUtc.getUTCFullYear()
  const month = todayUtc.getUTCMonth()

  switch (chosen) {
    case 'today':
      return { from: today, to: today, label: `Today (${today})`, days: 1 }
    case 'yesterday':
      return { from: yesterday, to: yesterday, label: `Yesterday (${yesterday})`, days: 1 }
    case 'this_week': {
      const dow = todayUtc.getUTCDay()
      const offsetFromMonday = dow === 0 ? 6 : dow - 1
      const from = shiftIsoDays(today, -offsetFromMonday)
      return { from, to: today, label: `This week (${from} to ${today})`, days: dayCountInclusive(from, today) }
    }
    case 'last_month': {
      const firstOfLast = new Date(Date.UTC(year, month - 1, 1))
      const lastOfLast = new Date(Date.UTC(year, month, 0))
      const from = formatUtcIso(firstOfLast)
      const to = formatUtcIso(lastOfLast)
      return { from, to, label: `Last month (${from} to ${to})`, days: dayCountInclusive(from, to) }
    }
    case 'last_7_days': {
      const from = shiftIsoDays(today, -6)
      return { from, to: today, label: `Last 7 days (${from} to ${today})`, days: 7 }
    }
    case 'last_30_days': {
      const from = shiftIsoDays(today, -29)
      return { from, to: today, label: `Last 30 days (${from} to ${today})`, days: 30 }
    }
    case 'last_90_days': {
      const from = shiftIsoDays(today, -89)
      return { from, to: today, label: `Last 90 days (${from} to ${today})`, days: 90 }
    }
    case 'last_12_months': {
      const from = shiftIsoDays(today, -364)
      return { from, to: today, label: `Last 12 months (${from} to ${today})`, days: 365 }
    }
    case 'this_month':
    default: {
      const from = formatUtcIso(new Date(Date.UTC(year, month, 1)))
      return { from, to: today, label: `This month (${from} to ${today})`, days: dayCountInclusive(from, today) }
    }
  }
}

function adminRestrictedResult(topic: string): AnalyticsToolResult {
  return {
    data: {
      allowed: false,
      restricted_to: 'ADMIN',
      message: `${topic} is restricted to Admin (Megh). Ask the user to switch to Megh (Admin) from the top header to view revenue, purchase cost, or profit analytics.`,
    },
    visuals: [],
  }
}

function pctChange(current: number, previous: number): number | null {
  if (previous === 0) return current === 0 ? 0 : null
  return round2(((current - previous) / Math.abs(previous)) * 100)
}

async function getTypeAndModeBreakdown(from: string, to: string) {
  const [typeRows, modeRows] = await Promise.all([
    query<{
      drug_type: string
      units: number
      revenue: number
      cogs: number
      profit: number
    }>(
      `SELECT COALESCE(NULLIF(bi.selected_type, ''), m.drug_type, 'Ethical') AS drug_type,
              COALESCE(SUM(bi.quantity), 0)::int AS units,
              COALESCE(ROUND(SUM(bi.line_total), 2), 0)::float AS revenue,
              COALESCE(ROUND(SUM(bi.quantity * COALESCE(NULLIF(bi.purchase_price_at_sale, 0), bi.unit_purchase_cost, 0)), 2), 0)::float AS cogs,
              COALESCE(ROUND(SUM(bi.line_total) - SUM(bi.quantity * COALESCE(NULLIF(bi.purchase_price_at_sale, 0), bi.unit_purchase_cost, 0)), 2), 0)::float AS profit
       FROM bill_items bi
       JOIN bills b ON b.id = bi.bill_id
       LEFT JOIN medicines m ON m.id = bi.medicine_id
       WHERE ${PAID_FILTER}
         AND b.created_at >= ($1::date)::timestamp AT TIME ZONE 'Asia/Kolkata'
         AND b.created_at < (($2::date + 1)::timestamp AT TIME ZONE 'Asia/Kolkata')
       GROUP BY 1
       ORDER BY revenue DESC`,
      [from, to],
    ),
    query<{ order_mode: string; bills: number; revenue: number }>(
      `SELECT COALESCE(NULLIF(b.order_mode, ''), 'Pickup') AS order_mode,
              COUNT(*)::int AS bills,
              COALESCE(ROUND(SUM(b.final_payable), 2), 0)::float AS revenue
       FROM bills b
       WHERE ${PAID_FILTER}
         AND b.created_at >= ($1::date)::timestamp AT TIME ZONE 'Asia/Kolkata'
         AND b.created_at < (($2::date + 1)::timestamp AT TIME ZONE 'Asia/Kolkata')
       GROUP BY 1
       ORDER BY revenue DESC`,
      [from, to],
    ),
  ])

  return {
    by_drug_type: typeRows.map((r) => ({
      ...r,
      margin_pct: r.revenue > 0 ? round2((r.profit / r.revenue) * 100) : 0,
    })),
    by_order_mode: modeRows,
  }
}

export async function toolGetSalesAndProfitSummary(
  args: { preset?: string; from?: string; to?: string },
  isAdmin: boolean,
): Promise<AnalyticsToolResult> {
  if (!isAdmin) return adminRestrictedResult('Sales, GST, COGS, and profit summaries')

  const range = resolveDateRange(args.preset, args.from, args.to, 'this_month')
  const [report, breakdown] = await Promise.all([
    getGstReport(range.from, range.to, true),
    getTypeAndModeBreakdown(range.from, range.to),
  ])

  const avgBillValue = report.bill_count > 0 ? round2(report.final_payable / report.bill_count) : 0
  const avgDailyRevenue = round2(report.final_payable / range.days)

  const visuals: AssistantVisual[] = []
  if (report.payment_drawer.length > 0) {
    visuals.push({
      id: `payment-split-${range.from}-${range.to}`,
      kind: 'pie_chart',
      title: `Payment Method Split (${range.label})`,
      nameKey: 'name',
      valueKey: 'value',
      format: 'inr',
      data: report.payment_drawer.map((p) => ({ name: p.mode, value: p.amount })),
    })
  }

  return {
    data: {
      period: range,
      bill_count: report.bill_count,
      gross_sales: report.gross_sales,
      total_discount: report.total_discount,
      net_revenue_final_payable: report.final_payable,
      avg_bill_value: avgBillValue,
      avg_daily_revenue: avgDailyRevenue,
      taxable_amount: report.taxable_amount,
      cgst_amount: report.cgst_amount,
      sgst_amount: report.sgst_amount,
      total_gst: report.total_gst,
      total_cogs: report.total_cost,
      total_profit: report.daily_profit,
      profit_margin_pct: report.profit_margin_pct,
      missing_cost_count: report.missing_cost_count,
      payment_methods: report.payment_drawer,
      slabs: report.slabs,
      ...breakdown,
    },
    visuals,
  }
}

export async function toolCompareSalesPeriods(
  args: {
    period_a_preset?: string
    period_a_from?: string
    period_a_to?: string
    period_b_preset?: string
    period_b_from?: string
    period_b_to?: string
  },
  isAdmin: boolean,
): Promise<AnalyticsToolResult> {
  if (!isAdmin) return adminRestrictedResult('Period-over-period sales and profit comparison')

  const periodA = resolveDateRange(args.period_a_preset, args.period_a_from, args.period_a_to, 'this_month')
  const periodB = resolveDateRange(args.period_b_preset, args.period_b_from, args.period_b_to, 'last_month')

  // If comparing partial current month (e.g. Dec 1-16) against full last month (Nov 1-30),
  // also compute an equal-days pace window in Period B (Nov 1-16) for fair trend diagnosis.
  const hasSamePaceWindow = periodA.days < periodB.days
  const paceEnd = hasSamePaceWindow ? shiftIsoDays(periodB.from, periodA.days - 1) : periodB.to
  const clampedPaceEnd = paceEnd <= periodB.to ? paceEnd : periodB.to

  const [repA, repB, repBPace, splitA, splitB, medicineChanges] = await Promise.all([
    getGstReport(periodA.from, periodA.to, true),
    getGstReport(periodB.from, periodB.to, true),
    hasSamePaceWindow ? getGstReport(periodB.from, clampedPaceEnd, true) : Promise.resolve(null),
    getTypeAndModeBreakdown(periodA.from, periodA.to),
    getTypeAndModeBreakdown(periodB.from, hasSamePaceWindow ? clampedPaceEnd : periodB.to),
    query<{
      medicine_id: number
      brand_name: string
      drug_type: string
      rev_a: number
      rev_b: number
      units_a: number
      units_b: number
      delta_rev: number
    }>(
      `WITH a AS (
         SELECT bi.medicine_id,
                COALESCE(ROUND(SUM(bi.line_total), 2), 0)::float AS rev_a,
                COALESCE(SUM(bi.quantity), 0)::int AS units_a
         FROM bill_items bi JOIN bills b ON b.id = bi.bill_id
         WHERE ${PAID_FILTER}
           AND b.created_at >= ($1::date)::timestamp AT TIME ZONE 'Asia/Kolkata'
           AND b.created_at < (($2::date + 1)::timestamp AT TIME ZONE 'Asia/Kolkata')
         GROUP BY bi.medicine_id
       ),
       b AS (
         SELECT bi.medicine_id,
                COALESCE(ROUND(SUM(bi.line_total), 2), 0)::float AS rev_b,
                COALESCE(SUM(bi.quantity), 0)::int AS units_b
         FROM bill_items bi JOIN bills b ON b.id = bi.bill_id
         WHERE ${PAID_FILTER}
           AND b.created_at >= ($3::date)::timestamp AT TIME ZONE 'Asia/Kolkata'
           AND b.created_at < (($4::date + 1)::timestamp AT TIME ZONE 'Asia/Kolkata')
         GROUP BY bi.medicine_id
       )
       SELECT m.id AS medicine_id,
              m.brand_name,
              m.drug_type,
              COALESCE(a.rev_a, 0)::float AS rev_a,
              COALESCE(b.rev_b, 0)::float AS rev_b,
              COALESCE(a.units_a, 0)::int AS units_a,
              COALESCE(b.units_b, 0)::int AS units_b,
              ROUND((COALESCE(a.rev_a, 0) - COALESCE(b.rev_b, 0))::numeric, 2)::float AS delta_rev
       FROM medicines m
       LEFT JOIN a ON a.medicine_id = m.id
       LEFT JOIN b ON b.medicine_id = m.id
       WHERE COALESCE(a.rev_a, 0) > 0 OR COALESCE(b.rev_b, 0) > 0
       ORDER BY ABS(COALESCE(a.rev_a, 0) - COALESCE(b.rev_b, 0)) DESC
       LIMIT 30`,
      [periodA.from, periodA.to, periodB.from, hasSamePaceWindow ? clampedPaceEnd : periodB.to],
    ),
  ])

  const avgBillA = repA.bill_count > 0 ? round2(repA.final_payable / repA.bill_count) : 0
  const avgBillB = repB.bill_count > 0 ? round2(repB.final_payable / repB.bill_count) : 0
  const avgDailyRevA = round2(repA.final_payable / periodA.days)
  const avgDailyRevB = round2(repB.final_payable / periodB.days)

  const declining = medicineChanges.filter((m) => m.delta_rev < 0).sort((x, y) => x.delta_rev - y.delta_rev).slice(0, 6)
  const growing = medicineChanges.filter((m) => m.delta_rev > 0).sort((x, y) => y.delta_rev - x.delta_rev).slice(0, 6)

  const chartRows: Record<string, string | number>[] = [
    {
      period: periodB.from.slice(0, 7) === periodB.to.slice(0, 7) ? `Prior (${periodB.from.slice(0, 7)})` : 'Prior Period',
      revenue: repB.final_payable,
      profit: repB.daily_profit ?? 0,
      discount: repB.total_discount,
    },
  ]
  if (repBPace) {
    chartRows.push({
      period: `Prior Pace (${periodA.days}d)`,
      revenue: repBPace.final_payable,
      profit: repBPace.daily_profit ?? 0,
      discount: repBPace.total_discount,
    })
  }
  chartRows.push({
    period: periodA.from.slice(0, 7) === periodA.to.slice(0, 7) ? `Current (${periodA.from.slice(0, 7)})` : 'Current Period',
    revenue: repA.final_payable,
    profit: repA.daily_profit ?? 0,
    discount: repA.total_discount,
  })

  const visuals: AssistantVisual[] = [
    {
      id: `compare-${periodA.from}-${periodB.from}`,
      kind: 'bar_chart',
      title: 'Period Comparison — Revenue vs Profit',
      subtitle: repBPace
        ? `Includes ${periodA.days}-day equal-pace comparison (${periodB.from} to ${clampedPaceEnd})`
        : `${periodB.label} vs ${periodA.label}`,
      xKey: 'period',
      series: [
        { key: 'revenue', label: 'Net Revenue', color: '#2563EB', format: 'inr' },
        { key: 'profit', label: 'Profit', color: '#16A34A', format: 'inr' },
        { key: 'discount', label: 'Discounts', color: '#F59E0B', format: 'inr' },
      ],
      data: chartRows,
    },
  ]

  if (declining.length > 0 || growing.length > 0) {
    visuals.push({
      id: `movers-${periodA.from}-${periodB.from}`,
      kind: 'table',
      title: `Top Medicine Revenue Movers (${repBPace ? `${periodA.days}d equal-pace` : 'period-over-period'})`,
      columns: [
        { key: 'brand_name', label: 'Medicine', align: 'left', format: 'text' },
        { key: 'drug_type', label: 'Type', align: 'left', format: 'text' },
        { key: 'rev_b', label: 'Prior Rev', align: 'right', format: 'inr' },
        { key: 'rev_a', label: 'Current Rev', align: 'right', format: 'inr' },
        { key: 'delta_rev', label: 'Change', align: 'right', format: 'inr' },
      ],
      rows: [...declining.slice(0, 4), ...growing.slice(0, 4)].map((m) => ({
        brand_name: m.brand_name,
        drug_type: m.drug_type,
        rev_b: m.rev_b,
        rev_a: m.rev_a,
        delta_rev: m.delta_rev,
      })),
    })
  }

  return {
    data: {
      period_a: {
        ...periodA,
        bill_count: repA.bill_count,
        gross_sales: repA.gross_sales,
        total_discount: repA.total_discount,
        net_revenue: repA.final_payable,
        total_cogs: repA.total_cost,
        total_profit: repA.daily_profit,
        profit_margin_pct: repA.profit_margin_pct,
        avg_bill_value: avgBillA,
        avg_daily_revenue: avgDailyRevA,
        missing_cost_count: repA.missing_cost_count,
        by_drug_type: splitA.by_drug_type,
      },
      period_b_full: {
        ...periodB,
        bill_count: repB.bill_count,
        gross_sales: repB.gross_sales,
        total_discount: repB.total_discount,
        net_revenue: repB.final_payable,
        total_cogs: repB.total_cost,
        total_profit: repB.daily_profit,
        profit_margin_pct: repB.profit_margin_pct,
        avg_bill_value: avgBillB,
        avg_daily_revenue: avgDailyRevB,
        missing_cost_count: repB.missing_cost_count,
      },
      period_b_same_pace: repBPace
        ? {
            from: periodB.from,
            to: clampedPaceEnd,
            days: periodA.days,
            bill_count: repBPace.bill_count,
            gross_sales: repBPace.gross_sales,
            total_discount: repBPace.total_discount,
            net_revenue: repBPace.final_payable,
            total_cogs: repBPace.total_cost,
            total_profit: repBPace.daily_profit,
            profit_margin_pct: repBPace.profit_margin_pct,
            avg_bill_value: repBPace.bill_count > 0 ? round2(repBPace.final_payable / repBPace.bill_count) : 0,
            avg_daily_revenue: round2(repBPace.final_payable / periodA.days),
            by_drug_type: splitB.by_drug_type,
          }
        : null,
      changes_vs_full_period_b: {
        revenue_delta: round2(repA.final_payable - repB.final_payable),
        revenue_pct: pctChange(repA.final_payable, repB.final_payable),
        avg_daily_revenue_delta: round2(avgDailyRevA - avgDailyRevB),
        avg_daily_revenue_pct: pctChange(avgDailyRevA, avgDailyRevB),
        profit_delta:
          repA.daily_profit !== null && repB.daily_profit !== null
            ? round2(repA.daily_profit - repB.daily_profit)
            : null,
        profit_pct:
          repA.daily_profit !== null && repB.daily_profit !== null
            ? pctChange(repA.daily_profit, repB.daily_profit)
            : null,
        bill_count_delta: repA.bill_count - repB.bill_count,
        avg_bill_value_delta: round2(avgBillA - avgBillB),
        discount_delta: round2(repA.total_discount - repB.total_discount),
      },
      changes_vs_same_pace_b: repBPace
        ? {
            revenue_delta: round2(repA.final_payable - repBPace.final_payable),
            revenue_pct: pctChange(repA.final_payable, repBPace.final_payable),
            profit_delta:
              repA.daily_profit !== null && repBPace.daily_profit !== null
                ? round2(repA.daily_profit - repBPace.daily_profit)
                : null,
            profit_pct:
              repA.daily_profit !== null && repBPace.daily_profit !== null
                ? pctChange(repA.daily_profit, repBPace.daily_profit)
                : null,
            bill_count_delta: repA.bill_count - repBPace.bill_count,
            avg_bill_value_delta: round2(
              avgBillA - (repBPace.bill_count > 0 ? round2(repBPace.final_payable / repBPace.bill_count) : 0),
            ),
            discount_delta: round2(repA.total_discount - repBPace.total_discount),
          }
        : null,
      top_declining_medicines: declining,
      top_growing_medicines: growing,
    },
    visuals,
  }
}

export async function toolGetTopMedicinesPerformance(
  args: { metric?: string; preset?: string; from?: string; to?: string; drug_type?: string; limit?: number },
  isAdmin: boolean,
): Promise<AnalyticsToolResult> {
  const metric = ['profit', 'revenue', 'units', 'margin'].includes(args.metric || '')
    ? (args.metric as 'profit' | 'revenue' | 'units' | 'margin')
    : isAdmin
      ? 'profit'
      : 'units'

  if (!isAdmin && metric !== 'units') {
    return adminRestrictedResult(`Medicine ${metric} ranking`)
  }

  const range = resolveDateRange(args.preset, args.from, args.to, 'last_30_days')
  const drugType = args.drug_type === 'Ethical' || args.drug_type === 'Generic' ? args.drug_type : 'All'
  const limit = Math.min(Math.max(Math.round(Number(args.limit) || 10), 1), 25)

  const params: unknown[] = [range.from, range.to]
  let drugFilter = ''
  if (drugType !== 'All') {
    params.push(drugType)
    drugFilter = `AND m.drug_type = $${params.length}`
  }
  params.push(limit)
  const limitParam = `$${params.length}`

  const orderClause =
    metric === 'units'
      ? 'units_sold DESC, m.brand_name ASC'
      : metric === 'revenue'
        ? 'revenue DESC, units_sold DESC'
        : metric === 'margin'
          ? 'margin_pct DESC, profit DESC'
          : 'profit DESC, revenue DESC'

  const rows = await query<{
    medicine_id: number
    brand_name: string
    pack_size: string
    salt_composition: string
    drug_type: string
    units_sold: number
    bill_count: number
    on_hand: number
    revenue: number
    cogs: number
    profit: number
    margin_pct: number
    missing_cost_lines: number
  }>(
    `SELECT m.id AS medicine_id,
            m.brand_name,
            m.pack_size,
            m.salt_composition,
            m.drug_type,
            COALESCE(SUM(bi.quantity), 0)::int AS units_sold,
            COUNT(DISTINCT b.id)::int AS bill_count,
            COALESCE((
              SELECT SUM(sb.quantity)
              FROM stock_batches sb
              WHERE sb.medicine_id = m.id AND sb.expiry_date >= ${IST_TODAY_SQL}
            ), 0)::int AS on_hand,
            COALESCE(ROUND(SUM(bi.line_total), 2), 0)::float AS revenue,
            COALESCE(ROUND(SUM(bi.quantity * COALESCE(NULLIF(bi.purchase_price_at_sale, 0), bi.unit_purchase_cost, 0)), 2), 0)::float AS cogs,
            COALESCE(ROUND(SUM(bi.line_total) - SUM(bi.quantity * COALESCE(NULLIF(bi.purchase_price_at_sale, 0), bi.unit_purchase_cost, 0)), 2), 0)::float AS profit,
            CASE
              WHEN SUM(bi.line_total) > 0
              THEN ROUND(((SUM(bi.line_total) - SUM(bi.quantity * COALESCE(NULLIF(bi.purchase_price_at_sale, 0), bi.unit_purchase_cost, 0))) / SUM(bi.line_total)) * 100, 2)::float
              ELSE 0
            END AS margin_pct,
            COUNT(*) FILTER (WHERE COALESCE(NULLIF(bi.purchase_price_at_sale, 0), bi.unit_purchase_cost, 0) <= 0)::int AS missing_cost_lines
     FROM bill_items bi
     JOIN bills b ON b.id = bi.bill_id
     JOIN medicines m ON m.id = bi.medicine_id
     WHERE ${PAID_FILTER}
       AND b.created_at >= ($1::date)::timestamp AT TIME ZONE 'Asia/Kolkata'
       AND b.created_at < (($2::date + 1)::timestamp AT TIME ZONE 'Asia/Kolkata')
       ${drugFilter}
     GROUP BY m.id
     ${metric === 'margin' ? 'HAVING SUM(bi.quantity) >= 3' : ''}
     ORDER BY ${orderClause}
     LIMIT ${limitParam}`,
    params,
  )

  const sanitized = rows.map((r) =>
    isAdmin
      ? r
      : {
          medicine_id: r.medicine_id,
          brand_name: r.brand_name,
          pack_size: r.pack_size,
          salt_composition: r.salt_composition,
          drug_type: r.drug_type,
          units_sold: r.units_sold,
          bill_count: r.bill_count,
          on_hand: r.on_hand,
        },
  )

  const visuals: AssistantVisual[] = []
  if (sanitized.length > 0) {
    const topForChart = sanitized.slice(0, 8)
    const chartTitle =
      metric === 'profit'
        ? `Top Medicines by Profit (${range.label})`
        : metric === 'revenue'
          ? `Top Medicines by Revenue (${range.label})`
          : metric === 'margin'
            ? `Highest Margin Medicines (${range.label})`
            : `Top-Selling Medicines by Units (${range.label})`

    visuals.push({
      id: `top-meds-${metric}-${range.from}`,
      kind: 'bar_chart',
      title: chartTitle,
      xKey: 'name',
      series: isAdmin
        ? metric === 'units'
          ? [{ key: 'units_sold', label: 'Units Sold', color: '#2563EB', format: 'number' }]
          : [
              { key: 'profit', label: 'Profit', color: '#16A34A', format: 'inr' },
              { key: 'revenue', label: 'Revenue', color: '#2563EB', format: 'inr' },
            ]
        : [{ key: 'units_sold', label: 'Units Sold', color: '#2563EB', format: 'number' }],
      data: topForChart.map((r) => ({
        name: r.brand_name.length > 16 ? `${r.brand_name.slice(0, 15)}…` : r.brand_name,
        units_sold: r.units_sold,
        ...(isAdmin && 'profit' in r ? { profit: r.profit, revenue: r.revenue } : {}),
      })),
    })
  }

  return {
    data: {
      metric,
      period: range,
      drug_type: drugType,
      count: sanitized.length,
      medicines: sanitized,
    },
    visuals,
  }
}

export async function toolGetInventoryVelocityAndSlowMovers(
  args: { mode?: string; days_window?: number; limit?: number },
  isAdmin: boolean,
): Promise<AnalyticsToolResult> {
  const mode = args.mode === 'fastest' || args.mode === 'slow_or_dead' ? args.mode : 'both'
  const days = Math.min(Math.max(Math.round(Number(args.days_window) || (mode === 'slow_or_dead' ? 60 : 30)), 7), 365)
  const limit = Math.min(Math.max(Math.round(Number(args.limit) || 12), 1), 25)

  const fastest =
    mode === 'fastest' || mode === 'both'
      ? await query<{
          medicine_id: number
          brand_name: string
          pack_size: string
          drug_type: string
          units_sold: number
          units_per_day: number
          on_hand: number
          days_of_cover: number | null
          revenue: number
        }>(
          `SELECT m.id AS medicine_id,
                  m.brand_name,
                  m.pack_size,
                  m.drug_type,
                  SUM(bi.quantity)::int AS units_sold,
                  ROUND((SUM(bi.quantity)::numeric / $1::numeric), 2)::float AS units_per_day,
                  COALESCE((
                    SELECT SUM(sb.quantity) FROM stock_batches sb
                    WHERE sb.medicine_id = m.id AND sb.expiry_date >= ${IST_TODAY_SQL}
                  ), 0)::int AS on_hand,
                  CASE
                    WHEN SUM(bi.quantity) > 0 THEN ROUND((
                      COALESCE((SELECT SUM(sb.quantity) FROM stock_batches sb WHERE sb.medicine_id = m.id AND sb.expiry_date >= ${IST_TODAY_SQL}), 0)::numeric
                      / (SUM(bi.quantity)::numeric / $1::numeric)
                    ), 1)::float
                    ELSE NULL
                  END AS days_of_cover,
                  COALESCE(ROUND(SUM(bi.line_total), 2), 0)::float AS revenue
           FROM bill_items bi
           JOIN bills b ON b.id = bi.bill_id
           JOIN medicines m ON m.id = bi.medicine_id
           WHERE ${PAID_FILTER}
             AND b.created_at >= now() - ($1::int || ' days')::interval
           GROUP BY m.id
           ORDER BY units_sold DESC, m.brand_name ASC
           LIMIT $2`,
          [days, limit],
        )
      : []

  const slowMovers =
    mode === 'slow_or_dead' || mode === 'both'
      ? await query<{
          medicine_id: number
          brand_name: string
          pack_size: string
          drug_type: string
          on_hand: number
          stock_value_at_cost: number
          sold_in_window: number
          last_sold_date: string | null
          days_since_last_sale: number | null
          earliest_expiry: string | null
        }>(
          `WITH stock AS (
             SELECT sb.medicine_id,
                    SUM(sb.quantity) FILTER (WHERE sb.expiry_date >= ${IST_TODAY_SQL})::int AS on_hand,
                    COALESCE(ROUND(SUM(sb.quantity * COALESCE(NULLIF(sb.purchase_price, 0), 0)) FILTER (WHERE sb.expiry_date >= ${IST_TODAY_SQL}), 2), 0)::float AS stock_value_at_cost,
                    to_char(MIN(sb.expiry_date) FILTER (WHERE sb.quantity > 0 AND sb.expiry_date >= ${IST_TODAY_SQL}), 'YYYY-MM-DD') AS earliest_expiry
             FROM stock_batches sb
             GROUP BY sb.medicine_id
           ),
           sales AS (
             SELECT bi.medicine_id,
                    COALESCE(SUM(bi.quantity) FILTER (WHERE b.created_at >= now() - ($1::int || ' days')::interval), 0)::int AS sold_in_window,
                    MAX((b.created_at AT TIME ZONE 'Asia/Kolkata')::date) AS last_sold_date
             FROM bill_items bi
             JOIN bills b ON b.id = bi.bill_id
             WHERE ${PAID_FILTER}
             GROUP BY bi.medicine_id
           )
           SELECT m.id AS medicine_id,
                  m.brand_name,
                  m.pack_size,
                  m.drug_type,
                  st.on_hand,
                  st.stock_value_at_cost,
                  COALESCE(sa.sold_in_window, 0)::int AS sold_in_window,
                  to_char(sa.last_sold_date, 'YYYY-MM-DD') AS last_sold_date,
                  CASE WHEN sa.last_sold_date IS NOT NULL THEN (${IST_TODAY_SQL} - sa.last_sold_date)::int ELSE NULL END AS days_since_last_sale,
                  st.earliest_expiry
           FROM stock st
           JOIN medicines m ON m.id = st.medicine_id
           LEFT JOIN sales sa ON sa.medicine_id = m.id
           WHERE st.on_hand > 0
             AND COALESCE(sa.sold_in_window, 0) = 0
           ORDER BY COALESCE((${IST_TODAY_SQL} - sa.last_sold_date)::int, 9999) DESC, st.on_hand DESC, m.brand_name ASC
           LIMIT $2`,
          [days, limit],
        )
      : []

  const visuals: AssistantVisual[] = []
  if (mode === 'fastest' && fastest.length > 0) {
    visuals.push({
      id: `fastest-${days}`,
      kind: 'bar_chart',
      title: `Fastest-Selling Medicines (Last ${days} Days)`,
      xKey: 'name',
      series: [{ key: 'units_sold', label: 'Units Sold', color: '#0891B2', format: 'number' }],
      data: fastest.slice(0, 8).map((r) => ({
        name: r.brand_name.length > 16 ? `${r.brand_name.slice(0, 15)}…` : r.brand_name,
        units_sold: r.units_sold,
      })),
    })
  } else if (slowMovers.length > 0 && mode === 'slow_or_dead') {
    visuals.push({
      id: `slow-movers-${days}`,
      kind: 'table',
      title: `Slow / Unsold In-Stock Medicines (0 sales in last ${days} days)`,
      columns: [
        { key: 'brand_name', label: 'Medicine', align: 'left', format: 'text' },
        { key: 'on_hand', label: 'On Hand', align: 'right', format: 'number' },
        { key: 'last_sold_date', label: 'Last Sold', align: 'left', format: 'text' },
        { key: 'earliest_expiry', label: 'Earliest Expiry', align: 'left', format: 'text' },
        ...(isAdmin ? [{ key: 'stock_value_at_cost', label: 'Cost Value', align: 'right' as const, format: 'inr' as const }] : []),
      ],
      rows: slowMovers.map((r) => ({
        brand_name: `${r.brand_name} (${r.pack_size})`,
        on_hand: r.on_hand,
        last_sold_date: r.last_sold_date ?? 'Never sold',
        earliest_expiry: r.earliest_expiry ?? '—',
        ...(isAdmin ? { stock_value_at_cost: r.stock_value_at_cost } : {}),
      })),
    })
  }

  return {
    data: {
      days_window: days,
      fastest_selling: fastest.map((r) =>
        isAdmin
          ? r
          : {
              medicine_id: r.medicine_id,
              brand_name: r.brand_name,
              pack_size: r.pack_size,
              drug_type: r.drug_type,
              units_sold: r.units_sold,
              units_per_day: r.units_per_day,
              on_hand: r.on_hand,
              days_of_cover: r.days_of_cover,
            },
      ),
      not_sold_recently: slowMovers.map((r) =>
        isAdmin
          ? r
          : {
              medicine_id: r.medicine_id,
              brand_name: r.brand_name,
              pack_size: r.pack_size,
              drug_type: r.drug_type,
              on_hand: r.on_hand,
              sold_in_window: r.sold_in_window,
              last_sold_date: r.last_sold_date,
              days_since_last_sale: r.days_since_last_sale,
              earliest_expiry: r.earliest_expiry,
            },
      ),
    },
    visuals,
  }
}

export async function toolGetRestockRecommendations(args: { limit?: number }): Promise<AnalyticsToolResult> {
  const limit = Math.min(Math.max(Math.round(Number(args.limit) || 20), 1), 50)

  const rows = await query<{
    id: number
    brand_name: string
    pack_size: string
    drug_type: string
    on_hand: number
    min_stock_alert: number
    sold_30d: number
    wholesaler: string | null
  }>(
    `WITH stock AS (
       SELECT sb.medicine_id,
              COALESCE(SUM(sb.quantity) FILTER (WHERE sb.expiry_date >= ${IST_TODAY_SQL}), 0)::int AS on_hand
       FROM stock_batches sb
       GROUP BY sb.medicine_id
     ),
     sales_30d AS (
       SELECT bi.medicine_id,
              COALESCE(SUM(bi.quantity), 0)::int AS sold_30d
       FROM bill_items bi
       JOIN bills b ON b.id = bi.bill_id
       WHERE ${PAID_FILTER}
         AND b.created_at >= now() - interval '30 days'
       GROUP BY bi.medicine_id
     )
     SELECT m.id,
            m.brand_name,
            m.pack_size,
            m.drug_type,
            COALESCE(st.on_hand, 0)::int AS on_hand,
            m.min_stock_alert,
            COALESCE(s30.sold_30d, 0)::int AS sold_30d,
            COALESCE(w.name, NULLIF(trim(m.distributor_name), '')) AS wholesaler
     FROM medicines m
     LEFT JOIN stock st ON st.medicine_id = m.id
     LEFT JOIN sales_30d s30 ON s30.medicine_id = m.id
     LEFT JOIN wholesalers_companies w ON w.id = m.preferred_wholesaler_id
     WHERE COALESCE(st.on_hand, 0) < m.min_stock_alert
        OR (COALESCE(s30.sold_30d, 0) >= 15 AND COALESCE(st.on_hand, 0) < CEIL(s30.sold_30d / 3.0))
     ORDER BY (COALESCE(st.on_hand, 0) = 0) DESC,
              (COALESCE(st.on_hand, 0) < m.min_stock_alert) DESC,
              COALESCE(s30.sold_30d, 0) DESC,
              COALESCE(st.on_hand, 0) ASC
     LIMIT $1`,
    [limit],
  )

  const items = rows.map((r) => {
    const suggested_order_qty = Math.max(r.min_stock_alert * 2 - r.on_hand, r.sold_30d - r.on_hand, 0)
    const days_of_cover = r.sold_30d > 0 ? round2((r.on_hand / r.sold_30d) * 30) : null
    return {
      ...r,
      suggested_order_qty,
      days_of_cover,
      reason: r.on_hand === 0 ? 'OUT_OF_STOCK' : r.on_hand < r.min_stock_alert ? 'BELOW_MIN_STOCK' : 'LOW_DAYS_OF_COVER',
    }
  })

  const visuals: AssistantVisual[] = items.length
    ? [
        {
          id: 'restock-table',
          kind: 'table',
          title: `Restock Recommendations (${items.length} items)`,
          columns: [
            { key: 'brand_name', label: 'Medicine', align: 'left', format: 'text' },
            { key: 'on_hand', label: 'On Hand', align: 'right', format: 'number' },
            { key: 'min_stock_alert', label: 'Min Alert', align: 'right', format: 'number' },
            { key: 'sold_30d', label: 'Sold 30d', align: 'right', format: 'number' },
            { key: 'suggested_order_qty', label: 'Order Qty', align: 'right', format: 'number' },
            { key: 'wholesaler', label: 'Wholesaler', align: 'left', format: 'text' },
          ],
          rows: items.slice(0, 12).map((i) => ({
            brand_name: `${i.brand_name} (${i.pack_size})`,
            on_hand: i.on_hand,
            min_stock_alert: i.min_stock_alert,
            sold_30d: i.sold_30d,
            suggested_order_qty: i.suggested_order_qty,
            wholesaler: i.wholesaler ?? '—',
          })),
        },
      ]
    : []

  return {
    data: {
      total_items_needing_restock: items.length,
      out_of_stock_count: items.filter((i) => i.on_hand === 0).length,
      items,
    },
    visuals,
  }
}

export async function toolGetExpiryAlerts(
  args: { include_expired?: boolean; limit?: number },
  isAdmin: boolean,
): Promise<AnalyticsToolResult> {
  const includeExpired = args.include_expired !== false
  const limit = Math.min(Math.max(Math.round(Number(args.limit) || 25), 1), 50)

  const [counts, batches] = await Promise.all([
    getExpiringAlertCounts(),
    getExpiringBatches({ includeExpired, limit }),
  ])

  const totalValueAtRisk = isAdmin ? round2(batches.reduce((s, b) => s + Number(b.value_at_risk || 0), 0)) : null

  const sanitized = batches.map((b) => ({
    batch_id: b.batch_id,
    brand_name: b.brand_name,
    pack_size: b.pack_size,
    batch_number: b.batch_number,
    expiry_date: b.expiry_date,
    days_left: b.days_left,
    stock_qty: b.stock_qty,
    expiry_status: b.expiry_status,
    distributor_name: b.distributor_name,
    rack_no: b.rack_no,
    ...(isAdmin ? { value_at_risk: b.value_at_risk } : {}),
  }))

  const visuals: AssistantVisual[] = sanitized.length
    ? [
        {
          id: 'expiry-table',
          kind: 'table',
          title: `Expired & Expiring Batches (90-Day Window)`,
          subtitle: `${counts.expired_count} expired • ${counts.expiring_soon_count} expiring soon`,
          columns: [
            { key: 'brand_name', label: 'Medicine', align: 'left', format: 'text' },
            { key: 'batch_number', label: 'Batch', align: 'left', format: 'text' },
            { key: 'expiry_date', label: 'Expiry', align: 'left', format: 'text' },
            { key: 'days_left', label: 'Days Left', align: 'right', format: 'number' },
            { key: 'stock_qty', label: 'Qty', align: 'right', format: 'number' },
            ...(isAdmin ? [{ key: 'value_at_risk', label: 'Cost at Risk', align: 'right' as const, format: 'inr' as const }] : []),
          ],
          rows: sanitized.slice(0, 12).map((b) => ({
            brand_name: `${b.brand_name} (${b.pack_size})`,
            batch_number: b.batch_number,
            expiry_date: b.expiry_date,
            days_left: b.days_left,
            stock_qty: b.stock_qty,
            ...(isAdmin ? { value_at_risk: b.value_at_risk ?? 0 } : {}),
          })),
        },
      ]
    : []

  return {
    data: {
      counts,
      total_value_at_risk: totalValueAtRisk,
      batches: sanitized,
    },
    visuals,
  }
}

export async function toolGetMonthlySalesTrend(
  args: { months?: number },
  isAdmin: boolean,
): Promise<AnalyticsToolResult> {
  if (!isAdmin) return adminRestrictedResult('Monthly revenue and profit trend')

  const months = Math.min(Math.max(Math.round(Number(args.months) || 6), 2), 12)

  const rows = await query<{
    month_label: string
    month_key: string
    bill_count: number
    revenue: number
    discount_total: number
    cogs: number
    profit: number
  }>(
    `WITH bill_agg AS (
       SELECT date_trunc('month', b.created_at AT TIME ZONE 'Asia/Kolkata')::date AS m_start,
              COUNT(*)::int AS bill_count,
              COALESCE(ROUND(SUM(b.final_payable), 2), 0)::float AS revenue,
              COALESCE(ROUND(SUM(b.discount_total), 2), 0)::float AS discount_total
       FROM bills b
       WHERE ${PAID_FILTER}
         AND b.created_at >= (date_trunc('month', now() AT TIME ZONE 'Asia/Kolkata') - (($1::int - 1) || ' months')::interval) AT TIME ZONE 'Asia/Kolkata'
       GROUP BY 1
     ),
     cogs_agg AS (
       SELECT date_trunc('month', b.created_at AT TIME ZONE 'Asia/Kolkata')::date AS m_start,
              COALESCE(ROUND(SUM(bi.quantity * COALESCE(NULLIF(bi.purchase_price_at_sale, 0), bi.unit_purchase_cost, 0)), 2), 0)::float AS cogs
       FROM bill_items bi
       JOIN bills b ON b.id = bi.bill_id
       WHERE ${PAID_FILTER}
         AND b.created_at >= (date_trunc('month', now() AT TIME ZONE 'Asia/Kolkata') - (($1::int - 1) || ' months')::interval) AT TIME ZONE 'Asia/Kolkata'
       GROUP BY 1
     )
     SELECT to_char(ba.m_start, 'Mon YY') AS month_label,
            to_char(ba.m_start, 'YYYY-MM') AS month_key,
            ba.bill_count,
            ba.revenue,
            ba.discount_total,
            COALESCE(ca.cogs, 0)::float AS cogs,
            ROUND((ba.revenue - COALESCE(ca.cogs, 0))::numeric, 2)::float AS profit
     FROM bill_agg ba
     LEFT JOIN cogs_agg ca ON ca.m_start = ba.m_start
     ORDER BY ba.m_start ASC`,
    [months],
  )

  const enriched = rows.map((r) => ({
    ...r,
    margin_pct: r.revenue > 0 ? round2((r.profit / r.revenue) * 100) : 0,
  }))

  const visuals: AssistantVisual[] = enriched.length
    ? [
        {
          id: `monthly-trend-${months}`,
          kind: 'trend_chart',
          title: `Monthly Revenue & Profit Trend (Last ${enriched.length} Months)`,
          xKey: 'month_label',
          series: [
            { key: 'revenue', label: 'Net Revenue', color: '#2563EB', format: 'inr' },
            { key: 'profit', label: 'Profit', color: '#16A34A', format: 'inr' },
          ],
          data: enriched.map((r) => ({
            month_label: r.month_label,
            revenue: r.revenue,
            profit: r.profit,
          })),
        },
      ]
    : []

  return {
    data: { months_returned: enriched.length, trend: enriched },
    visuals,
  }
}

export async function toolGetBusinessOverviewSnapshot(isAdmin: boolean): Promise<AnalyticsToolResult> {
  if (!isAdmin) {
    const [restock, expiry, velocity] = await Promise.all([
      toolGetRestockRecommendations({ limit: 8 }),
      toolGetExpiryAlerts({ include_expired: true, limit: 8 }, false),
      toolGetInventoryVelocityAndSlowMovers({ mode: 'both', days_window: 30, limit: 5 }, false),
    ])
    return {
      data: {
        note: 'Cashier-level operational overview (profit & revenue analytics require Admin).',
        restock: restock.data,
        expiry: expiry.data,
        velocity: velocity.data,
      },
      visuals: [...restock.visuals, ...expiry.visuals],
    }
  }

  const [comparison, topProfit, restock, expiry, slowMovers] = await Promise.all([
    toolCompareSalesPeriods({ period_a_preset: 'this_month', period_b_preset: 'last_month' }, true),
    toolGetTopMedicinesPerformance({ metric: 'profit', preset: 'last_30_days', limit: 5 }, true),
    toolGetRestockRecommendations({ limit: 8 }),
    toolGetExpiryAlerts({ include_expired: true, limit: 8 }, true),
    toolGetInventoryVelocityAndSlowMovers({ mode: 'slow_or_dead', days_window: 60, limit: 5 }, true),
  ])

  return {
    data: {
      month_comparison: comparison.data,
      top_profit_medicines_30d: topProfit.data,
      restock_summary: {
        total_items_needing_restock: restock.data.total_items_needing_restock,
        out_of_stock_count: restock.data.out_of_stock_count,
        top_items: (restock.data.items as unknown[]).slice(0, 5),
      },
      expiry_summary: {
        counts: expiry.data.counts,
        total_value_at_risk: expiry.data.total_value_at_risk,
        top_batches: (expiry.data.batches as unknown[]).slice(0, 5),
      },
      slow_or_unsold_60d: slowMovers.data.not_sold_recently,
    },
    visuals: [...comparison.visuals.slice(0, 1), ...topProfit.visuals.slice(0, 1)],
  }
}

export async function executeAnalyticsTool(
  name: string,
  args: Record<string, unknown>,
  isAdmin: boolean,
): Promise<AnalyticsToolResult> {
  switch (name) {
    case 'get_sales_and_profit_summary':
      return toolGetSalesAndProfitSummary(args as Parameters<typeof toolGetSalesAndProfitSummary>[0], isAdmin)
    case 'compare_sales_periods':
      return toolCompareSalesPeriods(args as Parameters<typeof toolCompareSalesPeriods>[0], isAdmin)
    case 'get_top_medicines_performance':
      return toolGetTopMedicinesPerformance(args as Parameters<typeof toolGetTopMedicinesPerformance>[0], isAdmin)
    case 'get_inventory_velocity_and_slow_movers':
      return toolGetInventoryVelocityAndSlowMovers(
        args as Parameters<typeof toolGetInventoryVelocityAndSlowMovers>[0],
        isAdmin,
      )
    case 'get_restock_recommendations':
      return toolGetRestockRecommendations(args as Parameters<typeof toolGetRestockRecommendations>[0])
    case 'get_expiry_alerts':
      return toolGetExpiryAlerts(args as Parameters<typeof toolGetExpiryAlerts>[0], isAdmin)
    case 'get_monthly_sales_trend':
      return toolGetMonthlySalesTrend(args as Parameters<typeof toolGetMonthlySalesTrend>[0], isAdmin)
    case 'get_business_overview_snapshot':
      return toolGetBusinessOverviewSnapshot(isAdmin)
    default:
      return {
        data: { error: `Unknown read-only analytics tool: ${name}` },
        visuals: [],
      }
  }
}
