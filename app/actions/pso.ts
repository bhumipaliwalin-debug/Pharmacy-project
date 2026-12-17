'use server'

import { revalidatePath } from 'next/cache'
import { getBillDetail, type BillDetail } from '@/lib/bills'
import {
  BILL_METHODS,
  BILL_SOURCES,
  finalizeBillInTx,
  MAX_QTY_PER_BATCH,
  type BillItemInput,
  type PaymentMethodType,
} from '@/lib/billing-tx'
import { query, withTransaction } from '@/lib/db'
import { isValidDeliverySlot, type DeliverySlotId } from '@/lib/delivery-slots'
import { computeBillSummary, computeLine, round2 } from '@/lib/pricing'
import type { PsoItem, PsoOrder } from '@/lib/pso-types'
import { requireSession } from '@/lib/session'
import { scheduleDebouncedSync } from '@/lib/sync-worker'

export type CreatePsoInput = {
  customerId: number | null
  cashierId?: number | null
  items: BillItemInput[]
  orderSource: string
  orderSlot: string | null
  deliverySlot?: DeliverySlotId | '' | null
  couponCode?: string | null
  comment: string
  isBulk: boolean
  paymentMethod: PaymentMethodType
}

type CreatePsoResult = { ok: true; pso: PsoOrder } | { ok: false; error: string }
type DeliverPsoResult = { ok: true; psoId: number; bill: BillDetail } | { ok: false; error: string }
type CancelPsoResult = { ok: true; psoId: number } | { ok: false; error: string }

