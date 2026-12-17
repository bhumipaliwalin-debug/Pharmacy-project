import { cn } from '@/lib/utils'

/** Renders a medicine's salt composition as a muted, single-line truncated subtext with full tooltip. */
export function SaltText({
  salt,
  className,
}: {
  salt: string | null | undefined
  className?: string
}) {
  const clean = salt?.trim()
  if (!clean) return null
  return (
    <span
      title={clean}
      className={cn('block truncate text-[11px] font-normal text-slate-500', className)}
    >
      {clean}
    </span>
  )
}
