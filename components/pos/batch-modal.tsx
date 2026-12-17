'use client'

import { daysUntil, formatExpiry, inr } from '@/lib/format'
import { cn } from '@/lib/utils'
import { SaltText } from '../medicine-name'
import { Modal } from '../modal'
import { Badge } from '../pos-ui'
import { isSellable, type CompareItem } from './types'

export function BatchModal({
  item,
  currentBatchId,
  priceUnlocked,
  isAdmin = false,
  onPick,
  onClose,
}: {
  item: CompareItem | null
  currentBatchId: number | null
  priceUnlocked: boolean
  isAdmin?: boolean
  onPick: (batchId: number) => void
  onClose: () => void
}) {
  return (
    <Modal open={item !== null} onClose={onClose} title={item ? `Select batch — ${item.brand_name}` : 'Select batch'} className="max-w-2xl">
      {item ? (
        <div className="flex flex-col gap-2">
          <SaltText salt={item.salt_composition} className="text-xs font-medium text-slate-600" />
          <p className="text-[11px] text-slate-500">Batches are listed First-Expiry-First-Out. Expired batches cannot be billed.</p>
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-xs">
              <thead>
                <tr className="bg-slate-50 text-left text-[11px] text-slate-600">
                  <th className="px-2 py-1.5">Batch</th>
                  <th className="px-2 py-1.5">Expiry</th>
                  <th className="px-2 py-1.5 text-right">Qty</th>
                  <th className="px-2 py-1.5 text-right">MRP</th>
                  {priceUnlocked ? <th className="px-2 py-1.5 text-right">Cost</th> : null}
                  <th className="px-2 py-1.5">Wholesaler</th>
                  <th className="px-2 py-1.5"><span className="sr-only">Action</span></th>
                </tr>
              </thead>
              <tbody>
                {item.batches.map((b, i) => {
                  const days = daysUntil(b.expiry_date)
                  const ok = isSellable(b)
                  const firstSellable = item.batches.findIndex(isSellable) === i
                  return (
                    <tr key={b.id} className={cn('border-t border-slate-100', b.id === currentBatchId && 'bg-blue-50', !ok && 'text-slate-400')}>
                      <td className="px-2 py-1.5 font-mono font-semibold">
                        {b.batch_number} {firstSellable ? <Badge tone="blue">FEFO</Badge> : null}
                      </td>
                      <td className="px-2 py-1.5">
                        {formatExpiry(b.expiry_date)}{' '}
                        {days < 0 ? <Badge tone="red">Expired</Badge> : days < 30 ? <Badge tone="amber">{days}d left</Badge> : null}
                      </td>
                      <td className="px-2 py-1.5 text-right tabular-nums">{b.quantity}</td>
                      <td className="px-2 py-1.5 text-right tabular-nums">{inr(b.mrp)}</td>
                      {priceUnlocked ? <td className="px-2 py-1.5 text-right tabular-nums">{b.purchase_price != null ? inr(b.purchase_price) : '-'}</td> : null}
                      <td className="px-2 py-1.5 text-slate-600">{b.wholesaler ?? '-'}</td>
                      <td className="px-2 py-1.5 text-right">
                        <button
                          type="button"
                          disabled={!ok && !(isAdmin && b.quantity > 0)}
                          onClick={() => {
                            onPick(b.id)
                            onClose()
                          }}
                          className={cn(
                            'rounded px-2 py-0.5 text-[11px] font-semibold text-white disabled:bg-slate-300',
                            !ok && isAdmin && b.quantity > 0 ? 'bg-red-600 hover:bg-red-700' : 'bg-[#2563EB]',
                          )}
                        >
                          {b.id === currentBatchId ? 'Selected' : !ok && isAdmin && b.quantity > 0 ? 'Override (Admin)' : 'Use'}
                        </button>
                      </td>
                    </tr>
                  )
                })}
                {item.batches.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="px-2 py-3 text-center text-slate-500">No stock available for this item.</td>
                  </tr>
                ) : null}
              </tbody>
            </table>
          </div>
        </div>
      ) : null}
    </Modal>
  )
}
