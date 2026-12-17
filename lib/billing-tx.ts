import 'server-only'
import type { PoolClient } from 'pg'
import { enqueueBillSyncInTx } from './sync-queue'
import {
  computeBillSummary,
  normalizeGstRate,
  resolveDiscount,
  round2,
  type BillLineDraft,
  type DiscountMode,
  type PricingRule,
} from './pricing'

export const BILL_SOURCES = ['Walkin', 'Phone', 'Online'] as const
export const BILL_METHODS = ['Cash', 'UPI', 'Paytm', 'Card', 'Wallet', 'Split'] as const
export const SPLIT_PAYMENT_KEYS = ['Cash', 'UPI', 'Paytm', 'Card', 'Wallet'] as const
export const MAX_QTY_PER_BATCH = 500

export type PaymentMethodType = (typeof BILL_METHODS)[number]
export type BillItemInput = { medicineId: number; batchId: number; qty: number }

export type FinalizeBillParams = {
  customerId: number | null
  cashierId: number
  cashierName: string
  items: BillItemInput[]
  orderMode: 'Pickup' | 'Delivery'
  orderSource: string
  orderSlot: string | null
  deliverySlot?: string | null
  comment: string | null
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

export type UpdateBillParams = {
  billId: number
  customerId: number | null
  editedBy: string
  items: BillItemInput[]
  paymentMethod: PaymentMethodType
  paymentRef: string
  splitBreakdown?: Record<string, number>
  discountMode?: DiscountMode
  discountValue?: number | null
  discountOverride?: number | null
  allowExpiredOverride?: boolean
}

function aggregatePerBatch(items: BillItemInput[]) {
  if (!Array.isArray(items) || items.length === 0) throw new Error('Bill must contain at least one item.')
  if (items.length > 60) throw new Error('Too many line items.')
  const perBatch = new Map<number, { medicineId: number; qty: number }>()
  for (const item of items) {
    if (!Number.isInteger(item.qty) || item.qty <= 0) throw new Error('Quantities must be whole numbers above 0.')
    if (!Number.isInteger(item.batchId) || !Number.isInteger(item.medicineId)) throw new Error('Select a batch for every item.')
    const prev = perBatch.get(item.batchId)
    perBatch.set(item.batchId, { medicineId: item.medicineId, qty: (prev?.qty ?? 0) + item.qty })
  }
  for (const v of perBatch.values()) {
    if (v.qty > MAX_QTY_PER_BATCH) throw new Error(`Maximum ${MAX_QTY_PER_BATCH} units per batch.`)
  }
  return perBatch
}

function resolvePaymentBreakdown(
  method: PaymentMethodType,
  grand: number,
  asOrder: boolean,
  splitBreakdown?: Record<string, number>,
) {
  let breakdown: Record<string, number> = { [method]: grand }
  if (!asOrder && method === 'Split') {
    breakdown = {}
    for (const key of SPLIT_PAYMENT_KEYS) {
      const v = round2(Number(splitBreakdown?.[key] ?? 0))
      if (!Number.isFinite(v) || v < 0) throw new Error('Invalid split amount.')
      if (v > 0) breakdown[key] = v
    }
    const sum = round2(Object.values(breakdown).reduce((a, x) => a + x, 0))
    if (Math.abs(sum - grand) > 0.01) throw new Error(`Split amounts (₹${sum}) must equal the bill total (₹${grand}).`)
  }
  return breakdown
}

async function computeBillLines(
  client: PoolClient,
  perBatch: Map<number, { medicineId: number; qty: number }>,
  customerTier: string | null,
  asOrder: boolean,
  restoredByBatch: Map<number, number> = new Map(),
  discountMode: DiscountMode = 'auto',
  discountValue: number | null = null,
  allowExpiredOverride = false,
) {
  const rules = (await client.query<PricingRule>('SELECT * FROM pricing_rules WHERE is_active = true')).rows
  const batchIds = [...perBatch.keys()]
  const batches = (
    await client.query(
      `SELECT b.id, b.medicine_id, b.quantity, b.mrp::float AS mrp,
              COALESCE(NULLIF(b.purchase_price, 0), m.purchase_price, 0)::float AS cost,
              b.expiry_date >= (now() AT TIME ZONE 'Asia/Kolkata')::date AS sellable, m.drug_type, m.gst_rate::float AS gst, m.salt_composition
       FROM stock_batches b JOIN medicines m ON m.id = b.medicine_id
       WHERE b.id = ANY($1::int[]) FOR UPDATE OF b`,
      [batchIds],
    )
  ).rows
  const batchMap = new Map(batches.map((b) => [b.id, b]))

  const salts = [...new Set(batches.map((b) => b.salt_composition).filter(Boolean))]
  const avgRows = salts.length
    ? (
        await client.query(
          `SELECT m.salt_composition, avg(b.mrp)::float AS avg_mrp FROM medicines m JOIN stock_batches b ON b.medicine_id = m.id
           WHERE m.drug_type = 'Ethical' AND m.salt_composition = ANY($1::text[]) GROUP BY 1`,
          [salts],
        )
      ).rows
    : []
  const ethicalAvg = new Map(avgRows.map((r) => [r.salt_composition, r.avg_mrp]))

  const drafts: BillLineDraft[] = []
  const meta: { medicineId: number; batchId: number; drugType: string; qty: number; mrp: number; cost: number }[] = []
  let savings = 0

  for (const [batchId, { medicineId, qty }] of perBatch) {
    const b = batchMap.get(batchId)
    if (!b || b.medicine_id !== medicineId) throw new Error('Batch does not match the selected medicine.')
    const restoredQty = restoredByBatch.get(batchId) ?? 0
    if (!b.sellable && qty > restoredQty && !allowExpiredOverride) {
      throw new Error('This batch is EXPIRED! Admin override is required.')
    }
    if (!asOrder && b.quantity < qty) throw new Error(`Only ${b.quantity} units available in a selected batch.`)
    const { percent, flat } = resolveDiscount(rules, customerTier, b.drug_type)
    const gstRate = normalizeGstRate(b.gst)
    drafts.push({ mrp: b.mrp, qty, gstRate, tierPercent: percent, tierFlat: flat })
    meta.push({ medicineId, batchId, drugType: b.drug_type, qty, mrp: b.mrp, cost: b.cost })
    if (b.drug_type === 'Generic' && ethicalAvg.get(b.salt_composition)) {
      savings += Math.max(0, (ethicalAvg.get(b.salt_composition) - b.mrp) * qty)
    }
  }

  if (discountValue != null && (!Number.isFinite(discountValue) || discountValue < 0)) {
    throw new Error('Discount cannot be negative.')
  }

  const summary = computeBillSummary(drafts, discountMode, discountValue)

  const lines = meta.map((m, i) => {
    const l = summary.items[i]
    return [m.medicineId, m.batchId, m.drugType, m.qty, m.mrp, m.cost, m.cost, l.gstRate, l.discount, l.taxable, l.cgst, l.sgst, l.tax, l.net]
  })

  return {
    subtotal: summary.gross,
    discountTotal: summary.discount,
    taxableAmount: summary.taxable,
    cgstAmount: summary.cgst,
    sgstAmount: summary.sgst,
    totalGst: summary.totalGst,
    grand: summary.finalPayable,
    savings: round2(savings),
    lines,
  }
}

/** Validates line items, locks sellable batches, deducts stock, and inserts a bill inside an active transaction. */
export async function finalizeBillInTx(client: PoolClient, params: FinalizeBillParams) {
  if (!BILL_METHODS.includes(params.paymentMethod)) throw new Error('Invalid payment method.')
  const perBatch = aggregatePerBatch(params.items)
  const orderMode = params.orderMode === 'Delivery' ? 'Delivery' : 'Pickup'
  const orderSource = BILL_SOURCES.includes(params.orderSource as (typeof BILL_SOURCES)[number]) ? params.orderSource : 'Walkin'
  const asOrder = Boolean(params.asOrder)

  const customer = params.customerId
    ? (await client.query('SELECT id, name, phone, customer_tier, wallet_cash::float AS wallet_cash FROM customers WHERE id = $1 FOR UPDATE', [params.customerId])).rows[0]
    : (await client.query("SELECT id, name, phone, customer_tier, wallet_cash::float AS wallet_cash FROM customers WHERE patient_code = '000000000'")).rows[0]
  if (!customer) throw new Error('Customer not found.')

  let effectiveMode: DiscountMode = 'percent'
  let effectiveValue: number | null = 0
  let appliedCouponCode: string | null = null

  const cleanCoupon = params.couponCode?.trim().toUpperCase() || ''
  if (cleanCoupon) {
    const couponRow = (
      await client.query<{ code: string; discount_type: string; discount_value: number }>(
        'SELECT code, discount_type, discount_value::float AS discount_value FROM discount_coupons WHERE code = $1 AND is_active = 1 LIMIT 1',
        [cleanCoupon],
      )
    ).rows[0]
    if (!couponRow) throw new Error(`Coupon "${cleanCoupon}" is invalid or inactive.`)
    appliedCouponCode = couponRow.code
    effectiveMode = couponRow.discount_type === 'FLAT' ? 'flat' : 'percent'
    effectiveValue = couponRow.discount_value
  } else if ((params.discountMode === 'flat' || params.discountMode === 'percent') && params.discountValue != null) {
    effectiveMode = params.discountMode
    effectiveValue = params.discountValue
  }

  const computed = await computeBillLines(
    client,
    perBatch,
    customer.customer_tier,
    asOrder,
    new Map(),
    effectiveMode,
    effectiveValue,
    Boolean(params.allowExpiredOverride),
  )
  const breakdown = resolvePaymentBreakdown(params.paymentMethod, computed.grand, asOrder, params.splitBreakdown)

  const walletUse = asOrder ? 0 : breakdown.Wallet ?? 0
  if (walletUse > 0) {
    if (walletUse > Number(customer.wallet_cash)) throw new Error('Insufficient Zeno Cash wallet balance.')
    await client.query('UPDATE customers SET wallet_cash = wallet_cash - $1 WHERE id = $2', [walletUse, customer.id])
  }

  if (params.openOrderId) {
    await client.query("DELETE FROM bill_items WHERE bill_id = $1 AND bill_id IN (SELECT id FROM bills WHERE status = 'Open')", [params.openOrderId])
    await client.query("DELETE FROM bills WHERE id = $1 AND status = 'Open'", [params.openOrderId])
  }

  const id = (await client.query("SELECT nextval(pg_get_serial_sequence('bills','id'))::int AS id")).rows[0].id as number
  const now = new Date()
  const billNumber = `${asOrder ? 'OR' : 'VN'}/${String(now.getFullYear()).slice(-2)}${String(now.getMonth() + 1).padStart(2, '0')}/${String(id).padStart(5, '0')}`
  await client.query(
    `INSERT INTO bills (id, bill_number, customer_id, patient_name, patient_phone, cashier_id, cashier_name, status, order_mode, order_source, order_slot, delivery_slot, coupon_code, is_bulk, comment,
       subtotal, discount_total, tax_total, taxable_amount, cgst_amount, sgst_amount, total_gst, grand_total, final_payable, generic_savings, payment_method, payment_ref, payment_breakdown)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,$24,$25,$26,$27,$28)`,
    [
      id, billNumber, customer.id, customer.name || null, customer.phone || null, params.cashierId, params.cashierName,
      asOrder ? 'Open' : 'Billed', orderMode, orderSource,
      params.orderSlot?.slice(0, 30) || null, params.deliverySlot?.slice(0, 30) || null, appliedCouponCode, Boolean(params.isBulk), params.comment?.slice(0, 300) || null,
      computed.subtotal, computed.discountTotal, computed.totalGst,
      computed.taxableAmount, computed.cgstAmount, computed.sgstAmount, computed.totalGst,
      computed.grand, computed.grand, computed.savings,
      params.paymentMethod, params.paymentRef?.slice(0, 80) || null, JSON.stringify(breakdown),
    ],
  )
  for (const l of computed.lines) {
    await client.query(
      `INSERT INTO bill_items (bill_id, medicine_id, batch_id, selected_type, quantity, unit_mrp, unit_purchase_cost, purchase_price_at_sale, gst_rate, discount_amount, taxable_amount, cgst_amount, sgst_amount, total_gst, line_total)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15)`,
      [id, ...l],
    )
    if (!asOrder) await client.query('UPDATE stock_batches SET quantity = quantity - $1 WHERE id = $2', [l[3], l[1]])
  }
  if (!asOrder) {
    await enqueueBillSyncInTx(
      client,
      id,
      computed.lines.map((l) => Number(l[0])),
    )
  }
  return { id, billNumber }
}

/**
 * Atomically reconciles inventory (restores old sold qty -> validates new qty -> deducts new qty)
 * and updates bill_items + bills while locking original bill_number and created_at.
 */
export async function updateBillInTx(client: PoolClient, params: UpdateBillParams) {
  if (!Number.isInteger(params.billId) || params.billId <= 0) throw new Error('Invalid bill ID.')
  if (!BILL_METHODS.includes(params.paymentMethod)) throw new Error('Invalid payment method.')

  const existing = (
    await client.query<{
      id: number
      bill_number: string
      customer_id: number | null
      status: string
      payment_breakdown: Record<string, number> | null
    }>('SELECT id, bill_number, customer_id, status, payment_breakdown FROM bills WHERE id = $1 FOR UPDATE', [params.billId])
  ).rows[0]
  if (!existing) throw new Error('Bill not found.')

  const isOpen = existing.status === 'Open'

  const oldItems = (
    await client.query<{ medicine_id: number; batch_id: number | null; quantity: number }>(
      'SELECT medicine_id, batch_id, quantity FROM bill_items WHERE bill_id = $1',
      [params.billId],
    )
  ).rows

  const restoredByBatch = new Map<number, number>()
  for (const old of oldItems) {
    if (old.batch_id && old.quantity > 0) {
      restoredByBatch.set(old.batch_id, (restoredByBatch.get(old.batch_id) ?? 0) + old.quantity)
    }
  }
  if (!isOpen && restoredByBatch.size > 0) {
    for (const [batchId, qty] of restoredByBatch) {
      await client.query('UPDATE stock_batches SET quantity = quantity + $1 WHERE id = $2', [qty, batchId])
    }
  }

  const oldWallet = !isOpen ? Number(existing.payment_breakdown?.Wallet ?? 0) : 0
  if (oldWallet > 0 && existing.customer_id) {
    await client.query('UPDATE customers SET wallet_cash = wallet_cash + $1 WHERE id = $2', [oldWallet, existing.customer_id])
  }

  const perBatch = aggregatePerBatch(params.items)
  const customer = params.customerId
    ? (await client.query('SELECT id, name, phone, customer_tier, wallet_cash::float AS wallet_cash FROM customers WHERE id = $1 FOR UPDATE', [params.customerId])).rows[0]
    : (await client.query("SELECT id, name, phone, customer_tier, wallet_cash::float AS wallet_cash FROM customers WHERE patient_code = '000000000'")).rows[0]
  if (!customer) throw new Error('Customer not found.')

  const dMode: DiscountMode =
    params.discountMode ?? (params.discountOverride != null ? 'flat' : 'auto')
  const dVal = params.discountValue !== undefined ? params.discountValue : (params.discountOverride ?? null)

  const computed = await computeBillLines(
    client,
    perBatch,
    customer.customer_tier,
    isOpen,
    restoredByBatch,
    dMode,
    dVal,
    Boolean(params.allowExpiredOverride),
  )
  const breakdown = resolvePaymentBreakdown(params.paymentMethod, computed.grand, isOpen, params.splitBreakdown)

  const walletUse = isOpen ? 0 : breakdown.Wallet ?? 0
  if (walletUse > 0) {
    if (walletUse > Number(customer.wallet_cash)) throw new Error('Insufficient Zeno Cash wallet balance.')
    await client.query('UPDATE customers SET wallet_cash = wallet_cash - $1 WHERE id = $2', [walletUse, customer.id])
  }

  await client.query('DELETE FROM bill_items WHERE bill_id = $1', [params.billId])
  for (const l of computed.lines) {
    await client.query(
      `INSERT INTO bill_items (bill_id, medicine_id, batch_id, selected_type, quantity, unit_mrp, unit_purchase_cost, purchase_price_at_sale, gst_rate, discount_amount, taxable_amount, cgst_amount, sgst_amount, total_gst, line_total)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15)`,
      [params.billId, ...l],
    )
    if (!isOpen) await client.query('UPDATE stock_batches SET quantity = quantity - $1 WHERE id = $2', [l[3], l[1]])
  }

  await client.query(
    `UPDATE bills
     SET customer_id = $1,
         patient_name = $2,
         patient_phone = $3,
         subtotal = $4,
         discount_total = $5,
         tax_total = $6,
         taxable_amount = $7,
         cgst_amount = $8,
         sgst_amount = $9,
         total_gst = $10,
         grand_total = $11,
         final_payable = $12,
         generic_savings = $13,
         payment_method = $14,
         payment_ref = $15,
         payment_breakdown = $16,
         updated_at = now(),
         edited_by = $17
     WHERE id = $18`,
    [
      customer.id,
      customer.name || null,
      customer.phone || null,
      computed.subtotal,
      computed.discountTotal,
      computed.totalGst,
      computed.taxableAmount,
      computed.cgstAmount,
      computed.sgstAmount,
      computed.totalGst,
      computed.grand,
      computed.grand,
      computed.savings,
      params.paymentMethod,
      params.paymentRef?.slice(0, 80) || null,
      JSON.stringify(breakdown),
      params.editedBy,
      params.billId,
    ],
  )

  if (!isOpen) {
    const touchedMeds = [...oldItems.map((o) => o.medicine_id), ...computed.lines.map((l) => Number(l[0]))]
    await enqueueBillSyncInTx(client, existing.id, touchedMeds)
  }

  return { id: existing.id, billNumber: existing.bill_number }
}
