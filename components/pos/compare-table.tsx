'use client'

import { Layers, Minus, Plus, Trash2 } from 'lucide-react'
import { daysUntil, formatExpiry, inr } from '@/lib/format'
import { resolveDiscount } from '@/lib/pricing'
import { cn } from '@/lib/utils'
import { SaltText } from '../medicine-name'
import { expiredBatch, fefoBatch, priceRow, type CartRow, type CompareItem, type PricingRule } from './types'

type Props = {
  rows: CartRow[]
  rules: PricingRule[]
  tier: string | null
  showPatent: boolean
  customerView: boolean
  priceUnlocked: boolean
  onSelect: (key: string, itemId: number) => void
  onQty: (key: string, qty: number) => void
  onRemove: (key: string) => void
  onBatch: (key: string) => void
}

export function CompareTable(props: Props) {
  const { rows } = props
  if (rows.length === 0) {
    return (
      <div className="flex flex-1 flex-col items-center justify-center gap-1 rounded-md border border-dashed border-[#CBD5E1] bg-white p-10 text-center">
        <p className="text-sm font-semibold text-slate-700">No items in this bill yet</p>
        <p className="max-w-sm text-xs text-slate-500">
          Search a brand or scan a barcode. Every item shows its Ethical brand alongside cheaper Generic equivalents with the same salt.
        </p>
      </div>
    )
  }
  return (
    <div className="flex flex-col gap-2">
      {rows.map((row, i) => (
        <CompareBlock key={row.key} index={i + 1} row={row} {...props} />
      ))}
    </div>
  )
}

