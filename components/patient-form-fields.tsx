'use client'

import { CUSTOMER_TIERS, TIER_LABELS } from '@/lib/pricing'
import { Field, inputClass } from './pos-ui'

type PatientValues = {
  id?: number
  name?: string
  phone?: string
  address?: string | null
  customer_tier?: string | null
}

/** Shared registration and edit fields for patient/customer forms. */
export function PatientFormFields({
  prefix,
  patient,
  defaultPhone,
}: {
  prefix: string
  patient?: PatientValues | null
  defaultPhone?: string
}) {
  const phoneValue = patient?.phone ?? defaultPhone ?? ''
  return (
    <>
      {patient?.id ? <input type="hidden" name="id" value={patient.id} /> : null}
      <Field label="Patient name" htmlFor={`${prefix}-name`}>
        <input id={`${prefix}-name`} name="name" required defaultValue={patient?.name ?? ''} className={inputClass} />
      </Field>
      <Field label="Mobile number" htmlFor={`${prefix}-phone`}>
        <input
          id={`${prefix}-phone`}
          name="phone"
          required
          inputMode="numeric"
          pattern="[6-9][0-9]{9}"
          defaultValue={phoneValue}
          className={inputClass}
        />
      </Field>
      <Field label="Address" htmlFor={`${prefix}-address`}>
        <textarea
          id={`${prefix}-address`}
          name="address"
          rows={2}
          maxLength={300}
          defaultValue={patient?.address ?? ''}
          placeholder="House/Flat No., Street, Area, City"
          className={`${inputClass} h-auto py-1.5`}
        />
      </Field>
      <Field label="Customer Tier (Optional)" htmlFor={`${prefix}-tier`}>
        <select id={`${prefix}-tier`} name="customer_tier" defaultValue={patient?.customer_tier ?? ''} className={inputClass}>
          <option value="">None / Select Tier</option>
          {CUSTOMER_TIERS.map((t) => (
            <option key={t} value={t}>
              {TIER_LABELS[t]}
            </option>
          ))}
        </select>
      </Field>
    </>
  )
}
