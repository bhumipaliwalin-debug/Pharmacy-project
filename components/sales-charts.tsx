'use client'

import { Bar, BarChart, CartesianGrid, Cell, Line, LineChart, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis, Legend } from 'recharts'
import { compactInr, inr } from '@/lib/format'

const tooltipStyle = { fontSize: 11, borderRadius: 4, border: '1px solid #CBD5E1' }

export function MonthlyRevenueChart({ data }: { data: { month: string; ethical: number; generic: number }[] }) {
  return (
    <div className="h-64 w-full" role="img" aria-label="Monthly revenue split by ethical and generic sales for the last 12 months">
      <ResponsiveContainer>
        <BarChart data={data} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
          <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
          <XAxis dataKey="month" tick={{ fontSize: 10, fill: '#64748B' }} tickLine={false} axisLine={false} />
          <YAxis tickFormatter={compactInr} tick={{ fontSize: 10, fill: '#64748B' }} tickLine={false} axisLine={false} width={56} />
          <Tooltip formatter={(v) => inr(Number(v))} contentStyle={tooltipStyle} />
          <Legend wrapperStyle={{ fontSize: 11 }} />
          <Bar dataKey="ethical" name="Ethical" stackId="a" fill="#2563EB" />
          <Bar dataKey="generic" name="Generic" stackId="a" fill="#DC2626" radius={[3, 3, 0, 0]} />
        </BarChart>
      </ResponsiveContainer>
    </div>
  )
}

export function DailyTrendChart({ data }: { data: { day: string; revenue: number; bills: number }[] }) {
  return (
    <div className="h-56 w-full" role="img" aria-label="Daily revenue for the last 30 days">
      <ResponsiveContainer>
        <LineChart data={data} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
          <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
          <XAxis dataKey="day" tick={{ fontSize: 10, fill: '#64748B' }} tickLine={false} axisLine={false} interval={4} />
          <YAxis tickFormatter={compactInr} tick={{ fontSize: 10, fill: '#64748B' }} tickLine={false} axisLine={false} width={56} />
          <Tooltip formatter={(v, n) => (n === 'Revenue' ? inr(Number(v)) : v)} contentStyle={tooltipStyle} />
          <Line type="monotone" dataKey="revenue" name="Revenue" stroke="#0891B2" strokeWidth={2} dot={false} />
        </LineChart>
      </ResponsiveContainer>
    </div>
  )
}

const PIE_COLORS = ['#1E293B', '#2563EB', '#0891B2', '#16A34A', '#DC2626']

export function PaymentSplitChart({ data }: { data: { method: string; total: number }[] }) {
  return (
    <div className="h-56 w-full" role="img" aria-label="Revenue split by payment method">
      <ResponsiveContainer>
        <PieChart>
          <Pie data={data} dataKey="total" nameKey="method" innerRadius={45} outerRadius={75} paddingAngle={2}>
            {data.map((d, i) => (
              <Cell key={d.method} fill={PIE_COLORS[i % PIE_COLORS.length]} />
            ))}
          </Pie>
          <Tooltip formatter={(v) => inr(Number(v))} contentStyle={tooltipStyle} />
          <Legend wrapperStyle={{ fontSize: 11 }} />
        </PieChart>
      </ResponsiveContainer>
    </div>
  )
}
