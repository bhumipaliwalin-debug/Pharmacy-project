import { formatDeliverySlot } from '@/lib/delivery-slots'
import { formatDateTime, formatPaymentMode, num2 } from '@/lib/format'
import type { PsoOrder } from '@/lib/pso-types'

/** Lightweight Delivery Slip / Pending Sales Order template (not a final GST invoice). */
export function PsoSlip({ pso }: { pso: PsoOrder }) {
  const items = Array.isArray(pso.items_json) ? pso.items_json : []
  const slotDisplay = formatDeliverySlot(pso.delivery_slot ?? pso.order_slot)
  return (
    <div className="mx-auto w-full max-w-[380px] bg-white p-3 font-mono text-[11px] leading-tight text-black">
      <div className="text-center">
        <p className="text-sm font-bold">UDAIPUR PHARMACY</p>
        <p>Shop 4, Udaipur Main Rd, Udaipur 313001</p>
        <p className="mt-1 border border-black px-1 py-0.5 font-bold">
          PENDING SALES ORDER - NOT A FINAL BILL
        </p>
      </div>
      <div className="my-2 border-y border-dashed border-black py-1">
        <p>PSO No: {pso.pso_number}</p>
        <p>Date: {formatDateTime(pso.created_at)}</p>
        <p className="font-bold">Delivery Slot: {slotDisplay}</p>
        <p>Patient: {pso.patient_name} {pso.patient_phone ? `(${pso.patient_phone})` : ''}</p>
        <p>Address: {pso.delivery_address?.trim() || '—'}</p>
        <p>Cashier: {pso.cashier_name}</p>
        {pso.coupon_code ? <p>Coupon: {pso.coupon_code}</p> : null}
        <p className="font-bold">Payment Mode: {formatPaymentMode(pso.payment_mode)}</p>
      </div>
      <table className="w-full">
        <thead>
          <tr className="border-b border-dashed border-black text-left">
            <th className="py-0.5">Item</th>
            <th className="py-0.5 text-right">Qty</th>
            <th className="py-0.5 text-right">MRP</th>
            <th className="py-0.5 text-right">Amt</th>
          </tr>
        </thead>
        <tbody>
          {items.map((it, i) => (
            <tr key={`${it.batch_id}-${i}`} className="align-top">
              <td className="py-0.5 pr-1">
                {it.brand_name} {it.pack_size}
                {it.salt_composition?.trim() ? (
                  <>
                    <br />
                    <span className="text-[10px] text-neutral-600">{it.salt_composition.trim()}</span>
                  </>
                ) : null}
              </td>
              <td className="py-0.5 text-right">{it.quantity}</td>
              <td className="py-0.5 text-right">{num2(it.unit_mrp)}</td>
              <td className="py-0.5 text-right">{num2(it.line_total)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <div className="mt-2 border-t border-dashed border-black pt-1">
        <p className="flex justify-between py-0.5 text-xs font-bold">
          <span>AMOUNT TO COLLECT</span>
          <span>Rs {num2(pso.total_amount)}</span>
        </p>
        {pso.comment ? <p className="mt-1 text-[10px]">Note: {pso.comment}</p> : null}
      </div>
      <p className="mt-2 text-center text-[10px]">
        Delivery slip only. Final GST invoice will be issued on delivery.
      </p>
    </div>
  )
}
