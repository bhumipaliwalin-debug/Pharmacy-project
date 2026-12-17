export const DELIVERY_SLOTS = [
  { id: '12-3', label: '12-3', window: '12:00 PM – 3:00 PM' },
  { id: '3-6', label: '3-6', window: '3:00 PM – 6:00 PM' },
  { id: '6-9', label: '6-9', window: '6:00 PM – 9:00 PM' },
] as const

export type DeliverySlotId = (typeof DELIVERY_SLOTS)[number]['id']

export const DELIVERY_SLOT_IDS: DeliverySlotId[] = DELIVERY_SLOTS.map((s) => s.id)

export function isValidDeliverySlot(slot: string | null | undefined): slot is DeliverySlotId {
  return slot === '12-3' || slot === '3-6' || slot === '6-9'
}

export function formatDeliverySlot(slot: string | null | undefined): string {
  const clean = slot?.trim()
  if (!clean) return '—'
  const match = DELIVERY_SLOTS.find((s) => s.id === clean)
  return match ? `${match.label} (${match.window})` : clean
}