/** Creates a PENDING delivery PSO without generating an invoice number or deducting stock. */
export async function createPsoOrder(input: CreatePsoInput): Promise<CreatePsoResult> {
  try {
    const session = await requireSession()
    if (!Array.isArray(input.items) || input.items.length === 0) return { ok: false, error: 'Cart is empty.' }
    if (input.items.length > 60) return { ok: false, error: 'Too many line items.' }
    if (!BILL_METHODS.includes(input.paymentMethod)) return { ok: false, error: 'Invalid payment method.' }

    const chosenSlot = input.deliverySlot?.trim() || input.orderSlot?.trim() || ''
    if (!isValidDeliverySlot(chosenSlot)) {
      return { ok: false, error: 'Please select a Delivery Slot (12-3, 3-6, or 6-9).' }
    }

    const activeCashierId = session.cashier.id
    if (!Number.isInteger(activeCashierId) || activeCashierId <= 0) {
      return { ok: false, error: 'Please sign in as an active cashier before creating a PSO.' }
    }

    const perBatch = new Map<number, { medicineId: number; qty: number }>()
    for (const item of input.items) {
      if (!Number.isInteger(item.qty) || item.qty <= 0) return { ok: false, error: 'Quantities must be whole numbers above 0.' }
      if (!Number.isInteger(item.batchId) || !Number.isInteger(item.medicineId)) return { ok: false, error: 'Select a batch for every item.' }
      const prev = perBatch.get(item.batchId)
      perBatch.set(item.batchId, { medicineId: item.medicineId, qty: (prev?.qty ?? 0) + item.qty })
    }
    for (const v of perBatch.values()) {
      if (v.qty > MAX_QTY_PER_BATCH) return { ok: false, error: `Maximum ${MAX_QTY_PER_BATCH} units per batch.` }
    }

    const orderSource = BILL_SOURCES.includes(input.orderSource as (typeof BILL_SOURCES)[number]) ? input.orderSource : 'Walkin'

    const pso = await withTransaction(async (client) => {
      const cashierRow = (
        await client.query<{ id: number; name: string }>(
          'SELECT id, name FROM users_cashiers WHERE id = $1 AND is_active = true',
          [activeCashierId],
        )
      ).rows[0]
      if (!cashierRow) throw new Error('Selected cashier is not active.')

      const customer = input.customerId
        ? (await client.query('SELECT id, name, phone, address, customer_tier FROM customers WHERE id = $1', [input.customerId])).rows[0]
        : (await client.query("SELECT id, name, phone, address, customer_tier FROM customers WHERE patient_code = '000000000'")).rows[0]
      if (!customer) throw new Error('Customer not found.')

      let couponCode: string | null = null
      let couponType: 'percent' | 'flat' = 'percent'
      let couponValue = 0
      const cleanCoupon = input.couponCode?.trim().toUpperCase() || ''
      if (cleanCoupon) {
        const couponRow = (
          await client.query<{ code: string; discount_type: string; discount_value: number }>(
            'SELECT code, discount_type, discount_value::float AS discount_value FROM discount_coupons WHERE code = $1 AND is_active = 1 LIMIT 1',
            [cleanCoupon],
          )
        ).rows[0]
        if (!couponRow) throw new Error(`Coupon "${cleanCoupon}" is invalid or inactive.`)
        couponCode = couponRow.code
        couponType = couponRow.discount_type === 'FLAT' ? 'flat' : 'percent'
        couponValue = couponRow.discount_value
      }

      const batchIds = [...perBatch.keys()]
      const batches = (
        await client.query(
          `SELECT b.id, b.medicine_id, b.batch_number, to_char(b.expiry_date, 'YYYY-MM-DD') AS expiry_date,
                  b.quantity, b.mrp::float AS mrp, b.expiry_date >= current_date AS sellable,
                  m.brand_name, m.pack_size, m.salt_composition, m.drug_type, m.gst_rate::float AS gst
           FROM stock_batches b JOIN medicines m ON m.id = b.medicine_id
           WHERE b.id = ANY($1::int[])`,
          [batchIds],
        )
      ).rows
      const batchMap = new Map(batches.map((b) => [b.id, b]))

      const drafts: { mrp: number; qty: number; gstRate: number; tierPercent: number; tierFlat: number; rowMeta: typeof batches[number] & { medicineId: number; batchId: number } }[] = []
      for (const [batchId, { medicineId, qty }] of perBatch) {
        const b = batchMap.get(batchId)
        if (!b || b.medicine_id !== medicineId) throw new Error('Batch does not match the selected medicine.')
        if (!b.sellable) throw new Error('One of the selected batches has expired.')
        drafts.push({ mrp: b.mrp, qty, gstRate: b.gst, tierPercent: 0, tierFlat: 0, rowMeta: { ...b, medicineId, batchId } })
      }
      const summary = computeBillSummary(drafts, couponType, couponValue)
      const psoItems: PsoItem[] = drafts.map((d, idx) => {
        const line = summary.items[idx] ?? computeLine(d.mrp, d.qty, d.gstRate, 0, 0)
        return {
          medicine_id: d.rowMeta.medicineId,
          batch_id: d.rowMeta.batchId,
          brand_name: d.rowMeta.brand_name,
          pack_size: d.rowMeta.pack_size,
          salt_composition: d.rowMeta.salt_composition ?? null,
          selected_type: d.rowMeta.drug_type,
          batch_number: d.rowMeta.batch_number ?? null,
          expiry_date: d.rowMeta.expiry_date ?? null,
          quantity: d.qty,
          unit_mrp: d.mrp,
          discount_amount: line.discount,
          line_total: line.net,
          gst_rate: d.rowMeta.gst,
        }
      })

      const psoId = (await client.query("SELECT nextval(pg_get_serial_sequence('pso_orders','pso_id'))::int AS id")).rows[0].id as number
      const now = new Date()
      const psoNumber = `PSO/${String(now.getFullYear()).slice(-2)}${String(now.getMonth() + 1).padStart(2, '0')}/${String(psoId).padStart(5, '0')}`
      const inserted = (
        await client.query<PsoOrder>(
          `INSERT INTO pso_orders (
             pso_id, pso_number, patient_id, patient_name, patient_phone, delivery_address,
             cashier_id, cashier_name, order_source, order_slot, delivery_slot, coupon_code, is_bulk, comment,
             items_json, total_amount, payment_mode, status
           )
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,'PENDING')
           RETURNING pso_id, pso_number, patient_id, patient_name, patient_phone, delivery_address,
                     cashier_id, cashier_name, order_source, order_slot, delivery_slot, coupon_code, is_bulk, comment,
                     items_json, total_amount::float AS total_amount, payment_mode, status,
                     bill_id, created_at, delivered_at`,
          [
            psoId,
            psoNumber,
            customer.id,
            customer.name,
            customer.phone || null,
            customer.address || null,
            cashierRow.id,
            cashierRow.name,
            orderSource,
            chosenSlot,
            chosenSlot,
            couponCode,
            Boolean(input.isBulk),
            input.comment?.slice(0, 300) || null,
            JSON.stringify(psoItems),
            round2(summary.finalPayable),
            input.paymentMethod === 'Split' ? 'Cash' : input.paymentMethod,
          ],
        )
      ).rows[0]
      return inserted
    })

    revalidatePath('/', 'layout')
    return { ok: true, pso }
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : 'Could not create PSO.' }
  }
}

