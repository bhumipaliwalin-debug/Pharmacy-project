'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { Search, X } from 'lucide-react'
import { useDataRefresh } from '@/lib/events'
import { inr } from '@/lib/format'
import type { StockRow } from '@/lib/stock'
import { SaltText } from './medicine-name'
import { Badge, Card, inputClass, PosButton, td, th } from './pos-ui'

export function StockRegister({
  initialRows,
  initialHasNext,
  initialQ,
  initialType,
  initialPage,
}: {
  initialRows: StockRow[]
  initialHasNext: boolean
  initialQ: string
  initialType: string
  initialPage: number
}) {
  const [q, setQ] = useState(initialQ)
  const [type, setType] = useState(initialType)
  const [page, setPage] = useState(initialPage)
  const [rows, setRows] = useState<StockRow[]>(initialRows)
  const [hasNext, setHasNext] = useState(initialHasNext)
  const [loading, setLoading] = useState(false)
  const firstRender = useRef(true)
  const activeAbort = useRef<AbortController | null>(null)

  useEffect(() => {
    setRows(initialRows)
    setHasNext(initialHasNext)
  }, [initialRows, initialHasNext])

  const fetchDirect = useCallback(async () => {
    activeAbort.current?.abort()
    const controller = new AbortController()
    activeAbort.current = controller
    setLoading(true)
    try {
      const qs = new URLSearchParams({
        ...(q.trim() && { q: q.trim() }),
        ...(type && { type }),
        page: String(page),
      })
      const res = await fetch(`/api/stock/search?${qs}`, { signal: controller.signal, cache: 'no-store' })
      if (!res.ok) return
      const data = (await res.json()) as { rows: StockRow[]; hasNext: boolean }
      setRows(data.rows)
      setHasNext(data.hasNext)
    } catch (e) {
      if ((e as Error).name !== 'AbortError') {
        // Keep existing rows on transient abort
      }
    } finally {
      if (!controller.signal.aborted) setLoading(false)
    }
  }, [q, type, page])

  useEffect(() => {
    if (firstRender.current) {
      firstRender.current = false
      return
    }
    const timer = setTimeout(() => {
      void fetchDirect()
    }, 250)
    return () => {
      clearTimeout(timer)
      activeAbort.current?.abort()
    }
  }, [fetchDirect])

  useDataRefresh(['bills_updated', 'inventory_updated'], () => {
    void fetchDirect()
  })

  const hasFilters = Boolean(q.trim() || type || page > 1)

  return (
    <Card
      title="Stock register"
      className="xl:col-span-2"
      actions={
        <div className="flex flex-wrap items-center gap-1.5">
          <div className="relative">
            <Search className="pointer-events-none absolute top-1/2 left-2 size-3.5 -translate-y-1/2 text-slate-400" aria-hidden />
            <input
              type="search"
              value={q}
              onChange={(e) => {
                setQ(e.target.value)
                setPage(1)
              }}
              placeholder="Brand, barcode or code"
              aria-label="Search stock"
              className={`${inputClass} w-52 pl-7`}
            />
          </div>
          <select
            aria-label="Drug type"
            value={type}
            onChange={(e) => {
              setType(e.target.value)
              setPage(1)
            }}
            className={`${inputClass} w-24`}
          >
            <option value="">All</option>
            <option>Ethical</option>
            <option>Generic</option>
          </select>
          {hasFilters ? (
            <PosButton
              tone="ghost"
              onClick={() => {
                setQ('')
                setType('')
                setPage(1)
              }}
            >
              <X className="size-3.5" /> Clear
            </PosButton>
          ) : null}
        </div>
      }
    >
      <div className="overflow-x-auto">
        <table className="w-full border-collapse">
          <thead>
            <tr>
              <th className={th}>Code</th>
              <th className={th}>Item</th>
              <th className={th}>Type</th>
              <th className={`${th} text-right`}>On hand</th>
              <th className={`${th} text-right`}>Batches</th>
              <th className={th}>Next expiry</th>
              <th className={`${th} text-right`}>Value (cost)</th>
            </tr>
          </thead>
          <tbody className={loading ? 'opacity-60 transition-opacity' : undefined}>
            {rows.map((r) => (
              <tr key={r.id} className="hover:bg-slate-50">
                <td className={`${td} font-mono text-[11px]`}>{r.product_code}</td>
                <td className={td}>
                  <span className="block font-semibold">
                    {r.brand_name} <span className="font-normal text-slate-500">{r.pack_size}</span>
                  </span>
                  <SaltText salt={r.salt_composition} className="max-w-[260px]" />
                </td>
                <td className={td}>
                  <Badge tone={r.drug_type === 'Generic' ? 'red' : 'blue'}>{r.drug_type}</Badge>
                </td>
                <td className={`${td} text-right tabular-nums`}>
                  {r.on_hand} {r.on_hand < r.min_stock_alert ? <Badge tone="amber">Low</Badge> : null}
                </td>
                <td className={`${td} text-right tabular-nums`}>{r.batches}</td>
                <td className={td}>{r.next_expiry ?? '-'}</td>
                <td className={`${td} text-right tabular-nums`}>{inr(r.value)}</td>
              </tr>
            ))}
            {rows.length === 0 ? (
              <tr>
                <td colSpan={7} className={`${td} py-4 text-center text-slate-500`}>
                  {loading ? 'Searching stock...' : 'No medicines match.'}
                </td>
              </tr>
            ) : null}
          </tbody>
        </table>
      </div>
      <nav className="mt-2 flex items-center justify-between text-xs" aria-label="Pagination">
        <span className="text-slate-500">{loading ? 'Searching...' : `Showing ${rows.length} item(s)`}</span>
        <div className="flex items-center gap-2">
          {page > 1 ? (
            <button
              type="button"
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              className="rounded border border-slate-300 px-2 py-1 hover:bg-slate-50"
            >
              Previous
            </button>
          ) : null}
          <span className="px-2 py-1 text-slate-500">Page {page}</span>
          {hasNext ? (
            <button
              type="button"
              onClick={() => setPage((p) => p + 1)}
              className="rounded border border-slate-300 px-2 py-1 hover:bg-slate-50"
            >
              Next
            </button>
          ) : null}
        </div>
      </nav>
    </Card>
  )
}
