'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { AlertTriangle, Search, X } from 'lucide-react'
import { useDataRefresh } from '@/lib/events'
import type { ExpiringAlertCounts, ExpiringBatchRow } from '@/lib/expiry-alerts'
import { daysUntil, formatExpiry, inr } from '@/lib/format'
import type { MasterInventoryRow } from '@/lib/inventory-entry'
import { cn } from '@/lib/utils'
import { FastMedicineEntry } from './fast-medicine-entry'
import { Badge, Card, inputClass, PosButton, td, th } from './pos-ui'

function ExpiryBadge({ expiryDate, precomputedDays }: { expiryDate: string | null; precomputedDays?: number }) {
  if (!expiryDate) return null
  const days = precomputedDays ?? daysUntil(expiryDate)
  if (days < 0) return <Badge tone="red">Expired</Badge>
  if (days <= 90) {
    return <Badge tone="amber">{days === 0 ? 'Expires today' : `Expiring in ${days}d`}</Badge>
  }
  return null
}

export function ExpiringHeaderBadge({
  initialCounts,
}: {
  initialCounts: ExpiringAlertCounts
}) {
  const [counts, setCounts] = useState(initialCounts)

  const refreshCounts = useCallback(async () => {
    try {
      const res = await fetch('/api/inventory/expiring?includeExpired=1', { cache: 'no-store' })
      if (!res.ok) return
      const data = (await res.json()) as { counts: ExpiringAlertCounts }
      if (data.counts) setCounts(data.counts)
    } catch {
      // Ignore transient abort
    }
  }, [])

  useDataRefresh(['inventory_updated', 'bills_updated'], () => {
    void refreshCounts()
  })

  return (
    <a
      href="#expiring-soon-tab"
      className={cn(
        'inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1 text-xs font-semibold transition-colors',
        counts.expired_count > 0
          ? 'border-red-300 bg-red-50 text-red-800 hover:bg-red-100'
          : counts.expiring_soon_count > 0
            ? 'border-amber-300 bg-amber-50 text-amber-800 hover:bg-amber-100'
            : 'border-slate-300 bg-white text-slate-600',
      )}
    >
      <AlertTriangle className="size-3.5" aria-hidden />
      <span>Expiring Soon: {counts.total_alert_count}</span>
      {counts.expired_count > 0 ? <span className="text-[10px] font-bold text-red-700">({counts.expired_count} expired)</span> : null}
    </a>
  )
}

