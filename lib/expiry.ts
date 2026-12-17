/** Normalizes fast numeric/slash expiry input (e.g. "0827" or "08/2027") into display MM/YYYY. */
export function formatExpiryInput(raw: string): string {
  const clean = raw.trim()
  if (/^\d{4}-\d{2}-\d{2}$/.test(clean)) {
    const [y, m] = clean.split('-')
    return `${m}/${y}`
  }
  const digits = clean.replace(/\D/g, '').slice(0, 6)
  if (digits.length <= 2) return digits
  if (clean.includes('/')) {
    const [mRaw = '', yRaw = ''] = clean.split('/')
    const m = mRaw.replace(/\D/g, '').slice(0, 2)
    const y = yRaw.replace(/\D/g, '').slice(0, 4)
    return `${m}/${y}`
  }
  if (digits.length === 4) {
    return `${digits.slice(0, 2)}/20${digits.slice(2, 4)}`
  }
  return `${digits.slice(0, 2)}/${digits.slice(2, 6)}`
}

/**
 * Parses MM/YYYY, MMYY, MMYYYY, or YYYY-MM-DD into standardized YYYY-MM-DD (last day of month for MM/YYYY).
 * Example: "03/2027" -> "2027-03-31", "05/2027" -> "2027-05-31".
 */
export function parseExpiryToIso(raw: string): string | null {
  const s = raw.trim()
  if (!s) return null

  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) {
    const [y, m, d] = s.split('-').map(Number)
    const dt = new Date(Date.UTC(y, m - 1, d))
    if (dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d) return s
    return null
  }

  let month = 0
  let year = 0
  const slashMatch = /^(\d{1,2})\s*\/\s*(\d{2}|\d{4})$/.exec(s)
  if (slashMatch) {
    month = Number(slashMatch[1])
    year = slashMatch[2].length === 2 ? 2000 + Number(slashMatch[2]) : Number(slashMatch[2])
  } else {
    const digits = s.replace(/\D/g, '')
    if (digits.length === 4) {
      month = Number(digits.slice(0, 2))
      year = 2000 + Number(digits.slice(2, 4))
    } else if (digits.length === 6) {
      month = Number(digits.slice(0, 2))
      year = Number(digits.slice(2, 6))
    } else {
      return null
    }
  }

  if (month < 1 || month > 12 || year < 2000 || year > 2099) return null
  const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate()
  return `${year}-${String(month).padStart(2, '0')}-${String(lastDay).padStart(2, '0')}`
}

export function todayIstIso(): string {
  return new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' })
}

export function isExpiryPast(raw: string, todayIso = todayIstIso()): boolean {
  const iso = parseExpiryToIso(raw)
  if (!iso) return false
  return iso < todayIso
}
