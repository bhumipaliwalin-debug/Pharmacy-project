'use client'

import Link from 'next/link'
import { usePathname, useRouter } from 'next/navigation'
import { useEffect, useRef, useState, useTransition } from 'react'
import { BarChart3, Bell, Boxes, Building2, CheckCircle2, ChevronDown, LogOut, Percent, Receipt, ScanLine, Sparkles } from 'lucide-react'
import { formatRoleLabel, isAdminRole } from '@/lib/cashiers'
import { cn } from '@/lib/utils'
import { logoutCashier } from '@/app/actions/session'
import { CashierLogin } from './cashier-login'
import { SyncStatusIndicator } from './sync-status'

type Cashier = { id: number; name: string; role: string; branch_name: string }

const NAV = [
  { href: '/', label: 'POS & Compare Billing', icon: ScanLine },
  { href: '/sales', label: 'Sales Dashboard', icon: BarChart3 },
  { href: '/stock', label: 'Stock & Most-Sold', icon: Boxes },
  { href: '/alerts', label: 'Restock & Expiry Alerts', icon: Bell, badge: true },
  { href: '/pricing', label: 'Pricing Rules & Discounts', icon: Percent },
  { href: '/master', label: 'Wholesalers & Master Data', icon: Building2 },
  { href: '/bills', label: 'Previous Bills', icon: Receipt },
  { href: '/assistant', label: 'AI Business Assistant', icon: Sparkles, pillLabel: 'AI Assistant' },
]

const BRANCHES = ['Udaipur']

