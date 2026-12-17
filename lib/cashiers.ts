export type StaffRole = 'ADMIN' | 'CASHIER'

export const AUTHORIZED_CASHIERS = [
  { name: 'Megh', role: 'ADMIN' },
  { name: 'Vipul Sir', role: 'CASHIER' },
  { name: 'Jayshree', role: 'CASHIER' },
  { name: 'Meenaxi', role: 'CASHIER' },
  { name: 'Bhumi', role: 'CASHIER' },
  { name: 'Zeel', role: 'CASHIER' },
] as const

export const AUTHORIZED_CASHIER_NAMES: string[] = AUTHORIZED_CASHIERS.map((c) => c.name)

export const isAdminRole = (role: string | null | undefined) => role?.toUpperCase() === 'ADMIN'

export const formatRoleLabel = (role: string | null | undefined) => (isAdminRole(role) ? 'Admin' : 'Cashier')

/** Case-insensitive, whitespace-trimmed password check for fast local staff switching. */
export function verifyStaffPassword(entered: string | null | undefined, expected: string | null | undefined) {
  const cleanEntered = (entered ?? '').trim().toLowerCase()
  const cleanExpected = (expected ?? '').trim().toLowerCase()
  return Boolean(cleanEntered) && cleanEntered === cleanExpected
}

export const DEFAULT_CASHIER = {
  id: 0,
  name: 'Megh',
  role: 'ADMIN' as StaffRole,
  branch_name: 'Udaipur',
}
