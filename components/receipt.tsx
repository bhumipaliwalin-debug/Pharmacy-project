import { formatCouponReceiptLabel, type CouponType } from '@/lib/coupons-shared'
import { formatDateTime, formatExpiry, formatPaymentMode, num2 } from '@/lib/format'

export type ReceiptData = {
  bill_number: string
  created_at: string
  updated_at?: string | null
  edited_by?: string | null
  status?: string
  cashier_name: string | null
  customer: { name: string; phone: string; patient_code: string } | null
  items: { brand_name: string; pack_size: string; salt_composition?: string | null; batch_number: string | null; expiry_date: string | null; quantity: number; unit_mrp: number; discount_amount: number; line_total: number; gst_rate: number; selected_type: string }[]
  subtotal: number
  discount_total: number
  tax_total: number
  taxable_amount?: number
  cgst_amount?: number
  sgst_amount?: number
  total_gst?: number
  grand_total: number
  generic_savings: number
  payment_method?: string | null
  payment_ref?: string | null
  payment_breakdown?: Record<string, number> | null
  coupon_code?: string | null
  coupon_type?: CouponType | null
  coupon_value?: number | null
}

export function Receipt({ data }: { data: ReceiptData }) {
  const paymentMode = formatPaymentMode(data.payment_method)
  const splitEntries = data.payment_breakdown ? Object.entries(data.payment_breakdown) : []

  return (
    <div className="mx-auto w-full max-w-[380px] bg-white p-3 font-mono text-[11px] leading-tight text-black">
      <div className="text-center">
        <p className="text-sm font-bold">UDAIPUR PHARMACY</p>
        <p>Shop 4, Udaipur Main Rd, Udaipur 313001</p>
        <p>GSTIN 27AABCV1234F1Z5 • DL 20B/21B-MH-PZ-1182</p>
        <p className="mt-1 font-bold">{data.status === 'Open' ? 'ORDER ESTIMATE' : 'TAX INVOICE'}</p>
      </div>
      <div className="my-2 border-y border-dashed border-black py-1">
        <p>Bill: {data.bill_number}</p>
        <p>Date: {formatDateTime(data.created_at)}</p>
        {data.updated_at ? (
          <p className="text-[10px]">Edited: {formatDateTime(data.updated_at)}{data.edited_by ? ` (${data.edited_by})` : ''}</p>
        ) : null}
        <p>Patient: {data.customer?.name ?? 'Walk-in Customer'} {data.customer?.phone ? `(${data.customer.phone})` : ''}</p>
        <p>Cashier: {data.cashier_name?.trim() || '—'}</p>
        <p className="font-bold">Payment Mode: {paymentMode}</p>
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
          {data.items.map((it, i) => (
            <tr key={i} className="align-top">
              <td className="py-0.5 pr-1">
                {it.brand_name} {it.pack_size}
                {it.selected_type === 'Generic' ? ' (G)' : ''}
                {it.salt_composition?.trim() ? (
                  <>
                    <br />
                    <span className="text-[10px] text-neutral-600">{it.salt_composition.trim()}</span>
                  </>
                ) : null}
                <br />
                <span className="text-[10px]">
                  B:{it.batch_number ?? '-'} E:{it.expiry_date ? formatExpiry(it.expiry_date) : '-'} GST {it.gst_rate}%
                </span>
              </td>
              <td className="py-0.5 text-right">{it.quantity}</td>
              <td className="py-0.5 text-right">{num2(it.unit_mrp)}</td>
              <td className="py-0.5 text-right">{num2(it.line_total)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <div className="mt-2 border-t border-dashed border-black pt-1">
        <Row label="Gross (MRP)" value={num2(data.subtotal)} />
        <Row label={formatCouponReceiptLabel(data.coupon_code, data.coupon_type, data.coupon_value)} value={`-${num2(data.discount_total)}`} />
        {data.taxable_amount != null ? <Row label="Taxable Value" value={num2(data.taxable_amount)} /> : null}
        {data.cgst_amount != null && data.sgst_amount != null ? (
          <>
            <Row label="CGST" value={num2(data.cgst_amount)} />
            <Row label="SGST" value={num2(data.sgst_amount)} />
          </>
        ) : null}
        <Row label="GST included" value={num2(data.total_gst ?? data.tax_total)} />
        <Row label="NET PAYABLE" value={`Rs ${num2(data.grand_total)}`} bold />
        <Row label="Payment Mode:" value={paymentMode} bold />
        {data.payment_ref ? <Row label="Ref / Txn" value={data.payment_ref} /> : null}
        {splitEntries.length > 1
          ? splitEntries.map(([k, v]) => <Row key={k} label={`Paid (${formatPaymentMode(k)})`} value={num2(v)} />)
          : null}
      </div>
      {data.generic_savings > 0 ? (
        <p className="mt-2 border border-black p-1 text-center font-bold">You saved Rs {num2(data.generic_savings)} by choosing generics!</p>
      ) : null}
      <p className="mt-2 text-center text-[10px]">Medicines once sold are returnable within 7 days with bill. Get well soon.</p>
    </div>
  )
}

function Row({ label, value, bold }: { label: string; value: string; bold?: boolean }) {
  return (
    <p className={bold ? 'flex justify-between py-0.5 text-xs font-bold' : 'flex justify-between'}>
      <span>{label}</span>
      <span>{value}</span>
    </p>
  )
}
