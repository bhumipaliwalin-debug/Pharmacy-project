const inrFormatter = new Intl.NumberFormat('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
const compactFormatter = new Intl.NumberFormat('en-IN', { notation: 'compact', maximumFractionDigits: 1 })

export const inr = (n: number | string | null | undefined) => `₹${inrFormatter.format(Number(n ?? 0))}`
export const num2 = (n: number | string | null | undefined) => inrFormatter.format(Number(n ?? 0))
export const compactInr = (n: number) => `₹${compactFormatter.format(n)}`

function parseLocalDate(date: string | Date): Date {
  if (date instanceof Date) return date
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date.trim())
  if (m) return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]))
  return new Date(date)
}

export function formatExpiry(date: string | Date) {
  const d = parseLocalDate(date)
  return `${String(d.getMonth() + 1).padStart(2, '0')}/${d.getFullYear()}`
}

export function formatDateTime(date: string | Date) {
  return new Date(date).toLocaleString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  })
}

export function daysUntil(date: string | Date) {
  const target = parseLocalDate(date)
  const nowIst = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' })
  const today = parseLocalDate(nowIst)
  const ms = target.setHours(0, 0, 0, 0) - today.setHours(0, 0, 0, 0)
  return Math.round(ms / 86400000)
}

/** Formats a stored payment method in consistent Title Case, with a safe fallback for legacy empty values. */
export function formatPaymentMode(mode: string | null | undefined) {
  const clean = mode?.trim()
  if (!clean) return 'Not Recorded'
  if (clean.toLowerCase() === 'upi') return 'UPI'
  return clean
    .split(/\s+/)
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1).toLowerCase())
    .join(' ')
}
