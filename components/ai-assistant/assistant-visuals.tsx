'use client'

import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  Line,
  LineChart,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts'
import { td, th } from '@/components/pos-ui'
import type { AssistantVisual } from '@/lib/ai-types'
import { compactInr, inr } from '@/lib/format'

const tooltipStyle = { fontSize: 11, borderRadius: 4, border: '1px solid #CBD5E1' }
const PIE_COLORS = ['#1E293B', '#2563EB', '#0891B2', '#16A34A', '#F59E0B', '#DC2626']

function formatVal(value: string | number | null | undefined, format?: 'inr' | 'number' | 'percent' | 'text') {
  if (value === null || value === undefined || value === '') return '—'
  if (format === 'inr') return inr(Number(value))
  if (format === 'percent') return `${Number(value).toFixed(1)}%`
  if (format === 'number') return Number(value).toLocaleString('en-IN')
  return String(value)
}

export function AssistantVisuals({ visuals }: { visuals: AssistantVisual[] }) {
  if (!visuals.length) return null

  return (
    <div className="mt-3 grid grid-cols-1 gap-3 lg:grid-cols-2">
      {visuals.map((v) => {
        if (v.kind === 'bar_chart') {
          const hasInr = v.series.some((s) => s.format === 'inr')
          return (
            <div key={v.id} className="min-w-0 rounded-md border border-[#CBD5E1] bg-slate-50/50 p-3">
              <p className="text-xs font-semibold text-slate-800">{v.title}</p>
              {v.subtitle ? <p className="text-[11px] text-slate-500">{v.subtitle}</p> : null}
              <div className="mt-2 h-56 w-full" role="img" aria-label={v.title}>
                <ResponsiveContainer>
                  <BarChart data={v.data} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
                    <XAxis dataKey={v.xKey} tick={{ fontSize: 10, fill: '#64748B' }} tickLine={false} axisLine={false} />
                    <YAxis
                      tickFormatter={(val) => (hasInr ? compactInr(Number(val)) : String(val))}
                      tick={{ fontSize: 10, fill: '#64748B' }}
                      tickLine={false}
                      axisLine={false}
                      width={56}
                    />
                    <Tooltip
                      formatter={(val, name) => {
                        const s = v.series.find((x) => x.label === name || x.key === name)
                        return s?.format === 'inr' ? inr(Number(val)) : Number(val).toLocaleString('en-IN')
                      }}
                      contentStyle={tooltipStyle}
                    />
                    <Legend wrapperStyle={{ fontSize: 11 }} />
                    {v.series.map((s) => (
                      <Bar key={s.key} dataKey={s.key} name={s.label} fill={s.color} radius={[3, 3, 0, 0]} />
                    ))}
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>
          )
        }

        if (v.kind === 'trend_chart') {
          const hasInr = v.series.some((s) => s.format === 'inr')
          return (
            <div key={v.id} className="min-w-0 rounded-md border border-[#CBD5E1] bg-slate-50/50 p-3">
              <p className="text-xs font-semibold text-slate-800">{v.title}</p>
              {v.subtitle ? <p className="text-[11px] text-slate-500">{v.subtitle}</p> : null}
              <div className="mt-2 h-56 w-full" role="img" aria-label={v.title}>
                <ResponsiveContainer>
                  <LineChart data={v.data} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
                    <XAxis dataKey={v.xKey} tick={{ fontSize: 10, fill: '#64748B' }} tickLine={false} axisLine={false} />
                    <YAxis
                      tickFormatter={(val) => (hasInr ? compactInr(Number(val)) : String(val))}
                      tick={{ fontSize: 10, fill: '#64748B' }}
                      tickLine={false}
                      axisLine={false}
                      width={56}
                    />
                    <Tooltip
                      formatter={(val, name) => {
                        const s = v.series.find((x) => x.label === name || x.key === name)
                        return s?.format === 'inr' ? inr(Number(val)) : Number(val).toLocaleString('en-IN')
                      }}
                      contentStyle={tooltipStyle}
                    />
                    <Legend wrapperStyle={{ fontSize: 11 }} />
                    {v.series.map((s) => (
                      <Line
                        key={s.key}
                        type="monotone"
                        dataKey={s.key}
                        name={s.label}
                        stroke={s.color}
                        strokeWidth={2}
                        dot={{ r: 2.5 }}
                      />
                    ))}
                  </LineChart>
                </ResponsiveContainer>
              </div>
            </div>
          )
        }

        if (v.kind === 'pie_chart') {
          return (
            <div key={v.id} className="min-w-0 rounded-md border border-[#CBD5E1] bg-slate-50/50 p-3">
              <p className="text-xs font-semibold text-slate-800">{v.title}</p>
              {v.subtitle ? <p className="text-[11px] text-slate-500">{v.subtitle}</p> : null}
              <div className="mt-2 h-56 w-full" role="img" aria-label={v.title}>
                <ResponsiveContainer>
                  <PieChart>
                    <Pie data={v.data} dataKey={v.valueKey} nameKey={v.nameKey} innerRadius={42} outerRadius={72} paddingAngle={2}>
                      {v.data.map((d, idx) => (
                        <Cell key={d.name} fill={PIE_COLORS[idx % PIE_COLORS.length]} />
                      ))}
                    </Pie>
                    <Tooltip
                      formatter={(val) => (v.format === 'inr' ? inr(Number(val)) : Number(val).toLocaleString('en-IN'))}
                      contentStyle={tooltipStyle}
                    />
                    <Legend wrapperStyle={{ fontSize: 11 }} />
                  </PieChart>
                </ResponsiveContainer>
              </div>
            </div>
          )
        }

        return (
          <div key={v.id} className="min-w-0 rounded-md border border-[#CBD5E1] bg-white p-3 lg:col-span-2">
            <div className="mb-2 flex flex-wrap items-baseline justify-between gap-2">
              <p className="text-xs font-semibold text-slate-800">{v.title}</p>
              {v.subtitle ? <p className="text-[11px] text-slate-500">{v.subtitle}</p> : null}
            </div>
            <div className="max-h-64 overflow-auto rounded border border-slate-200">
              <table className="w-full border-collapse">
                <thead className="sticky top-0">
                  <tr>
                    {v.columns.map((c) => (
                      <th key={c.key} className={`${th} ${c.align === 'right' ? 'text-right' : 'text-left'}`}>
                        {c.label}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {v.rows.map((row, idx) => (
                    <tr key={idx} className="hover:bg-slate-50">
                      {v.columns.map((c) => (
                        <td
                          key={c.key}
                          className={`${td} ${c.align === 'right' ? 'text-right tabular-nums' : 'text-left'}`}
                        >
                          {formatVal(row[c.key], c.format)}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )
      })}
    </div>
  )
}