function CompareBlock({ row, index, rules, tier, showPatent, customerView, priceUnlocked, onSelect, onQty, onRemove, onBatch }: Props & { row: CartRow; index: number }) {
  const priced = priceRow(row, rules, tier)
  const filter = (list: CompareItem[]) => (showPatent ? list : list.filter((i) => !i.is_patent || i.id === row.selectedId))
  const ethical = filter(row.compare.ethical)
  const generic = filter(row.compare.generic)
  const selected = priced?.item
  const recommendedGenericId = selected?.drug_type === 'Generic' ? selected.id : generic.find((g) => g.qty > 0)?.id

  const saltTitle = row.compare.salt?.trim() || priced?.item.salt_composition?.trim() || priced?.item.brand_name || 'Item'
  const batchDays = priced?.batch ? daysUntil(priced.batch.expiry_date) : null
  const isExpiredLine = batchDays !== null && batchDays < 0
  const isNearExpiryLine = batchDays !== null && batchDays >= 0 && batchDays <= 30

  return (
    <article className="overflow-hidden rounded-md border border-[#CBD5E1] bg-white" aria-label={`Line ${index}: ${saltTitle}`}>
      <header className="flex flex-wrap items-center gap-x-3 gap-y-1 border-b border-[#CBD5E1] bg-slate-50 px-2.5 py-1.5">
        <span className="flex size-5 items-center justify-center rounded bg-slate-800 text-[10px] font-bold text-white">{index}</span>
        <span className="min-w-0 flex-1">
          {priced ? (
            <>
              <span className="block truncate text-xs font-semibold text-slate-900">{priced.item.brand_name}</span>
              <SaltText salt={priced.item.salt_composition ?? row.salt_composition ?? row.compare.salt} />
            </>
          ) : (
            <span className="block truncate text-xs font-semibold text-slate-800" title={saltTitle}>
              {saltTitle}
            </span>
          )}
        </span>
        {isExpiredLine ? (
          <span role="alert" className="rounded border border-red-300 bg-red-100 px-1.5 py-0.5 text-[10px] font-bold text-red-700">
            This batch is EXPIRED!
          </span>
        ) : isNearExpiryLine ? (
          <span className="rounded border border-amber-300 bg-amber-100 px-1.5 py-0.5 text-[10px] font-semibold text-amber-800">
            Expiring in {batchDays}d
          </span>
        ) : null}
        {priced ? (
          <>
            {!customerView ? (
              <button
                type="button"
                onClick={() => onBatch(row.key)}
                className={cn(
                  'flex items-center gap-1 rounded border px-1.5 py-0.5 text-[10px] font-semibold',
                  isExpiredLine
                    ? 'border-red-300 bg-red-50 text-red-700'
                    : priced.batch
                      ? 'border-slate-300 bg-white text-slate-700 hover:bg-slate-100'
                      : 'border-red-300 bg-red-50 text-red-700',
                )}
              >
                <Layers className="size-3" /> {priced.batch ? `${priced.batch.batch_number} • ${formatExpiry(priced.batch.expiry_date)}` : 'No stock'}
              </button>
            ) : null}
            <div className="flex items-center rounded border border-slate-300 bg-white" role="group" aria-label="Quantity">
              <button type="button" aria-label="Decrease quantity" className="px-1.5 py-1 text-slate-600 hover:bg-slate-100 disabled:opacity-40" disabled={row.qty <= 1} onClick={() => onQty(row.key, row.qty - 1)}>
                <Minus className="size-3" />
              </button>
              <input
                aria-label="Quantity"
                inputMode="numeric"
                className="w-10 border-x border-slate-300 py-0.5 text-center text-xs font-semibold tabular-nums focus:outline-none"
                value={row.qty}
                onChange={(e) => {
                  const n = parseInt(e.target.value.replace(/\D/g, ''), 10)
                  onQty(row.key, Number.isFinite(n) ? Math.min(Math.max(n, 1), 500) : 1)
                }}
              />
              <button type="button" aria-label="Increase quantity" className="px-1.5 py-1 text-slate-600 hover:bg-slate-100" onClick={() => onQty(row.key, Math.min(row.qty + 1, 500))}>
                <Plus className="size-3" />
              </button>
            </div>
            <span className="w-20 text-right text-xs font-bold text-slate-900 tabular-nums">{inr(priced.line.net)}</span>
            {priced.overStock ? <span className="text-[10px] font-semibold text-red-600">Exceeds batch stock</span> : null}
          </>
        ) : null}
        <button type="button" onClick={() => onRemove(row.key)} aria-label="Remove line" className="rounded p-1 text-slate-400 hover:bg-red-50 hover:text-red-600">
          <Trash2 className="size-3.5" />
        </button>
      </header>
      <div className="grid grid-cols-1 divide-y divide-[#CBD5E1] lg:grid-cols-2 lg:divide-x lg:divide-y-0">
        <SubTable
          title="Ethical (Branded)"
          items={ethical}
          tone="ethical"
          selectedId={row.selectedId}
          highlightId={null}
          rules={rules}
          tier={tier}
          priceUnlocked={priceUnlocked}
          onSelect={(id) => onSelect(row.key, id)}
        />
        <SubTable
          title="Generic (Same salt)"
          items={generic}
          tone="generic"
          selectedId={row.selectedId}
          highlightId={recommendedGenericId ?? null}
          rules={rules}
          tier={tier}
          priceUnlocked={priceUnlocked}
          onSelect={(id) => onSelect(row.key, id)}
          ethicalAvg={row.compare.ethicalAvgMrp}
        />
      </div>
    </article>
  )
}

const cell = 'px-2 py-1 text-[11px] tabular-nums'

