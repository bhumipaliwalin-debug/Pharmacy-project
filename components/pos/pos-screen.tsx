'use client'

import { useEffect, useMemo, useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { createBill } from '@/app/actions/bills'
import { createPsoOrder } from '@/app/actions/pso'
import { lockPrices } from '@/app/actions/session'
import { isAdminRole } from '@/lib/cashiers'
import type { DiscountCoupon } from '@/lib/coupons-shared'
import { isValidDeliverySlot, type DeliverySlotId } from '@/lib/delivery-slots'
import { emitDataUpdated, useDataRefresh } from '@/lib/events'
import { daysUntil, formatDateTime, formatExpiry } from '@/lib/format'
import { computeBillSummary, round2, type BillLineDraft } from '@/lib/pricing'
import type { PsoOrder } from '@/lib/pso-types'
import { CashierLogin } from '../cashier-login'
import { Modal } from '../modal'
import { PosButton } from '../pos-ui'
import { PsoSlip } from '../pso-slip'
import { Receipt, type ReceiptData } from '../receipt'
import { AlternativesPanel, type AlternativeSearchData } from './alternatives-panel'
import { BatchModal } from './batch-modal'
import { CheckoutBar, type CashierOption, type PaymentMethod, type Totals } from './checkout-bar'
import { CompareTable } from './compare-table'
import { PatientPanel, type QuickAddResult } from './patient-panel'
import { HelpModal, LoadBillModal, OrdersModal, PendingPsosModal, PriceUnlockModal } from './pos-dialogs'
import { PosToolbar, type OrderMeta } from './pos-toolbar'
import { expiredBatch, fefoBatch, fetcher, findItem, loadCompare, priceRow, type CartRow, type CompareResult, type Customer, type PricingRule } from './types'

type BillDetail = Omit<ReceiptData, 'items' | 'customer'> & {
  id: number
  order_mode: string
  order_source: string
  order_slot: string | null
  comment: string | null
  customer: (ReceiptData['customer'] & { id: number; customer_tier?: string | null }) | null
  items: (ReceiptData['items'][number] & {
    medicine_id: number
    batch_id: number | null
    live_stock_qty?: number
    has_expired_stock?: boolean
  })[]
}

const CASHIER_STORAGE_KEY = 'pos_selected_cashier_id'

let keySeq = 0
const nextKey = () => `row-${++keySeq}`

export function PosScreen({
  rules,
  initialCoupons,
  walkIn,
  cashiers,
  initialCashierId,
  isAdmin: initialIsAdmin,
  priceUnlocked,
  initialPsos,
  initialLoadBillId,
}: {
  rules: PricingRule[]
  initialCoupons: DiscountCoupon[]
  walkIn: Customer
  cashiers: CashierOption[]
  initialCashierId: number | null
  isAdmin: boolean
  priceUnlocked: boolean
  initialPsos: PsoOrder[]
  initialLoadBillId?: number | null
}) {
  const router = useRouter()
  const [rows, setRows] = useState<CartRow[]>([])
  const [customer, setCustomer] = useState<Customer>(walkIn)
  const [cashierId, setCashierId] = useState<number | null>(() =>
    cashiers.some((c) => c.id === initialCashierId) ? initialCashierId : (cashiers[0]?.id ?? null),
  )
  const [collapsed, setCollapsed] = useState(false)
  const [customerView, setCustomerView] = useState(false)
  const [showPatent, setShowPatent] = useState(true)
  const [orderSlot, setOrderSlot] = useState('')
  const [meta, setMeta] = useState<OrderMeta>({ mode: 'Pickup', source: 'Walkin', comment: '', bulk: false })
  const [method, setMethod] = useState<PaymentMethod>('Cash')
  const [paymentRef, setPaymentRef] = useState('')
  const [split, setSplit] = useState<Record<string, string>>({})
  const [openOrderId, setOpenOrderId] = useState<number | null>(null)
  const [coupons, setCoupons] = useState<DiscountCoupon[]>(initialCoupons)
  const [selectedCouponCode, setSelectedCouponCode] = useState('')
  const [dialog, setDialog] = useState<null | 'unlock' | 'load' | 'orders' | 'psos' | 'help'>(null)
  const [switchToCashier, setSwitchToCashier] = useState<CashierOption | null>(null)
  const [batchKey, setBatchKey] = useState<string | null>(null)
  const [receipt, setReceipt] = useState<ReceiptData | null>(null)
  const [pendingPsos, setPendingPsos] = useState<PsoOrder[]>(initialPsos)
  const [psoSlip, setPsoSlip] = useState<PsoOrder | null>(null)
  const [alternatives, setAlternatives] = useState<AlternativeSearchData | null>(null)
  const [findingAlternatives, setFindingAlternatives] = useState(false)
  const [expiredAlert, setExpiredAlert] = useState<{
    medicineId: number
    brandName: string
    batchId: number
    batchNumber: string
    expiryDate: string
    qty: number
    keyToUpdate?: string
    compare?: CompareResult
  } | null>(null)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [skippedWarning, setSkippedWarning] = useState('')
  const [pending, startTransition] = useTransition()

  useEffect(() => {
    if (initialCashierId && cashiers.some((c) => c.id === initialCashierId)) {
      setCashierId(initialCashierId)
    }
  }, [initialCashierId, cashiers])

  useEffect(() => {
    if (initialLoadBillId) {
      void loadBillById(initialLoadBillId, false)
    }
    // Load bill when navigated from Previous Bills Edit Bill action.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialLoadBillId])

  const selectedCashier = cashiers.find((c) => c.id === cashierId) ?? null
  const isAdmin = selectedCashier ? isAdminRole(selectedCashier.role) : initialIsAdmin
  const effectivePriceUnlocked = isAdmin && priceUnlocked

  const handleCashierChange = (nextId: number | null) => {
    if (!nextId || nextId === cashierId) return
    const target = cashiers.find((c) => c.id === nextId) ?? null
    if (target) setSwitchToCashier(target)
  }

  useEffect(() => {
    setCoupons(initialCoupons)
  }, [initialCoupons])

  useDataRefresh(['coupons_updated'], async () => {
    try {
      const fresh: DiscountCoupon[] = await fetcher('/api/coupons')
      setCoupons(fresh)
      setSelectedCouponCode((cur) => (cur && fresh.some((c) => c.code === cur) ? cur : ''))
    } catch {
      // keep existing coupons if refresh fails
    }
  })

  const activeCoupon = useMemo(
    () => coupons.find((c) => c.code === selectedCouponCode) ?? null,
    [coupons, selectedCouponCode],
  )

  const tier = customer.customer_tier ?? null

  const totals: Totals = useMemo(() => {
    const drafts: BillLineDraft[] = []
    let savings = 0
    let itemsCount = 0
    let cost: number | null = 0

    for (const r of rows) {
      const p = priceRow(r, rules, tier)
      if (!p) continue
      drafts.push({
        mrp: p.mrp,
        qty: r.qty,
        gstRate: p.item.gst_rate,
        tierPercent: 0,
        tierFlat: 0,
      })
      savings += p.savings
      itemsCount += r.qty
      cost = p.cost != null && cost != null ? cost + p.cost : null
    }

    const mode = activeCoupon ? (activeCoupon.discount_type === 'FLAT' ? 'flat' : 'percent') : 'percent'
    const val = activeCoupon ? Number(activeCoupon.discount_value) : 0
    const summary = computeBillSummary(drafts, mode, val)
    return {
      gross: summary.gross,
      discount: summary.discount,
      tax: summary.totalGst,
      taxable: summary.taxable,
      cgst: summary.cgst,
      sgst: summary.sgst,
      grand: summary.finalPayable,
      savings: round2(savings),
      cost,
      items: itemsCount,
    }
  }, [rows, rules, tier, activeCoupon])

  const updateRow = (key: string, patch: Partial<CartRow>) => setRows((rs) => rs.map((r) => (r.key === key ? { ...r, ...patch } : r)))

  const addDrug = async (id: number, qty = 1) => {
    setError('')
    setExpiredAlert(null)
    try {
      const compare = await loadCompare(id)
      const pickedItem = findItem(compare, id)
      const sellable = pickedItem ? fefoBatch(pickedItem) : null
      const expired = !sellable && pickedItem ? expiredBatch(pickedItem) : null
      if (expired && pickedItem) {
        setExpiredAlert({
          medicineId: id,
          brandName: pickedItem.brand_name,
          batchId: expired.id,
          batchNumber: expired.batch_number,
          expiryDate: expired.expiry_date,
          qty,
          compare,
        })
        setError(`This batch is EXPIRED! (${pickedItem.brand_name} • Batch ${expired.batch_number}, exp ${formatExpiry(expired.expiry_date)})`)
        return
      }
      setRows((rs) => {
        const existing = rs.find((r) => r.selectedId === id)
        if (existing) return rs.map((r) => (r === existing ? { ...r, qty: Math.min(r.qty + qty, 500) } : r))
        const item = pickedItem
        return [
          ...rs,
          {
            key: nextKey(),
            compare,
            selectedId: id,
            salt_composition: item?.salt_composition ?? (compare.salt || null),
            batchId: item ? (sellable?.id ?? null) : null,
            qty,
          },
        ]
      })
    } catch {
      setError('Could not load that medicine.')
    }
  }

  const quickAddMedicine = async (medicineId: number): Promise<QuickAddResult> => {
    setError('')
    try {
      const res = await fetch(`/api/inventory/item?id=${medicineId}`, { cache: 'no-store' })
      if (!res.ok) return { ok: false, message: 'Out of stock' }
      const live = (await res.json()) as {
        id: number
        brand_name: string
        stock_qty: number
        mrp: number
        gst_rate: number
        has_expired_stock: boolean
      }
      if (!live || live.stock_qty <= 0) {
        return { ok: false, message: live?.has_expired_stock ? 'Batch expired' : 'Out of stock' }
      }

      const existing = rows.find((r) => r.selectedId === medicineId)
      if (existing) {
        const item = findItem(existing.compare, medicineId)
        const batch = item?.batches.find((b) => b.id === existing.batchId)
        if (batch && daysUntil(batch.expiry_date) < 0) {
          return { ok: false, message: 'Batch expired' }
        }
        const maxAvail = batch ? batch.quantity : live.stock_qty
        if (existing.qty >= maxAvail) {
          return { ok: false, message: 'Out of stock' }
        }
        setRows((rs) =>
          rs.map((r) => (r.key === existing.key ? { ...r, qty: Math.min(r.qty + 1, maxAvail, 500) } : r)),
        )
        return { ok: true, brandName: live.brand_name }
      }

      const compare = await loadCompare(medicineId)
      const pickedItem = findItem(compare, medicineId)
      const sellable = pickedItem ? fefoBatch(pickedItem) : null
      if (!sellable) {
        const exp = pickedItem ? expiredBatch(pickedItem) : null
        return { ok: false, message: exp ? 'Batch expired' : 'Out of stock' }
      }
      setRows((rs) => {
        const current = rs.find((r) => r.selectedId === medicineId)
        if (current) {
          return rs.map((r) => (r.key === current.key ? { ...r, qty: Math.min(r.qty + 1, sellable.quantity, 500) } : r))
        }
        return [
          ...rs,
          {
            key: nextKey(),
            compare,
            selectedId: medicineId,
            salt_composition: pickedItem?.salt_composition ?? (compare.salt || null),
            batchId: sellable.id,
            qty: 1,
          },
        ]
      })
      return { ok: true, brandName: live.brand_name }
    } catch {
      return { ok: false, message: 'Could not check live stock' }
    }
  }

  const findAlternatives = async (queryText: string) => {
    setError('')
    setFindingAlternatives(true)
    try {
      const data: AlternativeSearchData = await fetcher(
        `/api/medicines/alternatives?q=${encodeURIComponent(queryText)}`,
      )
      setAlternatives(data)
    } catch {
      setError('Could not fetch medicine alternatives.')
    } finally {
      setFindingAlternatives(false)
    }
  }

  const selectItem = (key: string, itemId: number) => {
    const row = rows.find((r) => r.key === key)
    const item = row && findItem(row.compare, itemId)
    if (!item) return
    const sellable = fefoBatch(item)
    const expired = !sellable ? expiredBatch(item) : null
    if (expired) {
      setExpiredAlert({
        medicineId: itemId,
        brandName: item.brand_name,
        batchId: expired.id,
        batchNumber: expired.batch_number,
        expiryDate: expired.expiry_date,
        qty: row?.qty ?? 1,
        keyToUpdate: key,
        compare: row?.compare,
      })
      setError(`This batch is EXPIRED! (${item.brand_name} • Batch ${expired.batch_number}, exp ${formatExpiry(expired.expiry_date)})`)
      return
    }
    setError('')
    setExpiredAlert(null)
    updateRow(key, {
      selectedId: itemId,
      salt_composition: item.salt_composition ?? (row?.compare.salt || null),
      batchId: sellable?.id ?? null,
    })
  }

  const overrideAddExpired = () => {
    if (!expiredAlert || !isAdmin) return
    const alert = expiredAlert
    setExpiredAlert(null)
    setError('')
    if (alert.keyToUpdate) {
      const targetRow = rows.find((r) => r.key === alert.keyToUpdate)
      const item = targetRow && findItem(targetRow.compare, alert.medicineId)
      updateRow(alert.keyToUpdate, {
        selectedId: alert.medicineId,
        salt_composition: item?.salt_composition ?? targetRow?.salt_composition ?? null,
        batchId: alert.batchId,
      })
      setNotice(`Admin override: Added expired batch ${alert.batchNumber} (${alert.brandName}).`)
      return
    }
    if (alert.compare) {
      const compare = alert.compare
      const item = findItem(compare, alert.medicineId)
      setRows((rs) => [
        ...rs,
        {
          key: nextKey(),
          compare,
          selectedId: alert.medicineId,
          salt_composition: item?.salt_composition ?? (compare.salt || null),
          batchId: alert.batchId,
          qty: alert.qty,
        },
      ])
      setNotice(`Admin override: Added expired batch ${alert.batchNumber} (${alert.brandName}).`)
    }
  }

  const refreshCompares = async () => {
    const fresh = await Promise.all(rows.map((r) => loadCompare(r.selectedId).catch(() => r.compare)))
    setRows((rs) => rs.map((r, i) => ({ ...r, compare: fresh[i] ?? r.compare })))
  }

  const resetCart = () => {
    setRows([])
    setCustomer(walkIn)
    setMeta({ mode: 'Pickup', source: 'Walkin', comment: '', bulk: false })
    setMethod('Cash')
    setPaymentRef('')
    setSplit({})
    setOpenOrderId(null)
    setSelectedCouponCode('')
    setOrderSlot('')
    setSkippedWarning('')
  }

  const loadBillById = async (billId: number, asOpenOrder: boolean): Promise<string | null> => {
    setError('')
    setSkippedWarning('')
    try {
      const bill: BillDetail = await fetcher(`/api/bills/${billId}`)
      const compares = await Promise.all(bill.items.map((it) => loadCompare(it.medicine_id)))
      const newRows: CartRow[] = []
      const skipped: string[] = []

      bill.items.forEach((it, i) => {
        const compare = compares[i]
        const item = findItem(compare, it.medicine_id)
        const sellable = item ? fefoBatch(item) : null
        const liveQty = it.live_stock_qty ?? item?.qty ?? 0
        if (!item || liveQty <= 0 || !sellable) {
          const isExpired = Boolean(it.has_expired_stock || (item && expiredBatch(item)))
          skipped.push(`${it.brand_name} (${isExpired ? 'Expired' : 'Out of stock'})`)
          return
        }
        newRows.push({
          key: nextKey(),
          compare,
          selectedId: it.medicine_id,
          salt_composition: item.salt_composition ?? it.salt_composition ?? (compare.salt || null),
          batchId: sellable.id,
          qty: Math.min(Math.max(1, it.quantity), sellable.quantity),
        })
      })

      setRows(newRows)
      if (bill.customer?.phone) {
        const found: Customer[] = await fetcher(`/api/customers/search?q=${encodeURIComponent(bill.customer.phone)}`)
        const match = found.find((c) => c.id === bill.customer?.id)
        if (match) setCustomer(match)
      } else {
        setCustomer(walkIn)
      }

      setOpenOrderId(asOpenOrder ? bill.id : null)
      setSelectedCouponCode('')
      setMethod('Cash')
      setPaymentRef('')
      setSplit({})
      setMeta({
        mode: asOpenOrder && bill.order_mode === 'Delivery' ? 'Delivery' : 'Pickup',
        source: (bill.order_source as OrderMeta['source']) ?? 'Walkin',
        comment: asOpenOrder ? (bill.comment ?? '') : '',
        bulk: false,
      })
      setOrderSlot(asOpenOrder && isValidDeliverySlot(bill.order_slot) ? bill.order_slot : '')

      if (skipped.length > 0) {
        setSkippedWarning(`Skipped unavailable items from previous order: ${skipped.join(', ')}`)
      }
      setNotice(
        asOpenOrder
          ? `Loaded order ${bill.bill_number}. Create Bill to complete it.`
          : `Loaded items from previous order (${bill.bill_number}) — will save as a NEW bill`,
      )
      return null
    } catch {
      return 'Bill not found.'
    }
  }

  const submit = (asOrder: boolean) => {
    setError('')
    setNotice('')
    if (!selectedCashier) return setError('Please select a cashier before creating a bill.')
    const items = rows.map((r) => ({ medicineId: r.selectedId, batchId: r.batchId ?? 0, qty: r.qty }))
    if (items.some((i) => !i.batchId)) return setError('Every line needs an in-stock batch. Remove or switch items marked "No stock".')
    const hasExpiredBatch = rows.some((r) => {
      const item = findItem(r.compare, r.selectedId)
      const b = item?.batches.find((x) => x.id === r.batchId)
      return b ? daysUntil(b.expiry_date) < 0 : false
    })
    if (hasExpiredBatch && !isAdmin) {
      return setError('This batch is EXPIRED! Only Admin (Megh) can override expired batches.')
    }
    if (!asOrder && meta.mode === 'Delivery' && !isValidDeliverySlot(orderSlot)) {
      return setError('Please select a Delivery Slot (12-3, 3-6, or 6-9) before creating a PSO.')
    }
    let splitBreakdown: Record<string, number> | undefined
    if (method === 'Split' && !asOrder) {
      splitBreakdown = Object.fromEntries(Object.entries(split).map(([k, v]) => [k, Number(v) || 0]).filter(([, v]) => (v as number) > 0))
    }
    startTransition(async () => {
      if (!asOrder && meta.mode === 'Delivery') {
        const res = await createPsoOrder({
          customerId: customer.id,
          cashierId: selectedCashier.id,
          items,
          orderSource: meta.source,
          orderSlot: orderSlot || null,
          deliverySlot: orderSlot as DeliverySlotId,
          comment: meta.comment,
          isBulk: meta.bulk,
          paymentMethod: method,
          couponCode: activeCoupon?.code ?? null,
        })
        if (!res.ok) return setError(res.error)
        setPendingPsos((prev) => [res.pso, ...prev])
        setPsoSlip(res.pso)
        setNotice(`Created Delivery PSO ${res.pso.pso_number}. Stock and revenue remain unchanged until delivered.`)
        emitDataUpdated('pso_updated')
        resetCart()
        router.refresh()
        return
      }
      const res = await createBill({
        customerId: customer.id,
        cashierId: selectedCashier.id,
        items,
        orderMode: meta.mode,
        orderSource: meta.source,
        orderSlot: orderSlot === 'Immediate' ? null : orderSlot,
        comment: meta.comment,
        isBulk: meta.bulk,
        paymentMethod: method,
        paymentRef,
        splitBreakdown,
        asOrder,
        openOrderId,
        couponCode: activeCoupon?.code ?? null,
        allowExpiredOverride: hasExpiredBatch && isAdmin,
      })
      if (!res.ok) return setError(res.error)
      const bill: BillDetail = await fetcher(`/api/bills/${res.id}`)
      setReceipt(bill)
      emitDataUpdated('bills_updated', 'inventory_updated')
      resetCart()
      router.refresh()
    })
  }

  const printCurrent = () => {
    if (rows.length === 0 && receipt) return setTimeout(() => window.print(), 50)
    if (rows.length === 0) return setError('Nothing to print yet.')
    const estimate: ReceiptData = {
      bill_number: 'ESTIMATE',
      created_at: new Date().toISOString(),
      status: 'Open',
      cashier_name: selectedCashier?.name ?? null,
      customer: customer.patient_code === '000000000' ? null : customer,
      items: rows.flatMap((r) => {
        const p = priceRow(r, rules, tier)
        if (!p) return []
        return [{ brand_name: p.item.brand_name, pack_size: p.item.pack_size, salt_composition: p.item.salt_composition, batch_number: p.batch?.batch_number ?? null, expiry_date: p.batch?.expiry_date ?? null, quantity: r.qty, unit_mrp: p.mrp, discount_amount: p.line.discount, line_total: p.line.net, gst_rate: p.item.gst_rate, selected_type: p.item.drug_type }]
      }),
      subtotal: totals.gross,
      discount_total: totals.discount,
      coupon_code: activeCoupon?.code ?? null,
      coupon_type: activeCoupon?.discount_type ?? null,
      coupon_value: activeCoupon ? Number(activeCoupon.discount_value) : null,
      tax_total: totals.tax,
      taxable_amount: totals.taxable,
      cgst_amount: totals.cgst,
      sgst_amount: totals.sgst,
      total_gst: totals.tax,
      grand_total: totals.grand,
      generic_savings: totals.savings,
      payment_method: method,
    }
    setReceipt(estimate)
    setTimeout(() => window.print(), 50)
  }

  const batchRow = rows.find((r) => r.key === batchKey)
  const batchItem = batchRow ? findItem(batchRow.compare, batchRow.selectedId) : null

  return (
    <div className="flex min-h-[calc(100dvh-3rem)] flex-col">
      <PosToolbar
        meta={meta}
        onMeta={(nextMeta) => {
          setMeta(nextMeta)
          if (nextMeta.mode === 'Pickup') setOrderSlot('')
          setError('')
        }}
        customerView={customerView}
        onCustomerView={setCustomerView}
        showPatent={showPatent}
        onShowPatent={setShowPatent}
        isAdmin={isAdmin}
        priceUnlocked={effectivePriceUnlocked}
        onPriceToggle={() =>
          effectivePriceUnlocked
            ? startTransition(async () => {
                await lockPrices()
                router.refresh()
                await refreshCompares()
              })
            : setDialog('unlock')
        }
        onHelp={() => setDialog('help')}
        onLoadBill={() => setDialog('load')}
        onViewOrders={() => setDialog('orders')}
        onViewPsos={() => setDialog('psos')}
        pendingPsoCount={pendingPsos.length}
        onPrint={printCurrent}
        onCreateOrder={() => submit(true)}
        onAddDrug={(id) => addDrug(id, meta.bulk ? 10 : 1)}
        onFindAlternatives={findAlternatives}
        findingAlternatives={findingAlternatives}
        canOrder={rows.length > 0 && !pending}
      />
      <div className="flex min-h-0 flex-1">
        <PatientPanel
          key={customer.id}
          customer={customer}
          onCustomer={(c) => setCustomer(c ?? walkIn)}
          collapsed={collapsed}
          onToggle={() => setCollapsed((c) => !c)}
          customerView={customerView}
          orderSlot={orderSlot}
          onOrderSlot={setOrderSlot}
          onQuickAddMedicine={quickAddMedicine}
        />
        <main className="flex min-w-0 flex-1 flex-col gap-2 overflow-y-auto p-3" aria-label="Bill items">
          {notice ? (
            <p role="status" className="flex items-center justify-between rounded border border-blue-200 bg-blue-50 px-3 py-1.5 text-xs text-blue-800">
              {notice}
              <button type="button" className="font-semibold" onClick={() => setNotice('')}>Dismiss</button>
            </p>
          ) : null}
          {skippedWarning ? (
            <p role="alert" className="flex items-center justify-between rounded border border-amber-300 bg-amber-50 px-3 py-1.5 text-xs font-medium text-amber-900">
              {skippedWarning}
              <button type="button" className="font-semibold" onClick={() => setSkippedWarning('')}>Dismiss</button>
            </p>
          ) : null}
          {expiredAlert ? (
            <div role="alert" className="flex flex-wrap items-center justify-between gap-2 rounded border border-red-400 bg-red-50 px-3 py-2 text-xs text-red-800">
              <span>
                <b className="font-bold">This batch is EXPIRED!</b>{' '}
                {expiredAlert.brandName} — Batch <span className="font-mono font-semibold">{expiredAlert.batchNumber}</span> (Exp{' '}
                {formatExpiry(expiredAlert.expiryDate)})
                {!isAdmin ? ' — Billing blocked for cashiers.' : ''}
              </span>
              <div className="flex items-center gap-2">
                {isAdmin ? (
                  <PosButton tone="red" onClick={overrideAddExpired}>
                    Admin Override (Add Anyway)
                  </PosButton>
                ) : null}
                <PosButton tone="ghost" onClick={() => setExpiredAlert(null)}>
                  Dismiss
                </PosButton>
              </div>
            </div>
          ) : null}
          {openOrderId ? <p className="text-[11px] font-semibold text-[#0891B2]">Completing open order #{openOrderId}</p> : null}
          {alternatives ? (
            <AlternativesPanel
              data={alternatives}
              onAdd={(id) => addDrug(id, meta.bulk ? 10 : 1)}
              onClose={() => setAlternatives(null)}
            />
          ) : null}
          <CompareTable
            rows={rows}
            rules={rules}
            tier={tier}
            showPatent={showPatent}
            customerView={customerView}
            priceUnlocked={effectivePriceUnlocked && !customerView}
            onSelect={selectItem}
            onQty={(key, qty) => updateRow(key, { qty })}
            onRemove={(key) => setRows((rs) => rs.filter((r) => r.key !== key))}
            onBatch={setBatchKey}
          />
        </main>
      </div>
      <CheckoutBar
        totals={totals}
        cashiers={cashiers}
        cashierId={cashierId}
        onCashierChange={handleCashierChange}
        orderMode={meta.mode}
        deliverySlot={orderSlot as DeliverySlotId | ''}
        onDeliverySlot={(slot) => {
          setOrderSlot(slot)
          setError('')
        }}
        isAdmin={isAdmin}
        coupons={coupons}
        selectedCouponCode={selectedCouponCode}
        onSelectCoupon={setSelectedCouponCode}
        method={method}
        onMethod={setMethod}
        paymentRef={paymentRef}
        onPaymentRef={setPaymentRef}
        split={split}
        onSplit={setSplit}
        walletBalance={Number(customer.wallet_cash)}
        priceUnlocked={effectivePriceUnlocked && !customerView}
        pending={pending}
        error={error}
        onCreateBill={() => submit(false)}
        disabled={rows.length === 0}
      />

      <BatchModal item={batchItem} currentBatchId={batchRow?.batchId ?? null} priceUnlocked={effectivePriceUnlocked} isAdmin={isAdmin} onPick={(id) => batchKey && updateRow(batchKey, { batchId: id })} onClose={() => setBatchKey(null)} />
      <PriceUnlockModal open={dialog === 'unlock'} onClose={() => setDialog(null)} onUnlocked={() => { router.refresh(); refreshCompares() }} />
      <LoadBillModal open={dialog === 'load'} onClose={() => setDialog(null)} onLoadBill={(id) => loadBillById(id, false)} />
      <OrdersModal open={dialog === 'orders'} onClose={() => setDialog(null)} onLoad={(id) => loadBillById(id, true)} />
      <PendingPsosModal
        open={dialog === 'psos'}
        onClose={() => setDialog(null)}
        psos={pendingPsos}
        onDelivered={(psoId, bill) => {
          setPendingPsos((prev) => prev.filter((p) => p.pso_id !== psoId))
          setDialog(null)
          setReceipt(bill)
          router.refresh()
        }}
        onCancelled={(psoId) => {
          setPendingPsos((prev) => prev.filter((p) => p.pso_id !== psoId))
        }}
      />
      <HelpModal open={dialog === 'help'} onClose={() => setDialog(null)} />
      <CashierLogin
        cashiers={cashiers}
        forced={false}
        preselect={switchToCashier}
        onClose={() => setSwitchToCashier(null)}
        onSwitched={(name, id) => {
          setCashierId(id)
          setNotice(`Switched to ${name}`)
        }}
      />
      <Modal open={psoSlip !== null} onClose={() => setPsoSlip(null)} title={psoSlip ? `Delivery Slip — ${psoSlip.pso_number}` : 'Delivery Slip'} className="max-w-md">
        {psoSlip ? (
          <div className="flex flex-col gap-3">
            <div className="max-h-[60vh] overflow-y-auto rounded border border-slate-200">
              <PsoSlip pso={psoSlip} />
            </div>
            <div className="flex gap-2">
              <PosButton className="flex-1" onClick={() => window.print()}>Print Delivery Slip</PosButton>
              <PosButton tone="ghost" className="flex-1" onClick={() => setPsoSlip(null)}>Close</PosButton>
            </div>
          </div>
        ) : null}
      </Modal>
      <Modal open={receipt !== null && receipt.bill_number !== 'ESTIMATE'} onClose={() => setReceipt(null)} title={receipt?.status === 'Open' ? 'Order created' : 'Bill created'} className="max-w-md">
        {receipt ? (
          <div className="flex flex-col gap-3">
            <div className="max-h-[60vh] overflow-y-auto rounded border border-slate-200">
              <Receipt data={receipt} />
            </div>
            <div className="flex gap-2">
              <PosButton className="flex-1" onClick={() => window.print()}>Print receipt</PosButton>
              <PosButton tone="ghost" className="flex-1" onClick={() => setReceipt(null)}>New bill</PosButton>
            </div>
          </div>
        ) : null}
      </Modal>
      {receipt ? (
        <div className="print-area hidden print:block">
          <Receipt data={receipt} />
        </div>
      ) : psoSlip ? (
        <div className="print-area hidden print:block">
          <PsoSlip pso={psoSlip} />
        </div>
      ) : null}
    </div>
  )
}
