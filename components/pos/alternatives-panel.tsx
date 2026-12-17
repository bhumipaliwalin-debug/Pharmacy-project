'use client'

import { Plus, Sparkles, WifiOff, X } from 'lucide-react'
import { inr } from '@/lib/format'
import { cn } from '@/lib/utils'

export type AlternativeStockItem = {
  item_id: number
  brand_name: string
  mrp: number
  stock_qty: number
  rack_no: string
}

export type AlternativeSearchData = {
  searched_query: string
  exact_composition: string
  ethical_alternatives: AlternativeStockItem[]
  generic_alternatives: AlternativeStockItem[]
  market_reference: string[]
  note: string
  offline_mode: boolean
  cached?: boolean
}

function AlternativesColumn({
  title,
  tone,
  items,
  onAdd,
}: {
  title: string
  tone: 'ethical' | 'generic'
  items: AlternativeStockItem[]
  onAdd: (itemId: number) => void
}) {
  return (
    <div className="min-w-0">
      <p
        className={cn(
          'px-2.5 py-1 text-[10px] font-bold tracking-wide uppercase',
          tone === 'ethical' ? 'bg-blue-50 text-blue-800' : 'bg-red-50 text-red-800',
        )}
      >
        {title}
      </p>
      {items.length === 0 ? (
        <p className="px-2.5 py-3 text-xs text-slate-500">Out of stock</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-[11px]">
            <thead>
              <tr className="border-b border-slate-100 text-left text-[10px] font-semibold text-slate-500">
                <th className="px-2.5 py-1">Brand Name</th>
                <th className="px-2 py-1 text-right">MRP</th>
                <th className="px-2 py-1 text-right">Stock</th>
                <th className="px-2 py-1">Rack</th>
                <th className="px-2 py-1 text-right"><span className="sr-only">Add</span></th>
              </tr>
            </thead>
            <tbody>
              {items.map((it) => (
                <tr key={it.item_id} className="border-t border-slate-100 hover:bg-slate-50">
                  <td className="px-2.5 py-1.5 font-semibold text-slate-900">{it.brand_name}</td>
                  <td className="px-2 py-1.5 text-right font-semibold tabular-nums">{inr(it.mrp)}</td>
                  <td className="px-2 py-1.5 text-right tabular-nums text-green-700">{it.stock_qty}</td>
                  <td className="px-2 py-1.5 font-mono text-[10px] text-slate-500">{it.rack_no || '—'}</td>
                  <td className="px-2 py-1.5 text-right">
                    <button
                      type="button"
                      onClick={() => onAdd(it.item_id)}
                      className={cn(
                        'inline-flex items-center gap-0.5 rounded px-2 py-0.5 text-[10px] font-semibold text-white transition-colors',
                        tone === 'ethical' ? 'bg-[#2563EB] hover:bg-[#1D4ED8]' : 'bg-[#DC2626] hover:bg-[#B91C1C]',
                      )}
                    >
                      <Plus className="size-3" /> Add
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  )
}

export function AlternativesPanel({
  data,
  onAdd,
  onClose,
}: {
  data: AlternativeSearchData
  onAdd: (itemId: number) => void
  onClose: () => void
}) {
  const showMarket =
    data.market_reference.length > 0 &&
    (data.ethical_alternatives.length === 0 || data.generic_alternatives.length === 0)

  return (
    <section
      className="overflow-hidden rounded-md border border-[#CBD5E1] bg-white shadow-sm"
      aria-label="CDCI Alternatives"
    >
      <header className="flex flex-wrap items-center justify-between gap-2 border-b border-[#CBD5E1] bg-slate-50 px-3 py-2">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-[10px] font-bold tracking-wide text-slate-500 uppercase">
              Exact Salt Composition
            </span>
            {data.offline_mode ? (
              <span className="inline-flex items-center gap-1 rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-semibold text-amber-800">
                <WifiOff className="size-3" /> Offline Mode (Local CDCI)
              </span>
            ) : (
              <span className="inline-flex items-center gap-1 rounded bg-blue-100 px-1.5 py-0.5 text-[10px] font-semibold text-blue-800">
                <Sparkles className="size-3" /> CDCI + Gemini
              </span>
            )}
            <span className="text-[10px] text-slate-500">Query: &quot;{data.searched_query}&quot;</span>
          </div>
          <p className="mt-0.5 truncate text-xs font-bold text-slate-900" title={data.exact_composition}>
            {data.exact_composition || 'Medicine not found in CDCI master'}
          </p>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close alternatives panel"
          className="rounded p-1 text-slate-500 hover:bg-slate-200 hover:text-slate-800"
        >
          <X className="size-4" />
        </button>
      </header>

      <div className="grid grid-cols-1 divide-y divide-[#CBD5E1] md:grid-cols-2 md:divide-x md:divide-y-0">
        <AlternativesColumn
          title="Ethical Alternatives (In Stock)"
          tone="ethical"
          items={data.ethical_alternatives}
          onAdd={onAdd}
        />
        <AlternativesColumn
          title="Generic Alternatives (In Stock)"
          tone="generic"
          items={data.generic_alternatives}
          onAdd={onAdd}
        />
      </div>

      {data.note || showMarket ? (
        <footer className="border-t border-[#CBD5E1] bg-slate-50 px-3 py-2 text-[11px] text-slate-600">
          {data.note ? <p className="font-medium text-amber-800">{data.note}</p> : null}
          {showMarket ? (
            <p className={data.note ? 'mt-1' : undefined}>
              <span className="font-semibold text-slate-700">CDCI Market Reference: </span>
              {data.market_reference.join(' • ')}
            </p>
          ) : null}
        </footer>
      ) : null}
    </section>
  )
}
