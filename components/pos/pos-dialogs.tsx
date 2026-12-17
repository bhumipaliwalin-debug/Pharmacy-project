'use client'

import { useState, useTransition } from 'react'
import useSWR from 'swr'
import { cancelPsoOrder, deliverPsoOrder } from '@/app/actions/pso'
import { unlockPrices } from '@/app/actions/session'
import type { BillDetail, BillListItem } from '@/lib/bills'
import type { PaymentMethodType } from '@/lib/billing-tx'
import { emitDataUpdated } from '@/lib/events'
import { DELIVERY_SLOTS, formatDeliverySlot, type DeliverySlotId } from '@/lib/delivery-slots'
import { formatDateTime, formatPaymentMode, inr } from '@/lib/format'
import type { PsoOrder } from '@/lib/pso-types'
import { cn } from '@/lib/utils'
import { Modal } from '../modal'
import { Field, inputClass, PosButton, td, th } from '../pos-ui'
import { fetcher } from './types'

export function PriceUnlockModal({ open, onClose, onUnlocked }: { open: boolean; onClose: () => void; onUnlocked: () => void }) {
  const [error, setError] = useState('')
  const [pending, start] = useTransition()
  return (
    <Modal open={open} onClose={onClose} title="Price Unlock">
      <form
        className="flex flex-col gap-3"
        onSubmit={(e) => {
          e.preventDefault()
          start(async () => {
            const res = await unlockPrices()
            if (!res.ok) return setError(res.error)
            setError('')
            onUnlocked()
            onClose()
          })
        }}
      >
        <p className="text-xs text-slate-500">Reveals purchase cost and margin columns.</p>
        {error ? <p role="alert" className="text-xs font-medium text-red-600">{error}</p> : null}
        <PosButton type="submit" disabled={pending}>{pending ? 'Unlocking...' : 'Unlock Prices'}</PosButton>
      </form>
    </Modal>
  )
}

