export async function register() {
  if (process.env.NEXT_RUNTIME === 'nodejs') {
    const { startBackgroundSyncWorker } = await import('./lib/sync-worker')
    startBackgroundSyncWorker()
  }
}
