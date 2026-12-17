import { NextResponse, type NextRequest } from 'next/server'
import { query } from '@/lib/db'

export async function GET(req: NextRequest) {
  const q = (req.nextUrl.searchParams.get('q') ?? '').replace(/[^0-9A-Za-z ]/g, '').trim().slice(0, 20)
  if (q.length < 3) return NextResponse.json([])
  const rows = await query(
    `SELECT id, patient_code, name, phone, address, customer_tier, wallet_cash::float AS wallet_cash
     FROM customers WHERE phone LIKE $1 OR patient_code LIKE $1 OR name ILIKE $2
     ORDER BY name LIMIT 8`,
    [`${q}%`, `%${q}%`],
  )
  return NextResponse.json(rows)
}
