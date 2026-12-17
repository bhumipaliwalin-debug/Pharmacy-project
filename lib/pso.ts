import 'server-only'
import { query } from './db'
import type { PsoOrder } from './pso-types'

/** Indexed lookup of recent pending delivery PSOs for fast rendering on low-spec hardware. */
export async function listPendingPsos(limit = 30): Promise<PsoOrder[]> {
  return query<PsoOrder>(
    `SELECT pso_id, pso_number, patient_id, patient_name, patient_phone, delivery_address,
            cashier_id, cashier_name, order_source, order_slot, delivery_slot, coupon_code, is_bulk, comment,
            items_json, total_amount::float AS total_amount, payment_mode, status,
            bill_id, created_at, delivered_at
     FROM pso_orders
     WHERE status = 'PENDING'
     ORDER BY created_at DESC
     LIMIT $1`,
    [limit],
  )
}
