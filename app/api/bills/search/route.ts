import { NextResponse, type NextRequest } from 'next/server'
import { searchBills } from '@/lib/bills'

const STATUSES = ['Billed', 'Completed', 'Open']
const METHODS = ['Cash', 'UPI', 'Paytm', 'Card', 'Wallet', 'Split']

export async function GET(req: NextRequest) {
  const sp = req.nextUrl.searchParams
  const q = sp.get('q') ?? ''
  const name = sp.get('name') ?? ''
  const phone = sp.get('phone') ?? ''
  const rawStatus = sp.get('status') ?? ''
  const rawMethod = sp.get('method') ?? ''
  const status = STATUSES.includes(rawStatus) ? rawStatus : ''
  const method = METHODS.includes(rawMethod) ? rawMethod : ''
  const page = Math.max(1, Number(sp.get('page')) || 1)
  const pageSize = Math.min(Math.max(Number(sp.get('limit')) || 50, 1), 50)

  const result = await searchBills({ q, name, phone, status, method, page, pageSize })
  return NextResponse.json(result)
}
