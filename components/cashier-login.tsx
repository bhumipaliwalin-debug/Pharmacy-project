'use client'

import { useEffect, useRef, useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { Eye, EyeOff, Lock } from 'lucide-react'
import { useSWRConfig } from 'swr'
import { loginCashier } from '@/app/actions/session'
import { formatRoleLabel } from '@/lib/cashiers'
import { Modal } from './modal'
import { Field, inputClass, PosButton } from './pos-ui'

type Cashier = { id: number; name: string; role: string }

export function CashierLogin({
  cashiers,
  forced,
  preselect,
  onClose,
  onSwitched,
}: {
  cashiers: Cashier[]
  forced: boolean
  preselect: Cashier | null
  onClose: () => void
  onSwitched?: (name: string, id: number) => void
}) {
  const open = forced || preselect !== null
  return open ? (
    <LoginForm
      key={preselect?.id ?? 'forced'}
      cashiers={cashiers}
      forced={forced}
      preselect={preselect}
      onClose={onClose}
      onSwitched={onSwitched}
    />
  ) : null
}

function LoginForm({
  cashiers,
  forced,
  preselect,
  onClose,
  onSwitched,
}: {
  cashiers: Cashier[]
  forced: boolean
  preselect: Cashier | null
  onClose: () => void
  onSwitched?: (name: string, id: number) => void
}) {
  const [cashierId, setCashierId] = useState(preselect?.id ?? cashiers[0]?.id ?? 0)
  const [password, setPassword] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [error, setError] = useState('')
  const [pending, startTransition] = useTransition()
  const passwordRef = useRef<HTMLInputElement>(null)
  const router = useRouter()
  const { mutate } = useSWRConfig()

  const targetUser = cashiers.find((c) => c.id === cashierId) ?? preselect

  useEffect(() => {
    const t = requestAnimationFrame(() => passwordRef.current?.focus())
    return () => cancelAnimationFrame(t)
  }, [])

  return (
    <Modal
      open
      onClose={forced ? () => {} : onClose}
      title={targetUser ? `Switch to ${targetUser.name}` : 'Switch user'}
      className="max-w-sm"
    >
      <form
        className="flex flex-col gap-3 text-slate-800"
        onSubmit={(e) => {
          e.preventDefault()
          setError('')
          startTransition(async () => {
            const res = await loginCashier(cashierId, password)
            if (!res.ok) {
              setError(res.error)
              setPassword('')
              requestAnimationFrame(() => passwordRef.current?.focus())
              return
            }
            const switchedName = res.name ?? targetUser?.name ?? 'User'
            onClose()
            onSwitched?.(switchedName, cashierId)
            await mutate(() => true)
            router.refresh()
          })
        }}
      >
        {targetUser ? (
          <div className="flex items-center justify-between rounded border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs">
            <span className="flex items-center gap-1.5 font-semibold text-slate-800">
              <Lock className="size-3.5 text-slate-500" aria-hidden />
              {targetUser.name}
            </span>
            <span className="rounded bg-slate-200 px-1.5 py-0.5 text-[10px] font-bold text-slate-700 uppercase">
              {formatRoleLabel(targetUser.role)}
            </span>
          </div>
        ) : (
          <Field label="Staff user" htmlFor="login-cashier">
            <select id="login-cashier" className={inputClass} value={cashierId} onChange={(e) => setCashierId(Number(e.target.value))}>
              {cashiers.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name} ({formatRoleLabel(c.role)})
                </option>
              ))}
            </select>
          </Field>
        )}

        <Field label="Password" htmlFor="switch-user-password">
          <div className="relative">
            <input
              ref={passwordRef}
              id="switch-user-password"
              type={showPassword ? 'text' : 'password'}
              autoFocus
              autoComplete="current-password"
              required
              value={password}
              onChange={(e) => {
                setPassword(e.target.value)
                if (error) setError('')
              }}
              placeholder={targetUser ? `Enter password (${targetUser.name})` : 'Enter staff password'}
              className={`${inputClass} pr-8`}
            />
            <button
              type="button"
              tabIndex={-1}
              onClick={() => {
                setShowPassword((s) => !s)
                passwordRef.current?.focus()
              }}
              aria-label={showPassword ? 'Hide password' : 'Show password'}
              className="absolute top-1/2 right-2 -translate-y-1/2 text-slate-400 hover:text-slate-700"
            >
              {showPassword ? <EyeOff className="size-3.5" /> : <Eye className="size-3.5" />}
            </button>
          </div>
        </Field>

        {error ? (
          <p role="alert" className="text-xs font-medium text-red-600">
            {error}
          </p>
        ) : null}

        <div className="flex justify-end gap-2 pt-1">
          {!forced ? (
            <PosButton type="button" tone="ghost" onClick={onClose} disabled={pending}>
              Cancel
            </PosButton>
          ) : null}
          <PosButton type="submit" disabled={pending || !cashierId || !password.trim()}>
            {pending ? 'Verifying...' : 'Confirm Switch'}
          </PosButton>
        </div>
      </form>
    </Modal>
  )
}
