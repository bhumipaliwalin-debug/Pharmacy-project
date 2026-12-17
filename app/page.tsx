import { PosScreen } from '@/components/pos/pos-screen'
import type { Customer } from '@/components/pos/types'
import { isAdminRole } from '@/lib/cashiers'
import { listCoupons } from '@/lib/coupons'
import { query } from '@/lib/db'
import type { PricingRule } from '@/lib/pricing'
import { listPendingPsos } from '@/lib/pso'
import { getSession, listCashiers } from '@/lib/session'

export const dynamic = 'force-dynamic'

export default async function PosPage({
  searchParams,
}: {
  searchParams: Promise<{ loadBill?: string }>
}) {
  const sp = await searchParams
  const loadBill = Number(sp.loadBill)
  const initialLoadBillId = Number.isInteger(loadBill) && loadBill > 0 ? loadBill : null

  let session = null
  let cashiers: Awaited<ReturnType<typeof listCashiers>> = []
  let rules: PricingRule[] = []
  let coupons: Awaited<ReturnType<typeof listCoupons>> = []
  let walkInRows: Customer[] = []
  let initialPsos: Awaited<ReturnType<typeof listPendingPsos>> = []

  try {
    ;[session, cashiers, rules, coupons, walkInRows, initialPsos] = await Promise.all([
      getSession(),
      listCashiers(),
      query<PricingRule>(
        'SELECT id, name, customer_tier, drug_type, discount_percent::float AS discount_percent, discount_flat::float AS discount_flat, is_active FROM pricing_rules WHERE is_active = true',
      ),
      listCoupons(true),
      query<Customer>(
        "SELECT id, patient_code, name, phone, address, customer_tier, wallet_cash::float AS wallet_cash FROM customers WHERE patient_code = '000000000' LIMIT 1",
      ),
      listPendingPsos(30),
    ])
  } catch (err) {
    console.error('[PosPage] Database unavailable, rendering with fallback state:', err)
  }
  const walkIn: Customer = walkInRows[0] ?? { id: 0, patient_code: '000000000', name: 'Walk-in Customer', phone: '', address: null, customer_tier: 'Walk-in', wallet_cash: 0 }
  return (
    <PosScreen
      rules={rules}
      initialCoupons={coupons}
      walkIn={walkIn}
      cashiers={cashiers}
      initialCashierId={session?.cashier?.id ?? null}
      isAdmin={isAdminRole(session?.cashier?.role)}
      priceUnlocked={session?.priceUnlocked ?? false}
      initialPsos={initialPsos}
      initialLoadBillId={initialLoadBillId}
    />
  )
}
