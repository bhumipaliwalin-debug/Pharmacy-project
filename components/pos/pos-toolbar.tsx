'use client'

import { ClipboardList, Eye, FileDown, HelpCircle, Lock, Printer, ShoppingBag, Truck, Unlock } from 'lucide-react'
import { cn } from '@/lib/utils'
import { inputClass, PosButton } from '../pos-ui'
import { DrugSearch } from './drug-search'

export type OrderMeta = { mode: 'Pickup' | 'Delivery'; source: 'Walkin' | 'Phone' | 'Online'; comment: string; bulk: boolean }

export function PosToolbar({
  meta,
  onMeta,
  customerView,
  onCustomerView,
  showPatent,
  onShowPatent,
  isAdmin,
  priceUnlocked,
  onPriceToggle,
  onHelp,
  onLoadBill,
  onViewOrders,
  onViewPsos,
  pendingPsoCount,
  onPrint,
  onCreateOrder,
  onAddDrug,
  onFindAlternatives,
  findingAlternatives,
  canOrder,
}: {
  meta: OrderMeta
  onMeta: (m: OrderMeta) => void
  customerView: boolean
  onCustomerView: (v: boolean) => void
  showPatent: boolean
  onShowPatent: (v: boolean) => void
  isAdmin: boolean
  priceUnlocked: boolean
  onPriceToggle: () => void
  onHelp: () => void
  onLoadBill: () => void
  onViewOrders: () => void
  onViewPsos: () => void
  pendingPsoCount: number
  onPrint: () => void
  onCreateOrder: () => void
  onAddDrug: (id: number) => void
  onFindAlternatives?: (query: string) => void
  findingAlternatives?: boolean
  canOrder: boolean
}) {
  return (
    <div className="flex flex-col gap-2 border-b border-[#CBD5E1] bg-white px-3 py-2">
      <div className="flex flex-wrap items-center gap-1.5">
        <Toggle label="Customer View" checked={customerView} onChange={onCustomerView} icon={<Eye className="size-3.5" />} />
        <PosButton tone="ghost" onClick={onHelp}>
          <HelpCircle className="size-3.5" /> Help
        </PosButton>
        {!customerView ? (
          <>
            {isAdmin ? (
              <PosButton tone={priceUnlocked ? 'teal' : 'navy'} onClick={onPriceToggle}>
                {priceUnlocked ? <Unlock className="size-3.5" /> : <Lock className="size-3.5" />}
                {priceUnlocked ? 'Lock Prices' : 'Price Unlock'}
              </PosButton>
            ) : null}
            <PosButton tone="blue" onClick={onLoadBill}>
              <FileDown className="size-3.5" /> Load Bill
            </PosButton>
            <PosButton tone="blue" onClick={onViewOrders}>
              <ClipboardList className="size-3.5" /> View Orders
            </PosButton>
            <PosButton tone="teal" onClick={onViewPsos}>
              <Truck className="size-3.5" /> Pending Deliveries (PSO)
              {pendingPsoCount > 0 ? (
                <span className="ml-0.5 rounded-full bg-white px-1.5 py-0.2 text-[10px] font-bold text-[#0891B2]">
                  {pendingPsoCount}
                </span>
              ) : null}
            </PosButton>
            <PosButton tone="blue" onClick={onPrint}>
              <Printer className="size-3.5" /> Print
            </PosButton>
            <PosButton tone="teal" onClick={onCreateOrder} disabled={!canOrder}>
              <ShoppingBag className="size-3.5" /> Create Order
            </PosButton>
          </>
        ) : null}
        <div className="ml-auto w-full min-w-[280px] sm:w-[420px]">
          <DrugSearch
            onPick={onAddDrug}
            onFindAlternatives={onFindAlternatives}
            findingAlternatives={findingAlternatives}
            autoFocus
          />
        </div>
      </div>
      {!customerView ? (
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
          <Segmented label="Order mode" value={meta.mode} options={['Pickup', 'Delivery']} onChange={(v) => onMeta({ ...meta, mode: v as OrderMeta['mode'] })} />
          <Segmented label="Source" value={meta.source} options={['Walkin', 'Phone', 'Online']} onChange={(v) => onMeta({ ...meta, source: v as OrderMeta['source'] })} />
          <label className="flex min-w-[200px] flex-1 items-center gap-2 text-[11px] font-medium text-slate-600">
            Comment
            <input className={inputClass} value={meta.comment} maxLength={300} onChange={(e) => onMeta({ ...meta, comment: e.target.value })} placeholder="e.g. Deliver after 6 PM" />
          </label>
          <label className="flex items-center gap-1.5 text-[11px] font-medium text-slate-700">
            <input type="checkbox" checked={meta.bulk} onChange={(e) => onMeta({ ...meta, bulk: e.target.checked })} className="size-3.5 accent-[#2563EB]" />
            Bulk order
          </label>
          <Toggle label="Patent Item" checked={showPatent} onChange={onShowPatent} />
        </div>
      ) : null}
    </div>
  )
}

function Toggle({ label, checked, onChange, icon }: { label: string; checked: boolean; onChange: (v: boolean) => void; icon?: React.ReactNode }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      onClick={() => onChange(!checked)}
      className="flex h-8 items-center gap-2 rounded border border-slate-300 bg-white px-2 text-xs font-medium text-slate-700 hover:bg-slate-50 focus-visible:outline-2 focus-visible:outline-[#2563EB]"
    >
      {icon}
      {label}
      <span className={cn('relative h-4 w-7 rounded-full transition-colors', checked ? 'bg-[#2563EB]' : 'bg-slate-300')}>
        <span className={cn('absolute top-0.5 size-3 rounded-full bg-white shadow transition-transform', checked ? 'translate-x-3.5' : 'translate-x-0.5')} />
      </span>
    </button>
  )
}

function Segmented({ label, value, options, onChange }: { label: string; value: string; options: string[]; onChange: (v: string) => void }) {
  return (
    <fieldset className="flex items-center gap-2">
      <legend className="sr-only">{label}</legend>
      <span className="text-[11px] font-medium text-slate-600" aria-hidden>
        {label}
      </span>
      <div className="flex overflow-hidden rounded border border-slate-300">
        {options.map((o) => (
          <label key={o} className={cn('cursor-pointer border-r border-slate-300 px-2.5 py-1 text-[11px] font-medium last:border-r-0 has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-[#2563EB]', value === o ? 'bg-[#1E293B] text-white' : 'bg-white text-slate-700 hover:bg-slate-50')}>
            <input type="radio" name={label} value={o} checked={value === o} onChange={() => onChange(o)} className="sr-only" />
            {o}
          </label>
        ))}
      </div>
    </fieldset>
  )
}
