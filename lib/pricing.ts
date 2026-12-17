export type DrugType = 'Ethical' | 'Generic'
export type CustomerTier = 'Walk-in' | 'Patient' | 'Senior Citizen' | 'Wholesale/Staff'
export type DiscountMode = 'auto' | 'percent' | 'flat'

export const CUSTOMER_TIERS: CustomerTier[] = ['Walk-in', 'Patient', 'Senior Citizen', 'Wholesale/Staff']
export const TIER_LABELS: Record<string, string> = {
  'Walk-in': 'Walk-in Customer',
  Patient: 'Registered Patient (Chronic Care)',
  'Senior Citizen': 'Senior Citizen',
  'Wholesale/Staff': 'Wholesale / Staff',
}
export const GST_RATES = [0, 5, 12, 18]

export type PricingRule = {
  id: number
  name: string
  customer_tier: string
  drug_type: string
  discount_percent: number
  discount_flat: number
  is_active: boolean
}

export const formatTierLabel = (tier: string | null | undefined) =>
  tier && tier.trim() ? (TIER_LABELS[tier] ?? tier) : '—'

/** Rounds currency strictly to 2 decimal places using epsilon-safe paise arithmetic. */
export const round2 = (n: number) => {
  const num = Number(n)
  if (!Number.isFinite(num)) return 0
  return Math.round((num + Number.EPSILON) * 100) / 100
}

export const clampPercent = (pct: number) => {
  const n = Number(pct)
  if (!Number.isFinite(n)) return 0
  return Math.min(100, Math.max(0, round2(n)))
}

export const normalizeGstRate = (rate: number | string | null | undefined) => {
  const n = Number(rate)
  return Number.isFinite(n) && n >= 0 ? n : 12
}

/** Back-calculates GST breakdown from a GST-inclusive post-discount line total. */
export function computeInclusiveGst(postDiscountAmount: number, gstRate: number | null | undefined) {
  const net = Math.max(0, round2(postDiscountAmount))
  const rate = normalizeGstRate(gstRate)
  if (rate <= 0 || net <= 0) {
    return { gstRate: rate, taxable: net, cgst: 0, sgst: 0, totalGst: 0 }
  }
  const taxable = round2(net / (1 + rate / 100))
  const totalGst = round2(net - taxable)
  const cgst = round2(totalGst / 2)
  const sgst = round2(totalGst - cgst)
  return { gstRate: rate, taxable, cgst, sgst, totalGst }
}

/** Picks the best active rule for a tier + drug type (highest percentage wins). */
export function resolveDiscount(rules: PricingRule[], tier: string | null | undefined, drugType: string) {
  if (!tier) return { percent: 0, flat: 0, ruleName: null as string | null }
  const matches = rules.filter(
    (r) => r.is_active && r.customer_tier === tier && (r.drug_type === drugType || r.drug_type === 'All'),
  )
  if (matches.length === 0) return { percent: 0, flat: 0, ruleName: null as string | null }
  const best = matches.reduce((a, b) => (Number(b.discount_percent) > Number(a.discount_percent) ? b : a))
  return {
    percent: clampPercent(Number(best.discount_percent)),
    flat: Math.max(0, round2(Number(best.discount_flat))),
    ruleName: best.name,
  }
}

/** MRP in India is GST-inclusive: GST is extracted from the post-discount amount. */
export function computeLine(mrp: number, qty: number, gstRate: number, percent: number, flatPerUnit: number) {
  const safeMrp = Math.max(0, Number(mrp) || 0)
  const safeQty = Math.max(0, Math.floor(Number(qty) || 0))
  const safePct = clampPercent(percent)
  const safeFlat = Math.max(0, Number(flatPerUnit) || 0)

  const gross = round2(safeMrp * safeQty)
  const rawDisc = round2((gross * safePct) / 100 + safeFlat * safeQty)
  const discount = Math.min(gross, Math.max(0, rawDisc))
  const net = Math.max(0, round2(gross - discount))
  const gst = computeInclusiveGst(net, gstRate)
  return {
    gross,
    discount,
    net,
    tax: gst.totalGst,
    taxable: gst.taxable,
    cgst: gst.cgst,
    sgst: gst.sgst,
    gstRate: gst.gstRate,
  }
}

export type BillLineDraft = {
  mrp: number
  qty: number
  gstRate: number
  tierPercent: number
  tierFlat: number
}

/**
 * Computes consistent bill-wide totals and per-line GST/discount breakdowns
 * for auto tier discounts, manual % override (0-100), or manual flat ₹ override (0-subtotal).
 */
export function computeBillSummary(
  lines: BillLineDraft[],
  discountMode: DiscountMode = 'auto',
  discountValue: number | null = null,
) {
  const gross = round2(lines.reduce((s, l) => s + round2(Math.max(0, l.mrp) * Math.max(0, l.qty)), 0))

  if (lines.length === 0 || gross <= 0) {
    return {
      gross: 0,
      discount: 0,
      finalPayable: 0,
      taxable: 0,
      cgst: 0,
      sgst: 0,
      totalGst: 0,
      items: lines.map((l) => computeLine(l.mrp, l.qty, l.gstRate, 0, 0)),
    }
  }

  let computedLines = lines.map((l) => computeLine(l.mrp, l.qty, l.gstRate, l.tierPercent, l.tierFlat))

  if (discountMode === 'percent' && discountValue != null) {
    const pct = clampPercent(discountValue)
    computedLines = lines.map((l) => computeLine(l.mrp, l.qty, l.gstRate, pct, 0))
  } else if (discountMode === 'flat' && discountValue != null) {
    const targetDiscount = Math.min(gross, Math.max(0, round2(discountValue)))
    let remainingDisc = targetDiscount
    computedLines = lines.map((l, idx) => {
      const lineGross = round2(Math.max(0, l.mrp) * Math.max(0, l.qty))
      const disc =
        idx === lines.length - 1
          ? Math.min(lineGross, Math.max(0, round2(remainingDisc)))
          : Math.min(lineGross, Math.max(0, round2((lineGross / gross) * targetDiscount)))
      remainingDisc = round2(remainingDisc - disc)
      const net = Math.max(0, round2(lineGross - disc))
      const gst = computeInclusiveGst(net, l.gstRate)
      return {
        gross: lineGross,
        discount: disc,
        net,
        tax: gst.totalGst,
        taxable: gst.taxable,
        cgst: gst.cgst,
        sgst: gst.sgst,
        gstRate: gst.gstRate,
      }
    })
  }

  const discount = round2(Math.min(gross, computedLines.reduce((s, l) => s + l.discount, 0)))
  const finalPayable = Math.max(0, round2(gross - discount))
  const taxable = round2(computedLines.reduce((s, l) => s + l.taxable, 0))
  const cgst = round2(computedLines.reduce((s, l) => s + l.cgst, 0))
  const sgst = round2(computedLines.reduce((s, l) => s + l.sgst, 0))
  const totalGst = round2(cgst + sgst)

  return {
    gross,
    discount,
    finalPayable,
    taxable,
    cgst,
    sgst,
    totalGst,
    items: computedLines,
  }
}
