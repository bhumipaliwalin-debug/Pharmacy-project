import { NextResponse, type NextRequest } from 'next/server'
import { findMedicineAlternativesWithAI } from '@/lib/gemini-alternatives'

export async function GET(req: NextRequest) {
  const sp = req.nextUrl.searchParams
  const q = (sp.get('q') ?? '').trim().slice(0, 100)
  const rawBy = sp.get('searchBy')
  const searchBy = rawBy === 'brand' || rawBy === 'composition' ? rawBy : undefined
  if (q.length < 2) {
    return NextResponse.json({
      searched_query: q,
      exact_composition: '',
      ethical_alternatives: [],
      generic_alternatives: [],
      market_reference: [],
      note: 'Enter at least 2 characters to search.',
      offline_mode: false,
    })
  }
  const result = await findMedicineAlternativesWithAI(q, searchBy)
  return NextResponse.json(result)
}
