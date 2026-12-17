import { NextResponse, type NextRequest } from 'next/server'
import { searchDistributors } from '@/lib/inventory-entry'

export async function GET(req: NextRequest) {
  const q = (req.nextUrl.searchParams.get('q') ?? '').trim().slice(0, 80)
  return NextResponse.json(await searchDistributors(q))
}
