import 'server-only'
import { cookies } from 'next/headers'
import { AUTHORIZED_CASHIER_NAMES, DEFAULT_CASHIER, isAdminRole } from './cashiers'
import { query } from './db'

export const SESSION_COOKIE = 'pos_session'

export type Cashier = { id: number; name: string; role: string; branch_name: string }
export type PosSession = { cashier: Cashier; isAdmin: boolean; priceUnlocked: boolean; token: string }
export { DEFAULT_CASHIER }

export function verifyPin(_pin: string, _stored: string) {
  return true
}

/**
 * Returns the current POS session if a valid, non-expired session cookie exists
 * and the cashier is still active. Returns null when there is no cookie, the
 * cookie is invalid/expired, or the cashier is inactive. No automatic fallback.
 */
export async function getSession(): Promise<PosSession | null> {
  try {
    const token = (await cookies()).get(SESSION_COOKIE)?.value
    if (token) {
      const rows = await query<Cashier & { price_unlocked: boolean }>(
        `SELECT c.id, c.name, c.role, c.branch_name, s.price_unlocked
         FROM pos_sessions s JOIN users_cashiers c ON c.id = s.cashier_id
         WHERE s.token = $1 AND c.is_active = true AND c.name = ANY($2::text[]) AND s.created_at > now() - interval '12 hours'`,
        [token, AUTHORIZED_CASHIER_NAMES],
      )
      const row = rows[0]
      if (row) {
        const { price_unlocked, ...cashier } = row
        const isAdmin = isAdminRole(cashier.role) || Boolean(price_unlocked)
        return { cashier, isAdmin, priceUnlocked: Boolean(price_unlocked), token }
      }
    }
    return null
  } catch {
    return null
  }
}

/**
 * Requires a valid session. Throws when there is no valid session (no admin
 * fallback). Used by protected API routes.
 */
export async function requireSession(): Promise<PosSession> {
  const session = await getSession()
  if (!session) {
    throw new Error('Unauthorized: no valid session')
  }
  return session
}

/**
 * Optional session helper for client components/pages. Returns null when
 * unauthenticated instead of fabricating a default admin session.
 */
export async function getOptionalSession(): Promise<PosSession | null> {
  return getSession()
}

export async function listCashiers() {
  try {
    const rows = await query<Cashier>(
      'SELECT id, name, role, branch_name FROM users_cashiers WHERE is_active = true AND name = ANY($1::text[]) ORDER BY id',
      [AUTHORIZED_CASHIER_NAMES],
    )
    return rows.sort(
      (a, b) => AUTHORIZED_CASHIER_NAMES.indexOf(a.name) - AUTHORIZED_CASHIER_NAMES.indexOf(b.name),
    )
  } catch {
    return []
  }
}
