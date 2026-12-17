'use client'

import { useEffect, useRef } from 'react'

export type DataEvent = 'bills_updated' | 'inventory_updated' | 'patients_updated' | 'pso_updated' | 'coupons_updated'

type Listener = (event: DataEvent) => void

const listeners = new Set<Listener>()
const CHANNEL_NAME = 'veeranagar_pos_events'
const STORAGE_KEY = 'veeranagar_pos_event_versions'

let channel: BroadcastChannel | null = null
function getChannel() {
  if (typeof window === 'undefined' || typeof BroadcastChannel === 'undefined') return null
  if (!channel) {
    channel = new BroadcastChannel(CHANNEL_NAME)
    channel.onmessage = (msg) => {
      const ev = msg.data as DataEvent
      if (ev) notifyLocal(ev)
    }
  }
  return channel
}

function notifyLocal(event: DataEvent) {
  for (const fn of listeners) fn(event)
}

function bumpVersion(events: DataEvent[]) {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    const map: Record<string, number> = raw ? JSON.parse(raw) : {}
    for (const ev of events) {
      map[ev] = (map[ev] ?? 0) + 1
    }
    localStorage.setItem(STORAGE_KEY, JSON.stringify(map))
  } catch {}
}

function readVersions(): Record<string, number> {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    return raw ? JSON.parse(raw) : {}
  } catch {
    return {}
  }
}

/** Emits one or more data-change events immediately after a DB mutation commits (zero polling). */
export function emitDataUpdated(...events: DataEvent[]) {
  if (typeof window === 'undefined' || events.length === 0) return
  bumpVersion(events)
  const ch = getChannel()
  for (const ev of events) {
    notifyLocal(ev)
    ch?.postMessage(ev)
  }
}

/**
 * Subscribes a dashboard or list component to event-driven refreshes.
 * Refreshes immediately on matching in-tab/cross-tab events or when returning to a tab after a mutation occurred.
 */
export function useDataRefresh(events: DataEvent[], onRefresh: () => void) {
  const cbRef = useRef(onRefresh)
  cbRef.current = onRefresh
  const eventsKey = events.join(',')

  useEffect(() => {
    const watched = new Set<DataEvent>(events)
    getChannel()
    let seen = readVersions()

    const listener: Listener = (ev) => {
      if (watched.has(ev)) {
        seen = readVersions()
        cbRef.current()
      }
    }
    listeners.add(listener)

    const onFocusOrVisible = () => {
      if (document.visibilityState === 'hidden') return
      const current = readVersions()
      const changed = events.some((ev) => (current[ev] ?? 0) !== (seen[ev] ?? 0))
      if (changed) {
        seen = current
        cbRef.current()
      }
    }
    window.addEventListener('focus', onFocusOrVisible)
    document.addEventListener('visibilitychange', onFocusOrVisible)

    return () => {
      listeners.delete(listener)
      window.removeEventListener('focus', onFocusOrVisible)
      document.removeEventListener('visibilitychange', onFocusOrVisible)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [eventsKey])
}
