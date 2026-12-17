'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { RefreshCw, Search, X } from 'lucide-react'
import type { BillListItem } from '@/lib/bills'
import { useDataRefresh } from '@/lib/events'
import { formatDateTime, formatPaymentMode, inr } from '@/lib/format'
import { cn } from '@/lib/utils'
import { BillViewButton } from './bill-viewer'
import { Badge, Card, inputClass, PosButton, td, th } from './pos-ui'

const STATUSES = ['Billed', 'Completed', 'Open']
const METHODS = ['Cash', 'UPI', 'Paytm', 'Card', 'Wallet', 'Split']

export function BillsBrowser({
  initialRows,
  initialHasNext,
  initialTotal,
  initialQ,
  initialStatus,
  initialMethod,
  initialPage,
}: {
  initialRows: BillListItem[]
  initialHasNext: boolean
  initialTotal: number
  initialQ: string
  initialStatus: string
  initialMethod: string
  initialPage: number
}) {
  const [q, setQ] = useState(initialQ)
  const [status, setStatus] = useState(initialStatus)
  const [method, setMethod] = useState(initialMethod)
  const [page, setPage] = useState(initialPage)
  const [rows, setRows] = useState<BillListItem[]>(initialRows)
  const [hasNext, setHasNext] = useState(initialHasNext)
  const [total, setTotal] = useState(initialTotal)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const firstRender = useRef(true)
  const activeAbort = useRef<AbortController | null>(null)
  const searchInputRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    setRows(initialRows)
    setHasNext(initialHasNext)
    setTotal(initialTotal)
  }, [initialRows, initialHasNext, initialTotal])

  const fetchBills = useCallback(async () => {
    activeAbort.current?.abort()
    const controller = new AbortController()
    activeAbort.current = controller
    setLoading(true)
    setError('')
    try {
      const qs = new URLSearchParams({
        ...(q.trim() && { q: q.trim() }),
        ...(status && { status }),
        ...(method && { method }),
        page: String(page),
      })
      const res = await fetch(`/api/bills/search?${qs}`, { signal: controller.signal, cache: 'no-store' })
      if (!res.ok) throw new Error('Search failed')
      const data = (await res.json()) as { rows: BillListItem[]; hasNext: boolean; total: number }
      setRows(data.rows)
      setHasNext(data.hasNext)
      setTotal(data.total ?? data.rows.length)
    } catch (e) {
      if ((e as Error).name !== 'AbortError') setError('Could not load bills.')
    } finally {
      if (!controller.signal.aborted) setLoading(false)
    }
  }, [q, status, method, page])

  useEffect(() => {
    if (firstRender.current) {
      firstRender.current = false
      return
    }
    const timer = setTimeout(() => {
      void fetchBills()
    }, 250)
    return () => {
      clearTimeout(timer)
      activeAbort.current?.abort()
    }
  }, [fetchBills])

  useDataRefresh(['bills_updated', 'patients_updated'], () => {
    void fetchBills()
  })

  // Keyboard shortcuts: Ctrl+F or / focuses search bar immediately; Escape clears it (when no modal dialog is open).
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (document.querySelector('[role="dialog"]')) return

      const target = e.target as HTMLElement | null
      const isEditable =
        target instanceof HTMLInputElement ||
        target instanceof HTMLTextAreaElement ||
        target instanceof HTMLSelectElement ||
        Boolean(target?.isContentEditable)

      if ((e.ctrlKey && e.key.toLowerCase() === 'f') || (e.key === '/' && !isEditable && !e.metaKey && !e.altKey)) {
        e.preventDefault()
        searchInputRef.current?.focus()
        searchInputRef.current?.select()
        return
      }

      if (e.key === 'Escape' && (document.activeElement === searchInputRef.current || q.length > 0)) {
        e.preventDefault()
        setQ('')
        setPage(1)
        searchInputRef.current?.focus()
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [q])

  const hasFilters = Boolean(q.trim() || status || method || page > 1)
  const isFiltered = Boolean(q.trim() || status || method)

  const clearInputOnly = () => {
    setQ('')
    setPage(1)
    searchInputRef.current?.focus()
  }

  const clearSearch = () => {
    setQ('')
    setStatus('')
    setMethod('')
    setPage(1)
    searchInputRef.current?.focus()
  }

  const countLabel = loading
    ? 'Searching...'
    : isFiltered
      ? total > rows.length
        ? `Showing ${rows.length} of ${total} matching records`
        : `Showing ${total} matching ${total === 1 ? 'record' : 'records'}`
      : `Showing ${rows.length} of ${total.toLocaleString('en-IN')} records`

  return (
    <Card>
      {/* Top Full-Width / Header Search Bar */}
      <div className="mb-3 flex flex-wrap items-center gap-2 border-b border-slate-200 pb-3">
        <div className="relative min-w-[260px] flex-1">
          <Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-slate-400" aria-hidden />
          <input
            ref={searchInputRef}
            type="text"
            value={q}
            onChange={(e) => {
              setQ(e.target.value)
              setPage(1)
            }}
            placeholder="Search by patient name, phone number, bill no., or cashier..."
            aria-label="Search by patient name, phone number, bill no., or cashier"
            className={`${inputClass} h-9 pr-14 pl-8 text-xs`}
          />
          {q ? (
            <button
              type="button"
              onClick={clearInputOnly}
              aria-label="Clear search"
              title="Clear (Esc)"
              className="absolute top-1/2 right-2 flex size-5 -translate-y-1/2 items-center justify-center rounded text-slate-400 hover:bg-slate-100 hover:text-slate-700"
            >
              <X className="size-3.5" />
            </button>
          ) : (
            <kbd className="pointer-events-none absolute top-1/2 right-2.5 -translate-y-1/2 rounded border border-slate-200 bg-slate-50 px-1.5 py-0.5 font-mono text-[10px] text-slate-400">
              Ctrl+F
            </kbd>
          )}
        </div>

        <select
          aria-label="Status"
          value={status}
          onChange={(e) => {
            setStatus(e.target.value)
            setPage(1)
          }}
          className={`${inputClass} h-9 w-28`}
        >
          <option value="">All status</option>
          {STATUSES.map((s) => (
            <option key={s}>{s}</option>
          ))}
        </select>

        <select
          aria-label="Payment method"
          value={method}
          onChange={(e) => {
            setMethod(e.target.value)
            setPage(1)
          }}
          className={`${inputClass} h-9 w-32`}
        >
          <option value="">All methods</option>
          {METHODS.map((m) => (
            <option key={m}>{m}</option>
          ))}
        </select>

        <span className="text-xs font-medium text-slate-600 tabular-nums">{countLabel}</span>

        {hasFilters ? (
          <PosButton tone="ghost" onClick={clearSearch} className="h-9">
            <X className="size-3.5" /> Reset
          </PosButton>
        ) : null}
        <PosButton tone="ghost" onClick={() => void fetchBills()} disabled={loading} aria-label="Refresh bills" className="h-9">
          <RefreshCw className={cn('size-3.5', loading && 'animate-spin')} /> Refresh
        </PosButton>
      </div>

      {error ? <p role="alert" className="mb-2 text-xs text-red-600">{error}</p> : null}

      <div className="overflow-x-auto">
        <table className="w-full border-collapse">
          <thead>
            <tr>
              <th className={th}>Bill No.</th>
              <th className={th}>Date &amp; Time</th>
              <th className={th}>Patient Name</th>
              <th className={th}>Phone Number</th>
              <th className={th}>Cashier</th>
              <th className={th}>Payment Mode</th>
              <th className={`${th} text-right`}>Total Amount</th>
              <th className={`${th} text-right`}>Actions</th>
            </tr>
          </thead>
          <tbody className={loading ? 'opacity-60 transition-opacity' : undefined}>
            {rows.map((b) => (
              <tr key={b.id} className="hover:bg-slate-50">
                <td className={td}>
                  <BillViewButton id={b.id} label={b.bill_number} />{' '}
                  {b.status === 'Open' ? <Badge tone="amber">Open</Badge> : null}
                  {b.updated_at ? (
                    <span
                      title={`Edited ${formatDateTime(b.updated_at)}${b.edited_by ? ` by ${b.edited_by}` : ''}`}
                      className="ml-1 inline-flex items-center rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-semibold text-amber-800"
                    >
                      Edited
                    </span>
                  ) : null}
                </td>
                <td className={`${td} whitespace-nowrap`}>{formatDateTime(b.created_at)}</td>
                <td className={`${td} font-medium`}>{b.customer_name ?? 'Walk-in'}</td>
                <td className={`${td} font-mono text-[11px]`}>{b.customer_phone || '—'}</td>
                <td className={td}>{b.cashier_name ?? '—'}</td>
                <td className={td}>{formatPaymentMode(b.payment_method)}</td>
                <td className={`${td} text-right font-semibold tabular-nums`}>{inr(b.grand_total)}</td>
                <td className={`${td} text-right whitespace-nowrap`}>
                  <BillViewButton
                    id={b.id}
                    label={b.bill_number}
                    buttonText="View / Print"
                    className="rounded border border-slate-300 bg-white px-2 py-0.5 text-[11px] font-semibold text-slate-700 hover:bg-slate-50"
                  />
                </td>
              </tr>
            ))}
            {rows.length === 0 ? (
              <tr>
                <td colSpan={8} className={`${td} py-8 text-center text-slate-500`}>
                  {loading ? (
                    'Searching bills...'
                  ) : (
                    <div className="flex flex-col items-center gap-2">
                      <p className="text-xs font-medium text-slate-600">
                        {q.trim() ? `No matching records found for '${q.trim()}'` : 'No matching records found.'}
                      </p>
                      {hasFilters ? (
                        <PosButton tone="ghost" onClick={clearSearch}>
                          Reset Search
                        </PosButton>
                      ) : null}
                    </div>
                  )}
                </td>
              </tr>
            ) : null}
          </tbody>
        </table>
      </div>
      <nav className="mt-2 flex items-center justify-between text-xs" aria-label="Pagination">
        <span className="text-slate-500">{countLabel}</span>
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
