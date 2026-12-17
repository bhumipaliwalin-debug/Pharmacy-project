'use client'

import { useCallback, useEffect, useId, useRef, useState } from 'react'
import { AlertTriangle, Barcode, CheckCircle2, Sparkles } from 'lucide-react'
import { addMedicine } from '@/app/actions/master'
import { emitDataUpdated } from '@/lib/events'
import { isExpiryPast, parseExpiryToIso } from '@/lib/expiry'
import type { BarcodeLookupResult, CdciSuggestion, MasterInventoryRow } from '@/lib/inventory-entry'
import { GST_RATES } from '@/lib/pricing'
import { Field, inputClass, PosButton } from './pos-ui'

const DOSAGE_FORMS = ['Tablet', 'Capsule', 'Syrup', 'Injection', 'Ointment', 'Drops', 'Inhaler', 'Sachet']

function matchDosageForm(cdciForm: string | null): string {
  if (!cdciForm) return 'Tablet'
  const lower = cdciForm.toLowerCase()
  const found = DOSAGE_FORMS.find((f) => lower.includes(f.toLowerCase()))
  return found ?? 'Tablet'
}

/** Auto-formats 4-digit MMYY or 6-digit MMYYYY without breaking normal MM/YYYY typing. */
function smartFormatExpiry(raw: string): string {
  if (/^\d{4}$/.test(raw)) return `${raw.slice(0, 2)}/20${raw.slice(2, 4)}`
  if (/^\d{6}$/.test(raw)) return `${raw.slice(0, 2)}/${raw.slice(2, 6)}`
  return raw
}

