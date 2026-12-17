import { NextResponse } from 'next/server'
import { query } from '@/lib/db'

export async function GET(req: Request) {
  const number = new URL(req.url).searchParams.get('number')?.trim().toUpperCase() ?? ''
  if (!number || number.length > 40) return NextResponse.json({ error: 'Invalid bill number' }, { status: 400 })
  const rows = await query<{ id: number }>('SELECT id FROM bills WHERE upper(bill_number) = $1 LIMIT 1', [number])
  if (!rows[0]) return NextResponse.json({ error: 'Not found' }, { status: 404 })
  return NextResponse.json({ id: rows[0].id })
}
