import type { Metadata } from 'next'
import { DashboardRefresh } from '@/components/dashboard-refresh'
import { GstSummarySection } from '@/components/gst-summary'
import { Card, PageShell, td, th } from '@/components/pos-ui'
import { DailyTrendChart, MonthlyRevenueChart, PaymentSplitChart } from '@/components/sales-charts'
import { isAdminRole } from '@/lib/cashiers'
import { query } from '@/lib/db'
import { inr } from '@/lib/format'
import { getGstReport } from '@/lib/gst'
import { getSession } from '@/lib/session'

export const metadata: Metadata = { title: 'Sales Dashboard' }
export const dynamic = 'force-dynamic'

const PAID = "status IN ('Billed', 'Completed')"

export default async function SalesPage({
  searchParams,
}: {
  searchParams: Promise<{ from?: string; to?: string }>
}) {
  const sp = await searchParams
  const session = await getSession()
  if (!isAdminRole(session?.cashier.role)) {
    return (
      <PageShell title="Sales Dashboard" description="Profit & revenue analytics are restricted to Admin.">
        <Card title="Admin access required">
          <p className="text-xs text-slate-600">
            Active user: <span className="font-semibold text-slate-900">{session?.cashier.name ?? 'Cashier'}</span> (Cashier). Switch to{' '}
            <span className="font-semibold text-slate-900">Megh (Admin)</span> from the top header to view sales and profit analytics.
          </p>
        </Card>
      </PageShell>
    )
  }

  const [gstReport, kpiRows, monthly, daily, payments, cashiers] = await Promise.all([
    getGstReport(sp.from, sp.to, true),
    query<{ today: number; today_bills: number; month: number; month_bills: number; year: number; year_bills: number; savings: number; generic_share: number }>(`
      SELECT
        COALESCE(ROUND(SUM(GREATEST(0, subtotal - discount_total)) FILTER (WHERE created_at >= date_trunc('day', now() AT TIME ZONE 'Asia/Kolkata') AT TIME ZONE 'Asia/Kolkata'), 2), 0)::float AS today,
        COUNT(*) FILTER (WHERE created_at >= date_trunc('day', now() AT TIME ZONE 'Asia/Kolkata') AT TIME ZONE 'Asia/Kolkata')::int AS today_bills,
        COALESCE(ROUND(SUM(GREATEST(0, subtotal - discount_total)) FILTER (WHERE created_at >= date_trunc('month', now() AT TIME ZONE 'Asia/Kolkata') AT TIME ZONE 'Asia/Kolkata'), 2), 0)::float AS month,
        COUNT(*) FILTER (WHERE created_at >= date_trunc('month', now() AT TIME ZONE 'Asia/Kolkata') AT TIME ZONE 'Asia/Kolkata')::int AS month_bills,
        COALESCE(ROUND(SUM(GREATEST(0, subtotal - discount_total)), 2), 0)::float AS year,
        COUNT(*)::int AS year_bills,
        COALESCE(ROUND(SUM(generic_savings), 2), 0)::float AS savings,
        COALESCE((SELECT SUM(bi.line_total) FILTER (WHERE bi.selected_type = 'Generic') / NULLIF(SUM(bi.line_total), 0) * 100
                  FROM bill_items bi JOIN bills b2 ON b2.id = bi.bill_id WHERE b2.${PAID} AND b2.created_at >= now() - interval '12 months'), 0)::float AS generic_share
      FROM bills WHERE ${PAID} AND created_at >= now() - interval '12 months'`),
    query<{ month: string; ethical: number; generic: number }>(`
      SELECT to_char(date_trunc('month', b.created_at), 'Mon YY') AS month,
             COALESCE(SUM(bi.line_total) FILTER (WHERE bi.selected_type = 'Ethical'), 0)::float AS ethical,
             COALESCE(SUM(bi.line_total) FILTER (WHERE bi.selected_type = 'Generic'), 0)::float AS generic
      FROM bills b JOIN bill_items bi ON bi.bill_id = b.id
      WHERE b.${PAID} AND b.created_at >= date_trunc('month', now()) - interval '11 months'
      GROUP BY date_trunc('month', b.created_at) ORDER BY date_trunc('month', b.created_at)`),
    query<{ day: string; revenue: number; bills: number }>(`
      SELECT to_char(d, 'DD Mon') AS day, COALESCE(SUM(b.grand_total), 0)::float AS revenue, COUNT(b.id)::int AS bills
      FROM generate_series(date_trunc('day', now()) - interval '29 days', date_trunc('day', now()), interval '1 day') d
      LEFT JOIN bills b ON b.${PAID} AND date_trunc('day', b.created_at) = d
      GROUP BY d ORDER BY d`),
    query<{ method: string; total: number }>(`
      SELECT payment_method AS method, SUM(grand_total)::float AS total FROM bills
      WHERE ${PAID} AND created_at >= now() - interval '12 months' GROUP BY payment_method ORDER BY total DESC`),
    query<{ name: string; role: string; bills: number; revenue: number; savings: number }>(`
      SELECT u.name, u.role, COUNT(b.id)::int AS bills, COALESCE(SUM(b.grand_total), 0)::float AS revenue, COALESCE(SUM(b.generic_savings), 0)::float AS savings
      FROM users_cashiers u LEFT JOIN bills b ON b.cashier_id = u.id AND b.${PAID} AND b.created_at >= date_trunc('month', now())
      WHERE u.is_active = true OR b.id IS NOT NULL
      GROUP BY u.id ORDER BY revenue DESC`),
  ])
  const k = kpiRows[0]

  return (
    <PageShell
      title="Sales Dashboard"
      description="Completed bills across the last 12 months for Udaipur branch."
      actions={<DashboardRefresh events={['bills_updated', 'pso_updated']} />}
    >
      <div className="grid grid-cols-2 gap-2 md:grid-cols-3 xl:grid-cols-6">
        <Kpi label="Today" value={inr(k.today)} sub={`${k.today_bills} bills`} />
        <Kpi label="This month" value={inr(k.month)} sub={`${k.month_bills} bills`} />
        <Kpi label="Last 12 months" value={inr(k.year)} sub={`${k.year_bills.toLocaleString('en-IN')} bills`} />
        <Kpi label="Avg bill value" value={inr(k.year_bills ? k.year / k.year_bills : 0)} sub="12-month average" />
        <Kpi label="Generic share" value={`${k.generic_share.toFixed(1)}%`} sub="of item revenue" accent />
        <Kpi label="Patient savings" value={inr(k.savings)} sub="via generic switches" accent />
      </div>
      <GstSummarySection report={gstReport} basePath="/sales" isAdmin />
      <div className="grid grid-cols-1 gap-3 xl:grid-cols-3">
        <Card title="Monthly revenue — Ethical vs Generic" className="xl:col-span-2">
          <MonthlyRevenueChart data={monthly} />
        </Card>
        <Card title="Payment methods">
          <PaymentSplitChart data={payments} />
        </Card>
      </div>
      <div className="grid grid-cols-1 gap-3 xl:grid-cols-3">
        <Card title="Daily revenue — last 30 days" className="xl:col-span-2">
          <DailyTrendChart data={daily} />
        </Card>
        <Card title="Cashier performance (this month)">
          <table className="w-full border-collapse">
            <thead>
              <tr>
                <th className={th}>Cashier</th>
                <th className={`${th} text-right`}>Bills</th>
                <th className={`${th} text-right`}>Revenue</th>
              </tr>
            </thead>
            <tbody>
              {cashiers.map((c) => (
                <tr key={c.name}>
                  <td className={td}>
                    <span className="font-medium">{c.name}</span> <span className="text-[10px] text-slate-500">{c.role}</span>
                  </td>
                  <td className={`${td} text-right tabular-nums`}>{c.bills}</td>
                  <td className={`${td} text-right tabular-nums`}>{inr(c.revenue)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
      </div>
    </PageShell>
  )
}

function Kpi({ label, value, sub, accent }: { label: string; value: string; sub: string; accent?: boolean }) {
  return (
    <div className="rounded-md border border-[#CBD5E1] bg-white p-3">
      <p className="text-[10px] font-semibold tracking-wide text-slate-500 uppercase">{label}</p>
      <p className={`mt-1 text-lg font-bold tabular-nums ${accent ? 'text-[#DC2626]' : 'text-slate-900'}`}>{value}</p>
      <p className="text-[11px] text-slate-500">{sub}</p>
    </div>
  )
}
