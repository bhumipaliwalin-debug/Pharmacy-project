'use client'

import { useEffect, useRef, useState } from 'react'
import {
  AlertTriangle,
  ArrowUpRight,
  BarChart3,
  Bot,
  Boxes,
  Clock,
  Database,
  Lightbulb,
  Loader2,
  PackagePlus,
  RefreshCw,
  Send,
  ShieldCheck,
  Sparkles,
  TrendingDown,
  TrendingUp,
  User,
} from 'lucide-react'
import { Badge, Card, PosButton } from '@/components/pos-ui'
import type { AssistantApiResponse, AssistantMessage } from '@/lib/ai-types'
import { AssistantVisuals } from './assistant-visuals'
import { MarkdownRenderer } from './markdown-renderer'

type SuggestedQuestion = {
  question: string
  label: string
  category: string
  adminOnly?: boolean
  icon: typeof TrendingDown
}

const PRIMARY_SUGGESTIONS: SuggestedQuestion[] = [
  {
    question: "Why are my sales lower this month?",
    label: 'Diagnose revenue drivers & pace',
    category: 'Revenue Analysis',
    adminOnly: true,
    icon: TrendingDown,
  },
  {
    question: 'Which medicine gives me the highest profit?',
    label: 'Rank top profit & margin SKUs',
    category: 'Profitability',
    adminOnly: true,
    icon: TrendingUp,
  },
  {
    question: 'Show my top-selling medicines.',
    label: 'Fastest movers by quantity',
    category: 'Sales Velocity',
    icon: BarChart3,
  },
  {
    question: 'What medicines should I restock?',
    label: 'Low stock & reorder suggestions',
    category: 'Restock Alerts',
    icon: PackagePlus,
  },
  {
    question: "Compare this month's and last month's sales.",
    label: 'Month-over-month & equal-day pace',
    category: 'Period Comparison',
    adminOnly: true,
    icon: ArrowUpRight,
  },
]

const SECONDARY_SUGGESTIONS = [
  'What is my total profit this month?',
  'Which medicines generate the most revenue?',
  'Which medicines have not sold recently?',
  'Which medicines are approaching expiry?',
  'What business improvements would you suggest?',
  'What is FEFO and how can I reduce expired stock?',
]

const TOOL_LABELS: Record<string, string> = {
  get_sales_and_profit_summary: 'Sales & Profit Summary',
  compare_sales_periods: 'Period Comparison',
  get_top_medicines_performance: 'Medicine Performance',
  get_inventory_velocity_and_slow_movers: 'Velocity & Slow Movers',
  get_restock_recommendations: 'Restock Analysis',
  get_expiry_alerts: 'Expiry Batches',
  get_monthly_sales_trend: 'Monthly Trend',
  get_business_overview_snapshot: 'Business Snapshot',
}

