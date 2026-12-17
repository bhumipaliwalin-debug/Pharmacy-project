import { NextResponse } from 'next/server'
import { flushSyncQueue, getSyncStatus } from '@/lib/sync-worker'

export async function GET() {
  return NextResponse.json(await getSyncStatus())
}

export async function POST() {
  return NextResponse.json(await flushSyncQueue())
}