export function FastMedicineEntry({
  onSaved,
}: {
  onSaved?: (row: MasterInventoryRow, mode: 'created' | 'restocked') => void
}) {
  const brandListId = useId()
  const distListId = useId()

  // Refs for rapid Tab/Enter keyboard navigation
  const barcodeRef = useRef<HTMLInputElement>(null)
  const brandRef = useRef<HTMLInputElement>(null)
  const saltRef = useRef<HTMLInputElement>(null)
  const manufacturerRef = useRef<HTMLInputElement>(null)
  const marketTypeRef = useRef<HTMLSelectElement>(null)
  const purchaseRef = useRef<HTMLInputElement>(null)
  const mrpRef = useRef<HTMLInputElement>(null)
  const gstRef = useRef<HTMLSelectElement>(null)
  const qtyRef = useRef<HTMLInputElement>(null)
  const rackRef = useRef<HTMLInputElement>(null)
  const expiryRef = useRef<HTMLInputElement>(null)
  const distRef = useRef<HTMLInputElement>(null)

  // Form state
  const [existingId, setExistingId] = useState<number | null>(null)
  const [matchedNote, setMatchedNote] = useState<string | null>(null)
  const [barcode, setBarcode] = useState('')
  const [brandName, setBrandName] = useState('')
  const [genericId, setGenericId] = useState('')
  const [saltComposition, setSaltComposition] = useState('')
  const [manufacturer, setManufacturer] = useState('')
  const [marketType, setMarketType] = useState<'Ethical' | 'Generic'>('Ethical')
  const [dosageForm, setDosageForm] = useState('Tablet')
  const [packSize, setPackSize] = useState('1x10')
  const [purchasePrice, setPurchasePrice] = useState('')
  const [mrp, setMrp] = useState('')
  const [gstRate, setGstRate] = useState('12')
  const [quantity, setQuantity] = useState('')
  const [rackNo, setRackNo] = useState('')
  const [batchNo, setBatchNo] = useState('')
  const [expiryInput, setExpiryInput] = useState('')
  const [distributorName, setDistributorName] = useState('')

  // Autocomplete & async state
  const [cdciHits, setCdciHits] = useState<CdciSuggestion[]>([])
  const [cdciOpen, setCdciOpen] = useState(false)
  const [cdciActive, setCdciActive] = useState(0)
  const cdciAbort = useRef<AbortController | null>(null)
  const skipCdciNextRef = useRef(false)

  const [distHits, setDistHits] = useState<string[]>([])
  const [distOpen, setDistOpen] = useState(false)
  const [distActive, setDistActive] = useState(0)
  const distAbort = useRef<AbortController | null>(null)
  const skipDistNextRef = useRef(false)

  const [saving, setSaving] = useState(false)
  const [generatingCode, setGeneratingCode] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [toast, setToast] = useState<string | null>(null)
  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null)

  // Auto-focus Barcode on initial mount
  useEffect(() => {
    barcodeRef.current?.focus()
    return () => {
      if (toastTimer.current) clearTimeout(toastTimer.current)
      cdciAbort.current?.abort()
      distAbort.current?.abort()
    }
  }, [])

  // Debounced (200ms) CDCI Brand autocomplete (LIMIT 15)
  useEffect(() => {
    if (skipCdciNextRef.current) {
      skipCdciNextRef.current = false
      return
    }
    const clean = brandName.trim()
    if (clean.length < 2) {
      setCdciHits([])
      setCdciOpen(false)
      return
    }
    const t = setTimeout(async () => {
      cdciAbort.current?.abort()
      const ctrl = new AbortController()
      cdciAbort.current = ctrl
      try {
        const res = await fetch(`/api/inventory/cdci-search?q=${encodeURIComponent(clean)}`, { signal: ctrl.signal })
        if (!res.ok) return
        const rows = (await res.json()) as CdciSuggestion[]
        setCdciHits(rows)
        setCdciActive(0)
        setCdciOpen(rows.length > 0)
      } catch (e) {
        if ((e as Error).name !== 'AbortError') setCdciHits([])
      }
    }, 200)
    return () => clearTimeout(t)
  }, [brandName])

  // Debounced (200ms) Distributor autocomplete (LIMIT 15)
  useEffect(() => {
    if (skipDistNextRef.current) {
      skipDistNextRef.current = false
      return
    }
    if (!distOpen) return
    const clean = distributorName.trim()
    const t = setTimeout(async () => {
      distAbort.current?.abort()
      const ctrl = new AbortController()
      distAbort.current = ctrl
      try {
        const res = await fetch(`/api/inventory/distributors?q=${encodeURIComponent(clean)}`, { signal: ctrl.signal })
        if (!res.ok) return
        const rows = (await res.json()) as string[]
        setDistHits(rows)
        setDistActive(0)
      } catch (e) {
        if ((e as Error).name !== 'AbortError') setDistHits([])
      }
    }, 200)
    return () => clearTimeout(t)
  }, [distributorName, distOpen])

  const parsedExpiryIso = parseExpiryToIso(expiryInput)
  const expiredWarning = Boolean(expiryInput.trim() && parsedExpiryIso && isExpiryPast(expiryInput))

  const showToast = useCallback((msg: string) => {
    setToast(msg)
    if (toastTimer.current) clearTimeout(toastTimer.current)
    toastTimer.current = setTimeout(() => setToast(null), 3200)
  }, [])

  const applyCdciSuggestion = (s: CdciSuggestion) => {
    skipCdciNextRef.current = true
    setBrandName(s.brand_name)
    setGenericId(s.generic_id)
    setSaltComposition(s.salt_composition)
    setManufacturer(s.supplier_name ?? '')
    setDosageForm(matchDosageForm(s.dosage_form))
    setCdciHits([])
    setCdciOpen(false)
    requestAnimationFrame(() => marketTypeRef.current?.focus())
  }

  const handleBarcodeEnter = async () => {
    const code = barcode.trim()
    if (!code) {
      brandRef.current?.focus()
      return
    }
    try {
      const res = await fetch(`/api/inventory/barcode?code=${encodeURIComponent(code)}`)
      const data = (await res.json()) as { item: BarcodeLookupResult | null }
      if (data.item) {
        const item = data.item
        skipCdciNextRef.current = true
        setExistingId(item.id)
        setBrandName(item.brand_name)
        setGenericId(item.generic_id ?? '')
        setSaltComposition(item.salt_composition)
        setManufacturer(item.manufacturer ?? '')
        setMarketType(item.market_type === 'Generic' ? 'Generic' : 'Ethical')
        setDosageForm(item.dosage_form || 'Tablet')
        setPackSize(item.pack_size || '1x10')
        setGstRate(String(item.gst_rate ?? 12))
        setPurchasePrice(item.purchase_price > 0 ? String(item.purchase_price) : '')
        setMrp(item.mrp > 0 ? String(item.mrp) : '')
        setRackNo(item.rack_no ?? '')
        if (item.distributor_name && !distributorName.trim()) {
          skipDistNextRef.current = true
          setDistributorName(item.distributor_name)
        }
        setMatchedNote(`Existing barcode matched (${item.product_code} • ${item.stock_qty} in stock) — enter Qty & Expiry to add stock`)
        setCdciOpen(false)
        requestAnimationFrame(() => qtyRef.current?.focus())
        return
      }
    } catch {
      // Fallback to new medicine flow on transient lookup error
    }
    setExistingId(null)
    setMatchedNote(null)
    brandRef.current?.focus()
  }

  const handleGenerateBarcode = async () => {
    setGeneratingCode(true)
    try {
      const res = await fetch('/api/inventory/barcode?generate=1')
      const data = (await res.json()) as { barcode?: string }
      if (data.barcode) {
        setBarcode(data.barcode)
        setExistingId(null)
        setMatchedNote(null)
        requestAnimationFrame(() => brandRef.current?.focus())
      }
    } finally {
      setGeneratingCode(false)
    }
  }

  const resetMedicineFieldsKeepingDistributor = () => {
    skipCdciNextRef.current = true
    setExistingId(null)
    setMatchedNote(null)
    setBarcode('')
    setBrandName('')
    setGenericId('')
    setSaltComposition('')
    setManufacturer('')
    setMarketType('Ethical')
    setDosageForm('Tablet')
    setPackSize('1x10')
    setPurchasePrice('')
    setMrp('')
    setGstRate('12')
    setQuantity('')
    setRackNo('')
    setBatchNo('')
    setExpiryInput('')
    setCdciHits([])
    setCdciOpen(false)
    setError(null)
    // Intentionally keep distributorName pre-filled for rapid invoice entry!
    requestAnimationFrame(() => barcodeRef.current?.focus())
  }

  const submitEntry = async () => {
    if (saving) return
    setError(null)
    const fd = new FormData()
    if (existingId) fd.set('existing_medicine_id', String(existingId))
    fd.set('barcode', barcode.trim())
    fd.set('brand_name', brandName.trim())
    fd.set('generic_id', genericId.trim())
    fd.set('salt_composition', saltComposition.trim())
    fd.set('manufacturer', manufacturer.trim())
    fd.set('market_type', marketType)
    fd.set('drug_type', marketType)
    fd.set('dosage_form', dosageForm)
    fd.set('pack_size', packSize.trim() || '1x10')
    fd.set('gst_rate', gstRate)
    fd.set('purchase_price', purchasePrice)
    fd.set('mrp', mrp)
    fd.set('quantity', quantity)
    fd.set('rack_no', rackNo.trim())
    fd.set('batch_no', batchNo.trim())
    fd.set('expiry_date', expiryInput.trim())
    fd.set('distributor_name', distributorName.trim())

    setSaving(true)
    try {
      const res = await addMedicine(null, fd)
      if (!res.ok) {
        setError(res.error)
        return
      }
      if (res.item) {
        onSaved?.(res.item, res.mode ?? 'created')
      }
      emitDataUpdated('inventory_updated')
      const expText = res.item?.expiry_date ?? parsedExpiryIso ?? ''
      showToast(`Saved! ${brandName.trim()} (${quantity} qty${expText ? `, exp ${expText}` : ''})`)
      resetMedicineFieldsKeepingDistributor()
    } finally {
      setSaving(false)
    }
  }

  const focusOnEnter = (nextRef: React.RefObject<HTMLElement | null>) => (e: React.KeyboardEvent) => {
    if (e.key === 'Enter' && !e.ctrlKey && !e.metaKey) {
      e.preventDefault()
      nextRef.current?.focus()
    }
  }

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault()
        void submitEntry()
      }}
      onKeyDown={(e) => {
        if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
          e.preventDefault()
          void submitEntry()
        }
      }}
      className="flex flex-col gap-3"
    >
      {/* Floating non-blocking toast */}
      {toast ? (
        <div
          role="status"
          aria-live="polite"
          className="flex items-center justify-between gap-2 rounded border border-emerald-300 bg-emerald-50 px-3 py-1.5 text-xs font-medium text-emerald-800"
        >
          <span className="flex items-center gap-1.5">
            <CheckCircle2 className="size-3.5 shrink-0 text-emerald-600" />
            {toast}
          </span>
          <span className="text-[11px] text-emerald-700">Distributor kept pre-filled • Ready for next scan</span>
        </div>
      ) : null}

      {/* Step 1: Barcode + Step 2: Medicine Name (CDCI) + Salt & Manufacturer */}
      <div className="grid grid-cols-1 gap-2 md:grid-cols-12">
        <Field label="1. Barcode (Scan or Auto-Generate)" htmlFor="fast-barcode" className="md:col-span-4">
          <div className="flex gap-1.5">
            <div className="relative flex-1">
              <Barcode className="pointer-events-none absolute top-1/2 left-2 size-3.5 -translate-y-1/2 text-slate-400" aria-hidden />
              <input
                ref={barcodeRef}
                id="fast-barcode"
                name="barcode"
                value={barcode}
                onChange={(e) => {
                  setBarcode(e.target.value)
                  if (existingId) {
                    setExistingId(null)
                    setMatchedNote(null)
                  }
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.ctrlKey && !e.metaKey) {
                    e.preventDefault()
                    void handleBarcodeEnter()
                  }
                }}
                placeholder="Scan EAN-13 / Code-128 & Enter"
                className={`${inputClass} pl-7 font-mono`}
              />
            </div>
            <PosButton
              type="button"
              tone="ghost"
              tabIndex={-1}
              onClick={() => void handleGenerateBarcode()}
              disabled={generatingCode}
              className="px-2.5 text-[11px]"
              title="Generate unique internal barcode"
            >
              <Sparkles className="size-3 text-[#2563EB]" />
              {generatingCode ? '...' : 'Auto-Generate'}
            </PosButton>
          </div>
          {matchedNote ? <p className="text-[11px] font-medium text-blue-700">{matchedNote}</p> : null}
        </Field>

        <Field label="2. Medicine Name (CDCI Auto-Fill)" htmlFor="fast-brand" className="relative md:col-span-4">
          <input
            ref={brandRef}
            id="fast-brand"
            name="brand_name"
            role="combobox"
            aria-expanded={cdciOpen}
            aria-controls={brandListId}
            aria-autocomplete="list"
            required
            value={brandName}
            onChange={(e) => {
              setBrandName(e.target.value)
              setGenericId('')
              setCdciOpen(true)
            }}
            onBlur={() => setTimeout(() => setCdciOpen(false), 160)}
            onKeyDown={(e) => {
              if (cdciOpen && cdciHits.length > 0) {
                if (e.key === 'ArrowDown') {
                  e.preventDefault()
                  setCdciActive((a) => Math.min(a + 1, cdciHits.length - 1))
                  return
                }
                if (e.key === 'ArrowUp') {
                  e.preventDefault()
                  setCdciActive((a) => Math.max(a - 1, 0))
                  return
                }
                if (e.key === 'Enter' && !e.ctrlKey && !e.metaKey) {
                  e.preventDefault()
                  const picked = cdciHits[cdciActive]
                  if (picked) applyCdciSuggestion(picked)
                  return
                }
                if (e.key === 'Escape') {
                  setCdciOpen(false)
                  return
                }
              }
              if (e.key === 'Enter' && !e.ctrlKey && !e.metaKey) {
                e.preventDefault()
                saltRef.current?.focus()
              }
            }}
            placeholder="Type brand (e.g. Dolo 650, Pan 40)..."
            className={inputClass}
          />
          {cdciOpen && cdciHits.length > 0 ? (
            <ul
              id={brandListId}
              role="listbox"
              className="absolute top-[52px] right-0 left-0 z-30 max-h-64 overflow-y-auto rounded border border-slate-300 bg-white shadow-lg"
            >
              {cdciHits.map((s, idx) => (
                <li
                  key={s.brand_id}
                  role="option"
                  aria-selected={idx === cdciActive}
                  onMouseDown={(e) => {
                    e.preventDefault()
                    applyCdciSuggestion(s)
                  }}
                  className={`cursor-pointer border-b border-slate-100 px-2.5 py-1.5 last:border-none ${
                    idx === cdciActive ? 'bg-blue-50' : 'hover:bg-slate-50'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-slate-900">{s.brand_name}</span>
                    {s.supplier_name ? <span className="truncate text-[10px] text-slate-500">{s.supplier_name}</span> : null}
                  </div>
                  <p className="truncate text-[11px] text-slate-600">{s.salt_composition}</p>
                </li>
              ))}
            </ul>
          ) : null}
        </Field>

        <Field
          label={genericId ? `Salt Composition (CDCI: ${genericId})` : 'Salt Composition (Manual or Auto-Filled)'}
          htmlFor="fast-salt"
          className="md:col-span-4"
        >
          <input
            ref={saltRef}
            id="fast-salt"
            name="salt_composition"
            required
            value={saltComposition}
            onChange={(e) => setSaltComposition(e.target.value)}
            onKeyDown={focusOnEnter(manufacturerRef)}
            placeholder="e.g. Paracetamol (650mg)"
            className={inputClass}
          />
        </Field>
      </div>

      {/* Step 3: Compact Single-Row Pricing, Type & Stock Grid */}
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6">
        <Field label="3. Market Type" htmlFor="fast-market-type">
          <select
            ref={marketTypeRef}
            id="fast-market-type"
            name="market_type"
            value={marketType}
            onChange={(e) => setMarketType(e.target.value === 'Generic' ? 'Generic' : 'Ethical')}
            onKeyDown={focusOnEnter(purchaseRef)}
            className={inputClass}
          >
            <option value="Ethical">Ethical</option>
            <option value="Generic">Generic</option>
          </select>
        </Field>

        <Field label="Purchase Price (₹)" htmlFor="fast-purchase">
          <input
            ref={purchaseRef}
            id="fast-purchase"
            name="purchase_price"
            type="number"
            min={0}
            step="0.01"
            required
            value={purchasePrice}
            onChange={(e) => setPurchasePrice(e.target.value)}
            onKeyDown={focusOnEnter(mrpRef)}
            placeholder="0.00"
            className={`${inputClass} tabular-nums`}
          />
        </Field>

        <Field label="MRP (₹)" htmlFor="fast-mrp">
          <input
            ref={mrpRef}
            id="fast-mrp"
            name="mrp"
            type="number"
            min={0.01}
            step="0.01"
            required
            value={mrp}
            onChange={(e) => setMrp(e.target.value)}
            onKeyDown={focusOnEnter(gstRef)}
            placeholder="0.00"
            className={`${inputClass} tabular-nums`}
          />
        </Field>

        <Field label="GST %" htmlFor="fast-gst">
          <select
            ref={gstRef}
            id="fast-gst"
            name="gst_rate"
            value={gstRate}
            onChange={(e) => setGstRate(e.target.value)}
            onKeyDown={focusOnEnter(qtyRef)}
            className={inputClass}
          >
            {GST_RATES.map((g) => (
              <option key={g} value={g}>
                {g}%
              </option>
            ))}
          </select>
        </Field>

        <Field label="Stock Qty" htmlFor="fast-qty">
          <input
            ref={qtyRef}
            id="fast-qty"
            name="quantity"
            type="number"
            min={0}
            required
            value={quantity}
            onChange={(e) => setQuantity(e.target.value)}
            onKeyDown={focusOnEnter(rackRef)}
            placeholder="0"
            className={`${inputClass} tabular-nums`}
          />
        </Field>

        <Field label="Rack No." htmlFor="fast-rack">
          <input
            ref={rackRef}
            id="fast-rack"
            name="rack_no"
            value={rackNo}
            onChange={(e) => setRackNo(e.target.value)}
            onKeyDown={focusOnEnter(expiryRef)}
            placeholder="e.g. A-12"
            className={inputClass}
          />
        </Field>
      </div>

      {/* Step 4: Manufacturer/Pack/Batch + Expiry Date & Distributor Name (Last Fields before Save) */}
      <div className="grid grid-cols-1 gap-2 md:grid-cols-12">
        <Field label="Manufacturer" htmlFor="fast-manufacturer" className="md:col-span-2">
          <input
            ref={manufacturerRef}
            id="fast-manufacturer"
            name="manufacturer"
            value={manufacturer}
            onChange={(e) => setManufacturer(e.target.value)}
            onKeyDown={focusOnEnter(marketTypeRef)}
            placeholder="Auto / Manual"
            className={inputClass}
          />
        </Field>

        <Field label="Pack Size" htmlFor="fast-pack" className="md:col-span-1">
          <input
            id="fast-pack"
            name="pack_size"
            value={packSize}
            onChange={(e) => setPackSize(e.target.value)}
            onKeyDown={focusOnEnter(expiryRef)}
            placeholder="1x10"
            className={inputClass}
          />
        </Field>

        <Field label="Batch No. (Opt)" htmlFor="fast-batch" className="md:col-span-2">
          <input
            id="fast-batch"
            name="batch_no"
            value={batchNo}
            onChange={(e) => setBatchNo(e.target.value)}
            onKeyDown={focusOnEnter(expiryRef)}
            placeholder="Auto if blank"
            className={inputClass}
          />
        </Field>

        <Field
          label={parsedExpiryIso ? `4. Expiry Date (Stores: ${parsedExpiryIso})` : '4. Expiry Date (MM/YYYY)'}
          htmlFor="fast-expiry"
          className="md:col-span-3"
        >
          <input
            ref={expiryRef}
            id="fast-expiry"
            name="expiry_date"
            required
            value={expiryInput}
            onChange={(e) => setExpiryInput(smartFormatExpiry(e.target.value))}
            onBlur={() => setExpiryInput((v) => smartFormatExpiry(v.trim()))}
            onKeyDown={focusOnEnter(distRef)}
            placeholder="MM/YYYY or 0827"
            className={`${inputClass} font-mono ${expiredWarning ? 'border-red-400 bg-red-50 text-red-800' : ''}`}
          />
          {expiredWarning ? (
            <p role="alert" className="flex items-center gap-1 text-[11px] font-medium text-red-600">
              <AlertTriangle className="size-3 shrink-0" />
              Entered expiry date is already expired.
            </p>
          ) : null}
        </Field>

        <Field label="Distributor Name (Auto-Complete)" htmlFor="fast-distributor" className="relative md:col-span-4">
          <input
            ref={distRef}
            id="fast-distributor"
            name="distributor_name"
            role="combobox"
            aria-expanded={distOpen && distHits.length > 0}
            aria-controls={distListId}
            aria-autocomplete="list"
            value={distributorName}
            onFocus={() => setDistOpen(true)}
            onChange={(e) => {
              setDistributorName(e.target.value)
              setDistOpen(true)
            }}
            onBlur={() => setTimeout(() => setDistOpen(false), 160)}
            onKeyDown={(e) => {
              if (distOpen && distHits.length > 0) {
                if (e.key === 'ArrowDown') {
                  e.preventDefault()
                  setDistActive((a) => Math.min(a + 1, distHits.length - 1))
                  return
                }
                if (e.key === 'ArrowUp') {
                  e.preventDefault()
                  setDistActive((a) => Math.max(a - 1, 0))
                  return
                }
                if (e.key === 'Enter' && !e.ctrlKey && !e.metaKey) {
                  e.preventDefault()
                  const picked = distHits[distActive]
                  if (picked) {
                    skipDistNextRef.current = true
                    setDistributorName(picked)
                    setDistOpen(false)
                  } else {
                    setDistOpen(false)
                    void submitEntry()
                  }
                  return
                }
                if (e.key === 'Escape') {
                  setDistOpen(false)
                  return
                }
              }
              if (e.key === 'Enter' && !e.ctrlKey && !e.metaKey) {
                e.preventDefault()
                void submitEntry()
              }
            }}
            placeholder="Start typing distributor / wholesaler..."
            className={inputClass}
          />
          {distOpen && distHits.length > 0 ? (
            <ul
              id={distListId}
              role="listbox"
              className="absolute top-[52px] right-0 left-0 z-30 max-h-52 overflow-y-auto rounded border border-slate-300 bg-white shadow-lg"
            >
              {distHits.map((d, idx) => (
                <li
                  key={d}
                  role="option"
                  aria-selected={idx === distActive}
                  onMouseDown={(e) => {
                    e.preventDefault()
                    skipDistNextRef.current = true
                    setDistributorName(d)
                    setDistOpen(false)
                    distRef.current?.focus()
                  }}
                  className={`cursor-pointer border-b border-slate-100 px-2.5 py-1.5 text-xs last:border-none ${
                    idx === distActive ? 'bg-blue-50 font-semibold text-blue-900' : 'text-slate-800 hover:bg-slate-50'
                  }`}
                >
                  {d}
                </li>
              ))}
            </ul>
          ) : null}
        </Field>
      </div>

      {/* Step 5: Save & Add Next + keyboard hint */}
      <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
        <div className="flex items-center gap-3">
          <PosButton type="submit" disabled={saving}>
            {saving ? 'Saving...' : 'Save & Add Next'}
          </PosButton>
          {existingId ? (
            <PosButton
              type="button"
              tone="ghost"
              onClick={resetMedicineFieldsKeepingDistributor}
            >
              Reset Fields
            </PosButton>
          ) : null}
          {error ? (
            <p role="alert" className="text-xs font-medium text-red-600">
              {error}
            </p>
          ) : null}
        </div>
        <p className="text-[11px] text-slate-500">
          <kbd className="rounded border border-slate-300 bg-slate-50 px-1 py-0.5 font-mono text-[10px]">Tab</kbd> /{' '}
          <kbd className="rounded border border-slate-300 bg-slate-50 px-1 py-0.5 font-mono text-[10px]">Enter</kbd> to navigate •{' '}
          <kbd className="rounded border border-slate-300 bg-slate-50 px-1 py-0.5 font-mono text-[10px]">Ctrl+Enter</kbd> Save &amp; Add Next
        </p>
      </div>
    </form>
  )
}
