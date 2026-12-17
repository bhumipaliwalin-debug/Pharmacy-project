import 'server-only'
import { query } from './db'
import type { SyncTargetTable } from './sync-queue'

type SyncTarget = {
  slot: 'primary' | 'secondary'
  url: string
  key: string
}

type QueueRow = {
  id: number
  target_table: SyncTargetTable
  record_key: string
  payload_json: Record<string, unknown>
}

export type SyncStatusPayload = {
  status: 'synced' | 'offline' | 'queued'
  pendingCount: number
  targets: { primary: boolean; secondary: boolean }
  lastSyncedAt: string | null
}

type WorkerGlobal = {
  started: boolean
  inFlight: Promise<SyncStatusPayload> | null
  debounceTimer: ReturnType<typeof setTimeout> | null
  lastOk: boolean | null
  lastSyncedAt: string | null
}

const g = globalThis as unknown as { __posSyncWorker?: WorkerGlobal }
const state: WorkerGlobal = (g.__posSyncWorker ??= {
  started: false,
  inFlight: null,
  debounceTimer: null,
  lastOk: null,
  lastSyncedAt: null,
})

const CONFLICT_KEY: Record<SyncTargetTable, string> = {
  daily_reports: 'date',
  bills_summary: 'bill_no',
  out_of_stock_items: 'item_id',
  alerts: 'id',
}

function getTargets(): { primary: SyncTarget | null; secondary: SyncTarget | null } {
  const u1 = process.env.SUPABASE_1_URL?.trim().replace(/\/+$/, '')
  const k1 = process.env.SUPABASE_1_SERVICE_KEY?.trim()
  const u2 = process.env.SUPABASE_2_URL?.trim().replace(/\/+$/, '')
  const k2 = process.env.SUPABASE_2_SERVICE_KEY?.trim()
  return {
    primary: u1 && k1 ? { slot: 'primary', url: u1, key: k1 } : null,
    secondary: u2 && k2 ? { slot: 'secondary', url: u2, key: k2 } : null,
  }
}

async function pushRowsToTarget(target: SyncTarget, rows: QueueRow[]): Promise<boolean> {
  // Collapse duplicates keeping newest row per (target_table, record_key) so PostgREST batch upserts stay idempotent.
  const latestMap = new Map<string, QueueRow>()
  for (const r of rows) {
    latestMap.set(`${r.target_table}:${r.record_key}`, r)
  }

  const upserts = new Map<SyncTargetTable, Record<string, unknown>[]>()
  const deletes: string[] = []

  for (const r of latestMap.values()) {
    const payload = r.payload_json ?? {}
    if (r.target_table === 'out_of_stock_items' && payload._delete === true) {
      deletes.push(r.record_key)
      continue
    }
    const list = upserts.get(r.target_table) ?? []
    list.push(payload)
    upserts.set(r.target_table, list)
  }

  try {
    const headers = {
      apikey: target.key,
      Authorization: `Bearer ${target.key}`,
      'Content-Type': 'application/json',
      Prefer: 'resolution=merge-duplicates,return=minimal',
    }

    for (const [table, batch] of upserts) {
      if (batch.length === 0) continue
      const conflictCol = CONFLICT_KEY[table]
      const res = await fetch(`${target.url}/rest/v1/${table}?on_conflict=${conflictCol}`, {
        method: 'POST',
        headers,
        body: JSON.stringify(batch),
        signal: AbortSignal.timeout(5000),
      })
      if (!res.ok) return false
    }

    if (deletes.length > 0) {
      const inList = deletes.map((k) => Number(k)).filter(Number.isInteger).join(',')
      if (inList) {
        const res = await fetch(`${target.url}/rest/v1/out_of_stock_items?item_id=in.(${inList})`, {
          method: 'DELETE',
          headers: {
            apikey: target.key,
            Authorization: `Bearer ${target.key}`,
          },
          signal: AbortSignal.timeout(5000),
        })
        if (!res.ok) return false
      }
    }

    return true
  } catch {
    return false
  }
}