function SubTable({
  title,
  items,
  tone,
  selectedId,
  highlightId,
  rules,
  tier,
  priceUnlocked,
  onSelect,
  ethicalAvg,
}: {
  title: string
  items: CompareItem[]
  tone: 'ethical' | 'generic'
  selectedId: number
  highlightId: number | null
  rules: PricingRule[]
  tier: string | null
  priceUnlocked: boolean
  onSelect: (id: number) => void
  ethicalAvg?: number
}) {
  return (
    <div className="min-w-0 overflow-x-auto">
      <p className={cn('px-2 py-1 text-[10px] font-bold tracking-wide uppercase', tone === 'ethical' ? 'bg-blue-50 text-blue-800' : 'bg-red-50 text-red-800')}>{title}</p>
      {items.length === 0 ? (
        <p className="px-2 py-3 text-[11px] text-slate-400">{tone === 'generic' ? 'No generic equivalent in catalogue.' : 'No branded equivalent in catalogue.'}</p>
      ) : (
        <table className="w-full border-collapse">
          <thead>
            <tr className="text-left text-[10px] font-semibold text-slate-500">
              <th className="px-2 py-1 font-semibold">Item name</th>
              <th className="px-2 py-1 text-right font-semibold">Price</th>
              <th className="px-2 py-1 text-right font-semibold">Stock</th>
              <th className="px-2 py-1 text-right font-semibold">Disc</th>
              <th className="px-2 py-1 font-semibold">Exp</th>
              {priceUnlocked ? <th className="px-2 py-1 text-right font-semibold">Margin</th> : null}
            </tr>
          </thead>
          <tbody>
            {items.map((it) => {
              const batch = fefoBatch(it)
              const disc = resolveDiscount(rules, tier, it.drug_type)
              const isSelected = it.id === selectedId
              const isHighlight = tone === 'generic' && it.id === highlightId
              const saving = ethicalAvg && tone === 'generic' && it.price > 0 ? Math.round(((ethicalAvg - it.price) / ethicalAvg) * 100) : null
              const margin = batch?.purchase_price != null && batch.mrp > 0 ? Math.round(((batch.mrp - batch.purchase_price) / batch.mrp) * 100) : null
              return (
                <tr
                  key={it.id}
                  onClick={() => onSelect(it.id)}
                  aria-selected={isSelected}
                  className={cn(
                    'cursor-pointer border-t border-slate-100',
                    isHighlight ? 'bg-[#DC2626] text-white hover:bg-[#B91C1C]' : isSelected ? 'bg-blue-100 text-slate-900' : 'text-slate-800 hover:bg-slate-50',
                    it.qty === 0 && !isHighlight && 'text-slate-400',
                  )}
                >
                  <td className={cn(cell, 'max-w-[220px]')}>
                    <span className="flex items-center gap-1.5">
                      <input
                        type="radio"
                        readOnly
                        checked={isSelected}
                        aria-label={`Select ${it.brand_name}`}
                        className={cn('size-3 shrink-0', isHighlight ? 'accent-white' : 'accent-[#2563EB]')}
                        onClick={(e) => e.stopPropagation()}
                        onChange={() => onSelect(it.id)}
                      />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate font-semibold">
                          {it.brand_name}
                          {it.is_patent ? <span className={cn('ml-1 rounded px-1 text-[9px]', isHighlight ? 'bg-white/20' : 'bg-violet-100 text-violet-700')}>PATENT</span> : null}
                        </span>
                        <SaltText salt={it.salt_composition} className={isHighlight ? 'text-red-100' : 'text-slate-500'} />
                        <span className={cn('block truncate text-[10px]', isHighlight ? 'text-red-100' : 'text-slate-400')}>
                          {it.dosage_form} • {it.pack_size}
                          {it.company ? ` • ${it.company}` : ''}
                        </span>
                      </span>
                    </span>
                  </td>
                  <td className={cn(cell, 'text-right font-semibold')}>
                    {inr(it.price)}
                    {saving != null && saving > 0 ? <span className={cn('block text-[9px] font-semibold', isHighlight ? 'text-white' : 'text-green-700')}>-{saving}%</span> : null}
                  </td>
                  <td className={cn(cell, 'text-right')}>{it.qty}</td>
                  <td className={cn(cell, 'text-right')}>{disc.percent ? `${disc.percent}%` : '-'}</td>
                  <td className={cell}>
                    {batch ? (
                      <span className={cn(daysUntil(batch.expiry_date) <= 30 && !isHighlight && 'font-semibold text-amber-700')}>
                        {formatExpiry(batch.expiry_date)}
                      </span>
                    ) : expiredBatch(it) ? (
                      <span className="font-bold text-red-600">EXPIRED</span>
                    ) : (
                      '-'
                    )}
                  </td>
                  {priceUnlocked ? <td className={cn(cell, 'text-right')}>{margin != null ? `${margin}%` : '-'}</td> : null}
                </tr>
              )
            })}
          </tbody>
        </table>
      )}
    </div>
  )
}
