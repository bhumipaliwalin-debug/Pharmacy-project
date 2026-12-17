'use client'

import { useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { RefreshCw } from 'lucide-react'
import { useDataRefresh, type DataEvent } from '@/lib/events'
import { cn } from '@/lib/utils'
import { PosButton } from './pos-ui'

/** Event-driven refresh trigger + lightweight manual refresh fallback button for dashboards. */
export function DashboardRefresh({ events }: { events: DataEvent[] }) {
  const router = useRouter()
  const [pending, startTransition] = useTransition()

  const triggerRefresh = () => {
    startTransition(() => {
      router.refresh()
    })
  }

  useDataRefresh(events, triggerRefresh)

  return (
    <PosButton
      tone="ghost"
      onClick={triggerRefresh}
      disabled={pending}
      aria-label="Refresh dashboard"
      className="h-7 px-2.5 text-[11px]"
    >
      <RefreshCw className={cn('size-3.5', pending && 'animate-spin')} />
      {pending ? 'Refreshing...' : 'Refresh'}
    </PosButton>
  )
}
