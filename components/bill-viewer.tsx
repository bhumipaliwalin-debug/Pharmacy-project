'use client'

import { useState } from 'react'
import useSWR from 'swr'
import { Modal } from './modal'
import { PosButton } from './pos-ui'
import { Receipt, type ReceiptData } from './receipt'

const fetcher = (u: string) => fetch(u).then((r) => (r.ok ? r.json() : Promise.reject(new Error('Not found'))))

export function BillViewButton({
  id,
  label,
  buttonText,
  className,
}: {
  id: number
  label: string
  buttonText?: string
  className?: string
}) {
  const [open, setOpen] = useState(false)
  const { data, error } = useSWR<ReceiptData>(open ? `/api/bills/${id}` : null, fetcher)
  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className={className ?? 'font-mono text-[11px] font-semibold text-[#2563EB] hover:underline'}
      >
        {buttonText ?? label}
      </button>
      <Modal open={open} onClose={() => setOpen(false)} title={`Bill ${label}`} className="max-w-md">
        {error ? (
          <p className="text-xs text-red-600">Could not load bill.</p>
        ) : !data ? (
          <p className="text-xs text-slate-500">Loading...</p>
        ) : (
          <div className="flex flex-col gap-3">
            <div className="max-h-[60vh] overflow-y-auto rounded border border-slate-200">
              <Receipt data={data} />
            </div>
            <PosButton onClick={() => window.print()}>Print</PosButton>
          </div>
        )}
      </Modal>
      {open && data ? (
        <div className="print-area hidden print:block">
          <Receipt data={data} />
        </div>
      ) : null}
    </>
  )
}
