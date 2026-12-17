'use client'

import { useActionState, useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import { addCustomer, addParty, updateCustomer } from '@/app/actions/master'
import { emitDataUpdated, type DataEvent } from '@/lib/events'
import { inr } from '@/lib/format'
import { formatTierLabel } from '@/lib/pricing'
import { PatientFormFields } from './patient-form-fields'
import { Card, Field, inputClass, PosButton, td, th } from './pos-ui'

type ActionFn = typeof addParty

function useResettingAction(fn: ActionFn, event: DataEvent) {
  const ref = useRef<HTMLFormElement>(null)
  const router = useRouter()
  const [state, action, pending] = useActionState(async (prev: Awaited<ReturnType<ActionFn>> | null, form: FormData) => {
    const res = await fn(prev, form)
    if (res.ok) {
      ref.current?.reset()
      emitDataUpdated(event)
      router.refresh()
    }
    return res
  }, null)
  return { ref, state, action, pending }
}

function Status({ state, success }: { state: Awaited<ReturnType<ActionFn>> | null; success: string }) {
  if (!state) return null
  return state.ok ? <p role="status" className="text-xs text-green-700">{success}</p> : <p role="alert" className="text-xs text-red-600">{state.error}</p>
}

export function PartyForm() {
  const { ref, state, action, pending } = useResettingAction(addParty, 'inventory_updated')
  return (
    <form ref={ref} action={action} className="flex flex-col gap-2">
      <Field label="Name" htmlFor="p-name"><input id="p-name" name="name" required className={inputClass} /></Field>
      <Field label="Type" htmlFor="p-type">
        <select id="p-type" name="entity_type" className={inputClass}><option>Wholesaler/Distributor</option><option>Company/Manufacturer</option></select>
      </Field>
      <div className="grid grid-cols-2 gap-2">
        <Field label="GSTIN" htmlFor="p-gst"><input id="p-gst" name="gstin" maxLength={15} className={`${inputClass} uppercase`} /></Field>
        <Field label="Phone" htmlFor="p-phone"><input id="p-phone" name="phone" inputMode="tel" className={inputClass} /></Field>
      </div>
      <Field label="Address" htmlFor="p-addr"><input id="p-addr" name="address" className={inputClass} /></Field>
      <PosButton type="submit" disabled={pending}>{pending ? 'Saving...' : 'Add party'}</PosButton>
      <Status state={state} success="Party added." />
    </form>
  )
}

export type MasterPatient = {
  id: number
  patient_code: string
  name: string
  phone: string
  address: string | null
  customer_tier: string | null
  wallet_cash: number
  bills: number
}

export function PatientsManager({ customers }: { customers: MasterPatient[] }) {
  const [editing, setEditing] = useState<MasterPatient | null>(null)
  const [notice, setNotice] = useState('')
  return (
    <div className="grid grid-cols-1 gap-3 xl:grid-cols-3">
      <Card title="Top patients" className="xl:col-span-2">
        <div className="overflow-x-auto">
          <table className="w-full border-collapse">
            <thead>
              <tr>
                <th className={th}>Code</th>
                <th className={th}>Name</th>
                <th className={th}>Phone</th>
                <th className={th}>Address</th>
                <th className={th}>Tier</th>
                <th className={`${th} text-right`}>Bills</th>
                <th className={`${th} text-right`}>Zeno Cash</th>
                <th className={th}><span className="sr-only">Actions</span></th>
              </tr>
            </thead>
            <tbody>
              {customers.map((c) => (
                <tr key={c.id} className={editing?.id === c.id ? 'bg-blue-50' : undefined}>
                  <td className={`${td} font-mono text-[11px]`}>{c.patient_code}</td>
                  <td className={`${td} font-medium`}>{c.name}</td>
                  <td className={td}>{c.phone || '—'}</td>
                  <td className={`${td} max-w-[200px] truncate`} title={c.address ?? ''}>
                    {c.address?.trim() ? c.address : '—'}
                  </td>
                  <td className={td}>{formatTierLabel(c.customer_tier)}</td>
                  <td className={`${td} text-right tabular-nums`}>{c.bills}</td>
                  <td className={`${td} text-right tabular-nums`}>{inr(c.wallet_cash)}</td>
                  <td className={`${td} text-right whitespace-nowrap`}>
                    {c.patient_code !== '000000000' ? (
                      <button
                        type="button"
                        onClick={() => {
                          setNotice('')
                          setEditing(c)
                        }}
                        className="text-[11px] font-semibold text-[#2563EB] hover:underline"
                      >
                        Edit
                      </button>
                    ) : null}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>
      <Card title={editing ? `Edit patient: ${editing.name}` : 'Register patient'}>
        <CustomerForm
          key={editing?.id ?? 'new'}
          patient={editing}
          externalNotice={notice}
          onDone={(msg) => {
            setEditing(null)
            setNotice(msg ?? '')
          }}
        />
      </Card>
    </div>
  )
}

export function CustomerForm({
  patient,
  externalNotice,
  onDone,
}: {
  patient?: MasterPatient | null
  externalNotice?: string
  onDone?: (msg?: string) => void
}) {
  const ref = useRef<HTMLFormElement>(null)
  const router = useRouter()
  const isEdit = Boolean(patient)
  const [state, action, pending] = useActionState(
    async (prev: Awaited<ReturnType<typeof addCustomer>> | null, form: FormData) => {
      const res = isEdit ? await updateCustomer(prev, form) : await addCustomer(prev, form)
      if (res.ok) {
        if (!isEdit) ref.current?.reset()
        emitDataUpdated('patients_updated')
        onDone?.(isEdit ? 'Patient updated.' : 'Patient registered.')
        router.refresh()
      }
      return res
    },
    null,
  )
  const successMsg = state?.ok ? (isEdit ? 'Patient updated.' : 'Patient registered.') : externalNotice
  return (
    <form ref={ref} action={action} className="flex flex-col gap-2">
      <PatientFormFields prefix={isEdit ? 'ec' : 'c'} patient={patient} />
      <div className="flex gap-2">
        <PosButton type="submit" disabled={pending} className="flex-1">
          {pending ? 'Saving...' : isEdit ? 'Update patient' : 'Register patient'}
        </PosButton>
        {isEdit ? (
          <PosButton tone="ghost" onClick={() => onDone?.()}>
            Cancel
          </PosButton>
        ) : null}
      </div>
      {state && !state.ok ? <p role="alert" className="text-xs text-red-600">{state.error}</p> : null}
      {successMsg ? <p role="status" className="text-xs text-green-700">{successMsg}</p> : null}
    </form>
  )
}
