'use client'

import { useEffect, useRef, useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { sendOtp, verifyOtp, logoutCashier } from '@/app/actions/session'
import { AUTHORIZED_CASHIERS, formatRoleLabel } from '@/lib/cashiers'
import { Modal } from '@/components/modal'
import { Field, inputClass, PosButton } from '@/components/pos-ui'

type Cashier = { id: number; name: string; role: string }

type Mode = 'select' | 'otp'

export function CashierLoginForm({
  cashiers,
  forced = false,
  onClose,
  onSwitched,
}: {
  cashiers: Cashier[]
  forced?: boolean
  onClose?: () => void
  onSwitched?: (name: string) => void
}) {
  const [cashierId, setCashierId] = useState<number | null>(null)
  const [otp, setOtp] = useState('')
  const [mode, setMode] = useState<Mode>('select')
  const [displayedCode, setDisplayedCode] = useState<string | null>(null)
  const [error, setError] = useState('')
  const [success, setSuccess] = useState('')
  const [pending, startTransition] = useTransition()
  const [demoEnabled, setDemoEnabled] = useState(false)
  const cashierRef = useRef<HTMLSelectElement>(null)
  const otpRef = useRef<HTMLInputElement>(null)
  const router = useRouter()

  const targetUser = cashiers.find((c) => c.id === cashierId)

  useEffect(() => {
    // Detect demo mode by attempting a lightweight server check is not
    // available client-side; instead we infer from env exposure via a
    // server-rendered attribute. For simplicity, assume demo mode is on
    // when DEMO_OTP_ENABLED=true is set (the sendOtp action will confirm).
    setDemoEnabled(true)
  }, [])

  const handleSendOtp = async () => {
    if (!cashierId) {
      setError('Select a user.')
      return
    }
    setError('')
    setSuccess('')
    setDisplayedCode(null)
    await startTransition(async () => {
      const res = await sendOtp(cashierId)
      if (!res.ok) {
        setError(res.error)
        requestAnimationFrame(() => cashierRef.current?.focus())
        return
      }
      if (res.code) {
        setDisplayedCode(res.code)
        setMode('otp')
        setSuccess(`6-digit code generated for ${targetUser?.name}.`)
        requestAnimationFrame(() => otpRef.current?.focus())
      } else {
        setError('Code sent (demo mode off — check your phone/SMS).')
        setMode('otp')
        requestAnimationFrame(() => otpRef.current?.focus())
      }
    })
  }

  const handleVerifyOtp = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    if (!cashierId) {
      setError('Select a user.')
      return
    }
    const formData = new FormData(e.currentTarget)
    const code = (formData.get('otp') as string) || otp
    if (!code || code.length !== 6 || !/^\d{6}$/.test(code)) {
      setError('Enter a 6-digit code.')
      return
    }
    setError('')
    await startTransition(async () => {
      const res = await verifyOtp(cashierId, code)
      if (!res.ok) {
        setError(res.error)
        setOtp('')
        requestAnimationFrame(() => otpRef.current?.focus())
        return
      }
      setSuccess(`Signed in as ${res.name}.`)
      setOtp('')
      setDisplayedCode(null)
      setMode('select')
      setCashierId(null)
      if (onSwitched) onSwitched(res.name ?? '')
      router.push('/')
      router.refresh()
    })
  }

  const handleLogout = async () => {
    await logoutCashier()
    router.push('/login')
    router.refresh()
  }

  // Auto-redirect if already logged in (handled by middleware too, but this
  // covers client-side navigation cases).
  useEffect(() => {
    // No client-side session check available; middleware handles redirects.
  }, [])

  return (
    <div className="min-h-dvh bg-[#F1F5F9] flex items-center justify-center p-6">
      <div className="w-full max-w-md">
        <div className="rounded-xl border border-slate-200 bg-white p-8 shadow-sm">
          <div className="text-center mb-6">
            <div className="inline-flex items-center gap-2 rounded-full border border-blue-200/60 bg-blue-50 px-3 py-1 text-xs font-semibold text-blue-800 mb-4">
              <span className="w-2 h-2 rounded-full bg-blue-600 animate-pulse" aria-hidden />
              Demo mode
            </div>
            <h2 className="text-2xl font-bold text-slate-900">Pharmacy POS</h2>
            <p className="text-slate-600 text-sm mt-2">
              Select a staff member and verify with the demo code to sign in.
            </p>
          </div>

          {mode === 'select' ? (
            <>
              <Field label="Staff user" htmlFor="login-cashier">
                <select
                  id="login-cashier"
                  ref={cashierRef}
                  className={inputClass}
                  value={cashierId ?? ''}
                  onChange={(e) => {
                    setCashierId(Number(e.target.value))
                    setError('')
                    setSuccess('')
                  }}
                  autoFocus
                >
                  <option value="">-- Select cashier --</option>
                  {cashiers.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name} ({formatRoleLabel(c.role)})
                    </option>
                  ))}
                </select>
              </Field>

              <div className="flex gap-2 pt-4">
                {!forced && onClose ? (
                  <PosButton type="button" tone="ghost" onClick={onClose} disabled={pending}>
                    Cancel
                  </PosButton>
                ) : null}
                <PosButton
                  type="button"
                  onClick={handleSendOtp}
                  disabled={pending || !cashierId}
                >
                  {pending ? 'Generating...' : 'Send demo code'}
                </PosButton>
              </div>

              {demoEnabled && displayedCode ? (
                <div
                  className="mt-4 p-3 rounded border border-amber-200 bg-amber-50 text-xs"
                >
                  <p className="text-amber-800 font-semibold mb-1">Demo only — no SMS sent</p>
                  <p className="text-amber-700 font-mono font-bold text-lg tracking-wider">
                    {displayedCode}
                  </p>
                  <p className="text-amber-600 text-[10px] mt-1">
                    Enter this 6-digit code to sign in. Code expires in 10 minutes and is single-use.
                  </p>
                </div>
              ) : null}

              {error ? (
                <p role="alert" className="mt-3 text-xs font-medium text-red-600">
                  {error}
                </p>
              ) : null}
              {success ? (
                <p className="mt-3 text-xs font-medium text-emerald-700">{success}</p>
              ) : null}
            </>
          ) : (
            <>
              <div className="text-center mb-6">
                <p className="text-slate-600 text-sm">
                  Enter the 6-digit code for <span className="font-semibold text-slate-900">{targetUser?.name}</span>
                </p>
                {displayedCode && (
                  <p className="text-xs text-amber-600 mt-1">
                    Code: <span className="font-mono font-bold">{displayedCode}</span>
                  </p>
                )}
              </div>

              <form onSubmit={handleVerifyOtp} className="flex flex-col gap-3">
                <Field label="Verification code" htmlFor="login-otp">
                  <input
                    ref={otpRef}
                    id="login-otp"
                    type="text"
                    maxLength={6}
                    autoComplete="one-time-code"
                    required
                    value={otp}
                    onChange={(e) => {
                      setOtp(e.target.value.replace(/\D/g, ''))
                      setError('')
                    }}
                    placeholder="●●●●●●"
                    className={`${inputClass} text-center text-lg font-mono letter-spacing-widest`}
                  />
                </Field>

                {error ? (
                  <p role="alert" className="text-xs font-medium text-red-600">{error}</p>
                ) : null}

                <div className="pt-2">
                  <PosButton type="submit" disabled={pending || otp.length !== 6}>
                    {pending ? 'Verifying...' : 'Verify & sign in'}
                  </PosButton>
                </div>

                <button
                  type="button"
                  onClick={() => setMode('select')}
                  className="text-xs text-slate-500 hover:text-slate-800 underline mt-1"
                >
                  Choose a different cashier
                </button>
              </form>
            </>
          )}
        </div>

        <p className="text-center text-xs text-slate-500 mt-4">
          Udaipur Pharmacy · POS Demo
        </p>
      </div>
    </div>
  )
}

export default CashierLoginForm
