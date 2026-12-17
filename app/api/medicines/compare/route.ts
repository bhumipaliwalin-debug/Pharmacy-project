import { NextResponse, type NextRequest } from 'next/server'
import { compareBySalt } from '@/lib/medicines'
import { getSession } from '@/lib/session'

export async function GET(req: NextRequest) {
  const id = Number(req.nextUrl.searchParams.get('id'))
  if (!Number.isInteger(id) || id <= 0) return NextResponse.json({ error: 'Invalid id' }, { status: 400 })
  const session = await getSession()
  const result = await compareBySalt(id, Boolean(session?.priceUnlocked))
  if (!result) return NextResponse.json({ error: 'Not found' }, { status: 404 })
  return NextResponse.json(result)
}
