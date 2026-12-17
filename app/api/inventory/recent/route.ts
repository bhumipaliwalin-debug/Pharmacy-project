import { NextResponse, type NextRequest } from 'next/server'
import { getRecentMasterInventory } from '@/lib/inventory-entry'

export async function GET(req: NextRequest) {
  const q = (req.nextUrl.searchParams.get('q') ?? '').trim().slice(0, 60)
  const page = Math.max(1, Number(req.nextUrl.searchParams.get('page')) || 1)
  return NextResponse.json(await getRecentMasterInventory({ q, page, pageSize: 25 }))
}
