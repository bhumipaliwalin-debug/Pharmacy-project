import type { Metadata } from 'next'
import { BillsBrowser } from '@/components/bills-browser'
import { PageShell } from '@/components/pos-ui'
import { searchBills } from '@/lib/bills'

export const metadata: Metadata = { title: 'Previous Bills' }
export const dynamic = 'force-dynamic'

const STATUSES = ['Billed', 'Completed', 'Open']
const METHODS = ['Cash', 'UPI', 'Paytm', 'Card', 'Wallet', 'Split']

export default async function BillsPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string; status?: string; method?: string; page?: string }>
}) {
  const sp = await searchParams
  const q = (sp.q ?? '').trim().slice(0, 60)
  const status = STATUSES.includes(sp.status ?? '') ? sp.status! : ''
  const method = METHODS.includes(sp.method ?? '') ? sp.method! : ''
  const page = Math.max(1, Number(sp.page) || 1)

  const { rows, hasNext, total } = await searchBills({ q, status, method, page, pageSize: 50 })

  return (
    <PageShell
      title="Previous Bills"
      description="Search by patient name, phone number, bill no., or cashier. Press Ctrl+F or / to search, Esc to clear. Historical bills are read-only."
    >
      <BillsBrowser
        initialRows={rows}
        initialHasNext={hasNext}
        initialTotal={total}
        initialQ={q}
        initialStatus={status}
        initialMethod={method}
        initialPage={page}
      />
    </PageShell>
  )
}
