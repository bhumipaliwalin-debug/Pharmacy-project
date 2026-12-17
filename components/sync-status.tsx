'use client'

import { useCallback, useEffect, useState } from 'react'
import { RefreshCw } from 'lucide-react'
import { useDataRefresh } from '@/lib/events'
import { cn } from '@/lib/utils'

type SyncStatusState = {
  status: 'synced' | 'offline' | 'queued'
  pendingCount: number
  targets: { primary: boolean; secondary: boolean }
  lastSyncedAt: string | null
}

export function SyncStatusIndicator() {
  const [info, setInfo] = useState<SyncStatusState | null>(null)
  const [syncing, setSyncing] = useState(false)

  const refreshStatus = useCallback(async () => {
    try {
      const res = await fetch('/api/sync', { cache: 'no-store' })
      if (!res.ok) return
      setInfo((await res.json()) as SyncStatusState)
    } catch {
      // Fail silently if offline
    }
  }, [])

  useEffect(() => {
    void refreshStatus()
  }, [refreshStatus])

  useDataRefresh(['bills_updated', 'inventory_updated', 'pso_updated'], () => {
    void refreshStatus()
  })

  const handleSyncNow = async () => {
    if (syncing) return
    setSyncing(true)
    try {
      const res = await fetch('/api/sync', { method: 'POST' })
      if (res.ok) setInfo((await res.json()) as SyncStatusState)
    } catch {
      setInfo((prev) => (prev ? { ...prev, status: 'offline' } : prev))
    } finally {
      setSyncing(false)
    }
  }

  const isSynced = info?.status === 'synced'
  const label = !info
    ? 'Sync...'
    : isSynced
      ? 'Synced'
      : info.pendingCount > 0
        ? `Offline — queued (${info.pendingCount})`
        : 'Offline — queued'

  return (
    <div className="hidden items-center gap-1.5 rounded bg-white/10 px-2 py-1 text-[11px] text-white sm:flex">
      <span
        className={cn('size-2 shrink-0 rounded-full', isSynced ? 'bg-emerald-400' : 'bg-slate-300')}
        aria-hidden
      />
      <span className="whitespace-nowrap font-medium">{label}</span>
      <button
        type="button"
        onClick={() => void handleSyncNow()}
        disabled={syncing}
        className="inline-flex items-center gap-1 rounded bg-white/15 px-1.5 py-0.5 text-[10px] font-semibold text-white hover:bg-white/25 disabled:opacity-60"
        title={info?.lastSyncedAt ? `Last synced: ${new Date(info.lastSyncedAt).toLocaleTimeString()}` : 'Push queued records to Supabase'}
      >
        <RefreshCw className={cn('size-2.5', syncing && 'animate-spin')} />
        {syncing ? 'Syncing' : 'Sync Now'}
      </button>
    </div>
  )
}
