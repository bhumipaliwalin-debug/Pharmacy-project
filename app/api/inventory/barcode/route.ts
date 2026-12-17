import { NextResponse, type NextRequest } from 'next/server'
import { generateUniqueBarcode, lookupBarcodeInInventory } from '@/lib/inventory-entry'

export async function GET(req: NextRequest) {
  if (req.nextUrl.searchParams.get('generate') === '1') {
    return NextResponse.json({ barcode: await generateUniqueBarcode() })
  }
  const code = (req.nextUrl.searchParams.get('code') ?? '').trim().slice(0, 40)
  if (!code) return NextResponse.json({ item: null })
  return NextResponse.json({ item: await lookupBarcodeInInventory(code) })
}