async function flushTargetSlot(target: SyncTarget | null, col: 'synced_primary' | 'synced_secondary'): Promise<boolean> {
  if (!target) {
    if (col === 'synced_secondary') {
      // Optional secondary target not configured: mark secondary done so 24h pruning works cleanly.
      await query('UPDATE sync_queue SET synced_secondary = 1 WHERE synced_secondary = 0')
      return true
    }
    return false
  }

  const pending = await query<QueueRow>(
    `SELECT id, target_table, record_key, payload_json
     FROM sync_queue
     WHERE ${col} = 0
     ORDER BY id ASC
     LIMIT 50`,
  )
  if (pending.length === 0) return true

  const ok = await pushRowsToTarget(target, pending)
  if (!ok) return false

  const ids = pending.map((r) => r.id)
  await query(`UPDATE sync_queue SET ${col} = 1 WHERE id = ANY($1::int[])`, [ids])
  return true
}

export async function getSyncStatus(): Promise<SyncStatusPayload> {
  const targets = getTargets()
  try {
    const [row] = await query<{ pending: number }>(
      targets.secondary
        ? 'SELECT COUNT(*)::int AS pending FROM sync_queue WHERE synced_primary = 0 OR synced_secondary = 0'
        : 'SELECT COUNT(*)::int AS pending FROM sync_queue WHERE synced_primary = 0',
    )
    const pendingCount = row?.pending ?? 0
    if (!targets.primary) {
      return {
        status: pendingCount > 0 ? 'queued' : 'offline',
        pendingCount,
        targets: { primary: false, secondary: Boolean(targets.secondary) },
        lastSyncedAt: state.lastSyncedAt,
      }
    }
    const status = pendingCount > 0 ? (state.lastOk === false ? 'offline' : 'queued') : state.lastOk === false ? 'offline' : 'synced'
    return {
      status,
      pendingCount,
      targets: { primary: true, secondary: Boolean(targets.secondary) },
      lastSyncedAt: state.lastSyncedAt,
    }
  } catch {
    return {
      status: 'offline',
      pendingCount: 0,
      targets: { primary: Boolean(targets.primary), secondary: Boolean(targets.secondary) },
      lastSyncedAt: state.lastSyncedAt,
    }
  }
}

export async function flushSyncQueue(): Promise<SyncStatusPayload> {
  if (state.inFlight) return state.inFlight

  state.inFlight = (async () => {
    const targets = getTargets()
    if (!targets.primary) {
      state.lastOk = false
      return getSyncStatus()
    }

    try {
      const ok1 = await flushTargetSlot(targets.primary, 'synced_primary')
      const ok2 = await flushTargetSlot(targets.secondary, 'synced_secondary')
      state.lastOk = ok1 && ok2
      if (state.lastOk) {
        state.lastSyncedAt = new Date().toISOString()
      }
      // Prune synced queue rows older than 24 hours so queue stays tiny.
      await query(
        `DELETE FROM sync_queue
         WHERE synced_primary = 1
           AND synced_secondary = 1
           AND created_at < now() - interval '24 hours'`,
      )
    } catch {
      state.lastOk = false
    }

    return getSyncStatus()
  })().finally(() => {
    state.inFlight = null
  })

  return state.inFlight
}

/** Triggers a non-blocking flush 5 seconds after billing/inventory mutations. */
export function scheduleDebouncedSync() {
  if (state.debounceTimer) clearTimeout(state.debounceTimer)
  state.debounceTimer = setTimeout(() => {
    state.debounceTimer = null
    void flushSyncQueue()
  }, 5000)
  state.debounceTimer.unref?.()
}

/** Starts a lightweight 60-second background flush timer once per server process. */
export function startBackgroundSyncWorker() {
  if (state.started) return
  state.started = true
  const timer = setInterval(() => {
    void flushSyncQueue()
  }, 60_000)
  timer.unref?.()
}
