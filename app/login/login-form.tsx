'use client'

import { useEffect, useRef, useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { sendOtp, verifyOtp, logoutCashier } from '@/app/actions/session'
import { AUTHORIZED_CASHIERS, formatRoleLabel } from '@/lib/cashiers'
import { Modal } from '@/components/modal'
import { Field, inputClass, PosButton } from '@/components/pos-ui'

type Cashier = { id: number; name: string; role: string }

type Mode = 'name' | 'otp'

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
  const [cashierName, setCashierName] = useState('')
  const [otp, setOtp] = useState('')
  const [mode, setMode] = useState<Mode>('name')
  const [displayedCode, setDisplayedCode] = useState<string | null>(null)
  const [error, setError] = useState('')
  const [success, setSuccess] = useState('')
  const [pending, startTransition] = useTransition()
  const [demoEnabled, setDemoEnabled] = useState(false)
  const nameRef = useRef<HTMLInputElement>(null)
  const otpRef = useRef<HTMLInputElement>(null)
  const router = useRouter()

  // Match entered name against authorized cashiers (case-insensitive)
  const matchedCashier = cashiers.find(
    (c) => c.name.toLowerCase() === cashierName.trim().toLowerCase(),
  )

  useEffect(() => {
    setDemoEnabled(true)
  }, [])

  const handleSendOtp = async () => {
    if (!cashierName.trim()) {
      setError('Enter your name.')
      return
    }
    if (!matchedCashier) {
      setError('Staff member not found or not active.')
      requestAnimationFrame(() => nameRef.current?.focus())
      return
    }
    setError('')
    setSuccess('')
    setDisplayedCode(null)
    await startTransition(async () => {
      const res = await sendOtp(cashierName.trim())
      if (!res.ok) {
        setError(res.error)
        requestAnimationFrame(() => nameRef.current?.focus())
        return
      }
      if (res.code) {
        setDisplayedCode(res.code)
        setMode('otp')
        setSuccess(`6-digit code generated for ${res.name}.`)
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
    if (!cashierName.trim()) {
      setError('Enter your name.')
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
      const res = await verifyOtp(cashierName.trim(), code)
      if (!res.ok) {
        setError(res.error)
        setOtp('')
        requestAnimationFrame(() => otpRef.current?.focus())
        return
      }
      setSuccess(`Signed in as ${res.name}.`)
      setOtp('')
      setDisplayedCode(null)
      setMode('name')
      setCashierName('')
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
              Enter your name and verify with the demo code to sign in.
            </p>
          </div>

          {mode === 'name' ? (
            <>
              <Field label="Staff name" htmlFor="login-name">
                <input
                  id="login-name"
                  ref={nameRef}
                  className={inputClass}
                  value={cashierName}
                  onChange={(e) => {
                    setCashierName(e.target.value)
                    setError('')
                    setSuccess('')
                  }}
                  autoFocus
                  placeholder="e.g. Megh, Bhumi, Zeel"
                />
              </Field>

              {matchedCashier ? (
                <div className="flex items-center justify-between rounded border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs mt-2">
                  <span className="flex items-center gap-1.5 font-semibold text-slate-800">
                    {matchedCashier.name} &middot; {formatRoleLabel(matchedCashier.role)}
                  </span>
                </div>
              ) : null}

              <div className="flex gap-2 pt-4">
                {!forced && onClose ? (
                  <PosButton type="button" tone="ghost" onClick={onClose} disabled={pending}>
                    Cancel
                  </PosButton>
                ) : null}
                <PosButton
                  type="button"
                  onClick={handleSendOtp}
                  disabled={pending || !cashierName.trim() || !matchedCashier}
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
                  Enter the 6-digit code for <span className="font-semibold text-slate-900">{matchedCashier?.name}</span>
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
                  onClick={() => setMode('name')}
                  className="text-xs text-slate-500 hover:text-slate-800 underline mt-1"
                >
                  Enter a different name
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
