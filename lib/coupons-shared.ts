export type CouponType = 'PERCENT' | 'FLAT'

export type DiscountCoupon = {
  id: number
  code: string
  label: string | null
  discount_type: CouponType
  discount_value: number
  is_active: number
  created_at: string
}

export function formatCouponBadge(c: Pick<DiscountCoupon, 'discount_type' | 'discount_value'>): string {
  const val = Number(c.discount_value)
  return c.discount_type === 'PERCENT' ? `${val}%` : `₹${val} Off`
}

export function formatCouponReceiptLabel(
  code: string | null | undefined,
  discountType?: CouponType | null,
  discountValue?: number | null,
): string {
  const clean = code?.trim()
  if (!clean) return 'Discount'
  if (discountType === 'PERCENT' && discountValue != null) {
    return `Discount (${clean} - ${Number(discountValue)}%)`
  }
  return `Discount (${clean})`
}
