import { cn } from '@/lib/utils'

const tones = {
  blue: 'bg-[#2563EB] hover:bg-[#1D4ED8] text-white',
  navy: 'bg-[#1E293B] hover:bg-[#0F172A] text-white',
  green: 'bg-[#16A34A] hover:bg-[#15803D] text-white',
  red: 'bg-[#EF4444] hover:bg-[#DC2626] text-white',
  teal: 'bg-[#0891B2] hover:bg-[#0E7490] text-white',
  ghost: 'bg-white hover:bg-slate-50 text-slate-700 border border-slate-300',
} as const

export function PosButton({
  tone = 'blue',
  className,
  ...props
}: React.ButtonHTMLAttributes<HTMLButtonElement> & { tone?: keyof typeof tones }) {
  return (
    <button
      type="button"
      {...props}
      className={cn(
        'inline-flex h-8 items-center justify-center gap-1.5 rounded px-3 text-xs font-medium whitespace-nowrap transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#2563EB] disabled:cursor-not-allowed disabled:opacity-50',
        tones[tone],
        className,
      )}
    />
  )
}

export const inputClass =
  'h-8 w-full rounded border border-slate-300 bg-white px-2 text-xs text-slate-900 placeholder:text-slate-400 focus:border-[#2563EB] focus:outline-none focus:ring-2 focus:ring-[#2563EB]/20 disabled:bg-slate-100'

export function Field({ label, htmlFor, children, className }: { label: string; htmlFor?: string; children: React.ReactNode; className?: string }) {
  return (
    <div className={cn('flex flex-col gap-1', className)}>
      <label htmlFor={htmlFor} className="text-[11px] font-medium text-slate-600">
        {label}
      </label>
      {children}
    </div>
  )
}

export function PageShell({ title, description, actions, children }: { title: string; description?: string; actions?: React.ReactNode; children: React.ReactNode }) {
  return (
    <main className="mx-auto flex w-full max-w-[1600px] flex-col gap-4 p-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-lg font-semibold text-slate-900 text-balance">{title}</h1>
          {description ? <p className="text-xs text-slate-500">{description}</p> : null}
        </div>
        {actions}
      </div>
      {children}
    </main>
  )
}

export function Card({ title, children, className, actions }: { title?: string; children: React.ReactNode; className?: string; actions?: React.ReactNode }) {
  return (
    <section className={cn('rounded-md border border-[#CBD5E1] bg-white', className)}>
      {title || actions ? (
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#CBD5E1] px-3 py-2">
          {title ? <h2 className="text-xs font-semibold tracking-wide text-slate-700 uppercase">{title}</h2> : <span />}
          {actions}
        </div>
      ) : null}
      <div className="p-3">{children}</div>
    </section>
  )
}

export function Badge({ tone = 'slate', children }: { tone?: 'slate' | 'red' | 'amber' | 'green' | 'blue'; children: React.ReactNode }) {
  const map = {
    slate: 'bg-slate-100 text-slate-700',
    red: 'bg-red-100 text-red-700',
    amber: 'bg-amber-100 text-amber-800',
    green: 'bg-green-100 text-green-700',
    blue: 'bg-blue-100 text-blue-700',
  }
  return <span className={cn('inline-flex items-center rounded px-1.5 py-0.5 text-[10px] font-semibold', map[tone])}>{children}</span>
}

export const th = 'border-b border-[#CBD5E1] bg-slate-50 px-2 py-1.5 text-left text-[11px] font-semibold text-slate-600'
export const td = 'border-b border-slate-100 px-2 py-1.5 text-xs text-slate-800'
