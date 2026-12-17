'use client'

import { useEffect, useRef, useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import useSWR from 'swr'
import { AlertTriangle, Check, ChevronDown, ChevronLeft, ChevronRight, FileText, History, Pencil, Plus, Wallet, UserRound } from 'lucide-react'
import { addCustomer, updateCustomer } from '@/app/actions/master'
import { addWalletCash } from '@/app/actions/bills'
import { emitDataUpdated, useDataRefresh } from '@/lib/events'
import { formatDeliverySlot } from '@/lib/delivery-slots'
import { formatTierLabel } from '@/lib/pricing'
import { formatDateTime, inr } from '@/lib/format'
import { cn } from '@/lib/utils'
import { SaltText } from '../medicine-name'
import { Modal } from '../modal'
import { PatientFormFields } from '../patient-form-fields'
import { Field, inputClass, PosButton } from '../pos-ui'
import { fetcher, type Customer } from './types'

type PastBill = {
  id: number
  bill_number: string
  grand_total: number
  created_at: string
  status: string
  items: { medicine_id: number; brand_name: string; pack_size: string; dosage_form: string; salt_composition: string | null; quantity: number }[]
}

export type QuickAddResult = { ok: true; brandName: string } | { ok: false; message: string }

export function PatientPanel({
  customer,
  onCustomer,
  collapsed,
  onToggle,
  customerView,
  orderSlot,
  onOrderSlot,
  onQuickAddMedicine,
}: {
  customer: Customer | null
  onCustomer: (c: Customer | null) => void
  collapsed: boolean
  onToggle: () => void
  customerView: boolean
  orderSlot: string
  onOrderSlot: (s: string) => void
  onQuickAddMedicine: (medicineId: number) => Promise<QuickAddResult>
}) {
  const [phone, setPhone] = useState(customer?.phone ?? '')
  const [debounced, setDebounced] = useState('')
  const [rewardsCode, setRewardsCode] = useState('')
  const [modal, setModal] = useState<null | 'new' | 'edit' | 'docs' | 'cash' | 'ledger'>(null)
  const [expandedBills, setExpandedBills] = useState<Record<number, boolean>>({})
  const [addingKey, setAddingKey] = useState<string | null>(null)
  const [addedKey, setAddedKey] = useState<string | null>(null)
  const [historyToast, setHistoryToast] = useState<{ ok: boolean; text: string } | null>(null)
  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const addedTimer = useRef<ReturnType<typeof setTimeout> | null>(null)

  useEffect(() => {
    const t = setTimeout(() => setDebounced(phone.trim()), 200)
    return () => clearTimeout(t)
  }, [phone])

  useEffect(() => {
    return () => {
      if (toastTimer.current) clearTimeout(toastTimer.current)
      if (addedTimer.current) clearTimeout(addedTimer.current)
    }
  }, [])

  const { data: matches = [] } = useSWR<Customer[]>(
    debounced.length >= 3 && debounced !== customer?.phone ? `/api/customers/search?q=${encodeURIComponent(debounced)}` : null,
    fetcher,
  )
  const { data: pastBills = [], mutate: refreshBills } = useSWR<PastBill[]>(customer ? `/api/customers/${customer.id}/bills` : null, fetcher)

  useDataRefresh(['bills_updated'], () => {
    void refreshBills()
  })

  const firstPastBillId = pastBills[0]?.id ?? null

  useEffect(() => {
    if (firstPastBillId != null) {
      setExpandedBills((prev) => (Object.keys(prev).length === 0 ? { [firstPastBillId]: true } : prev))
    } else {
      setExpandedBills((prev) => (Object.keys(prev).length === 0 ? prev : {}))
    }
  }, [firstPastBillId])

  if (collapsed) {
    return (
      <aside className="flex w-9 shrink-0 flex-col items-center border-r border-[#CBD5E1] bg-white py-2">
        <button type="button" onClick={onToggle} aria-label="Expand patient panel" className="rounded p-1.5 text-slate-600 hover:bg-slate-100">
          <ChevronLeft className="size-4 rotate-180" />
        </button>
        <span className="mt-3 text-[10px] font-semibold tracking-widest text-slate-500 uppercase [writing-mode:vertical-rl]">Patient</span>
      </aside>
    )
  }

  const handleQuickAdd = async (billId: number, medicineId: number) => {
    const itemKey = `${billId}-${medicineId}`
    setAddingKey(itemKey)
    try {
      const res = await onQuickAddMedicine(medicineId)
      if (res.ok) {
        setAddedKey(itemKey)
        if (addedTimer.current) clearTimeout(addedTimer.current)
        addedTimer.current = setTimeout(() => setAddedKey(null), 1600)
        setHistoryToast({ ok: true, text: `Added ${res.brandName}` })
      } else {
        setHistoryToast({ ok: false, text: res.message })
      }
      if (toastTimer.current) clearTimeout(toastTimer.current)
      toastTimer.current = setTimeout(() => setHistoryToast(null), 2600)
    } finally {
      setAddingKey(null)
    }
  }

  return (
    <aside className="flex w-[300px] shrink-0 flex-col gap-3 overflow-y-auto border-r border-[#CBD5E1] bg-white p-3" aria-label="Patient details">
      <div className="flex items-center justify-between">
        <h2 className="flex items-center gap-1.5 text-xs font-semibold tracking-wide text-slate-700 uppercase">
          <UserRound className="size-3.5" /> Patient
        </h2>
        <button type="button" onClick={onToggle} aria-label="Collapse patient panel" className="rounded p-1 text-slate-500 hover:bg-slate-100">
          <ChevronLeft className="size-4" />
        </button>
      </div>

      <div className="relative">
        <Field label="Phone number / Patient ID" htmlFor="cust-phone">
          <div className="flex gap-1.5">
            <input
              id="cust-phone"
              inputMode="numeric"
              className={inputClass}
              placeholder="10-digit mobile"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
            />
            {!customerView ? (
              <PosButton tone="ghost" onClick={() => setModal('new')} aria-label="Add new patient" className="px-2">
                <Plus className="size-3.5" />
              </PosButton>
            ) : null}
          </div>
        </Field>
        {matches.length > 0 && debounced !== customer?.phone ? (
          <ul className="absolute top-full left-0 z-20 mt-1 w-full rounded border border-slate-300 bg-white shadow-lg">
            {matches.map((m) => (
              <li key={m.id}>
                <button
                  type="button"
                  className="flex w-full flex-col px-2 py-1.5 text-left text-xs hover:bg-blue-50"
                  onClick={() => {
                    onCustomer(m)
                    setPhone(m.phone)
                    setDebounced(m.phone)
                  }}
                >
                  <span className="flex w-full justify-between gap-2">
                    <span className="font-medium">{m.name}</span>
                    <span className="text-slate-500">{m.phone}</span>
                  </span>
                  {m.address ? <span className="truncate text-[10px] text-slate-400">{m.address}</span> : null}
                </button>
              </li>
            ))}
          </ul>
        ) : null}
      </div>

      <div className="grid grid-cols-2 gap-2">
        <Field label="Patient name" htmlFor="cust-name" className="col-span-2">
          <input id="cust-name" readOnly className={cn(inputClass, 'bg-slate-50 font-medium')} value={customer?.name ?? 'Walk-in Customer'} />
        </Field>
        <Field label="Patient code" htmlFor="cust-code">
          <input id="cust-code" readOnly className={cn(inputClass, 'bg-slate-50 font-mono')} value={customer?.patient_code ?? '000000000'} />
        </Field>
        <Field label="Delivery slot" htmlFor="order-slot">
          <input
            id="order-slot"
            readOnly
            className={cn(inputClass, 'bg-slate-50 font-medium')}
            value={orderSlot ? formatDeliverySlot(orderSlot) : '—'}
          />
        </Field>
        <Field label="Customer tier" htmlFor="cust-tier" className="col-span-2">
          <input id="cust-tier" readOnly className={cn(inputClass, 'bg-slate-50')} value={formatTierLabel(customer?.customer_tier)} />
        </Field>
        <Field label="Address" htmlFor="cust-address" className="col-span-2">
          <textarea
            id="cust-address"
            readOnly
            rows={2}
            className={cn(inputClass, 'h-auto resize-none bg-slate-50 py-1.5')}
            value={customer?.address?.trim() ? customer.address : '—'}
          />
        </Field>
      </div>

      {customer && customer.patient_code !== '000000000' ? (
        <div className="flex gap-1.5">
          {!customerView ? (
            <PosButton tone="ghost" onClick={() => setModal('edit')} className="h-7 flex-1 text-[11px]">
              <Pencil className="size-3" /> Edit patient
            </PosButton>
          ) : null}
          <PosButton tone="ghost" onClick={() => { onCustomer(null); setPhone('') }} className="h-7 flex-1 text-[11px]">
            Switch to walk-in
          </PosButton>
        </div>
      ) : null}

      <div className="flex flex-col gap-1.5">
        <div className="flex items-center justify-between">
          <span className="text-[11px] font-medium text-slate-600">Rewards login code</span>
          <button type="button" className="text-[11px] font-semibold text-[#2563EB] hover:underline" onClick={() => setRewardsCode(String(Math.floor(100000 + Math.random() * 900000)))}>
            Generate
          </button>
        </div>
        <div className="flex gap-1.5">
          <input aria-label="Rewards login code" readOnly className={cn(inputClass, 'bg-slate-50 font-mono tracking-widest')} value={rewardsCode} placeholder="------" />
          <PosButton tone="ghost" onClick={() => setModal('docs')} className="shrink-0">
            <FileText className="size-3.5" /> All Docs
          </PosButton>
        </div>
      </div>

      <div className="rounded-md border border-[#CBD5E1] bg-gradient-to-br from-blue-50 to-white p-2.5">
        <div className="flex items-center justify-between gap-2">
          <div>
            <p className="flex items-center gap-1 text-[10px] font-semibold text-slate-500 uppercase">
              <Wallet className="size-3" /> Zeno Cash
            </p>
            <p className="mt-0.5 text-base font-bold text-slate-900 tabular-nums">{inr(customer?.wallet_cash ?? 0)}</p>
          </div>
          {!customerView ? (
            <div className="flex gap-1">
              <button type="button" disabled={!customer || customer.patient_code === '000000000'} onClick={() => setModal('cash')} className="rounded bg-[#2563EB] px-2 py-1 text-[10px] font-semibold text-white disabled:opacity-40">
                Add Cash
              </button>
              <button type="button" disabled={!customer} onClick={() => setModal('ledger')} className="rounded border border-slate-300 bg-white px-2 py-1 text-[10px] font-semibold text-slate-700 disabled:opacity-40">
                Ledger
              </button>
            </div>
          ) : null}
        </div>
      </div>

      <div className="flex min-h-0 flex-col gap-1.5">
        <h3 className="flex items-center gap-1 text-[11px] font-semibold text-slate-600 uppercase">
          <History className="size-3" /> Previous Orders
        </h3>
        {historyToast ? (
          <p
            role="status"
            aria-live="polite"
            className={cn(
              'flex items-center gap-1.5 rounded border px-2 py-1 text-[11px] font-medium',
              historyToast.ok
                ? 'border-emerald-300 bg-emerald-50 text-emerald-800'
                : 'border-red-300 bg-red-50 text-red-700',
            )}
          >
            {historyToast.ok ? <Check className="size-3 shrink-0 text-emerald-600" /> : <AlertTriangle className="size-3 shrink-0 text-red-600" />}
            {historyToast.text}
          </p>
        ) : null}
        {!customer || customer.patient_code === '000000000' ? (
          <p className="text-[11px] text-slate-400">Look up a patient to see their previous orders.</p>
        ) : pastBills.length === 0 ? (
          <p className="text-[11px] text-slate-400">No previous orders.</p>
        ) : (
          <ul className="flex flex-col gap-1.5">
            {pastBills.map((b) => {
              const isOpen = Boolean(expandedBills[b.id])
              return (
                <li key={b.id} className="overflow-hidden rounded border border-slate-200 bg-white">
                  <button
                    type="button"
                    aria-expanded={isOpen}
                    onClick={() => setExpandedBills((prev) => ({ ...prev, [b.id]: !isOpen }))}
                    className="flex w-full items-center justify-between gap-2 bg-slate-50 px-2 py-1.5 text-left hover:bg-slate-100"
                  >
                    <span className="flex min-w-0 items-center gap-1.5">
                      {isOpen ? <ChevronDown className="size-3 shrink-0 text-slate-500" /> : <ChevronRight className="size-3 shrink-0 text-slate-500" />}
                      <span className="min-w-0">
                        <span className="block truncate font-mono text-[11px] font-semibold text-slate-800">{b.bill_number}</span>
                        <span className="block truncate text-[10px] text-slate-400">{formatDateTime(b.created_at)}</span>
                      </span>
                    </span>
                    <span className="shrink-0 text-right">
                      <span className="block text-[11px] font-semibold text-slate-900 tabular-nums">{inr(b.grand_total)}</span>
                      <span className="block text-[10px] text-slate-500">{b.items.length} items</span>
                    </span>
                  </button>
                  {isOpen ? (
                    <ul className="divide-y divide-slate-100 border-t border-slate-200">
                      {b.items.map((it, idx) => {
                        const itemKey = `${b.id}-${it.medicine_id}`
                        const isAdding = addingKey === itemKey
                        const isAdded = addedKey === itemKey
                        return (
                          <li key={`${it.medicine_id}-${idx}`} className="flex items-center justify-between gap-2 px-2 py-1.5">
                            <span className="min-w-0 flex-1">
                              <span className="block truncate text-[11px] font-semibold text-slate-800">
                                {it.brand_name} <span className="font-normal text-slate-500">{it.pack_size}</span>
                              </span>
                              <SaltText salt={it.salt_composition} />
                              <span className="block text-[10px] text-slate-500 tabular-nums">Prev Qty: {it.quantity}</span>
                            </span>
                            {!customerView ? (
                              <button
                                type="button"
                                disabled={isAdding}
                                onClick={() => void handleQuickAdd(b.id, it.medicine_id)}
                                title="Add to current bill"
                                aria-label={`Add ${it.brand_name} to current bill`}
                                className={cn(
                                  'flex size-6 shrink-0 items-center justify-center rounded border transition-colors disabled:opacity-50',
                                  isAdded
                                    ? 'border-emerald-300 bg-emerald-50 text-emerald-700'
                                    : 'border-blue-200 bg-blue-50 text-[#2563EB] hover:bg-[#2563EB] hover:text-white',
                                )}
                              >
                                {isAdded ? <Check className="size-3.5" /> : <Plus className="size-3.5" />}
                              </button>
                            ) : null}
                          </li>
                        )
                      })}
                    </ul>
                  ) : null}
                </li>
              )
            })}
          </ul>
        )}
      </div>

      <CustomerModal
        key={modal === 'edit' ? `edit-${customer?.id}` : 'new'}
        open={modal === 'new' || modal === 'edit'}
        mode={modal === 'edit' ? 'edit' : 'new'}
        patient={modal === 'edit' ? customer : null}
        initialPhone={phone}
        onClose={() => setModal(null)}
        onSaved={(c) => {
          onCustomer(c)
          setPhone(c.phone)
        }}
      />
      <Modal open={modal === 'docs'} onClose={() => setModal(null)} title="Patient documents">
        <p className="text-xs text-slate-600">
          {customer && customer.patient_code !== '000000000'
            ? `No prescriptions have been uploaded for ${customer.name} yet.`
            : 'Select a registered patient to view prescriptions and documents.'}
        </p>
      </Modal>
      {customer ? (
        <AddCashModal
          open={modal === 'cash'}
          onClose={() => setModal(null)}
          customer={customer}
          onDone={(balance) => onCustomer({ ...customer, wallet_cash: balance })}
        />
      ) : null}
      <Modal open={modal === 'ledger'} onClose={() => setModal(null)} title="Zeno Cash & bill ledger" className="max-w-lg">
        <ul className="flex max-h-80 flex-col divide-y divide-slate-100 overflow-y-auto text-xs">
          {pastBills.map((b) => (
            <li key={b.id} className="flex justify-between py-1.5">
              <span>
                <span className="font-mono font-semibold">{b.bill_number}</span>
                <span className="ml-2 text-slate-500">{formatDateTime(b.created_at)}</span>
              </span>
              <span className="font-semibold tabular-nums">{inr(b.grand_total)}</span>
            </li>
          ))}
          {pastBills.length === 0 ? <li className="py-2 text-slate-500">No transactions yet.</li> : null}
        </ul>
        <button type="button" onClick={() => refreshBills()} className="mt-2 text-[11px] font-semibold text-[#2563EB]">
          Refresh
        </button>
      </Modal>
    </aside>
  )
}

function AddCashModal({ open, onClose, customer, onDone }: { open: boolean; onClose: () => void; customer: Customer; onDone: (b: number) => void }) {
  const [amount, setAmount] = useState('')
  const [error, setError] = useState('')
  const [pending, start] = useTransition()
  const router = useRouter()
  return (
    <Modal open={open} onClose={onClose} title={`Add Zeno Cash for ${customer.name}`}>
      <form
        className="flex flex-col gap-3"
        onSubmit={(e) => {
          e.preventDefault()
          start(async () => {
            const res = await addWalletCash(customer.id, Number(amount))
            if (!res.ok) return setError(res.error)
            emitDataUpdated('patients_updated')
            onDone(res.balance)
            setAmount('')
            onClose()
            router.refresh()
          })
        }}
      >
        <Field label="Amount (₹)" htmlFor="cash-amt">
          <input id="cash-amt" type="number" min={1} max={50000} step="0.01" className={inputClass} value={amount} onChange={(e) => setAmount(e.target.value)} />
        </Field>
        {error ? <p role="alert" className="text-xs text-red-600">{error}</p> : null}
        <PosButton type="submit" disabled={pending || !amount}>{pending ? 'Adding...' : 'Add to wallet'}</PosButton>
      </form>
    </Modal>
  )
}

function CustomerModal({
  open,
  mode,
  patient,
  initialPhone,
  onClose,
  onSaved,
}: {
  open: boolean
  mode: 'new' | 'edit'
  patient: Customer | null
  initialPhone: string
  onClose: () => void
  onSaved: (c: Customer) => void
}) {
  const [error, setError] = useState('')
  const [pending, start] = useTransition()
  const router = useRouter()
  const isEdit = mode === 'edit' && patient !== null
  return (
    <Modal open={open} onClose={onClose} title={isEdit ? `Edit patient: ${patient.name}` : 'Register new patient'}>
      <form
        className="flex flex-col gap-3"
        action={(form) =>
          start(async () => {
            setError('')
            const res = isEdit ? await updateCustomer(null, form) : await addCustomer(null, form)
            if (!res.ok) return setError(res.error)
            emitDataUpdated('patients_updated')
            onSaved(res.customer)
            onClose()
            router.refresh()
          })
        }
      >
        <PatientFormFields
          prefix={isEdit ? 'ec' : 'nc'}
          patient={isEdit ? patient : null}
          defaultPhone={!isEdit && /^\d{10}$/.test(initialPhone) ? initialPhone : ''}
        />
        {error ? <p role="alert" className="text-xs text-red-600">{error}</p> : null}
        <PosButton type="submit" disabled={pending}>
          {pending ? 'Saving...' : isEdit ? 'Update patient' : 'Save patient'}
        </PosButton>
      </form>
    </Modal>
  )
}
