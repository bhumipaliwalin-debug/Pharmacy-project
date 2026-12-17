import { NextResponse } from 'next/server'
import { query } from '@/lib/db'

export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const id = Number((await params).id)
  if (!Number.isInteger(id) || id <= 0) return NextResponse.json([], { status: 400 })
  const rows = await query(
    `SELECT b.id, b.bill_number, b.grand_total::float AS grand_total, b.created_at, b.status,
            COALESCE(json_agg(json_build_object(
              'medicine_id', m.id,
              'brand_name', m.brand_name,
              'pack_size', m.pack_size,
              'dosage_form', m.dosage_form,
              'salt_composition', m.salt_composition,
              'quantity', bi.quantity
            ) ORDER BY bi.id) FILTER (WHERE m.id IS NOT NULL), '[]') AS items
     FROM bills b
     LEFT JOIN bill_items bi ON bi.bill_id = b.id
     LEFT JOIN medicines m ON m.id = bi.medicine_id
     WHERE b.customer_id = $1
     GROUP BY b.id ORDER BY b.created_at DESC LIMIT 15`,
    [id],
  )
  return NextResponse.json(rows)
}
