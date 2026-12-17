-- Supabase Mobile Dashboard & Alerts Schema
-- Paste this into the Supabase SQL Editor for your Primary (and optional Secondary) Supabase project.

CREATE TABLE IF NOT EXISTS public.daily_reports (
  date text PRIMARY KEY,
  total_sales numeric(12,2) NOT NULL DEFAULT 0,
  total_discount numeric(12,2) NOT NULL DEFAULT 0,
  total_gst numeric(12,2) NOT NULL DEFAULT 0,
  daily_profit numeric(12,2) NOT NULL DEFAULT 0,
  cash_total numeric(12,2) NOT NULL DEFAULT 0,
  card_total numeric(12,2) NOT NULL DEFAULT 0,
  paytm_total numeric(12,2) NOT NULL DEFAULT 0,
  bill_count integer NOT NULL DEFAULT 0,
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.bills_summary (
  bill_no text PRIMARY KEY,
  created_at timestamptz NOT NULL DEFAULT now(),
  patient_name text,
  cashier_name text,
  payment_mode text,
  final_payable numeric(12,2) NOT NULL DEFAULT 0,
  total_gst numeric(12,2) NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS public.out_of_stock_items (
  item_id integer PRIMARY KEY,
  brand_name text NOT NULL,
  salt_composition text,
  stock_qty integer NOT NULL DEFAULT 0,
  distributor_name text,
  rack_no text,
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.alerts (
  id text PRIMARY KEY,
  type text NOT NULL,
  title text NOT NULL,
  message text NOT NULL,
  is_read boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_bills_summary_created_at ON public.bills_summary (created_at DESC);
CREATE INDEX IF NOT EXISTS idx_alerts_created_at ON public.alerts (created_at DESC);
CREATE INDEX IF NOT EXISTS idx_out_of_stock_updated ON public.out_of_stock_items (updated_at DESC);

-- Enable Row Level Security (Service Role key used by the sync worker bypasses RLS;
-- add explicit SELECT policies below if your authenticated mobile dashboard user queries directly).
ALTER TABLE public.daily_reports ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.bills_summary ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.out_of_stock_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.alerts ENABLE ROW LEVEL SECURITY;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'daily_reports' AND policyname = 'auth_read_daily_reports') THEN
    CREATE POLICY auth_read_daily_reports ON public.daily_reports FOR SELECT TO authenticated USING (true);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'bills_summary' AND policyname = 'auth_read_bills_summary') THEN
    CREATE POLICY auth_read_bills_summary ON public.bills_summary FOR SELECT TO authenticated USING (true);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'out_of_stock_items' AND policyname = 'auth_read_out_of_stock_items') THEN
    CREATE POLICY auth_read_out_of_stock_items ON public.out_of_stock_items FOR SELECT TO authenticated USING (true);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'alerts' AND policyname = 'auth_read_alerts') THEN
    CREATE POLICY auth_read_alerts ON public.alerts FOR SELECT TO authenticated USING (true);
  END IF;
END $$;

-- Enable Supabase Realtime on alerts for instant mobile notifications
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime') THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.alerts;
  END IF;
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;
