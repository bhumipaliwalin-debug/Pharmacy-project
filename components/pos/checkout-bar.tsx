'use client'

import { formatCouponBadge, type DiscountCoupon } from '@/lib/coupons-shared'
import { DELIVERY_SLOTS, type DeliverySlotId } from '@/lib/delivery-slots'
import { inr } from '@/lib/format'
import { cn } from '@/lib/utils'
import { inputClass, PosButton } from '../pos-ui'

export type PaymentMethod = 'Cash' | 'UPI' | 'Paytm' | 'Card' | 'Wallet' | 'Split'
export type Totals = {
  gross: number
  discount: number
  tax: number
  taxable: number
  cgst: number
  sgst: number
  grand: number
  savings: number
  cost: number | null
  items: number
}
export type CashierOption = { id: number; name: string; role: string }

const METHODS: PaymentMethod[] = ['Cash', 'UPI', 'Paytm', 'Card', 'Wallet', 'Split']

export function CheckoutBar({
  totals,
  cashiers,
  cashierId,
  onCashierChange,
  orderMode,
  deliverySlot,
  onDeliverySlot,
  isAdmin,
  coupons,
  selectedCouponCode,
  onSelectCoupon,
  method,
  onMethod,
  paymentRef,
  onPaymentRef,
  split,
  onSplit,
  walletBalance,
  priceUnlocked,
  pending,
  error,
  onCreateBill,
  disabled,
}: {
  totals: Totals
  cashiers: CashierOption[]
  cashierId: number | null
  onCashierChange: (id: number | null) => void
  orderMode: 'Pickup' | 'Delivery'
  deliverySlot: DeliverySlotId | ''
  onDeliverySlot: (slot: DeliverySlotId) => void
  isAdmin: boolean
  coupons: DiscountCoupon[]
  selectedCouponCode: string
  onSelectCoupon: (code: string) => void
  method: PaymentMethod
  onMethod: (m: PaymentMethod) => void
  paymentRef: string
  onPaymentRef: (s: string) => void
  split: Record<string, string>
  onSplit: (s: Record<string, string>) => void
  walletBalance: number
  priceUnlocked: boolean
  pending: boolean
  error: string
  onCreateBill: () => void
  disabled: boolean
}) {
  const splitSum = Object.values(split).reduce((a, v) => a + (Number(v) || 0), 0)
  const margin = totals.cost != null ? totals.grand - totals.cost : null

  return (
    <div className="sticky bottom-0 z-20 border-t border-[#CBD5E1] bg-white shadow-[0_-4px_12px_rgba(15,23,42,0.06)] print:hidden">
      <div className="flex flex-wrap items-end gap-x-5 gap-y-2 px-3 py-2">
        <label className="flex flex-col gap-1 text-[10px] font-semibold text-slate-500 uppercase">
          Active Cashier (Locked)
          <select
            id="pos-cashier"
            aria-label="Active cashier (password required to switch)"
            className={cn(inputClass, 'w-36 font-medium normal-case')}
            value={cashierId ?? ''}
            onChange={(e) => {
              const next = e.target.value ? Number(e.target.value) : null
              if (next && next !== cashierId) onCashierChange(next)
            }}
          >
            <option value="">Select cashier</option>
            {cashiers.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
        </label>

        <fieldset className="flex flex-col gap-1">
          <legend className="mb-1 text-[10px] font-semibold text-slate-500 uppercase">Payment method</legend>
          <div className="flex overflow-hidden rounded border border-slate-300">
            {METHODS.map((m) => (
              <label key={m} className={cn('cursor-pointer border-r border-slate-300 px-2.5 py-1 text-xs font-medium last:border-r-0 has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-[#2563EB]', method === m ? 'bg-[#1E293B] text-white' : 'bg-white text-slate-700 hover:bg-slate-50')}>
                <input type="radio" name="payment-method" value={m} checked={method === m} onChange={() => onMethod(m)} className="sr-only" />
                {m === 'Wallet' ? 'Zeno Cash' : m}
              </label>
            ))}
          </div>
        </fieldset>

        {method === 'Split' ? (
          <div className="flex items-end gap-1.5">
            {['Cash', 'UPI', 'Paytm', 'Card', 'Wallet'].map((k) => (
              <label key={k} className="flex flex-col gap-1 text-[10px] font-semibold text-slate-500 uppercase">
                {k === 'Wallet' ? 'Zeno' : k}
                <input
                  inputMode="decimal"
                  className={cn(inputClass, 'w-20 tabular-nums')}
                  value={split[k] ?? ''}
                  onChange={(e) => onSplit({ ...split, [k]: e.target.value.replace(/[^0-9.]/g, '') })}
                  placeholder="0"
                />
              </label>
            ))}
            <span className={cn('pb-2 text-[11px] font-semibold tabular-nums', Math.abs(splitSum - totals.grand) < 0.01 ? 'text-green-700' : 'text-red-600')}>
              {inr(splitSum)} / {inr(totals.grand)}
            </span>
          </div>
        ) : method === 'UPI' || method === 'Paytm' || method === 'Card' ? (
          <label className="flex flex-col gap-1 text-[10px] font-semibold text-slate-500 uppercase">
            {method === 'Card' ? 'Card last 4 / approval' : `${method} ref / UTR`}
            <input className={cn(inputClass, 'w-40')} value={paymentRef} onChange={(e) => onPaymentRef(e.target.value)} />
          </label>
        ) : method === 'Wallet' ? (
          <p className={cn('pb-2 text-[11px] font-semibold', walletBalance >= totals.grand ? 'text-green-700' : 'text-red-600')}>
            Wallet balance {inr(walletBalance)}
          </p>
        ) : null}

        {orderMode === 'Delivery' ? (
          <fieldset className="flex flex-col gap-1">
            <legend className="mb-1 text-[10px] font-semibold text-[#0891B2] uppercase">
              Delivery Slot {!deliverySlot ? <span className="text-red-600">*</span> : null}
            </legend>
            <div className="flex overflow-hidden rounded border border-cyan-300 bg-cyan-50/40">
              {DELIVERY_SLOTS.map((slot) => (
                <label
                  key={slot.id}
                  title={slot.window}
                  className={cn(
                    'cursor-pointer border-r border-cyan-200 px-2.5 py-1 text-xs font-semibold last:border-r-0 has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-[#0891B2]',
                    deliverySlot === slot.id ? 'bg-[#0891B2] text-white' : 'bg-white text-slate-700 hover:bg-cyan-50',
                  )}
                >
                  <input
                    type="radio"
                    name="delivery-slot"
                    value={slot.id}
                    checked={deliverySlot === slot.id}
                    onChange={() => onDeliverySlot(slot.id)}
                    className="sr-only"
                  />
                  {slot.label}
                </label>
              ))}
            </div>
          </fieldset>
        ) : null}

        <dl className="ml-auto flex flex-wrap items-end gap-x-5 gap-y-1 text-right">
          <Stat label="Items" value={String(totals.items)} />
          <Stat label="Gross (MRP)" value={inr(totals.gross)} />
          <div className="flex flex-col gap-0.5 text-left">
            <span className="text-[10px] font-semibold text-slate-500 uppercase">Apply Coupon</span>
            <div className="flex items-center gap-1.5">
              <select
                aria-label="Apply coupon"
                value={selectedCouponCode}
                onChange={(e) => onSelectCoupon(e.target.value)}
                className={cn(inputClass, 'h-7 min-w-36 px-1.5 text-[11px] font-medium')}
              >
                <option value="">No Discount</option>
                {coupons.map((c) => (
                  <option key={c.code} value={c.code}>
                    {c.code} ({formatCouponBadge(c)})
                  </option>
                ))}
              </select>
              <span className="min-w-14 text-right text-sm font-semibold text-green-700 tabular-nums">
                -{inr(totals.discount)}
              </span>
            </div>
          </div>
          <Stat label="GST incl." value={inr(totals.tax)} />
          {isAdmin && priceUnlocked && margin != null ? <Stat label="Margin" value={inr(margin)} className="text-violet-700" /> : null}
          <div className="rounded bg-red-50 px-2 py-1">
            <dt className="text-[10px] font-semibold text-red-700 uppercase">Generic savings</dt>
            <dd className="text-sm font-bold text-[#DC2626] tabular-nums">{inr(totals.savings)}</dd>
          </div>
          <div>
            <dt className="text-[10px] font-semibold text-slate-500 uppercase">Grand total</dt>
            <dd className="text-xl font-bold text-slate-900 tabular-nums">{inr(totals.grand)}</dd>
          </div>
        </dl>
        <PosButton
          tone={orderMode === 'Delivery' ? 'teal' : 'green'}
          onClick={onCreateBill}
          disabled={disabled || pending}
          className="h-11 px-5 text-sm font-semibold"
        >
          {orderMode === 'Delivery'
            ? pending
              ? 'Creating PSO...'
              : 'Create PSO (Delivery Order)'
            : pending
              ? 'Saving...'
              : 'Create Bill'}
        </PosButton>
      </div>
      {error ? (
        <p role="alert" className="bg-red-50 px-3 py-1 text-xs font-medium text-red-700">
          {error}
        </p>
      ) : null}
    </div>
  )
}

function Stat({ label, value, className }: { label: string; value: string; className?: string }) {
  return (
    <div>
      <dt className="text-[10px] font-semibold text-slate-500 uppercase">{label}</dt>
      <dd className={cn('text-sm font-semibold text-slate-800 tabular-nums', className)}>{value}</dd>
    </div>
  )
}
