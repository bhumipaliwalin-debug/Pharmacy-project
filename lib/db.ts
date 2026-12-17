import 'server-only'
import { Pool, type PoolClient, type QueryResultRow } from 'pg'

const globalForPool = globalThis as unknown as { pgPool?: Pool }
const connectionString = process.env.DATABASE_URL || 'postgres://localhost:5432/pharmacy_pos'
const isLocal = /localhost|127\.0\.0\.1/.test(connectionString)

export const pool =
  globalForPool.pgPool ??
  new Pool({
    connectionString,
    max: 5,
    ...(isLocal ? {} : { ssl: { rejectUnauthorized: false } }),
  })

if (process.env.NODE_ENV !== 'production') globalForPool.pgPool = pool

export async function query<T extends QueryResultRow = QueryResultRow>(
  text: string,
  params: unknown[] = [],
): Promise<T[]> {
  const result = await pool.query<T>(text, params)
  return result.rows
}

export async function withTransaction<T>(fn: (client: PoolClient) => Promise<T>): Promise<T> {
  const client = await pool.connect()
  try {
    await client.query('BEGIN')
    const result = await fn(client)
    await client.query('COMMIT')
    return result
  } catch (error) {
    await client.query('ROLLBACK')
    throw error
  } finally {
    client.release()
  }
}
