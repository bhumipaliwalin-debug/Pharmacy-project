import { NextResponse } from 'next/server'
import { query } from '@/lib/db'

export async function GET() {
  const rows = await query(
    `SELECT b.id, b.bill_number, b.grand_total::float AS grand_total, b.created_at, b.order_mode, b.order_source,
            b.order_slot, c.name AS customer_name, c.phone AS customer_phone
     FROM bills b LEFT JOIN customers c ON c.id = b.customer_id
     WHERE b.status = 'Open' ORDER BY b.created_at DESC LIMIT 30`,
  )
  return NextResponse.json(rows)
}