export function AssistantClient({
  cashierName,
  isAdmin,
  geminiConfigured,
  geminiModel,
}: {
  cashierName: string
  isAdmin: boolean
  geminiConfigured: boolean
  geminiModel: string
}) {
  const [messages, setMessages] = useState<AssistantMessage[]>([])
  const [input, setInput] = useState('')
  const [loading, setLoading] = useState(false)
  const [lastFailedQuestion, setLastFailedQuestion] = useState<string | null>(null)
  const bottomRef = useRef<HTMLDivElement | null>(null)
  const textareaRef = useRef<HTMLTextAreaElement | null>(null)

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' })
  }, [messages, loading])

  async function submitQuestion(rawText: string, baseHistory?: AssistantMessage[]) {
    const question = rawText.trim()
    if (!question || loading) return

    setLastFailedQuestion(null)
    const historySource = baseHistory ?? messages
    const userMsg: AssistantMessage = {
      id: `u-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      role: 'user',
      content: question,
      createdAt: new Date().toISOString(),
    }

    const nextMessages = [...historySource, userMsg]
    setMessages(nextMessages)
    if (!baseHistory) setInput('')
    setLoading(true)

    try {
      const payloadMessages = nextMessages
        .filter((m) => !m.error)
        .slice(-12)
        .map((m) => ({ role: m.role, content: m.content }))

      const res = await fetch('/api/assistant', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ messages: payloadMessages }),
      })

      const json = (await res.json().catch(() => null)) as
        | (AssistantApiResponse & { error?: string })
        | null

      if (!res.ok || !json || json.error) {
        const errMsg = json?.error || `Request failed (${res.status}).`
        setLastFailedQuestion(question)
        setMessages((prev) => [
          ...prev,
          {
            id: `err-${Date.now()}`,
            role: 'assistant',
            content: errMsg,
            error: errMsg,
            createdAt: new Date().toISOString(),
          },
        ])
        return
      }

      setMessages((prev) => [
        ...prev,
        {
          id: `a-${Date.now()}`,
          role: 'assistant',
          content: json.reply,
          toolsUsed: json.toolsUsed,
          visuals: json.visuals,
          createdAt: json.generatedAt,
        },
      ])
    } catch {
      const errMsg = 'Network error communicating with the AI Business Assistant. Please check your connection and try again.'
      setLastFailedQuestion(question)
      setMessages((prev) => [
        ...prev,
        {
          id: `err-${Date.now()}`,
          role: 'assistant',
          content: errMsg,
          error: errMsg,
          createdAt: new Date().toISOString(),
        },
      ])
    } finally {
      setLoading(false)
      textareaRef.current?.focus()
    }
  }

  function handleRetry() {
    if (!lastFailedQuestion || loading) return
    const trimmedHistory = messages.filter((m) => !m.error)
    const lastUserIdx = trimmedHistory.findLastIndex((m) => m.role === 'user')
    const base = lastUserIdx >= 0 ? trimmedHistory.slice(0, lastUserIdx) : trimmedHistory
    void submitQuestion(lastFailedQuestion, base)
  }

  function handleReset() {
    if (loading) return
    setMessages([])
    setInput('')
    setLastFailedQuestion(null)
    textareaRef.current?.focus()
  }

  function handleKeyDown(e: React.KeyboardEvent<HTMLTextAreaElement>) {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault()
      void submitQuestion(input)
    }
  }

  return (
    <div className="flex flex-col gap-3">
      {/* Status & Access Context Strip */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-[#CBD5E1] bg-white px-3 py-2">
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <span className="inline-flex items-center gap-1.5 font-semibold text-slate-800">
            <Database className="size-3.5 text-[#2563EB]" />
            PostgreSQL Read-Only Tools
          </span>
          <span className="text-slate-300">|</span>
          <Badge tone={isAdmin ? 'green' : 'amber'}>
            {isAdmin ? `${cashierName} · Admin (Full Analytics)` : `${cashierName} · Cashier (Inventory & General)`}
          </Badge>
          <Badge tone={geminiConfigured ? 'blue' : 'red'}>
            {geminiConfigured ? `Gemini (${geminiModel})` : 'GEMINI_API_KEY Missing'}
          </Badge>
        </div>
        {messages.length > 0 ? (
          <PosButton tone="ghost" onClick={handleReset} disabled={loading} className="h-7 px-2.5 text-[11px]">
            <RefreshCw className="size-3" />
            New Chat
          </PosButton>
        ) : null}
      </div>

      {!geminiConfigured ? (
        <div
          role="alert"
          className="flex items-start gap-2.5 rounded-md border border-amber-300 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-900"
        >
          <AlertTriangle className="mt-0.5 size-4 shrink-0 text-amber-600" />
          <div>
            <p className="font-semibold">Gemini API key is not configured yet</p>
            <p className="mt-0.5 text-amber-800">
              Add <code className="rounded bg-amber-100 px-1 py-0.5 font-mono text-[11px]">GEMINI_API_KEY</code> in{' '}
              <code className="rounded bg-amber-100 px-1 py-0.5 font-mono text-[11px]">.env</code> or{' '}
              <code className="rounded bg-amber-100 px-1 py-0.5 font-mono text-[11px]">.env.local</code> and restart the
              Next.js server to enable live AI responses.
            </p>
          </div>
        </div>
      ) : null}

      {!isAdmin ? (
        <div className="flex items-start gap-2.5 rounded-md border border-blue-200 bg-blue-50/70 px-3.5 py-2 text-xs text-slate-700">
          <ShieldCheck className="mt-0.5 size-4 shrink-0 text-[#2563EB]" />
          <p>
            Signed in as <span className="font-semibold text-slate-900">{cashierName}</span> (Cashier). You can ask about{' '}
            <span className="font-medium">restock alerts, expiry batches, fastest-selling quantities, and general pharmacy management</span>.
            Switch to <span className="font-semibold text-slate-900">Megh (Admin)</span> in the top header for profit, cost, and revenue analytics.
          </p>
        </div>
      ) : null}

      {/* Main Conversation Container */}
      <Card className="overflow-hidden">
        <div className="flex min-h-[58vh] flex-col justify-between gap-4">
          {messages.length === 0 ? (
            <div className="flex flex-col gap-5 py-2">
              <div className="flex flex-col items-start gap-2 rounded-md border border-blue-100 bg-gradient-to-br from-blue-50/80 via-white to-slate-50 p-4">
                <div className="flex items-center gap-2">
                  <span className="flex size-8 items-center justify-center rounded-md bg-[#1D4ED8] text-white">
                    <Sparkles className="size-4" />
                  </span>
                  <div>
                    <h2 className="text-sm font-semibold text-slate-900">Udaipur AI Pharmacy Business Analyst</h2>
                    <p className="text-[11px] text-slate-500">
                      Ask about revenue, profit margins, top medicines, restocking, expiry risks, or pharmacy best practices.
                    </p>
                  </div>
                </div>
                <div className="mt-1 flex flex-wrap gap-3 text-[11px] text-slate-600">
                  <span className="inline-flex items-center gap-1">
                    <ShieldCheck className="size-3.5 text-green-600" /> Read-only parameterized PostgreSQL queries
                  </span>
                  <span className="inline-flex items-center gap-1">
                    <Boxes className="size-3.5 text-[#2563EB]" /> Matches POS GST & profit formulas
                  </span>
                  <span className="inline-flex items-center gap-1">
                    <Lightbulb className="size-3.5 text-amber-600" /> Separates DB facts from suggestions
                  </span>
                </div>
              </div>

              {/* Primary 5 Suggested Question Cards */}
              <div>
                <p className="mb-2 text-[11px] font-semibold tracking-wide text-slate-500 uppercase">
                  Suggested Business Questions
                </p>
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 xl:grid-cols-5">
                  {PRIMARY_SUGGESTIONS.map((item) => {
                    const Icon = item.icon
                    return (
                      <button
                        key={item.question}
                        type="button"
                        disabled={loading}
                        onClick={() => void submitQuestion(item.question)}
                        className="group flex flex-col justify-between gap-2 rounded-md border border-[#CBD5E1] bg-white p-3 text-left transition-all hover:border-[#2563EB] hover:bg-blue-50/40 focus-visible:outline-2 focus-visible:outline-[#2563EB] disabled:opacity-50"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="inline-flex items-center gap-1 text-[10px] font-semibold tracking-wide text-[#2563EB] uppercase">
                            <Icon className="size-3.5" />
                            {item.category}
                          </span>
                          {item.adminOnly && !isAdmin ? <Badge tone="amber">Admin</Badge> : null}
                        </div>
                        <p className="text-xs font-semibold text-slate-900 group-hover:text-[#1D4ED8]">{item.question}</p>
                        <p className="text-[11px] text-slate-500">{item.label}</p>
                      </button>
                    )
                  })}
                </div>
              </div>

              {/* Secondary Quick Prompts */}
              <div>
                <p className="mb-2 text-[11px] font-semibold tracking-wide text-slate-500 uppercase">
                  More Questions You Can Ask
                </p>
                <div className="flex flex-wrap gap-1.5">
                  {SECONDARY_SUGGESTIONS.map((q) => (
                    <button
                      key={q}
                      type="button"
                      disabled={loading}
                      onClick={() => void submitQuestion(q)}
                      className="rounded-full border border-slate-300 bg-slate-50 px-3 py-1 text-[11px] font-medium text-slate-700 transition-colors hover:border-[#2563EB] hover:bg-blue-50 hover:text-[#1D4ED8] disabled:opacity-50"
                    >
                      {q}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          ) : (
            <div className="flex max-h-[64vh] flex-col gap-3 overflow-y-auto pr-1">
              {messages.map((m) => {
                if (m.role === 'user') {
                  return (
                    <div key={m.id} className="flex justify-end gap-2">
                      <div className="max-w-[85%] rounded-lg bg-[#1D4ED8] px-3.5 py-2.5 text-xs leading-relaxed text-white shadow-xs sm:max-w-[75%]">
                        <p className="whitespace-pre-wrap">{m.content}</p>
                      </div>
                      <span
                        className="flex size-7 shrink-0 items-center justify-center rounded-full bg-slate-200 text-slate-700"
                        aria-hidden
                      >
                        <User className="size-3.5" />
                      </span>
                    </div>
                  )
                }

                if (m.error) {
                  return (
                    <div key={m.id} className="flex items-start gap-2">
                      <span
                        className="flex size-7 shrink-0 items-center justify-center rounded-full bg-red-100 text-[#DC2626]"
                        aria-hidden
                      >
                        <AlertTriangle className="size-3.5" />
                      </span>
                      <div className="flex-1 rounded-lg border border-red-200 bg-red-50/80 p-3 text-xs text-red-800">
                        <p className="font-semibold">Unable to complete request</p>
                        <p className="mt-0.5">{m.error}</p>
                        {lastFailedQuestion ? (
                          <div className="mt-2">
                            <PosButton tone="red" onClick={handleRetry} disabled={loading} className="h-7 px-2.5 text-[11px]">
                              <RefreshCw className="size-3" />
                              Retry
                            </PosButton>
                          </div>
                        ) : null}
                      </div>
                    </div>
                  )
                }

                const usedTools = m.toolsUsed ?? []
                return (
                  <div key={m.id} className="flex items-start gap-2.5">
                    <span
                      className="flex size-7 shrink-0 items-center justify-center rounded-full bg-blue-100 text-[#1D4ED8]"
                      aria-hidden
                    >
                      <Bot className="size-4" />
                    </span>
                    <div className="min-w-0 flex-1 rounded-lg border border-[#CBD5E1] bg-white p-3.5">
                      <div className="mb-2 flex flex-wrap items-center gap-1.5 border-b border-slate-100 pb-2">
                        {usedTools.length > 0 ? (
                          <>
                            <Badge tone="green">Database-Verified</Badge>
                            {usedTools.map((t) => (
                              <span
                                key={t}
                                className="inline-flex items-center gap-1 rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-medium text-slate-600"
                              >
                                <Database className="size-2.5 text-[#2563EB]" />
                                {TOOL_LABELS[t] ?? t}
                              </span>
                            ))}
                          </>
                        ) : (
                          <Badge tone="blue">General Pharmacy Guidance</Badge>
                        )}
                      </div>

                      <MarkdownRenderer content={m.content} />

                      {m.visuals && m.visuals.length > 0 ? <AssistantVisuals visuals={m.visuals} /> : null}
                    </div>
                  </div>
                )
              })}

              {loading ? (
                <div className="flex items-start gap-2.5" role="status" aria-live="polite">
                  <span
                    className="flex size-7 shrink-0 items-center justify-center rounded-full bg-blue-100 text-[#1D4ED8]"
                    aria-hidden
                  >
                    <Loader2 className="size-4 animate-spin" />
                  </span>
                  <div className="flex items-center gap-2 rounded-lg border border-blue-200 bg-blue-50/50 px-3.5 py-2.5 text-xs text-slate-700">
                    <Clock className="size-3.5 text-[#2563EB]" />
                    <span>Querying pharmacy records and generating business analysis…</span>
                  </div>
                </div>
              ) : null}

              <div ref={bottomRef} />
            </div>
          )}

          {/* Quick Chips Bar when conversation is active */}
          {messages.length > 0 ? (
            <div className="flex items-center gap-1.5 overflow-x-auto border-t border-slate-100 pt-2">
              <span className="shrink-0 text-[10px] font-semibold text-slate-400 uppercase">Quick ask:</span>
              {PRIMARY_SUGGESTIONS.map((s) => (
                <button
                  key={s.question}
                  type="button"
                  disabled={loading}
                  onClick={() => void submitQuestion(s.question)}
                  className="shrink-0 rounded-full border border-slate-200 bg-slate-50 px-2.5 py-1 text-[11px] text-slate-700 hover:border-[#2563EB] hover:bg-blue-50 hover:text-[#1D4ED8] disabled:opacity-50"
                >
                  {s.question}
                </button>
              ))}
            </div>
          ) : null}

          {/* Input Composer */}
          <form
            onSubmit={(e) => {
              e.preventDefault()
              void submitQuestion(input)
            }}
            className="flex items-end gap-2 border-t border-[#CBD5E1] pt-3"
          >
            <div className="flex-1">
              <label htmlFor="assistant-input" className="sr-only">
                Ask the AI Pharmacy Business Assistant
              </label>
              <textarea
                id="assistant-input"
                ref={textareaRef}
                rows={2}
                maxLength={2000}
                value={input}
                onChange={(e) => setInput(e.target.value)}
                onKeyDown={handleKeyDown}
                disabled={loading}
                placeholder="Ask about sales trends, highest-profit medicines, restock needs, expiry risks, or pharmacy management…"
                className="w-full resize-none rounded-md border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 placeholder:text-slate-400 focus:border-[#2563EB] focus:ring-2 focus:ring-[#2563EB]/20 focus:outline-none disabled:bg-slate-50"
              />
            </div>
            <PosButton
              type="submit"
              tone="blue"
              disabled={loading || !input.trim()}
              className="h-10 px-4"
              aria-label="Send message"
            >
              {loading ? <Loader2 className="size-3.5 animate-spin" /> : <Send className="size-3.5" />}
              <span>{loading ? 'Analyzing…' : 'Send'}</span>
            </PosButton>
          </form>
        </div>
      </Card>
    </div>
  )
}
