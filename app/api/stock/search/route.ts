import { NextResponse, type NextRequest } from 'next/server'
import { searchStockDirect } from '@/lib/stock'

export async function GET(req: NextRequest) {
  const sp = req.nextUrl.searchParams
  const q = sp.get('q') ?? ''
  const type = sp.get('type') ?? ''
  const page = Math.max(1, Number(sp.get('page')) || 1)
  const result = await searchStockDirect({ q, type, page, pageSize: 25 })
  return NextResponse.json(result)
}
