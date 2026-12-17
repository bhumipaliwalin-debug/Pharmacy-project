export type PsoItem = {
  medicine_id: number
  batch_id: number
  brand_name: string
  pack_size: string
  salt_composition: string | null
  selected_type: string
  batch_number: string | null
  expiry_date: string | null
  quantity: number
  unit_mrp: number
  discount_amount: number
  line_total: number
  gst_rate: number
}

export type PsoOrder = {
  pso_id: number
  pso_number: string
  patient_id: number | null
  patient_name: string
  patient_phone: string | null
  delivery_address: string | null
  cashier_id: number | null
  cashier_name: string
  order_source: string
  order_slot: string | null
  delivery_slot: string | null
  coupon_code: string | null
  is_bulk: boolean
  comment: string | null
  items_json: PsoItem[]
  total_amount: number
  payment_mode: string
  status: 'PENDING' | 'DELIVERED' | 'CANCELLED'
  bill_id: number | null
  created_at: string
  delivered_at: string | null
}
