import type { Metadata } from 'next'
import { Badge, Card, inputClass, PageShell, td, th } from '@/components/pos-ui'
import { CouponsManager, GstSelect } from '@/components/pricing-forms'
import { isAdminRole } from '@/lib/cashiers'
import { listCoupons } from '@/lib/coupons'
import { query } from '@/lib/db'
import { getSession } from '@/lib/session'

export const metadata: Metadata = { title: 'Discount Coupons & GST' }
export const dynamic = 'force-dynamic'

export default async function PricingPage({ searchParams }: { searchParams: Promise<{ q?: string }> }) {
  const q = ((await searchParams).q ?? '').trim().slice(0, 60)
  const [session, coupons, meds] = await Promise.all([
    getSession(),
    listCoupons(false),
    query<{ id: number; product_code: string; brand_name: string; pack_size: string; drug_type: string; gst_rate: number }>(
      `SELECT id, product_code, brand_name, pack_size, drug_type, gst_rate::float AS gst_rate FROM medicines
       WHERE $1 = '' OR brand_name ILIKE '%' || $1 || '%' OR product_code ILIKE $1 || '%' ORDER BY brand_name LIMIT 30`,
      [q],
    ),
  ])
  const isAdmin = isAdminRole(session?.cashier.role)
  return (
    <PageShell
      title="Discount Coupons & GST"
      description="Create preset or custom % / flat coupons for instant selection at billing. GST is inclusive in MRP and recalculated automatically after discount."
    >
      <Card title="Discount coupons">
        <CouponsManager initialCoupons={coupons} isAdmin={isAdmin} />
      </Card>
      <Card
        title="GST rates by item"
        actions={
          <form action="/pricing" className="flex gap-1.5">
            <input name="q" defaultValue={q} placeholder="Search item" aria-label="Search item" className={`${inputClass} w-48`} />
            <button className="rounded bg-[#1E293B] px-3 text-xs font-medium text-white">Search</button>
          </form>
        }
      >
        <div className="overflow-x-auto">
          <table className="w-full border-collapse">
            <thead>
              <tr>
                <th className={th}>Code</th>
                <th className={th}>Item</th>
                <th className={th}>Type</th>
                <th className={th}>GST</th>
              </tr>
            </thead>
            <tbody>
              {meds.map((m) => (
                <tr key={m.id}>
                  <td className={`${td} font-mono text-[11px]`}>{m.product_code}</td>
                  <td className={td}><span className="font-semibold">{m.brand_name}</span> <span className="text-slate-500">{m.pack_size}</span></td>
                  <td className={td}><Badge tone={m.drug_type === 'Generic' ? 'red' : 'blue'}>{m.drug_type}</Badge></td>
                  <td className={td}><GstSelect medicineId={m.id} rate={m.gst_rate} disabled={!isAdmin} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>
    </PageShell>
  )
}
