import { Analytics } from '@vercel/analytics/next'
import type { Metadata, Viewport } from 'next'
import { Inter } from 'next/font/google'
import { TopNav } from '@/components/top-nav'
import { query } from '@/lib/db'
import { getSession, listCashiers } from '@/lib/session'
import './globals.css'

const inter = Inter({ subsets: ['latin'], variable: '--font-inter' })

export const metadata: Metadata = {
  title: 'Udaipur Pharmacy POS | Billing, Generic Compare & Inventory',
  description: 'Pharmacy POS with ethical vs. generic comparison billing, batch-wise FEFO stock, pricing rules, sales analytics and expiry alerts.',
  generator: 'v0.app',
  icons: {
    icon: [
      { url: '/icon-light-32x32.png', media: '(prefers-color-scheme: light)' },
      { url: '/icon-dark-32x32.png', media: '(prefers-color-scheme: dark)' },
      { url: '/icon.svg', type: 'image/svg+xml' },
    ],
    apple: '/apple-icon.png',
  },
}

export const viewport: Viewport = {
  colorScheme: 'light',
  themeColor: '#1D4ED8',
}

async function getAlertCount() {
  try {
    const rows = await query<{ restock: number; expiry: number }>(
      `SELECT
         (SELECT count(*)::int FROM medicines m WHERE m.min_stock_alert >
            (SELECT coalesce(sum(quantity), 0) FROM stock_batches b WHERE b.medicine_id = m.id AND b.expiry_date >= (now() AT TIME ZONE 'Asia/Kolkata')::date)) AS restock,
         (SELECT count(*)::int FROM stock_batches WHERE quantity > 0 AND expiry_date <= (now() AT TIME ZONE 'Asia/Kolkata')::date + 90) AS expiry`,
    )
    return (rows[0]?.restock ?? 0) + (rows[0]?.expiry ?? 0)
  } catch {
    return 0
  }
}

export default async function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  const [session, cashiers, alertCount] = await Promise.all([getSession(), listCashiers(), getAlertCount()])
  return (
    <html lang="en" className={`${inter.variable} bg-[#F1F5F9]`}>
      <body className="min-h-dvh bg-[#F1F5F9] font-sans text-slate-900 antialiased">
        <TopNav cashier={session?.cashier ?? null} cashiers={cashiers} alertCount={alertCount} />
        {children}
        {process.env.NODE_ENV === 'production' && <Analytics />}
      </body>
    </html>
  )
}
