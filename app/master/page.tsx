import type { Metadata } from 'next'
import { DashboardRefresh } from '@/components/dashboard-refresh'
import { PartyForm, PatientsManager, type MasterPatient } from '@/components/master-forms'
import { ExpiringHeaderBadge, MasterStockWorkspace } from '@/components/master-inventory-table'
import { Badge, Card, PageShell, td, th } from '@/components/pos-ui'
import { query } from '@/lib/db'
import { getExpiringAlertCounts, getExpiringBatches } from '@/lib/expiry-alerts'
import { getRecentMasterInventory, searchDistributors } from '@/lib/inventory-entry'

export const metadata: Metadata = { title: 'Wholesalers & Master Data' }
export const dynamic = 'force-dynamic'

export default async function MasterPage({
  searchParams,
}: {
  searchParams: Promise<{ tab?: string }>
}) {
  const sp = await searchParams
  const initialTab = sp.tab === 'expiring' ? 'expiring' : 'all'
  const [parties, customers, counts, recentInventory, expiringRows, alertCounts, distributors] = await Promise.all([
    query<{ id: number; name: string; entity_type: string; gstin: string | null; phone: string | null; items: number }>(`
      SELECT w.id, w.name, w.entity_type, w.gstin, w.phone,
             (SELECT COUNT(*) FROM medicines m WHERE m.company_id = w.id OR m.preferred_wholesaler_id = w.id)::int AS items
      FROM wholesalers_companies w ORDER BY w.entity_type DESC, w.name`),
    query<MasterPatient>(`
      SELECT c.id, c.patient_code, c.name, c.phone, c.address, c.customer_tier, c.wallet_cash::float AS wallet_cash,
             (SELECT COUNT(*) FROM bills b WHERE b.customer_id = c.id)::int AS bills
      FROM customers c ORDER BY bills DESC, c.id DESC LIMIT 50`),
    query<{ medicines: number; customers: number }>('SELECT (SELECT COUNT(*) FROM medicines)::int AS medicines, (SELECT COUNT(*) FROM customers)::int AS customers'),
    getRecentMasterInventory({ page: 1, pageSize: 25 }),
    getExpiringBatches({ includeExpired: true, limit: 50 }),
    getExpiringAlertCounts(),
    searchDistributors(''),
  ])
  return (
    <PageShell
      title="Wholesalers & Master Data"
      description={`${counts[0].medicines} medicines • ${parties.length} companies & wholesalers • ${counts[0].customers} patients`}
      actions={
        <div className="flex flex-wrap items-center gap-2">
          <ExpiringHeaderBadge initialCounts={alertCounts} />
          <DashboardRefresh events={['patients_updated', 'inventory_updated', 'bills_updated']} />
        </div>
      }
    >
      <MasterStockWorkspace
        initialRows={recentInventory.rows}
        initialHasNext={recentInventory.hasNext}
        initialExpiringRows={expiringRows}
        initialAlertCounts={alertCounts}
        initialDistributors={distributors}
        initialTab={initialTab}
      />
      <div className="grid grid-cols-1 gap-3 xl:grid-cols-3">
        <Card title="Companies & wholesalers" className="xl:col-span-2">
          <div className="max-h-96 overflow-auto">
            <table className="w-full border-collapse">
              <thead className="sticky top-0">
                <tr>
                  <th className={th}>Name</th>
                  <th className={th}>Type</th>
                  <th className={th}>GSTIN</th>
                  <th className={th}>Phone</th>
                  <th className={`${th} text-right`}>Items</th>
                </tr>
              </thead>
              <tbody>
                {parties.map((p) => (
                  <tr key={p.id}>
                    <td className={`${td} font-medium`}>{p.name}</td>
                    <td className={td}><Badge tone={p.entity_type.startsWith('Whole') ? 'green' : 'slate'}>{p.entity_type.split('/')[0]}</Badge></td>
                    <td className={`${td} font-mono text-[11px]`}>{p.gstin ?? '-'}</td>
                    <td className={td}>{p.phone ?? '-'}</td>
                    <td className={`${td} text-right tabular-nums`}>{p.items}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
        <Card title="Add company / wholesaler">
          <PartyForm />
        </Card>
      </div>
      <PatientsManager customers={customers} />
    </PageShell>
  )
}
