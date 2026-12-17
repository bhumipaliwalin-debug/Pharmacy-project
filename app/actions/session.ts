'use server'

import crypto from 'node:crypto'
import { cookies } from 'next/headers'
import { revalidatePath } from 'next/cache'
import { isAdminRole } from '@/lib/cashiers'
import { query } from '@/lib/db'
import { getSession, SESSION_COOKIE } from '@/lib/session'

type Result = { ok: true; name?: string; role?: string; code?: string } | { ok: false; error: string }

/**
 * Password-based login (existing flow). Kept for backward compatibility.
 */
export async function loginCashier(cashierId: number, password?: string): Promise<Result> {
  if (!Number.isInteger(cashierId)) return { ok: false, error: 'Select a user.' }
  if (typeof password !== 'string' || !password.trim()) {
    return { ok: false, error: 'Incorrect password' }
  }
  try {
    const rows = await query<{ id: number; name: string; role: string; password: string | null }>(
      `SELECT id, name, role, COALESCE(NULLIF(trim(password), ''), name) AS password
       FROM users_cashiers
       WHERE id = $1 AND is_active = true`,
      [cashierId],
    )
    const user = rows[0]
    if (!user) return { ok: false, error: 'User not found.' }
    const cleanEntered = password.trim().toLowerCase()
    const cleanExpected = (user.password ?? user.name).trim().toLowerCase()
    if (!cleanEntered || cleanEntered !== cleanExpected) {
      return { ok: false, error: 'Incorrect password' }
    }

    return await createSessionForUser(user.id, user.name, user.role)
  } catch (err: unknown) {
    return { ok: false, error: err instanceof Error ? err.message : 'Login failed' }
  }
}

/**
 * Generates a 6-digit OTP for the given cashier name and stores it in the
 * database. Matches cashiers case-insensitively. The OTP is only returned to
 * the client when DEMO_OTP_ENABLED=true is set server-side. In production
 * (flag unset) the code is never exposed — it would be delivered via SMS/email
 * in a real integration.
 */
export async function sendOtp(cashierName: string): Promise<Result> {
  const demoEnabled = process.env.DEMO_OTP_ENABLED === 'true'
  if (!demoEnabled) {
    return { ok: false, error: 'Demo OTP is not enabled on the server.' }
  }

  if (!cashierName || !cashierName.trim()) {
    return { ok: false, error: 'Enter your name.' }
  }

  try {
    const rows = await query<{ id: number; name: string; role: string; is_active: boolean }>(
      `SELECT id, name, role, is_active FROM users_cashiers
       WHERE lower(trim(name)) = lower(trim($1)) AND is_active = true`,
      [cashierName],
    )
    const user = rows[0]
    if (!user) return { ok: false, error: 'Staff member not found or not active.' }

    // Expire any existing unused OTPs for this cashier (single-use per code)
    await query('UPDATE pos_otp_codes SET used = true WHERE cashier_id = $1 AND used = false', [
      user.id,
    ])

    const code = Math.floor(100000 + Math.random() * 900000).toString()
    await query(
      `INSERT INTO pos_otp_codes (cashier_id, code, expires_at) VALUES ($1, $2, now() + interval '10 minutes')`,
      [user.id, code],
    )

    return { ok: true, code, name: user.name, role: user.role }
  } catch (err: unknown) {
    return { ok: false, error: err instanceof Error ? err.message : 'Failed to send code' }
  }
}

/**
 * Verifies a 6-digit OTP, marks it single-use, and creates a POS session for
 * the cashier. Matches cashiers case-insensitively. Accepts only active
 * cashiers. Expired or already-used codes are rejected.
 */
export async function verifyOtp(cashierName: string, code: string): Promise<Result> {
  if (!cashierName || !cashierName.trim()) {
    return { ok: false, error: 'Enter your name.' }
  }
  if (!code || code.length !== 6 || !/^\d{6}$/.test(code)) {
    return { ok: false, error: 'Enter a 6-digit code.' }
  }

  try {
    const userRows = await query<{ id: number; name: string; role: string; is_active: boolean }>(
      `SELECT id, name, role, is_active FROM users_cashiers
       WHERE lower(trim(name)) = lower(trim($1)) AND is_active = true`,
      [cashierName],
    )
    const user = userRows[0]
    if (!user) return { ok: false, error: 'Staff member not found or not active.' }

    const otpRows = await query<{ id: number; used: boolean; expires_at: Date }>(
      `SELECT id, used, expires_at FROM pos_otp_codes
       WHERE cashier_id = $1 AND code = $2 AND used = false AND expires_at > now()
       ORDER BY created_at DESC LIMIT 1`,
      [user.id, code],
    )
    const otp = otpRows[0]
    if (!otp) return { ok: false, error: 'Invalid or expired code.' }

    // Mark the OTP as used (single-use)
    await query('UPDATE pos_otp_codes SET used = true WHERE id = $1', [otp.id])

    return await createSessionForUser(user.id, user.name, user.role)
  } catch (err: unknown) {
    return { ok: false, error: err instanceof Error ? err.message : 'Verification failed' }
  }
}

/**
 * Shared session creation: invalidates any prior session, inserts a new
 * pos_sessions row, sets the httpOnly cookie, and revalidates the layout.
 */
async function createSessionForUser(
  cashierId: number,
  name: string,
  role: string,
): Promise<Result> {
  const jar = await cookies()
  const previous = jar.get(SESSION_COOKIE)?.value
  if (previous && previous !== 'default-session') {
    await query('DELETE FROM pos_sessions WHERE token = $1', [previous])
  }

  const token = crypto.randomBytes(32).toString('hex')
  await query('INSERT INTO pos_sessions (token, cashier_id, price_unlocked) VALUES ($1, $2, $3)', [
    token,
    cashierId,
    isAdminRole(role),
  ])
  jar.set(SESSION_COOKIE, token, {
    httpOnly: true,
    secure: false,
    sameSite: 'lax',
    path: '/',
    maxAge: 60 * 60 * 12,
  })
  revalidatePath('/', 'layout')
  return { ok: true, name, role }
}

export async function logoutCashier(): Promise<Result> {
  try {
    const jar = await cookies()
    const token = jar.get(SESSION_COOKIE)?.value
    if (token && token !== 'default-session') {
      await query('DELETE FROM pos_sessions WHERE token = $1', [token])
    }
    jar.delete(SESSION_COOKIE)
    revalidatePath('/', 'layout')
    return { ok: true }
  } catch (err: unknown) {
    return { ok: false, error: err instanceof Error ? err.message : 'Logout failed' }
  }
}

export async function unlockPrices(_pin?: string): Promise<Result> {
  try {
    const session = await getSession()
    if (!session || !isAdminRole(session.cashier.role)) {
      return { ok: false, error: 'Only Admin (Megh) can unlock purchase cost and margin.' }
    }
    if (session.token && session.token !== 'default-session') {
      await query('UPDATE pos_sessions SET price_unlocked = true WHERE token = $1', [session.token])
    }
    revalidatePath('/', 'layout')
    return { ok: true }
  } catch (err: unknown) {
    return { ok: false, error: err instanceof Error ? err.message : 'Unlock failed' }
  }
}

export async function lockPrices(): Promise<Result> {
  try {
    const session = await getSession()
    if (session && session.token && session.token !== 'default-session') {
      await query('UPDATE pos_sessions SET price_unlocked = false WHERE token = $1', [session.token])
    }
    revalidatePath('/', 'layout')
    return { ok: true }
  } catch (err: unknown) {
    return { ok: false, error: err instanceof Error ? err.message : 'Lock failed' }
  }
}