export function LoadBillModal({
  open,
  onClose,
  onLoadBill,
}: {
  open: boolean
  onClose: () => void
  onLoadBill: (billId: number) => Promise<string | null>
}) {
  const [name, setName] = useState('')
  const [phone, setPhone] = useState('')
  const [results, setResults] = useState<BillListItem[] | null>(null)
  const [error, setError] = useState('')
  const [searching, setSearching] = useState(false)
  const [loadingId, setLoadingId] = useState<number | null>(null)

  const handleSearch = async (e: React.FormEvent) => {
    e.preventDefault()
    const cleanName = name.trim()
    const cleanPhone = phone.trim()
    if (!cleanName && !cleanPhone) {
      setError('Enter either Customer Name or Phone Number')
      setResults(null)
      return
    }
    setError('')
    setSearching(true)
    try {
      const qs = new URLSearchParams({
        ...(cleanName && { name: cleanName }),
        ...(cleanPhone && { phone: cleanPhone }),
        limit: '30',
      })
      const data = (await fetcher(`/api/bills/search?${qs}`)) as { rows: BillListItem[] }
      setResults(data.rows)
    } catch {
      setError('Could not search bills.')
    } finally {
      setSearching(false)
    }
  }

  return (
    <Modal open={open} onClose={onClose} title="Create New Bill from Previous Order" className="max-w-2xl">
      <div className="flex flex-col gap-3">
        <form className="grid grid-cols-1 gap-2 sm:grid-cols-3" onSubmit={handleSearch}>
          <Field label="Customer Name" htmlFor="load-bill-name">
            <input
              id="load-bill-name"
              className={inputClass}
              placeholder="e.g. Sunita"
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
          </Field>
          <Field label="Phone Number" htmlFor="load-bill-phone">
            <input
              id="load-bill-phone"
              inputMode="tel"
              className={inputClass}
              placeholder="e.g. 9096782142"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
            />
          </Field>
          <div className="flex items-end gap-1.5">
            <PosButton type="submit" disabled={searching} className="flex-1">
              {searching ? 'Searching...' : 'Search Bills'}
            </PosButton>
            {(name || phone || results !== null) ? (
              <PosButton
                tone="ghost"
                onClick={() => {
                  setName('')
                  setPhone('')
                  setResults(null)
                  setError('')
                }}
              >
                Clear
              </PosButton>
            ) : null}
          </div>
        </form>
        {error ? <p role="alert" className="text-xs font-medium text-red-600">{error}</p> : null}
        {results !== null ? (
          results.length === 0 ? (
            <p className="rounded border border-slate-200 bg-slate-50 px-3 py-4 text-center text-xs text-slate-500">
              No matching bills found.
            </p>
          ) : (
            <ul className="flex max-h-72 flex-col divide-y divide-slate-200 overflow-y-auto rounded border border-slate-200">
              {results.map((b) => (
                <li key={b.id} className="flex items-center justify-between gap-3 px-3 py-2 text-xs hover:bg-slate-50">
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono font-semibold text-[#2563EB]">{b.bill_number}</span>
                      <span className="text-slate-500">{formatDateTime(b.created_at)}</span>
                      <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-medium text-slate-700">
                        {formatPaymentMode(b.payment_method)}
                      </span>
                    </div>
                    <p className="truncate text-slate-700">
                      <span className="font-medium">{b.customer_name ?? 'Walk-in'}</span>
                      {b.customer_phone ? <span className="ml-2 font-mono text-[11px] text-slate-500">{b.customer_phone}</span> : null}
                    </p>
                  </div>
                  <span className="shrink-0 font-semibold tabular-nums">{inr(b.grand_total)}</span>
                  <PosButton
                    disabled={loadingId === b.id}
                    onClick={async () => {
                      setLoadingId(b.id)
                      const err = await onLoadBill(b.id)
                      setLoadingId(null)
                      if (err) return setError(err)
                      onClose()
                    }}
                  >
                    {loadingId === b.id ? 'Loading...' : 'Load as New Bill'}
                  </PosButton>
                </li>
              ))}
            </ul>
          )
        ) : (
          <p className="text-xs text-slate-500">Enter Customer Name and/or Phone Number to copy an order into a new bill (max 30).</p>
        )}
      </div>
    </Modal>
  )
}

type OpenOrder = { id: number; bill_number: string; grand_total: number; created_at: string; order_mode: string; order_source: string; order_slot: string | null; customer_name: string | null; customer_phone: string | null }

export function OrdersModal({ open, onClose, onLoad }: { open: boolean; onClose: () => void; onLoad: (id: number) => void }) {
  const { data = [], isLoading } = useSWR<OpenOrder[]>(open ? '/api/orders' : null, fetcher)
  return (
    <Modal open={open} onClose={onClose} title="Open orders" className="max-w-2xl">
      {isLoading ? (
        <p className="text-xs text-slate-500">Loading...</p>
      ) : data.length === 0 ? (
        <p className="text-xs text-slate-500">No open orders. Use &quot;Create Order&quot; to park a cart for pickup or delivery.</p>
      ) : (
        <ul className="flex max-h-96 flex-col divide-y divide-slate-100 overflow-y-auto">
          {data.map((o) => (
            <li key={o.id} className="flex items-center justify-between gap-3 py-2 text-xs">
              <span className="min-w-0">
                <span className="block font-mono font-semibold">{o.bill_number}</span>
                <span className="block text-slate-500">
                  {o.customer_name ?? 'Walk-in'} • {o.order_mode} • {o.order_source} • {o.order_slot ?? 'Immediate'} • {formatDateTime(o.created_at)}
                </span>
              </span>
              <span className="font-semibold tabular-nums">{inr(o.grand_total)}</span>
              <PosButton
                onClick={() => {
                  onLoad(o.id)
                  onClose()
                }}
              >
                Load & bill
              </PosButton>
            </li>
          ))}
        </ul>
      )}
    </Modal>
  )
}

export function PendingPsosModal({
  open,
  onClose,
  psos,
  onDelivered,
  onCancelled,
}: {
  open: boolean
  onClose: () => void
  psos: PsoOrder[]
  onDelivered: (psoId: number, bill: BillDetail) => void
  onCancelled: (psoId: number) => void
}) {
  const [modes, setModes] = useState<Record<number, PaymentMethodType>>({})
  const [slotFilter, setSlotFilter] = useState<'ALL' | DeliverySlotId>('ALL')
  const [error, setError] = useState('')
  const [busyId, setBusyId] = useState<number | null>(null)
  const [, startTransition] = useTransition()

  const getMode = (p: PsoOrder): PaymentMethodType => {
    const chosen = modes[p.pso_id] ?? (p.payment_mode as PaymentMethodType)
    return ['Cash', 'Card', 'Paytm', 'UPI', 'Wallet'].includes(chosen) ? chosen : 'Cash'
  }

  const slotOf = (p: PsoOrder) => (p.delivery_slot ?? p.order_slot ?? '').trim()
  const filteredPsos = slotFilter === 'ALL' ? psos : psos.filter((p) => slotOf(p) === slotFilter)

  return (
    <Modal open={open} onClose={onClose} title={`Pending Deliveries (PSO) — ${psos.length}`} className="max-w-4xl">
      <div className="flex flex-col gap-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="inline-flex rounded border border-slate-300 bg-slate-100 p-0.5" role="group" aria-label="Filter by delivery slot">
            <button
              type="button"
              onClick={() => setSlotFilter('ALL')}
              className={cn(
                'rounded px-2.5 py-1 text-xs font-semibold transition-colors',
                slotFilter === 'ALL' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900',
              )}
            >
              All ({psos.length})
            </button>
            {DELIVERY_SLOTS.map((slot) => {
              const cnt = psos.filter((p) => slotOf(p) === slot.id).length
              return (
                <button
                  key={slot.id}
                  type="button"
                  title={slot.window}
                  onClick={() => setSlotFilter(slot.id)}
                  className={cn(
                    'rounded px-2.5 py-1 text-xs font-semibold transition-colors',
                    slotFilter === slot.id ? 'bg-[#0891B2] text-white shadow-xs' : 'text-slate-600 hover:text-slate-900',
                  )}
                >
                  {slot.label} ({cnt})
                </button>
              )
            })}
          </div>
          {slotFilter !== 'ALL' ? (
            <span className="text-[11px] font-medium text-slate-500">
              Showing {filteredPsos.length} order(s) for {formatDeliverySlot(slotFilter)}
            </span>
          ) : null}
        </div>

        {error ? <p role="alert" className="rounded bg-red-50 px-2.5 py-1.5 text-xs font-medium text-red-700">{error}</p> : null}

        {filteredPsos.length === 0 ? (
          <p className="py-4 text-center text-xs text-slate-500">
            {psos.length === 0
              ? 'No pending delivery orders. Select "Delivery" mode and a slot (12-3, 3-6, or 6-9) to create a PSO.'
              : `No pending delivery orders in slot ${slotFilter}.`}
          </p>
        ) : (
          <div className="max-h-[65vh] overflow-auto">
            <table className="w-full border-collapse text-xs">
              <thead className="sticky top-0">
                <tr>
                  <th className={th}>PSO &amp; Patient</th>
                  <th className={th}>Slot</th>
                  <th className={th}>Items</th>
                  <th className={`${th} text-right`}>Amount</th>
                  <th className={th}>Action</th>
                </tr>
              </thead>
              <tbody>
                {filteredPsos.map((p) => {
                  const items = Array.isArray(p.items_json) ? p.items_json : []
                  const busy = busyId === p.pso_id
                  const rawSlot = slotOf(p)
                  return (
                    <tr key={p.pso_id} className="align-top hover:bg-slate-50">
                      <td className={td}>
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="font-mono font-bold text-[#0891B2]">{p.pso_number}</span>
                          <span className="rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-semibold text-amber-800">{p.status}</span>
                        </div>
                        <p className="mt-0.5 font-semibold text-slate-900">
                          {p.patient_name} {p.patient_phone ? <span className="font-normal text-slate-500">({p.patient_phone})</span> : null}
                        </p>
                        <p className="max-w-[240px] truncate text-[11px] text-slate-500" title={p.delivery_address ?? ''}>
                          {p.delivery_address?.trim() || '—'} • {formatDateTime(p.created_at)}
                        </p>
                      </td>
                      <td className={`${td} whitespace-nowrap`}>
                        {rawSlot ? (
                          <span
                            title={formatDeliverySlot(rawSlot)}
                            className="inline-flex rounded border border-cyan-300 bg-cyan-50 px-2 py-0.5 font-mono text-[11px] font-bold text-[#0891B2]"
                          >
                            {rawSlot}
                          </span>
                        ) : (
                          <span className="text-slate-400">—</span>
                        )}
                      </td>
                      <td className={`${td} max-w-[200px]`}>
                        <span className="line-clamp-2 text-[11px] text-slate-600">
                          {items.map((it) => `${it.brand_name} ×${it.quantity}`).join(', ')}
                        </span>
                      </td>
                      <td className={`${td} text-right font-bold text-slate-900 tabular-nums whitespace-nowrap`}>
                        {inr(p.total_amount)}
                      </td>
                      <td className={`${td} whitespace-nowrap`}>
                        <div className="flex flex-wrap items-center gap-1.5">
                          <select
                            aria-label={`Payment mode for ${p.pso_number}`}
                            className={`${inputClass} h-7 w-24`}
                            value={getMode(p)}
                            disabled={busy}
                            onChange={(e) => setModes((m) => ({ ...m, [p.pso_id]: e.target.value as PaymentMethodType }))}
                          >
                            <option value="Cash">Cash</option>
                            <option value="Card">Card</option>
                            <option value="Paytm">Paytm</option>
                            <option value="UPI">UPI</option>
                            <option value="Wallet">Zeno Cash</option>
                          </select>
                          <PosButton
                            tone="green"
                            disabled={busy}
                            onClick={() => {
                              setError('')
                              setBusyId(p.pso_id)
                              startTransition(async () => {
                                const res = await deliverPsoOrder(p.pso_id, getMode(p))
                                setBusyId(null)
                                if (!res.ok) return setError(res.error)
                                emitDataUpdated('pso_updated', 'bills_updated', 'inventory_updated')
                                onDelivered(p.pso_id, res.bill)
                              })
                            }}
                          >
                            {busy ? 'Processing...' : 'Mark Delivered & Create Bill'}
                          </PosButton>
                          <PosButton
                            tone="red"
                            disabled={busy}
                            onClick={() => {
                              setError('')
                              setBusyId(p.pso_id)
                              startTransition(async () => {
                                const res = await cancelPsoOrder(p.pso_id)
                                setBusyId(null)
                                if (!res.ok) return setError(res.error)
                                emitDataUpdated('pso_updated')
                                onCancelled(p.pso_id)
                              })
                            }}
                          >
                            Cancel
                          </PosButton>
                        </div>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </Modal>
  )
}

export function ShortcutsModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const shortcuts: [string, string][] = [
    ['F1 or /', 'Focus drug search'],
    ['F2', 'Focus patient lookup'],
    ['F4', 'Open compare modal / switch generic'],
    ['F7', 'Apply pricing discount modal'],
    ['F8', 'Hold cart / park order'],
    ['F9', 'Tender / complete payment'],
    ['F10', 'Print duplicate receipt'],
    ['Alt + C', 'Clear cart'],
    ['Alt + P', 'Toggle price unlock'],
    ['Esc', 'Close open dialog'],
  ]
  return (
    <Modal open={open} onClose={onClose} title="Keyboard Shortcuts" className="max-w-md">
      <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 text-xs">
        {shortcuts.map(([key, desc]) => (
          <div key={key} className="contents">
            <dt className="font-mono font-semibold text-blue-700">{key}</dt>
            <dd className="text-slate-600">{desc}</dd>
          </div>
        ))}
      </dl>
    </Modal>
  )
}

export function HelpModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const tips: [string, string][] = [
    ['Generic Switching', 'When you search an ethical drug, the compare bar shows savings for patient and pharmacy margin. Click "Compare & Switch" to substitute.'],
    ['Batch FEFO Allocation', 'Stock is automatically depleted from the batch expiring soonest (First Expiry, First Out).'],
    ['Doctor & Patient Details', 'Prescription doctor and patient code appear on the GST invoice.'],
    ['Price Unlock', 'Cost and margin columns can be unlocked at any time without a password.'],
  ]
  return (
    <Modal open={open} onClose={onClose} title="Pharmacy POS Help" className="max-w-lg">
      <div className="flex flex-col gap-3 text-xs text-slate-700">
        {tips.map(([title, body]) => (
          <div key={title} className="rounded border border-slate-100 bg-slate-50 p-2.5">
            <h4 className="font-semibold text-slate-900">{title}</h4>
            <p className="mt-0.5 text-slate-600">{body}</p>
          </div>
        ))}
      </div>
    </Modal>
  )
}
