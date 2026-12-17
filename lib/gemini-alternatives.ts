import 'server-only'
import { type Content, type FunctionDeclaration, type Schema, Type } from '@google/genai'
import { getMedicineAlternatives, type InventoryAlternative, type MedicineAlternativesResult } from './cdci'
import { createGeminiClient, getGeminiConfig } from './gemini-config'

export type AlternativeStockItem = {
  item_id: number
  brand_name: string
  mrp: number
  stock_qty: number
  rack_no: string
}

export type AlternativesResponse = {
  searched_query: string
  exact_composition: string
  ethical_alternatives: AlternativeStockItem[]
  generic_alternatives: AlternativeStockItem[]
  market_reference: string[]
  note: string
  offline_mode: boolean
  cached?: boolean
}

const SYSTEM_INSTRUCTION =
  'You are a clinical pharmacy inventory assistant for an Indian retail medical shop. NEVER guess or recall salt compositions, alternatives, MRPs, or stock from memory. ALWAYS call search_medicine_stock before responding. Match ONLY exact clinical equivalence (same active salts, strength, and dosage form/release type). Separate in-stock results strictly into ethical_alternatives and generic_alternatives. Output ONLY valid JSON matching the schema.'

const SEARCH_TOOL_DECLARATION: FunctionDeclaration = {
  name: 'search_medicine_stock',
  description:
    'Search the local CDCI database and shop inventory for exact clinical equivalents by brand name or salt composition.',
  parameters: {
    type: Type.OBJECT,
    properties: {
      query: {
        type: Type.STRING,
        description: 'Cleaned brand name (fixing minor typos) or salt composition keywords.',
      },
      search_by: {
        type: Type.STRING,
        enum: ['brand', 'composition'],
        description: 'Use "brand" for a brand name, or "composition" for active salts/ingredients.',
      },
    },
    required: ['query', 'search_by'],
  },
}

const ITEM_SCHEMA: Schema = {
  type: Type.OBJECT,
  properties: {
    item_id: { type: Type.INTEGER },
    brand_name: { type: Type.STRING },
    mrp: { type: Type.NUMBER },
    stock_qty: { type: Type.INTEGER },
    rack_no: { type: Type.STRING },
  },
  required: ['item_id', 'brand_name', 'mrp', 'stock_qty', 'rack_no'],
}

const RESPONSE_SCHEMA: Schema = {
  type: Type.OBJECT,
  properties: {
    searched_query: { type: Type.STRING },
    exact_composition: { type: Type.STRING },
    ethical_alternatives: { type: Type.ARRAY, items: ITEM_SCHEMA },
    generic_alternatives: { type: Type.ARRAY, items: ITEM_SCHEMA },
    market_reference: { type: Type.ARRAY, items: { type: Type.STRING } },
    note: { type: Type.STRING },
  },
  required: [
    'searched_query',
    'exact_composition',
    'ethical_alternatives',
    'generic_alternatives',
    'market_reference',
    'note',
  ],
}

// Lightweight in-memory LRU cache (max 50 recent queries)
const MAX_CACHE = 50
const lruCache = new Map<string, Omit<AlternativesResponse, 'cached'>>()

function getCached(key: string) {
  const hit = lruCache.get(key)
  if (!hit) return null
  lruCache.delete(key)
  lruCache.set(key, hit)
  return { ...hit, cached: true }
}

function setCached(key: string, value: Omit<AlternativesResponse, 'cached'>) {
  if (lruCache.has(key)) lruCache.delete(key)
  lruCache.set(key, value)
  if (lruCache.size > MAX_CACHE) {
    const oldest = lruCache.keys().next().value
    if (oldest !== undefined) lruCache.delete(oldest)
  }
}

function toStockItem(it: InventoryAlternative): AlternativeStockItem {
  return {
    item_id: it.id,
    brand_name: it.brand_name,
    mrp: Number(it.mrp ?? 0),
    stock_qty: Number(it.stock_qty ?? 0),
    rack_no: it.rack_no?.trim() || '—',
  }
}

function formatFromDb(
  searchedQuery: string,
  db: MedicineAlternativesResult,
  offlineMode: boolean,
): Omit<AlternativesResponse, 'cached'> {
  if (!db.exact_composition) {
    return {
      searched_query: searchedQuery,
      exact_composition: '',
      ethical_alternatives: [],
      generic_alternatives: [],
      market_reference: [],
      note: 'Medicine not found in CDCI master. Please verify the exact salt on the medicine strip.',
      offline_mode: offlineMode,
    }
  }
  const ethical = db.in_stock_ethical.map(toStockItem)
  const generic = db.in_stock_generic.map(toStockItem)
  const market = db.market_alternatives.map((b) => b.brand_name)
  const hasStock = ethical.length > 0 || generic.length > 0
  return {
    searched_query: searchedQuery,
    exact_composition: db.exact_composition.salt_composition,
    ethical_alternatives: ethical,
    generic_alternatives: generic,
    market_reference: hasStock ? market.slice(0, 8) : market,
    note: hasStock ? '' : 'Exact composition found, but no ethical or generic alternatives are currently in stock.',
    offline_mode: offlineMode,
  }
}

