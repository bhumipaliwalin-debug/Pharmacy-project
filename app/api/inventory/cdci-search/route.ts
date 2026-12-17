import { NextResponse, type NextRequest } from 'next/server'
import { searchCdciBrands } from '@/lib/inventory-entry'

export async function GET(req: NextRequest) {
  const q = (req.nextUrl.searchParams.get('q') ?? '').trim().slice(0, 80)
  if (q.length < 2) return NextResponse.json([])
  return NextResponse.json(await searchCdciBrands(q))
}
