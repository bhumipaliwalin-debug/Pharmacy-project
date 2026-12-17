import { NextResponse, type NextRequest } from 'next/server'
import { getExpiringAlertCounts, getExpiringBatches } from '@/lib/expiry-alerts'
import { searchDistributors } from '@/lib/inventory-entry'

export async function GET(req: NextRequest) {
  const sp = req.nextUrl.searchParams
  const includeExpired = sp.get('includeExpired') !== '0'
  const distributor = (sp.get('distributor') ?? '').trim().slice(0, 100)
  const q = (sp.get('q') ?? '').trim().slice(0, 60)

  const [rows, counts, distributors] = await Promise.all([
    getExpiringBatches({ includeExpired, distributor, q, limit: 50 }),
    getExpiringAlertCounts(),
    searchDistributors(''),
  ])

  return NextResponse.json({ rows, counts, distributors })
}