function inferSearchBy(raw: string): 'brand' | 'composition' {
  const lower = raw.toLowerCase()
  if (
    /(\+|and|mg|mcg|iu)/.test(lower) ||
    /(paracetamol|acetaminophen|amoxicillin|clavulan|metformin|amlodipine|atorvastatin|azithromycin|pantoprazole|cetirizine|glimepiride|telmisartan|losartan|omeprazole|cholecalciferol|ibuprofen)/.test(
      lower,
    )
  ) {
    return 'composition'
  }
  return 'brand'
}

async function runOfflineFallback(rawQuery: string, explicitSearchBy?: 'brand' | 'composition') {
  const primary = explicitSearchBy ?? inferSearchBy(rawQuery)
  let db = await getMedicineAlternatives(rawQuery, primary)
  if (!db.exact_composition && !explicitSearchBy) {
    const secondary = primary === 'brand' ? 'composition' : 'brand'
    db = await getMedicineAlternatives(rawQuery, secondary)
  }
  return formatFromDb(rawQuery, db, true)
}

/**
 * Resolves exact Ethical and Generic alternatives using Gemini Function Calling + Structured JSON,
 * with LRU caching (50 items), a 5-second timeout, and automatic local CDCI offline fallback.
 */
export async function findMedicineAlternativesWithAI(
  rawQuery: string,
  explicitSearchBy?: 'brand' | 'composition',
): Promise<AlternativesResponse> {
  const clean = rawQuery.trim().slice(0, 100)
  if (!clean) {
    return {
      searched_query: '',
      exact_composition: '',
      ethical_alternatives: [],
      generic_alternatives: [],
      market_reference: [],
      note: 'Enter a medicine brand name or salt composition.',
      offline_mode: false,
    }
  }

  const cacheKey = `${explicitSearchBy ?? 'auto'}:${clean.toLowerCase()}`
  const cached = getCached(cacheKey)
  if (cached) return cached

  const { isConfigured } = getGeminiConfig()
  if (!isConfigured) {
    const offline = await runOfflineFallback(clean, explicitSearchBy)
    setCached(cacheKey, offline)
    return offline
  }

  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), 5000)

  try {
    const { ai, model } = createGeminiClient(5000)
    const contents: Content[] = [{ role: 'user', parts: [{ text: clean }] }]

    const step1 = await ai.models.generateContent({
      model,
      contents,
      config: {
        systemInstruction: SYSTEM_INSTRUCTION,
        tools: [{ functionDeclarations: [SEARCH_TOOL_DECLARATION] }],
        abortSignal: controller.signal,
      },
    })

    const calls = step1.functionCalls ?? []
    const toolCall = calls.find((c) => c.name === 'search_medicine_stock') ?? calls[0]

    if (!toolCall) {
      // Enforce rule: if model skipped tool calling, run local CDCI lookup instead of trusting memory.
      const safe = await runOfflineFallback(clean, explicitSearchBy)
      setCached(cacheKey, safe)
      return safe
    }

    const args = (toolCall.args ?? {}) as { query?: string; search_by?: string }
    const toolQuery = String(args.query || clean).trim()
    const toolBy = args.search_by === 'composition' ? 'composition' : 'brand'
    const dbResult = await getMedicineAlternatives(toolQuery, toolBy)
    const canonical = formatFromDb(clean, dbResult, false)

    // Complete function-calling roundtrip with structured JSON output enforcement.
    const modelContent = step1.candidates?.[0]?.content
    if (modelContent) contents.push(modelContent)
    contents.push({
      role: 'user',
      parts: [
        {
          functionResponse: {
            name: toolCall.name ?? 'search_medicine_stock',
            response: canonical as unknown as Record<string, unknown>,
          },
        },
      ],
    })

    const step2 = await ai.models.generateContent({
      model,
      contents,
      config: {
        systemInstruction: SYSTEM_INSTRUCTION,
        responseMimeType: 'application/json',
        responseSchema: RESPONSE_SCHEMA,
        abortSignal: controller.signal,
      },
    })

    const text = step2.text?.trim()
    if (text) {
      const parsed = JSON.parse(text) as Partial<AlternativesResponse>
      // Ground returned items against canonical DB values so no hallucinated prices/stock ever pass through.
      const finalResult: Omit<AlternativesResponse, 'cached'> = {
        searched_query: parsed.searched_query || clean,
        exact_composition: canonical.exact_composition || parsed.exact_composition || '',
        ethical_alternatives: canonical.ethical_alternatives,
        generic_alternatives: canonical.generic_alternatives,
        market_reference: canonical.market_reference,
        note: canonical.note || parsed.note || '',
        offline_mode: false,
      }
      setCached(cacheKey, finalResult)
      return finalResult
    }

    setCached(cacheKey, canonical)
    return canonical
  } catch {
    const offline = await runOfflineFallback(clean, explicitSearchBy)
    setCached(cacheKey, offline)
    return offline
  } finally {
    clearTimeout(timer)
  }
}