/** Converts a PENDING PSO into a final billed invoice, deducts stock, and marks status DELIVERED. */
export async function deliverPsoOrder(psoId: number, paymentMode: PaymentMethodType): Promise<DeliverPsoResult> {
  try {
    const session = await requireSession()
    if (!Number.isInteger(psoId) || psoId <= 0) return { ok: false, error: 'Invalid PSO ID.' }
    if (!BILL_METHODS.includes(paymentMode) || paymentMode === 'Split') {
      return { ok: false, error: 'Choose Cash, Card, Paytm, UPI, or Zeno Cash.' }
    }

    const billId = await withTransaction(async (client) => {
      const pso = (
        await client.query<PsoOrder>(
          `SELECT pso_id, patient_id, cashier_id, cashier_name, order_source, order_slot, delivery_slot, coupon_code, is_bulk, comment, items_json, status
           FROM pso_orders WHERE pso_id = $1 FOR UPDATE`,
          [psoId],
        )
      ).rows[0]
      if (!pso) throw new Error('PSO not found.')
      if (pso.status !== 'PENDING') throw new Error(`PSO is already ${pso.status.toLowerCase()}.`)

      const rawItems = Array.isArray(pso.items_json) ? pso.items_json : []
      const billItems: BillItemInput[] = rawItems.map((it) => ({
        medicineId: Number(it.medicine_id),
        batchId: Number(it.batch_id),
        qty: Number(it.quantity),
      }))
      if (billItems.length === 0) throw new Error('PSO has no items.')

      const cashierId = pso.cashier_id ?? session.cashier.id
      const cashierName = pso.cashier_name || session.cashier.name

      const slot = pso.delivery_slot ?? pso.order_slot ?? null
      const created = await finalizeBillInTx(client, {
        customerId: pso.patient_id,
        cashierId,
        cashierName,
        items: billItems,
        orderMode: 'Delivery',
        orderSource: pso.order_source,
        orderSlot: slot,
        deliverySlot: slot,
        couponCode: pso.coupon_code ?? null,
        comment: pso.comment,
        isBulk: pso.is_bulk,
        paymentMethod: paymentMode,
        paymentRef: '',
        asOrder: false,
      })

      await client.query(
        `UPDATE pso_orders
         SET status = 'DELIVERED', payment_mode = $1, bill_id = $2, delivered_at = now()
         WHERE pso_id = $3`,
        [paymentMode, created.id, psoId],
      )
      return created.id
    })

    const bill = await getBillDetail(billId)
    if (!bill) return { ok: false, error: 'Bill created but could not be loaded.' }

    scheduleDebouncedSync()
    revalidatePath('/', 'layout')
    return { ok: true, psoId, bill }
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : 'Could not complete delivery.' }
  }
}

/** Cancels a PENDING PSO without generating a bill or affecting stock/revenue. */
export async function cancelPsoOrder(psoId: number): Promise<CancelPsoResult> {
  try {
    await requireSession()
    if (!Number.isInteger(psoId) || psoId <= 0) return { ok: false, error: 'Invalid PSO ID.' }
    const rows = await query<{ pso_id: number }>(
      `UPDATE pso_orders SET status = 'CANCELLED' WHERE pso_id = $1 AND status = 'PENDING' RETURNING pso_id`,
      [psoId],
    )
    if (!rows[0]) return { ok: false, error: 'Pending PSO not found.' }
    revalidatePath('/', 'layout')
    return { ok: true, psoId }
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : 'Could not cancel PSO.' }
  }
}