export function MasterStockWorkspace({
  initialRows,
  initialHasNext,
  initialExpiringRows,
  initialAlertCounts,
  initialDistributors,
  initialTab = 'all',
}: {
  initialRows: MasterInventoryRow[]
  initialHasNext: boolean
  initialExpiringRows: ExpiringBatchRow[]
  initialAlertCounts: ExpiringAlertCounts
  initialDistributors: string[]
  initialTab?: 'all' | 'expiring'
}) {
  const [tab, setTab] = useState<'all' | 'expiring'>(initialTab)
  const [rows, setRows] = useState<MasterInventoryRow[]>(initialRows)
  const [hasNext, setHasNext] = useState(initialHasNext)
  const [q, setQ] = useState('')
  const [page, setPage] = useState(1)
  const [loading, setLoading] = useState(false)

  // Expiring Soon (< 3 Months) state
  const [expiringRows, setExpiringRows] = useState<ExpiringBatchRow[]>(initialExpiringRows)
  const [alertCounts, setAlertCounts] = useState<ExpiringAlertCounts>(initialAlertCounts)
  const [distributors, setDistributors] = useState<string[]>(initialDistributors)
  const [includeExpired, setIncludeExpired] = useState(true)
  const [distributorFilter, setDistributorFilter] = useState('')
  const [expSearch, setExpSearch] = useState('')
  const [expLoading, setExpLoading] = useState(false)

  const firstRender = useRef(true)
  const firstExpRender = useRef(true)
  const activeAbort = useRef<AbortController | null>(null)
  const expAbort = useRef<AbortController | null>(null)

  const fetchSlice = useCallback(async (search: string, nextPage: number) => {
    activeAbort.current?.abort()
    const ctrl = new AbortController()
    activeAbort.current = ctrl
    setLoading(true)
    try {
      const qs = new URLSearchParams({
        ...(search.trim() && { q: search.trim() }),
        page: String(nextPage),
      })
      const res = await fetch(`/api/inventory/recent?${qs}`, { signal: ctrl.signal, cache: 'no-store' })
      if (!res.ok) return
      const data = (await res.json()) as { rows: MasterInventoryRow[]; hasNext: boolean }
      setRows(data.rows)
      setHasNext(data.hasNext)
    } catch (e) {
      if ((e as Error).name !== 'AbortError') {
        // Retain current rows on transient abort
      }
    } finally {
      if (!ctrl.signal.aborted) setLoading(false)
    }
  }, [])

  const fetchExpiring = useCallback(
    async (withExpired = includeExpired, dist = distributorFilter, search = expSearch) => {
      expAbort.current?.abort()
      const ctrl = new AbortController()
      expAbort.current = ctrl
      setExpLoading(true)
      try {
        const qs = new URLSearchParams({
          includeExpired: withExpired ? '1' : '0',
          ...(dist && { distributor: dist }),
          ...(search.trim() && { q: search.trim() }),
        })
        const res = await fetch(`/api/inventory/expiring?${qs}`, { signal: ctrl.signal, cache: 'no-store' })
        if (!res.ok) return
        const data = (await res.json()) as {
          rows: ExpiringBatchRow[]
          counts: ExpiringAlertCounts
          distributors: string[]
        }
        setExpiringRows(data.rows)
        if (data.counts) setAlertCounts(data.counts)
        if (data.distributors) setDistributors(data.distributors)
      } catch (e) {
        if ((e as Error).name !== 'AbortError') {
          // Retain current rows on transient abort
        }
      } finally {
        if (!ctrl.signal.aborted) setExpLoading(false)
      }
    },
    [includeExpired, distributorFilter, expSearch],
  )

  useEffect(() => {
    if (firstRender.current) {
      firstRender.current = false
      return
    }
    const t = setTimeout(() => {
      void fetchSlice(q, page)
    }, 200)
    return () => {
      clearTimeout(t)
      activeAbort.current?.abort()
    }
  }, [q, page, fetchSlice])

  useEffect(() => {
    if (firstExpRender.current) {
      firstExpRender.current = false
      return
    }
    const t = setTimeout(() => {
      void fetchExpiring(includeExpired, distributorFilter, expSearch)
    }, 180)
    return () => {
      clearTimeout(t)
      expAbort.current?.abort()
    }
  }, [includeExpired, distributorFilter, expSearch, fetchExpiring])

  // Event-driven refresh (zero polling): updates counts/tab slice only when inventory or bills mutate.
  useDataRefresh(['inventory_updated', 'bills_updated'], () => {
    void fetchExpiring()
    if (tab === 'all') void fetchSlice(q, page)
  })

  /** Appends or updates ONLY the saved row in the visible 25-row slice without full-table reload. */
  const handleSavedRow = useCallback(
    (saved: MasterInventoryRow) => {
      setRows((prev) => {
        const idx = prev.findIndex((r) => r.id === saved.id)
        if (idx !== -1) {
          const next = [...prev]
          next[idx] = saved
          return next
        }
        return [saved, ...prev].slice(0, 25)
      })
      void fetchExpiring()
    },
    [fetchExpiring],
  )

  const totalAtRisk = expiringRows.reduce((sum, r) => sum + (r.value_at_risk ?? 0), 0)

  return (
    <>
      <Card title="Add medicine / stock entry">
        <FastMedicineEntry onSaved={handleSavedRow} />
      </Card>

      <Card
        title={
          tab === 'expiring'
            ? `Expiring Soon (< 3 Months) • ${expiringRows.length} batches (${inr(totalAtRisk)} at risk)`
            : 'Inventory register (latest 25 per page)'
        }
        actions={
          <div id="expiring-soon-tab" className="flex flex-wrap items-center gap-2">
            {/* Tab switcher */}
            <div className="inline-flex rounded border border-slate-300 bg-slate-100 p-0.5" role="tablist" aria-label="Inventory view">
              <button
                type="button"
                role="tab"
                aria-selected={tab === 'all'}
                onClick={() => setTab('all')}
                className={cn(
                  'rounded px-2.5 py-1 text-xs font-semibold transition-colors',
                  tab === 'all' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900',
                )}
              >
                All Inventory
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={tab === 'expiring'}
                onClick={() => setTab('expiring')}
                className={cn(
                  'inline-flex items-center gap-1.5 rounded px-2.5 py-1 text-xs font-semibold transition-colors',
                  tab === 'expiring' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900',
                )}
              >
                <span>Expiring Soon (&lt; 3 Months)</span>
                <span
                  className={cn(
                    'rounded-full px-1.5 py-0.5 text-[10px] font-bold tabular-nums',
                    alertCounts.expired_count > 0
                      ? 'bg-red-100 text-red-700'
                      : alertCounts.expiring_soon_count > 0
                        ? 'bg-amber-100 text-amber-800'
                        : 'bg-slate-200 text-slate-700',
                  )}
                >
                  {alertCounts.total_alert_count}
                </span>
              </button>
            </div>

            {tab === 'all' ? (
              <div className="flex items-center gap-1.5">
                <div className="relative">
                  <Search className="pointer-events-none absolute top-1/2 left-2 size-3.5 -translate-y-1/2 text-slate-400" aria-hidden />
                  <input
                    type="search"
                    value={q}
                    onChange={(e) => {
                      setQ(e.target.value)
                      setPage(1)
                    }}
                    placeholder="Search brand, barcode, distributor..."
                    className={`${inputClass} w-60 pl-7`}
                  />
                </div>
                {q || page > 1 ? (
                  <PosButton
                    tone="ghost"
                    onClick={() => {
                      setQ('')
                      setPage(1)
                    }}
                  >
                    <X className="size-3.5" /> Clear
                  </PosButton>
                ) : null}
              </div>
            ) : (
              <div className="flex flex-wrap items-center gap-2">
                <label className="flex cursor-pointer items-center gap-1.5 rounded border border-slate-300 bg-white px-2 py-1 text-xs font-medium text-slate-700">
                  <input
                    type="checkbox"
                    checked={includeExpired}
                    onChange={(e) => setIncludeExpired(e.target.checked)}
                    className="size-3.5 accent-red-600"
                  />
                  Include Already Expired
                </label>
                <select
                  aria-label="Filter by Distributor Name"
                  value={distributorFilter}
                  onChange={(e) => setDistributorFilter(e.target.value)}
                  className={`${inputClass} w-52`}
                >
                  <option value="">All Distributors</option>
                  {distributors.map((d) => (
                    <option key={d} value={d}>
                      {d}
                    </option>
                  ))}
                </select>
                <div className="relative">
                  <Search className="pointer-events-none absolute top-1/2 left-2 size-3.5 -translate-y-1/2 text-slate-400" aria-hidden />
                  <input
                    type="search"
                    value={expSearch}
                    onChange={(e) => setExpSearch(e.target.value)}
                    placeholder="Filter brand / batch..."
                    className={`${inputClass} w-44 pl-7`}
                  />
                </div>
                {distributorFilter || expSearch || !includeExpired ? (
                  <PosButton
                    tone="ghost"
                    onClick={() => {
                      setDistributorFilter('')
                      setExpSearch('')
                      setIncludeExpired(true)
                    }}
                  >
                    <X className="size-3.5" /> Reset
                  </PosButton>
                ) : null}
              </div>
            )}
          </div>
        }
      >
        {tab === 'all' ? (
          <>
            <div className="overflow-x-auto">
              <table className="w-full border-collapse">
                <thead>
                  <tr>
                    <th className={th}>Barcode</th>
                    <th className={th}>Medicine &amp; Salt</th>
                    <th className={th}>Type</th>
                    <th className={th}>Distributor</th>
                    <th className={th}>Rack</th>
                    <th className={th}>Expiry</th>
                    <th className={`${th} text-right`}>Cost</th>
                    <th className={`${th} text-right`}>MRP</th>
                    <th className={`${th} text-right`}>GST</th>
                    <th className={`${th} text-right`}>Qty</th>
                  </tr>
                </thead>
                <tbody className={loading ? 'opacity-60 transition-opacity' : undefined}>
                  {rows.map((r) => (
                    <tr key={r.id} className="hover:bg-slate-50">
                      <td className={`${td} font-mono text-[11px]`}>{r.barcode ?? r.product_code}</td>
                      <td className={td}>
                        <span className="block font-semibold text-slate-900">
                          {r.brand_name} <span className="font-normal text-slate-500">{r.pack_size}</span>
                        </span>
                        <span className="block max-w-xs truncate text-[11px] text-slate-500">
                          {r.salt_composition}
                          {r.generic_id ? ` • ${r.generic_id}` : ''}
                        </span>
                      </td>
                      <td className={td}>
                        <Badge tone={r.market_type === 'Generic' ? 'red' : 'blue'}>{r.market_type}</Badge>
                      </td>
                      <td className={`${td} max-w-[180px] truncate`}>{r.distributor_name ?? '—'}</td>
                      <td className={td}>{r.rack_no ?? '—'}</td>
                      <td className={`${td} font-mono text-[11px] whitespace-nowrap tabular-nums`}>
                        <div className="flex items-center gap-1.5">
                          <span>{r.expiry_date ?? '—'}</span>
                          {r.stock_qty > 0 ? <ExpiryBadge expiryDate={r.expiry_date} /> : null}
                        </div>
                      </td>
                      <td className={`${td} text-right tabular-nums`}>{inr(r.purchase_price)}</td>
                      <td className={`${td} text-right font-medium tabular-nums`}>{inr(r.mrp)}</td>
                      <td className={`${td} text-right tabular-nums`}>{r.gst_rate}%</td>
                      <td className={`${td} text-right font-semibold tabular-nums`}>{r.stock_qty}</td>
                    </tr>
                  ))}
                  {rows.length === 0 ? (
                    <tr>
                      <td colSpan={10} className={`${td} py-6 text-center text-slate-400`}>
                        No inventory rows match your search.
                      </td>
                    </tr>
                  ) : null}
                </tbody>
              </table>
            </div>
            <div className="mt-2 flex items-center justify-between text-xs text-slate-500">
              <span>Showing page {page} (25 per page)</span>
              <div className="flex gap-1.5">
                <PosButton tone="ghost" disabled={page <= 1} onClick={() => setPage((p) => Math.max(1, p - 1))}>
                  Previous
                </PosButton>
                <PosButton tone="ghost" disabled={!hasNext} onClick={() => setPage((p) => p + 1)}>
                  Next
                </PosButton>
              </div>
            </div>
          </>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full border-collapse">
              <thead>
                <tr>
                  <th className={th}>Medicine Name</th>
                  <th className={th}>Batch No.</th>
                  <th className={th}>Expiry Date</th>
                  <th className={`${th} text-right`}>Stock Qty</th>
                  <th className={th}>Distributor Name</th>
                  <th className={`${th} text-right`}>Purchase Value at Risk</th>
                  <th className={th}>Rack No.</th>
                </tr>
              </thead>
              <tbody className={expLoading ? 'opacity-60 transition-opacity' : undefined}>
                {expiringRows.map((r) => (
                  <tr key={r.batch_id} className={cn('hover:bg-slate-50', r.expiry_status === 'EXPIRED' && 'bg-red-50/40')}>
                    <td className={td}>
                      <span className="block font-semibold text-slate-900">
                        {r.brand_name} <span className="font-normal text-slate-500">{r.pack_size}</span>
                      </span>
                      <span className="block max-w-xs truncate text-[11px] text-slate-500">{r.salt_composition}</span>
                    </td>
                    <td className={`${td} font-mono text-[11px] font-medium`}>{r.batch_number}</td>
                    <td className={`${td} whitespace-nowrap`}>
                      <div className="flex items-center gap-1.5">
                        <span className="font-mono text-xs font-semibold tabular-nums">{formatExpiry(r.expiry_date)}</span>
                        <ExpiryBadge expiryDate={r.expiry_date} precomputedDays={r.days_left} />
                      </div>
                    </td>
                    <td className={`${td} text-right font-semibold tabular-nums`}>{r.stock_qty}</td>
                    <td className={`${td} font-semibold text-slate-900`}>
                      {r.distributor_name ? (
                        <button
                          type="button"
                          onClick={() => setDistributorFilter(r.distributor_name ?? '')}
                          title="Filter by this distributor"
                          className="text-left text-[#1D4ED8] hover:underline"
                        >
                          {r.distributor_name}
                        </button>
                      ) : (
                        <span className="text-slate-400">Unassigned</span>
                      )}
                    </td>
                    <td className={`${td} text-right font-semibold text-red-700 tabular-nums`}>{inr(r.value_at_risk)}</td>
                    <td className={td}>
                      {r.rack_no ? (
                        <span className="inline-flex rounded border border-slate-300 bg-slate-100 px-1.5 py-0.5 font-mono text-[11px] font-semibold text-slate-800">
                          {r.rack_no}
                        </span>
                      ) : (
                        <span className="text-slate-400">—</span>
                      )}
                    </td>
                  </tr>
                ))}
                {expiringRows.length === 0 ? (
                  <tr>
                    <td colSpan={7} className={`${td} py-6 text-center text-slate-500`}>
                      No batches {includeExpired ? 'expired or ' : ''}expiring within 90 days
                      {distributorFilter ? ` for ${distributorFilter}` : ''}.
                    </td>
                  </tr>
                ) : null}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </>
  )
}
