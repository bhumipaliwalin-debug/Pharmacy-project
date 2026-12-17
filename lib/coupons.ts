import 'server-only'
import type { DiscountCoupon } from './coupons-shared'
import { query } from './db'

export type { CouponType, DiscountCoupon } from './coupons-shared'

export async function listCoupons(activeOnly = false): Promise<DiscountCoupon[]> {
  return query<DiscountCoupon>(
    `SELECT id, code, label, discount_type, discount_value::float AS discount_value, is_active, created_at::text AS created_at
     FROM discount_coupons
     ${activeOnly ? 'WHERE is_active = 1' : ''}
     ORDER BY is_active DESC, id ASC`,
  )
}

export async function getActiveCouponByCode(rawCode: string): Promise<DiscountCoupon | null> {
  const clean = rawCode.trim().toUpperCase()
  if (!clean) return null
  const rows = await query<DiscountCoupon>(
    `SELECT id, code, label, discount_type, discount_value::float AS discount_value, is_active, created_at::text AS created_at
     FROM discount_coupons
     WHERE code = $1 AND is_active = 1
     LIMIT 1`,
    [clean],
  )
  return rows[0] ?? null
}
