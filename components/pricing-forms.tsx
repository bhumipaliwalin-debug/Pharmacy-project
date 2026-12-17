'use client'

import { useRef, useState, useTransition } from 'react'
import { Tag, Trash2 } from 'lucide-react'
import { createCoupon, deleteCoupon, setGstRate, toggleCoupon } from '@/app/actions/pricing'
import { formatCouponBadge, type CouponType, type DiscountCoupon } from '@/lib/coupons-shared'
import { emitDataUpdated } from '@/lib/events'
import { GST_RATES } from '@/lib/pricing'
import { Badge, Field, inputClass, PosButton, td, th } from './pos-ui'

export function CouponsManager({
  initialCoupons,
  isAdmin = true,
}: {
  initialCoupons: DiscountCoupon[]
  isAdmin?: boolean
}) {
  const [coupons, setCoupons] = useState<DiscountCoupon[]>(initialCoupons)
  const [code, setCode] = useState('')
  const [discountType, setDiscountType] = useState<CouponType>('PERCENT')
  const [discountValue, setDiscountValue] = useState('')
  const [label, setLabel] = useState('')
  const [error, setError] = useState('')
  const [statusMsg, setStatusMsg] = useState('')
  const [pending, startTransition] = useTransition()
  const codeInputRef = useRef<HTMLInputElement>(null)

  const suggestedCode =
    !code.trim() && discountType === 'PERCENT' && Number(discountValue) > 0
      ? `DISC${Math.round(Number(discountValue))}`
      : ''

  const handleCreate = (e: React.FormEvent) => {
    e.preventDefault()
    setError('')
    setStatusMsg('')
    const fd = new FormData()
    fd.set('code', code.trim().toUpperCase() || suggestedCode)
    fd.set('discount_type', discountType)
    fd.set('discount_value', discountValue)
    fd.set('label', label.trim())

    startTransition(async () => {
      const res = await createCoupon(null, fd)
      if (!res.ok) {
        setError(res.error)
        return
      }
      if (res.coupon) {
        const saved = res.coupon
        setCoupons((prev) => [saved, ...prev.filter((c) => c.id !== saved.id)])
      }
      setCode('')
      setDiscountValue('')
      setLabel('')
      setStatusMsg(`Coupon ${res.coupon?.code ?? ''} created.`)
      emitDataUpdated('coupons_updated')
      requestAnimationFrame(() => codeInputRef.current?.focus())
    })
  }

  const handleToggle = (coupon: DiscountCoupon) => {
    setError('')
    setStatusMsg('')
    startTransition(async () => {
      const nextActive = coupon.is_active !== 1
      const res = await toggleCoupon(coupon.id, nextActive)
      if (!res.ok) {
        setError(res.error)
        return
      }
      setCoupons((prev) => prev.map((c) => (c.id === coupon.id ? { ...c, is_active: nextActive ? 1 : 0 } : c)))
      emitDataUpdated('coupons_updated')
    })
  }

  const handleDelete = (coupon: DiscountCoupon) => {
    setError('')
    setStatusMsg('')
    startTransition(async () => {
      const res = await deleteCoupon(coupon.id)
      if (!res.ok) {
        setError(res.error)
        return
      }
      setCoupons((prev) => prev.filter((c) => c.id !== coupon.id))
      setStatusMsg(`Deleted ${coupon.code}.`)
      emitDataUpdated('coupons_updated')
    })
  }

  return (
    <div className="flex flex-col gap-4">
      {isAdmin ? (
        <form onSubmit={handleCreate} className="rounded-md border border-[#CBD5E1] bg-slate-50 p-3">
          <h3 className="mb-2 flex items-center gap-1.5 text-xs font-semibold text-slate-800 uppercase">
            <Tag className="size-3.5 text-[#2563EB]" /> Create Custom Coupon
          </h3>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-12">
            <Field label="Coupon Code" htmlFor="coupon-code" className="lg:col-span-3">
              <input
                ref={codeInputRef}
                id="coupon-code"
                name="code"
                value={code}
                maxLength={24}
                onChange={(e) => setCode(e.target.value.toUpperCase().replace(/[^A-Z0-9_-]/g, ''))}
                placeholder={suggestedCode ? `Auto: ${suggestedCode}` : 'e.g. VIP15 or FLAT50'}
                className={`${inputClass} font-mono uppercase`}
              />
            </Field>
            <Field label="Discount Type" htmlFor="coupon-type" className="lg:col-span-3">
              <select
                id="coupon-type"
                name="discount_type"
                value={discountType}
                onChange={(e) => setDiscountType(e.target.value === 'FLAT' ? 'FLAT' : 'PERCENT')}
                className={inputClass}
              >
                <option value="PERCENT">Percentage (%)</option>
                <option value="FLAT">Flat Amount (₹)</option>
              </select>
            </Field>
            <Field
              label={discountType === 'PERCENT' ? 'Discount Value (%)' : 'Discount Value (₹)'}
              htmlFor="coupon-value"
              className="lg:col-span-2"
            >
              <input
                id="coupon-value"
                name="discount_value"
                type="number"
                min={0.01}
                max={discountType === 'PERCENT' ? 100 : undefined}
                step="0.01"
                required
                value={discountValue}
                onChange={(e) => setDiscountValue(e.target.value)}
                placeholder={discountType === 'PERCENT' ? '15' : '50'}
                className={`${inputClass} tabular-nums`}
              />
            </Field>
            <Field label="Label / Note (Optional)" htmlFor="coupon-label" className="lg:col-span-2">
              <input
                id="coupon-label"
                name="label"
                maxLength={80}
                value={label}
                onChange={(e) => setLabel(e.target.value)}
                placeholder="e.g. Regular 15%"
                className={inputClass}
              />
            </Field>
            <div className="flex items-end lg:col-span-2">
              <PosButton type="submit" disabled={pending || !discountValue} className="w-full">
                {pending ? 'Saving...' : 'Create Coupon'}
              </PosButton>
            </div>
          </div>
          {error ? <p role="alert" className="mt-2 text-xs font-medium text-red-600">{error}</p> : null}
          {statusMsg ? <p role="status" className="mt-2 text-xs font-medium text-emerald-700">{statusMsg}</p> : null}
        </form>
      ) : (
        <p className="rounded border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-600">
          Only Admin (Megh) can create, toggle, or delete discount coupons.
        </p>
      )}

      <div className="overflow-x-auto">
        <table className="w-full border-collapse">
          <thead>
            <tr>
              <th className={th}>Coupon Code</th>
              <th className={th}>Discount</th>
              <th className={th}>Label</th>
              <th className={th}>Status</th>
              {isAdmin ? <th className={`${th} text-right`}>Actions</th> : null}
            </tr>
          </thead>
          <tbody>
            {coupons.map((c) => {
              const active = c.is_active === 1
              return (
                <tr key={c.id} className={active ? 'hover:bg-slate-50' : 'text-slate-400'}>
                  <td className={`${td} font-mono font-bold text-slate-900`}>{c.code}</td>
                  <td className={`${td} font-semibold tabular-nums`}>
                    <Badge tone={c.discount_type === 'FLAT' ? 'blue' : 'green'}>{formatCouponBadge(c)}</Badge>
                  </td>
                  <td className={td}>{c.label || '—'}</td>
                  <td className={td}>
                    {active ? <Badge tone="green">Active</Badge> : <Badge>Inactive</Badge>}
                  </td>
                  {isAdmin ? (
                    <td className={`${td} text-right whitespace-nowrap`}>
                      <button
                        type="button"
                        disabled={pending}
                        onClick={() => handleToggle(c)}
                        className="mr-3 text-[11px] font-semibold text-[#2563EB] hover:underline disabled:opacity-50"
                      >
                        {active ? 'Deactivate' : 'Activate'}
                      </button>
                      <button
                        type="button"
                        disabled={pending}
                        onClick={() => handleDelete(c)}
                        aria-label={`Delete coupon ${c.code}`}
                        className="inline-flex items-center gap-1 text-[11px] font-semibold text-red-600 hover:underline disabled:opacity-50"
                      >
                        <Trash2 className="size-3" /> Delete
                      </button>
                    </td>
                  ) : null}
                </tr>
              )
            })}
            {coupons.length === 0 ? (
              <tr>
                <td colSpan={isAdmin ? 5 : 4} className={`${td} py-6 text-center text-slate-400`}>
                  No discount coupons configured yet.
                </td>
              </tr>
            ) : null}
          </tbody>
        </table>
      </div>
    </div>
  )
}

export function GstSelect({ medicineId, rate, disabled }: { medicineId: number; rate: number; disabled?: boolean }) {
  const [value, setValue] = useState(rate)
  const [pending, start] = useTransition()
  return (
    <select
      aria-label="GST rate"
      disabled={pending || disabled}
      value={value}
      onChange={(e) => {
        const next = Number(e.target.value)
        setValue(next)
        start(async () => {
          const res = await setGstRate(medicineId, next)
          if (!res.ok) setValue(rate)
          else emitDataUpdated('inventory_updated', 'bills_updated')
        })
      }}
      className={`${inputClass} h-7 w-20`}
    >
      {GST_RATES.map((g) => <option key={g} value={g}>{g}%</option>)}
    </select>
  )
}
