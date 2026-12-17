import Link from 'next/link'
import { AlertTriangle, IndianRupee, TrendingUp } from 'lucide-react'
import { formatPaymentMode, inr } from '@/lib/format'
import type { GstReport } from '@/lib/gst'
import { cn } from '@/lib/utils'
import { Card, inputClass, td, th } from './pos-ui'

export function GstSummarySection({
  report,
  basePath,
  isAdmin = false,
}: {
  report: GstReport
  basePath: string
  isAdmin?: boolean
}) {
  const drawerMap = new Map(report.payment_drawer.map((d) => [formatPaymentMode(d.mode), d.amount]))
  const coreModes = ['Cash', 'Card', 'Paytm'].map((m) => ({ mode: m, amount: drawerMap.get(m) ?? 0 }))
  const extraModes = report.payment_drawer
    .map((d) => ({ mode: formatPaymentMode(d.mode), amount: d.amount }))
    .filter((d) => !['Cash', 'Card', 'Paytm'].includes(d.mode) && d.amount > 0)

  const isToday = report.from === report.today && report.to === report.today
  const isYesterday = report.from === report.yesterday && report.to === report.yesterday

  return (
    <div className="flex flex-col gap-3">
      {/* Top KPI Cards: Total Money (all users) & Daily Profit (Megh / Admin only) */}
      <div className={cn('grid grid-cols-1 gap-3', isAdmin ? 'md:grid-cols-2' : 'md:grid-cols-1')}>
        <section className="rounded-md border border-[#CBD5E1] bg-white p-3.5" aria-label="Total Money">
          <div className="flex items-start justify-between gap-2">
            <div>
              <p className="flex items-center gap-1.5 text-[11px] font-semibold tracking-wide text-slate-500 uppercase">
                <IndianRupee className="size-3.5 text-[#2563EB]" /> Total Money (After Discount)
              </p>
              <p className="mt-1 text-2xl font-bold text-slate-900 tabular-nums">{inr(report.final_payable)}</p>
            </div>
            <div className="text-right text-[11px] text-slate-500">
              <p>{report.bill_count} finalized bill(s)</p>
              <p className="text-green-700">Discounts: -{inr(report.total_discount)}</p>
            </div>
          </div>
          <div className="mt-2.5 flex flex-wrap gap-2 border-t border-slate-100 pt-2 text-[11px]">
            {[...coreModes, ...extraModes].map((d) => (
              <span
                key={d.mode}
                className="inline-flex items-center gap-1 rounded bg-slate-100 px-2 py-0.5 font-medium text-slate-700 tabular-nums"
              >
                <span className="text-slate-500">{d.mode}:</span>
                <span className="font-semibold text-slate-900">{inr(d.amount)}</span>
              </span>
            ))}
          </div>
        </section>

        {isAdmin && report.daily_profit !== null ? (
          <section className="rounded-md border border-[#CBD5E1] bg-white p-3.5" aria-label="Daily Profit">
            <div className="flex items-start justify-between gap-2">
              <div>
                <p className="flex items-center gap-1.5 text-[11px] font-semibold tracking-wide text-slate-500 uppercase">
                  <TrendingUp className="size-3.5 text-green-600" /> Daily Profit (After Discount)
                </p>
                <p
                  className={cn(
                    'mt-1 text-2xl font-bold tabular-nums',
                    report.daily_profit >= 0 ? 'text-green-700' : 'text-[#DC2626]',
                  )}
                >
                  {inr(report.daily_profit)}
                </p>
              </div>
              <div className="text-right text-[11px]">
                <span className="inline-flex items-center rounded bg-green-100 px-2 py-0.5 font-bold text-green-800 tabular-nums">
                  Margin: {(report.profit_margin_pct ?? 0).toFixed(1)}%
                </span>
                <p className="mt-1 text-slate-500 tabular-nums">COGS: {inr(report.total_cost ?? 0)}</p>
              </div>
            </div>
            {report.missing_cost_count > 0 ? (
              <p
                title="Some items are missing purchase price—profit may be overstated."
                className="mt-2.5 flex items-center gap-1.5 border-t border-slate-100 pt-2 text-[11px] text-amber-700"
              >
                <AlertTriangle className="size-3.5 shrink-0" />
                Some items are missing purchase price—profit may be overstated.
              </p>
            ) : (
              <p className="mt-2.5 border-t border-slate-100 pt-2 text-[11px] text-slate-500">
                Computed from snapshotted purchase cost at sale (PSOs excluded until delivered).
              </p>
            )}
          </section>
        ) : null}
      </div>

      {/* GST Summary & Slab-wise GST Table */}
      <Card
        title="GST Summary & Slab Breakdown (Finalized Bills)"
        actions={
          <form action={basePath} className="flex flex-wrap items-center gap-1.5 text-xs">
            <Link
              href={basePath}
              className={cn(
                'inline-flex h-7 items-center rounded border px-2.5 text-[11px] font-medium',
                isToday ? 'border-[#1E293B] bg-[#1E293B] text-white' : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50',
              )}
            >
              Today
            </Link>
            <Link
              href={`${basePath}?from=${report.yesterday}&to=${report.yesterday}`}
              className={cn(
                'inline-flex h-7 items-center rounded border px-2.5 text-[11px] font-medium',
                isYesterday ? 'border-[#1E293B] bg-[#1E293B] text-white' : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50',
              )}
            >
              Yesterday
            </Link>
            <label className="flex items-center gap-1 text-[11px] text-slate-600">
              From
              <input type="date" name="from" defaultValue={report.from} className={`${inputClass} h-7 w-32`} />
            </label>
            <label className="flex items-center gap-1 text-[11px] text-slate-600">
              To
              <input type="date" name="to" defaultValue={report.to} className={`${inputClass} h-7 w-32`} />
            </label>
            <button type="submit" className="h-7 rounded bg-[#1E293B] px-2.5 text-[11px] font-medium text-white hover:bg-[#0F172A]">
              Apply
            </button>
          </form>
        }
      >
        <div className="flex flex-col gap-3">
          <div className="grid grid-cols-2 gap-2 md:grid-cols-4 xl:grid-cols-7">
            <StatBox label="Finalized Bills" value={String(report.bill_count)} />
            <StatBox label="Gross Subtotal" value={inr(report.gross_sales)} />
            <StatBox label="Total Discount" value={`-${inr(report.total_discount)}`} tone="green" />
            <StatBox label="Total Taxable Sales" value={inr(report.taxable_amount)} />
            <StatBox label="CGST Collected" value={inr(report.cgst_amount)} tone="blue" />
            <StatBox label="SGST Collected" value={inr(report.sgst_amount)} tone="blue" />
            <StatBox label="Total GST Collected" value={inr(report.total_gst)} tone="red" />
          </div>

          <div className="overflow-x-auto">
            <table className="w-full border-collapse">
              <thead>
                <tr>
                  <th className={th}>GST Slab</th>
                  <th className={`${th} text-right`}>Taxable Value</th>
                  <th className={`${th} text-right`}>CGST</th>
                  <th className={`${th} text-right`}>SGST</th>
                  <th className={`${th} text-right`}>Total Tax</th>
                  <th className={`${th} text-right`}>Post-Discount Sales</th>
                </tr>
              </thead>
              <tbody>
                {report.slabs.map((s) => (
                  <tr key={s.gst_rate} className="hover:bg-slate-50">
                    <td className={`${td} font-semibold`}>{s.gst_rate}%</td>
                    <td className={`${td} text-right tabular-nums`}>{inr(s.taxable_amount)}</td>
                    <td className={`${td} text-right tabular-nums`}>{inr(s.cgst_amount)}</td>
                    <td className={`${td} text-right tabular-nums`}>{inr(s.sgst_amount)}</td>
                    <td className={`${td} text-right font-semibold tabular-nums`}>{inr(s.total_gst)}</td>
                    <td className={`${td} text-right tabular-nums`}>{inr(s.line_total)}</td>
                  </tr>
                ))}
                <tr className="bg-slate-50 font-semibold">
                  <td className={td}>Total ({report.from === report.to ? report.from : `${report.from} → ${report.to}`})</td>
                  <td className={`${td} text-right tabular-nums`}>{inr(report.taxable_amount)}</td>
                  <td className={`${td} text-right tabular-nums`}>{inr(report.cgst_amount)}</td>
                  <td className={`${td} text-right tabular-nums`}>{inr(report.sgst_amount)}</td>
                  <td className={`${td} text-right tabular-nums text-[#DC2626]`}>{inr(report.total_gst)}</td>
                  <td className={`${td} text-right tabular-nums`}>{inr(report.final_payable)}</td>
                </tr>
              </tbody>
            </table>
          </div>
        </div>
      </Card>
    </div>
  )
}

function StatBox({
  label,
  value,
  tone,
}: {
  label: string
  value: string
  tone?: 'green' | 'blue' | 'red'
}) {
  const color =
    tone === 'green' ? 'text-green-700' : tone === 'blue' ? 'text-[#2563EB]' : tone === 'red' ? 'text-[#DC2626]' : 'text-slate-900'
  return (
    <div className="rounded border border-slate-200 bg-slate-50/60 p-2.5">
      <p className="text-[10px] font-semibold tracking-wide text-slate-500 uppercase">{label}</p>
      <p className={`mt-0.5 text-sm font-bold tabular-nums ${color}`}>{value}</p>
    </div>
  )
}
