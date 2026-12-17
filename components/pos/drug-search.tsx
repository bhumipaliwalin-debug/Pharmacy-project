'use client'

import { useEffect, useId, useRef, useState } from 'react'
import useSWR from 'swr'
import { Search, Sparkles } from 'lucide-react'
import { cn } from '@/lib/utils'
import { SaltText } from '../medicine-name'
import { inputClass, PosButton } from '../pos-ui'
import { fetcher } from './types'

type Hit = { id: number; brand_name: string; dosage_form: string; pack_size: string; salt_composition: string | null; drug_type: string; product_code: string; barcode: string | null }

export function DrugSearch({
  onPick,
  onFindAlternatives,
  findingAlternatives,
  showAlternatives = true,
  autoFocus,
}: {
  onPick: (id: number) => void
  onFindAlternatives?: (query: string) => void
  findingAlternatives?: boolean
  showAlternatives?: boolean
  autoFocus?: boolean
}) {
  const [term, setTerm] = useState('')
  const [debounced, setDebounced] = useState('')
  const [open, setOpen] = useState(false)
  const [active, setActive] = useState(0)
  const listId = useId()
  const inputRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    const t = setTimeout(() => setDebounced(term.trim()), 150)
    return () => clearTimeout(t)
  }, [term])

  const { data: hits = [], isLoading } = useSWR<Hit[]>(debounced.length >= 2 ? `/api/medicines/search?q=${encodeURIComponent(debounced)}` : null, fetcher, {
    keepPreviousData: true,
  })

  const pick = (hit?: Hit) => {
    if (!hit) return
    onPick(hit.id)
    setTerm('')
    setDebounced('')
    setOpen(false)
    setActive(0)
    inputRef.current?.focus()
  }

  const triggerAlternatives = () => {
    const clean = term.trim()
    if (!showAlternatives || clean.length < 2 || !onFindAlternatives) return
    setOpen(false)
    onFindAlternatives(clean)
  }

  const showList = open && debounced.length >= 2

  return (
    <div className="relative flex items-center gap-1.5">
      <div className="relative min-w-0 flex-1">
        <Search className="pointer-events-none absolute top-1/2 left-2 size-3.5 -translate-y-1/2 text-slate-400" aria-hidden />
        <input
          ref={inputRef}
          autoFocus={autoFocus}
          role="combobox"
          aria-expanded={showList}
          aria-controls={listId}
          aria-autocomplete="list"
          aria-label="Search drug by brand, salt or barcode"
          className={cn(inputClass, 'pl-7')}
          placeholder="Search or scan barcode..."
          value={term}
          onChange={(e) => {
            setTerm(e.target.value)
            setOpen(true)
            setActive(0)
          }}
          onFocus={() => setOpen(true)}
          onBlur={() => setTimeout(() => setOpen(false), 150)}
          onKeyDown={(e) => {
            if (e.key === 'ArrowDown') {
              e.preventDefault()
              setActive((a) => Math.min(a + 1, hits.length - 1))
            } else if (e.key === 'ArrowUp') {
              e.preventDefault()
              setActive((a) => Math.max(a - 1, 0))
            } else if (e.key === 'Enter') {
              if (e.nativeEvent.isComposing || e.keyCode === 229) return
              e.preventDefault()
              const exact = hits.find((h) => h.barcode === term.trim())
              if (exact ?? hits[active]) {
                pick(exact ?? hits[active])
              } else {
                triggerAlternatives()
              }
            } else if (e.key === 'Escape') {
              setOpen(false)
            }
          }}
        />
      </div>
      {showAlternatives && onFindAlternatives ? (
        <PosButton
          tone="ghost"
          onClick={triggerAlternatives}
          disabled={findingAlternatives || term.trim().length < 2}
          title="Find exact Ethical & Generic alternatives via CDCI + Gemini"
          className="shrink-0 px-2.5 text-[11px]"
        >
          <Sparkles className="size-3.5 text-[#2563EB]" />
          {findingAlternatives ? 'Finding...' : 'Find Alternatives'}
        </PosButton>
      ) : null}
      {showList ? (
        <ul id={listId} role="listbox" className="absolute top-full left-0 z-30 mt-1 max-h-72 w-[min(520px,90vw)] overflow-y-auto rounded border border-slate-300 bg-white shadow-lg">
          {hits.length === 0 ? (
            <li className="flex items-center justify-between gap-2 px-3 py-2 text-xs text-slate-500">
              <span>{isLoading ? 'Searching...' : 'No local exact match'}</span>
              {!isLoading && showAlternatives && onFindAlternatives ? (
                <button
                  type="button"
                  onMouseDown={(e) => {
                    e.preventDefault()
                    triggerAlternatives()
                  }}
                  className="font-semibold text-[#2563EB] hover:underline"
                >
                  Find Alternatives →
                </button>
              ) : null}
            </li>
          ) : (
            hits.map((h, i) => (
              <li
                key={h.id}
                role="option"
                aria-selected={i === active}
                onMouseDown={(e) => {
                  e.preventDefault()
                  pick(h)
                }}
                onMouseEnter={() => setActive(i)}
                className={cn('flex cursor-pointer items-center justify-between gap-3 px-3 py-1.5 text-xs', i === active && 'bg-blue-50')}
              >
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-semibold text-slate-900">
                    {h.brand_name} <span className="font-normal text-slate-500">{h.dosage_form} • {h.pack_size}</span>
                  </span>
                  <SaltText salt={h.salt_composition} />
                </span>
                <span className={cn('shrink-0 rounded px-1.5 py-0.5 text-[10px] font-semibold', h.drug_type === 'Generic' ? 'bg-red-50 text-red-700' : 'bg-blue-50 text-blue-700')}>
                  {h.drug_type}
                </span>
              </li>
            ))
          )}
        </ul>
      ) : null}
    </div>
  )
}
