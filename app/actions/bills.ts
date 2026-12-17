'use server'

import { revalidatePath } from 'next/cache'
import { isAdminRole } from '@/lib/cashiers'
import { finalizeBillInTx, type BillItemInput, type PaymentMethodType } from '@/lib/billing-tx'
import { query, withTransaction } from '@/lib/db'
import { round2, type DiscountMode } from '@/lib/pricing'
import { requireSession } from '@/lib/session'
import { scheduleDebouncedSync } from '@/lib/sync-worker'

export type { BillItemInput }

export type CreateBillInput = {
  customerId: number | null
  cashierId?: number | null
  items: BillItemInput[]
  orderMode: 'Pickup' | 'Delivery'
  orderSource: string
  orderSlot: string | null
  comment: string
  isBulk: boolean
  paymentMethod: PaymentMethodType
  paymentRef: string
  splitBreakdown?: Record<string, number>
  asOrder?: boolean
  openOrderId?: number | null
  couponCode?: string | null
  discountMode?: DiscountMode
  discountValue?: number | null
  allowExpiredOverride?: boolean
}

export type UpdateBillInput = {
  billId: number
  customerId: number | null
  cashierId?: number | null
  items: BillItemInput[]
  paymentMethod: PaymentMethodType
  paymentRef: string
  splitBreakdown?: Record<string, number>
  discountMode?: DiscountMode
  discountValue?: number | null
  discountOverride?: number | null
  allowExpiredOverride?: boolean
}

type Result = { ok: true; id: number; billNumber: string } | { ok: false; error: string }

export async function createBill(input: CreateBillInput): Promise<Result> {
  try {
    const session = await requireSession()
    const activeCashierId = session.cashier.id

    const result = await withTransaction(async (client) => {
      const cashierRow = activeCashierId > 0
        ? (
            await client.query<{ id: number; name: string; role: string }>(
              'SELECT id, name, role FROM users_cashiers WHERE id = $1 AND is_active = true',
              [activeCashierId],
            )
          ).rows[0]
        : (
            await client.query<{ id: number; name: string; role: string }>(
              'SELECT id, name, role FROM users_cashiers WHERE name = $1 AND is_active = true LIMIT 1',
              [session.cashier.name],
            )
          ).rows[0]
      if (!cashierRow) throw new Error('Active cashier session is not valid. Please switch user.')

      return finalizeBillInTx(client, {
        ...input,
        cashierId: cashierRow.id,
        cashierName: cashierRow.name,
        allowExpiredOverride: Boolean(input.allowExpiredOverride) && isAdminRole(cashierRow.role),
      })
    })

    if (!input.asOrder) scheduleDebouncedSync()
    revalidatePath('/', 'layout')
    return { ok: true, ...result }
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : 'Could not create bill.' }
  }
}

export async function updateBill(_input: UpdateBillInput): Promise<Result> {
  return { ok: false, error: 'Finalized bills are read-only and cannot be overwritten. Create a new bill instead.' }
}

export async function addWalletCash(customerId: number, amount: number) {
  try {
    await requireSession()
    const v = round2(Number(amount))
    if (!Number.isInteger(customerId) || !Number.isFinite(v) || v <= 0 || v > 50000) {
      return { ok: false as const, error: 'Enter an amount between ₹1 and ₹50,000.' }
    }
    const rows = await query<{ wallet_cash: number }>(
      "UPDATE customers SET wallet_cash = wallet_cash + $1 WHERE id = $2 AND patient_code <> '000000000' RETURNING wallet_cash::float",
      [v, customerId],
    )
    if (!rows[0]) return { ok: false as const, error: 'Wallet top-up is not available for walk-in customers.' }
    return { ok: true as const, balance: rows[0].wallet_cash }
  } catch (e) {
    return { ok: false as const, error: e instanceof Error ? e.message : 'Failed' }
  }
}
