import type { BatchInfo, CompareItem, CompareResult } from '@/lib/medicines'
import type { PricingRule } from '@/lib/pricing'
import { computeLine, resolveDiscount } from '@/lib/pricing'

export type { BatchInfo, CompareItem, CompareResult, PricingRule }

export type Customer = {
  id: number
  patient_code: string
  name: string
  phone: string
  address: string | null
  customer_tier: string | null
  wallet_cash: number
}

export type CartRow = {
  key: string
  compare: CompareResult
  selectedId: number
  salt_composition: string | null
  batchId: number | null
  qty: number
}

export const fetcher = (url: string) =>
  fetch(url).then((r) => {
    if (!r.ok) throw new Error('Request failed')
    return r.json()
  })

const today = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' })

export function isSellable(b: BatchInfo) {
  return b.expiry_date >= today() && b.quantity > 0
}

/** First-Expiry-First-Out: earliest-expiring sellable batch. */
export function fefoBatch(item: CompareItem) {
  return item.batches.find(isSellable) ?? null
}

/** First non-empty expired batch, used to surface safety warnings when sellable stock is zero. */
export function expiredBatch(item: CompareItem) {
  return item.batches.find((b) => b.quantity > 0 && b.expiry_date < today()) ?? null
}

export function findItem(c: CompareResult, id: number) {
  return c.ethical.find((i) => i.id === id) ?? c.generic.find((i) => i.id === id) ?? null
}

export function priceRow(row: CartRow, rules: PricingRule[], tier: string | null | undefined) {
  const item = findItem(row.compare, row.selectedId)
  if (!item) return null
  const batch = item.batches.find((b) => b.id === row.batchId) ?? null
  const mrp = batch?.mrp ?? item.price
  const rule = resolveDiscount(rules, tier, item.drug_type)
  const line = computeLine(mrp, row.qty, item.gst_rate, rule.percent, rule.flat)
  const savings =
    item.drug_type === 'Generic' && row.compare.ethicalAvgMrp > 0 ? Math.max(0, (row.compare.ethicalAvgMrp - mrp) * row.qty) : 0
  const cost = batch?.purchase_price != null ? batch.purchase_price * row.qty : null
  return { item, batch, mrp, rule, line, savings, cost, overStock: batch ? row.qty > batch.quantity : true }
}

export async function loadCompare(id: number): Promise<CompareResult> {
  return fetcher(`/api/medicines/compare?id=${id}`)
}
