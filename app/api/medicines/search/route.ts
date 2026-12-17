import { NextResponse, type NextRequest } from 'next/server'
import { searchMedicines } from '@/lib/medicines'

export async function GET(req: NextRequest) {
  const q = (req.nextUrl.searchParams.get('q') ?? '').trim().slice(0, 60)
  if (q.length < 2) return NextResponse.json([])
  return NextResponse.json(await searchMedicines(q))
}
