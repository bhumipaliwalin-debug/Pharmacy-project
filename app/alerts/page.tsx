import type { Metadata } from 'next'
import { DashboardRefresh } from '@/components/dashboard-refresh'
import { GstSummarySection } from '@/components/gst-summary'
import { Badge, Card, PageShell, td, th } from '@/components/pos-ui'
import { isAdminRole } from '@/lib/cashiers'
import { query } from '@/lib/db'
import { formatExpiry, inr } from '@/lib/format'
import { getGstReport } from '@/lib/gst'
import { getSession } from '@/lib/session'

export const metadata: Metadata = { title: 'Restock, Expiry & GST Summary' }
export const dynamic = 'force-dynamic'

export default async function AlertsPage({
  searchParams,
}: {
  searchParams: Promise<{ from?: string; to?: string }>
}) {
  const sp = await searchParams
  const session = await getSession()
  const isAdmin = isAdminRole(session?.cashier.role)
  const [gstReport, lowStock, expiring] = await Promise.all([
    getGstReport(sp.from, sp.to, isAdmin),
    query<{ id: number; brand_name: string; pack_size: string; drug_type: string; on_hand: number; min_stock_alert: number; sold_30d: number; wholesaler: string | null; wholesaler_phone: string | null }>(`
      SELECT m.id, m.brand_name, m.pack_size, m.drug_type, m.min_stock_alert,
             COALESCE((SELECT SUM(quantity) FROM stock_batches s WHERE s.medicine_id = m.id AND s.expiry_date >= current_date), 0)::int AS on_hand,
             COALESCE((SELECT SUM(bi.quantity) FROM bill_items bi JOIN bills b ON b.id = bi.bill_id
                       WHERE bi.medicine_id = m.id AND b.status = 'Completed' AND b.created_at >= now() - interval '30 days'), 0)::int AS sold_30d,
             w.name AS wholesaler, w.phone AS wholesaler_phone
      FROM medicines m LEFT JOIN wholesalers_companies w ON w.id = m.preferred_wholesaler_id
      WHERE COALESCE((SELECT SUM(quantity) FROM stock_batches s WHERE s.medicine_id = m.id AND s.expiry_date >= current_date), 0) < m.min_stock_alert
      ORDER BY on_hand ASC, sold_30d DESC LIMIT 100`),
    query<{ id: number; brand_name: string; pack_size: string; batch_number: string; expiry_date: string; quantity: number; value: number; days: number; wholesaler: string | null }>(`
      SELECT s.id, m.brand_name, m.pack_size, s.batch_number, to_char(s.expiry_date, 'YYYY-MM-DD') AS expiry_date, s.quantity,
             (s.quantity * s.purchase_price)::float AS value, (s.expiry_date - current_date)::int AS days, w.name AS wholesaler
      FROM stock_batches s JOIN medicines m ON m.id = s.medicine_id LEFT JOIN wholesalers_companies w ON w.id = s.wholesaler_id
      WHERE s.quantity > 0 AND s.expiry_date < current_date + interval '90 days'
      ORDER BY s.expiry_date ASC LIMIT 150`),
  ])
  const expired = expiring.filter((e) => e.days < 0)
  const soon = expiring.filter((e) => e.days >= 0)
  const atRisk = expiring.reduce((a, e) => a + e.value, 0)

  return (
    <PageShell
      title="Restock, Expiry Alerts & GST Summary"
      description={`${lowStock.length} items below minimum • ${expired.length} expired batches • ${inr(atRisk)} stock value at risk`}
      actions={<DashboardRefresh events={['bills_updated', 'inventory_updated']} />}
    >
      <GstSummarySection report={gstReport} basePath="/alerts" isAdmin={isAdmin} />
      <div className="grid grid-cols-1 gap-3 xl:grid-cols-2">
        <Card title={`Restock needed (${lowStock.length})`}>
          <div className="max-h-[70vh] overflow-auto">
            <table className="w-full border-collapse">
              <thead className="sticky top-0">
                <tr>
                  <th className={th}>Item</th>
                  <th className={`${th} text-right`}>On hand</th>
                  <th className={`${th} text-right`}>Min</th>
                  <th className={`${th} text-right`}>Sold 30d</th>
                  <th className={`${th} text-right`}>Suggest</th>
                  <th className={th}>Wholesaler</th>
                </tr>
              </thead>
              <tbody>
                {lowStock.map((r) => {
                  const suggest = Math.max(r.min_stock_alert * 2 - r.on_hand, r.sold_30d - r.on_hand, 0)
                  return (
                    <tr key={r.id}>
                      <td className={td}>
                        <span className="font-semibold">{r.brand_name}</span> <span className="text-slate-500">{r.pack_size}</span>{' '}
                        <Badge tone={r.drug_type === 'Generic' ? 'red' : 'blue'}>{r.drug_type[0]}</Badge>
                      </td>
                      <td className={`${td} text-right tabular-nums`}>{r.on_hand === 0 ? <Badge tone="red">Out</Badge> : r.on_hand}</td>
                      <td className={`${td} text-right tabular-nums`}>{r.min_stock_alert}</td>
                      <td className={`${td} text-right tabular-nums`}>{r.sold_30d}</td>
                      <td className={`${td} text-right font-semibold tabular-nums`}>{suggest}</td>
                      <td className={td}>
                        {r.wholesaler ?? '-'}
                        {r.wholesaler_phone ? <a href={`tel:${r.wholesaler_phone}`} className="block text-[10px] text-[#2563EB] hover:underline">{r.wholesaler_phone}</a> : null}
                      </td>
                    </tr>
                  )
                })}
                {lowStock.length === 0 ? <tr><td colSpan={6} className={`${td} text-center text-slate-500`}>All items are above minimum stock.</td></tr> : null}
              </tbody>
            </table>
          </div>
        </Card>
        <Card title={`Expired & expiring within 90 days (${expiring.length})`}>
          <div className="max-h-[70vh] overflow-auto">
            <table className="w-full border-collapse">
              <thead className="sticky top-0">
                <tr>
                  <th className={th}>Item / batch</th>
                  <th className={th}>Expiry</th>
                  <th className={`${th} text-right`}>Qty</th>
                  <th className={`${th} text-right`}>Value</th>
                  <th className={th}>Return to</th>
                </tr>
              </thead>
              <tbody>
                {[...expired, ...soon].map((r) => (
                  <tr key={r.id} className={r.days < 0 ? 'bg-red-50/60' : undefined}>
                    <td className={td}>
                      <span className="font-semibold">{r.brand_name}</span> <span className="text-slate-500">{r.pack_size}</span>
                      <span className="block font-mono text-[10px] text-slate-500">{r.batch_number}</span>
                    </td>
                    <td className={td}>
                      {formatExpiry(r.expiry_date)}{' '}
                      {r.days < 0 ? <Badge tone="red">Expired</Badge> : r.days <= 30 ? <Badge tone="amber">{r.days}d</Badge> : <Badge>{r.days}d</Badge>}
                    </td>
                    <td className={`${td} text-right tabular-nums`}>{r.quantity}</td>
                    <td className={`${td} text-right tabular-nums`}>{inr(r.value)}</td>
                    <td className={td}>{r.wholesaler ?? '-'}</td>
                  </tr>
                ))}
                {expiring.length === 0 ? <tr><td colSpan={5} className={`${td} text-center text-slate-500`}>No batches expiring soon.</td></tr> : null}
              </tbody>
            </table>
          </div>
        </Card>
      </div>
    </PageShell>
  )
}
