import type { Metadata } from 'next'
import { DashboardRefresh } from '@/components/dashboard-refresh'
import { SaltText } from '@/components/medicine-name'
import { Card, PageShell } from '@/components/pos-ui'
import { StockRegister } from '@/components/stock-register'
import { query } from '@/lib/db'
import { inr } from '@/lib/format'
import { searchStockDirect } from '@/lib/stock'

export const metadata: Metadata = { title: 'Stock & Most-Sold' }
export const dynamic = 'force-dynamic'

export default async function StockPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string; type?: string; page?: string }>
}) {
  const sp = await searchParams
  const q = (sp.q ?? '').trim().slice(0, 60)
  const type = sp.type === 'Ethical' || sp.type === 'Generic' ? sp.type : ''
  const page = Math.max(1, Number(sp.page) || 1)

  const [mostSold, stock, totals] = await Promise.all([
    query<{ id: number; brand_name: string; salt_composition: string | null; pack_size: string; drug_type: string; qty: number; revenue: number }>(`
      SELECT m.id, m.brand_name, m.salt_composition, m.pack_size, m.drug_type, SUM(bi.quantity)::int AS qty, SUM(bi.line_total)::float AS revenue
      FROM bill_items bi JOIN bills b ON b.id = bi.bill_id JOIN medicines m ON m.id = bi.medicine_id
      WHERE b.status IN ('Billed', 'Completed') AND b.created_at >= now() - interval '90 days'
      GROUP BY m.id ORDER BY qty DESC LIMIT 15`),
    searchStockDirect({ q, type, page, pageSize: 25 }),
    query<{ skus: number; units: number; value: number }>(`
      SELECT COUNT(DISTINCT medicine_id)::int AS skus, COALESCE(SUM(quantity), 0)::int AS units, COALESCE(SUM(quantity * purchase_price), 0)::float AS value
      FROM stock_batches WHERE quantity > 0 AND expiry_date >= current_date`),
  ])
  const maxQty = mostSold[0]?.qty ?? 1
  const t = totals[0]

  return (
    <PageShell
      title="Stock & Most-Sold"
      description={`${t.skus} SKUs in stock • ${t.units.toLocaleString('en-IN')} units • ${inr(t.value)} at cost`}
      actions={<DashboardRefresh events={['bills_updated', 'inventory_updated']} />}
    >
      <div className="grid grid-cols-1 gap-3 xl:grid-cols-3">
        <Card title="Most sold — last 90 days" className="xl:col-span-1">
          <ol className="flex flex-col gap-1.5">
            {mostSold.map((m, i) => (
              <li key={m.id} className="flex flex-col gap-0.5">
                <div className="flex items-start justify-between gap-2 text-xs">
                  <span className="min-w-0 flex-1">
                    <span className="block truncate">
                      <span className="mr-1 text-slate-400 tabular-nums">{i + 1}.</span>
                      <span className="font-semibold">{m.brand_name}</span> <span className="text-slate-500">{m.pack_size}</span>
                    </span>
                    <SaltText salt={m.salt_composition} />
                  </span>
                  <span className="shrink-0 tabular-nums text-slate-600">{m.qty} units</span>
                </div>
                <div className="h-1.5 rounded bg-slate-100">
                  <div className={`h-1.5 rounded ${m.drug_type === 'Generic' ? 'bg-[#DC2626]' : 'bg-[#2563EB]'}`} style={{ width: `${(m.qty / maxQty) * 100}%` }} />
                </div>
              </li>
            ))}
          </ol>
          <p className="mt-3 flex gap-3 text-[10px] text-slate-500">
            <span className="flex items-center gap-1"><span className="size-2 rounded-sm bg-[#2563EB]" /> Ethical</span>
            <span className="flex items-center gap-1"><span className="size-2 rounded-sm bg-[#DC2626]" /> Generic</span>
          </p>
        </Card>
        <StockRegister
          initialRows={stock.rows}
          initialHasNext={stock.hasNext}
          initialQ={q}
          initialType={type}
          initialPage={page}
        />
      </div>
    </PageShell>
  )
}
