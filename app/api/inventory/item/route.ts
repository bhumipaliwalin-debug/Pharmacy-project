import { NextResponse, type NextRequest } from 'next/server'
import { query } from '@/lib/db'

export type LiveInventoryItem = {
  id: number
  brand_name: string
  pack_size: string
  salt_composition: string
  stock_qty: number
  mrp: number
  gst_rate: number
  expiry_date: string | null
  has_expired_stock: boolean
}

export async function GET(req: NextRequest) {
  const id = Number(req.nextUrl.searchParams.get('id'))
  if (!Number.isInteger(id) || id <= 0) {
    return NextResponse.json({ error: 'Invalid item id' }, { status: 400 })
  }

  const rows = await query<LiveInventoryItem>(
    `SELECT s.id,
            s.brand_name,
            s.pack_size,
            s.salt_composition,
            COALESCE(s.stock_qty, 0)::int AS stock_qty,
            COALESCE(s.mrp, 0)::float AS mrp,
            COALESCE(s.gst_rate, 12)::float AS gst_rate,
            s.expiry_date,
            EXISTS (
              SELECT 1
              FROM stock_batches b
              WHERE b.medicine_id = s.id
                AND b.quantity > 0
                AND b.expiry_date < (now() AT TIME ZONE 'Asia/Kolkata')::date
            ) AS has_expired_stock
     FROM shop_inventory s
     WHERE s.id = $1
     LIMIT 1`,
    [id],
  )

  if (!rows[0]) {
    return NextResponse.json({ error: 'Medicine not found' }, { status: 404 })
  }
  return NextResponse.json(rows[0])
}
