'use server'

import { revalidatePath } from 'next/cache'
import { isAdminRole } from '@/lib/cashiers'
import type { CouponType, DiscountCoupon } from '@/lib/coupons-shared'
import { query } from '@/lib/db'
import { GST_RATES, round2 } from '@/lib/pricing'
import { requireSession } from '@/lib/session'

type Result = { ok: true; coupon?: DiscountCoupon } | { ok: false; error: string }

async function requireAdmin() {
  const session = await requireSession()
  if (!isAdminRole(session.cashier.role)) {
    throw new Error('Only Admin (Megh) can manage discount coupons and GST settings.')
  }
}

export async function createCoupon(_prev: Result | null, form: FormData): Promise<Result> {
  try {
    await requireAdmin()
    const rawType = String(form.get('discount_type') ?? 'PERCENT').trim().toUpperCase()
    const discountType: CouponType = rawType === 'FLAT' ? 'FLAT' : 'PERCENT'
    const rawVal = Number(form.get('discount_value'))
    if (!Number.isFinite(rawVal)) return { ok: false, error: 'Enter a valid discount value.' }

    const value =
      discountType === 'PERCENT'
        ? Math.min(100, Math.max(0, round2(rawVal)))
        : Math.max(0, round2(rawVal))

    if (value <= 0) return { ok: false, error: 'Discount value must be greater than 0.' }
    if (discountType === 'PERCENT' && rawVal > 100) {
      return { ok: false, error: 'Percentage discount cannot exceed 100%.' }
    }

    let code = String(form.get('code') ?? '')
      .trim()
      .toUpperCase()
      .replace(/[^A-Z0-9_-]/g, '')
      .slice(0, 24)
    if (!code && discountType === 'PERCENT') {
      code = `DISC${Math.round(value)}`
    }
    if (!code) {
      return { ok: false, error: 'Coupon code is required.' }
    }

    const label = String(form.get('label') ?? '').trim().slice(0, 80) || (discountType === 'PERCENT' ? `${value}% Off` : `₹${value} Off`)

    const [coupon] = await query<DiscountCoupon>(
      `INSERT INTO discount_coupons (code, label, discount_type, discount_value, is_active)
       VALUES ($1, $2, $3, $4, 1)
       RETURNING id, code, label, discount_type, discount_value::float AS discount_value, is_active, created_at::text AS created_at`,
      [code, label, discountType, value],
    )
    revalidatePath('/')
    revalidatePath('/pricing')
    return { ok: true, coupon }
  } catch (e) {
    const msg = e instanceof Error && e.message.toLowerCase().includes('unique')
      ? 'Coupon code already exists.'
      : e instanceof Error
        ? e.message
        : 'Could not create coupon.'
    return { ok: false, error: msg }
  }
}

export async function toggleCoupon(id: number, active: boolean): Promise<Result> {
  try {
    await requireAdmin()
    if (!Number.isInteger(id) || id <= 0) return { ok: false, error: 'Invalid coupon ID.' }
    const [coupon] = await query<DiscountCoupon>(
      `UPDATE discount_coupons
       SET is_active = $1
       WHERE id = $2
       RETURNING id, code, label, discount_type, discount_value::float AS discount_value, is_active, created_at::text AS created_at`,
      [active ? 1 : 0, id],
    )
    if (!coupon) return { ok: false, error: 'Coupon not found.' }
    revalidatePath('/')
    revalidatePath('/pricing')
    return { ok: true, coupon }
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : 'Could not update coupon.' }
  }
}

export async function deleteCoupon(id: number): Promise<Result> {
  try {
    await requireAdmin()
    if (!Number.isInteger(id) || id <= 0) return { ok: false, error: 'Invalid coupon ID.' }
    await query('DELETE FROM discount_coupons WHERE id = $1', [id])
    revalidatePath('/')
    revalidatePath('/pricing')
    return { ok: true }
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : 'Could not delete coupon.' }
  }
}

export async function setGstRate(medicineId: number, rate: number): Promise<Result> {
  try {
    await requireAdmin()
    if (!GST_RATES.includes(rate)) return { ok: false, error: 'Invalid GST rate.' }
    await query('UPDATE medicines SET gst_rate = $1 WHERE id = $2', [rate, medicineId])
    revalidatePath('/')
    revalidatePath('/pricing')
    return { ok: true }
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : 'Failed' }
  }
}