export function TopNav({ cashier, cashiers, alertCount }: { cashier: Cashier | null; cashiers: Cashier[]; alertCount: number }) {
  const pathname = usePathname()
  const router = useRouter()
  const [, startTransition] = useTransition()
  const [branch, setBranch] = useState(cashier?.branch_name ?? 'Udaipur')
  const [menuOpen, setMenuOpen] = useState(false)
  const [loginFor, setLoginFor] = useState<Cashier | null>(null)
  const [switchToast, setSwitchToast] = useState<string | null>(null)
  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null)

  useEffect(() => {
    return () => {
      if (toastTimer.current) clearTimeout(toastTimer.current)
    }
  }, [])

  return (
    <header className="sticky top-0 z-40 bg-[#1D4ED8] text-white print:hidden">
      <div className="flex h-12 items-center gap-3 px-3">
        <label className="sr-only" htmlFor="branch">
          Branch
        </label>
        <div className="relative flex items-center">
          <select
            id="branch"
            value={branch}
            onChange={(e) => setBranch(e.target.value)}
            className="h-8 appearance-none rounded bg-white/10 py-0 pr-7 pl-2.5 text-sm font-semibold text-white hover:bg-white/15 focus:outline-none focus:ring-2 focus:ring-white/50 [&>option]:text-slate-900"
          >
            {BRANCHES.map((b) => (
              <option key={b}>{b}</option>
            ))}
          </select>
          <ChevronDown className="pointer-events-none absolute right-2 size-3.5" aria-hidden />
        </div>

        <nav aria-label="Main" className="flex items-center gap-0.5 overflow-x-auto">
          {NAV.map(({ href, label, icon: Icon, badge, pillLabel }) => {
            const active = href === '/' ? pathname === '/' : pathname.startsWith(href)
            return (
              <Link
                key={href}
                href={href}
                prefetch={false}
                title={label}
                aria-label={label}
                aria-current={active ? 'page' : undefined}
                className={cn(
                  'relative flex h-9 shrink-0 items-center justify-center rounded transition-colors hover:bg-white/15 focus-visible:outline-2 focus-visible:outline-white',
                  pillLabel ? 'w-9 gap-1.5 md:w-auto md:px-2.5' : 'w-9',
                  active && 'bg-white/20 shadow-[inset_0_-2px_0_white]',
                )}
              >
                <Icon className="size-[18px]" strokeWidth={1.75} />
                {pillLabel ? <span className="hidden text-xs font-semibold md:inline">{pillLabel}</span> : null}
                {badge && alertCount > 0 ? (
                  <span className="absolute -top-0.5 -right-0.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-[#DC2626] px-1 text-[9px] font-bold ring-2 ring-[#1D4ED8]">
                    {alertCount > 99 ? '99+' : alertCount}
                  </span>
                ) : null}
              </Link>
            )
          })}
        </nav>

        <div className="ml-auto flex items-center gap-2">
          <SyncStatusIndicator />
          <div className="relative">
          <button
            type="button"
            onClick={() => setMenuOpen((o) => !o)}
            aria-expanded={menuOpen}
            aria-haspopup="menu"
            className="flex items-center gap-2 rounded px-2 py-1 hover:bg-white/15 focus-visible:outline-2 focus-visible:outline-white"
          >
            <span className="flex size-7 items-center justify-center rounded-full bg-white text-xs font-bold text-[#1D4ED8]" aria-hidden>
              {cashier ? cashier.name.split(' ').map((p) => p[0]).join('').slice(0, 2) : '?'}
            </span>
            <span className="hidden text-left leading-tight sm:block">
              <span className="flex items-center gap-1.5 text-xs font-semibold">
                {cashier ? (
                  <>
                    <span>{cashier.name}</span>
                    <span
                      className={cn(
                        'rounded px-1.5 py-0.5 text-[9px] font-bold uppercase',
                        isAdminRole(cashier.role) ? 'bg-amber-300 text-slate-900' : 'bg-white/20 text-white',
                      )}
                    >
                      {formatRoleLabel(cashier.role)}
                    </span>
                  </>
                ) : (
                  'Select cashier'
                )}
              </span>
              <span className="block text-[10px] text-blue-100">{cashier ? `${branch} branch` : 'Switch cashier'}</span>
            </span>
            <ChevronDown className="size-3.5" aria-hidden />
          </button>
          {menuOpen ? (
            <div role="menu" className="absolute right-0 mt-1 w-60 overflow-hidden rounded-md border border-slate-200 bg-white text-slate-800 shadow-lg">
              <p className="border-b border-slate-100 px-3 py-2 text-[11px] font-semibold text-slate-500 uppercase">Switch cashier</p>
              {cashiers.map((c) => (
                <button
                  key={c.id}
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setMenuOpen(false)
                    if (cashier?.id === c.id) return
                    setLoginFor(c)
                  }}
                  className={cn('flex w-full items-center justify-between px-3 py-2 text-left text-xs hover:bg-slate-50', cashier?.id === c.id && 'bg-blue-50')}
                >
                  <span className="font-medium">{c.name}</span>
                  <span
                    className={cn(
                      'rounded px-1.5 py-0.5 text-[10px] font-semibold',
                      isAdminRole(c.role) ? 'bg-amber-100 text-amber-800' : 'text-slate-500',
                    )}
                  >
                    {formatRoleLabel(c.role)}
                  </span>
                </button>
              ))}
              {cashier ? (
                <form action={async () => { await logoutCashier(); setMenuOpen(false) }}>
                  <button type="submit" role="menuitem" className="flex w-full items-center gap-2 border-t border-slate-100 px-3 py-2 text-left text-xs text-red-600 hover:bg-red-50">
                    <LogOut className="size-3.5" /> Log out
                  </button>
                </form>
              ) : null}
            </div>
          ) : null}
          </div>
        </div>
      </div>
      <CashierLogin
        cashiers={cashiers}
        forced={false}
        preselect={loginFor}
        onClose={() => setLoginFor(null)}
        onSwitched={(name) => {
          setSwitchToast(`Switched to ${name}`)
          if (toastTimer.current) clearTimeout(toastTimer.current)
          toastTimer.current = setTimeout(() => setSwitchToast(null), 3000)
        }}
      />
      {switchToast ? (
        <div
          role="status"
          aria-live="polite"
          className="fixed right-4 bottom-4 z-50 flex items-center gap-1.5 rounded-md border border-emerald-300 bg-emerald-50 px-3 py-2 text-xs font-semibold text-emerald-800 shadow-lg"
        >
          <CheckCircle2 className="size-3.5 text-emerald-600" />
          {switchToast}
        </div>
      ) : null}
    </header>
  )
}
