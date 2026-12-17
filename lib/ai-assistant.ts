import 'server-only'
import {
  type Content,
  type FunctionDeclaration,
  FunctionCallingConfigMode,
  type Part,
  Type,
} from '@google/genai'
import { executeAnalyticsTool } from './ai-analytics'
import type { AssistantApiResponse, AssistantRole, AssistantVisual } from './ai-types'
import { createGeminiClient, getGeminiConfig } from './gemini-config'
import { todayIstDate } from './gst'
import type { PosSession } from './session'

export class AssistantServiceError extends Error {
  constructor(
    public readonly code: 'MISSING_API_KEY' | 'BAD_REQUEST' | 'TIMEOUT' | 'UPSTREAM_ERROR',
    message: string,
    public readonly status: number,
  ) {
    super(message)
  }
}

export type ChatTurnInput = {
  role: AssistantRole
  content: string
}

const TOOL_DECLARATIONS: FunctionDeclaration[] = [
  {
    name: 'get_sales_and_profit_summary',
    description:
      'Get finalized sales revenue (after discount), bill count, discounts, GST breakdown, COGS, total profit, profit margin %, Ethical vs Generic split, and payment method split for a period. Admin-only for financial/profit data.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        preset: {
          type: Type.STRING,
          enum: [
            'today',
            'yesterday',
            'this_week',
            'this_month',
            'last_month',
            'last_7_days',
            'last_30_days',
            'last_90_days',
            'last_12_months',
          ],
          description: 'Named date range preset in IST (Asia/Kolkata). Defaults to this_month.',
        },
        from: { type: Type.STRING, description: 'Optional explicit start date YYYY-MM-DD.' },
        to: { type: Type.STRING, description: 'Optional explicit end date YYYY-MM-DD.' },
      },
    },
  },
  {
    name: 'compare_sales_periods',
    description:
      'Compare two periods (defaults to this_month vs last_month) to diagnose revenue or profit changes. Includes both full-period metrics AND equal-days pace-adjusted comparison, bill count, average bill value, discounts, Ethical vs Generic shifts, and top declining/growing medicines. Use this for "Why is my revenue lower/decreasing?" or "Compare this month and last month". Admin-only.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        period_a_preset: {
          type: Type.STRING,
          enum: ['today', 'this_week', 'this_month', 'last_7_days', 'last_30_days'],
          description: 'Current/target period preset. Defaults to this_month.',
        },
        period_b_preset: {
          type: Type.STRING,
          enum: ['yesterday', 'last_month', 'last_30_days', 'last_90_days'],
          description: 'Baseline/previous period preset. Defaults to last_month.',
        },
        period_a_from: { type: Type.STRING, description: 'Optional explicit YYYY-MM-DD start for period A.' },
        period_a_to: { type: Type.STRING, description: 'Optional explicit YYYY-MM-DD end for period A.' },
        period_b_from: { type: Type.STRING, description: 'Optional explicit YYYY-MM-DD start for period B.' },
        period_b_to: { type: Type.STRING, description: 'Optional explicit YYYY-MM-DD end for period B.' },
      },
    },
  },
  {
    name: 'get_top_medicines_performance',
    description:
      'Rank medicines by profit, revenue, units sold, or profit margin % over a period, optionally filtered by Ethical or Generic. "units" works for both Admin and Cashier; "profit", "revenue", and "margin" are Admin-only.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        metric: {
          type: Type.STRING,
          enum: ['profit', 'revenue', 'units', 'margin'],
          description: 'Ranking metric. Use "profit" for highest profit, "revenue" for most revenue, "units" for top-selling quantity.',
        },
        preset: {
          type: Type.STRING,
          enum: ['today', 'this_week', 'this_month', 'last_month', 'last_7_days', 'last_30_days', 'last_90_days', 'last_12_months'],
          description: 'Period preset. Defaults to last_30_days.',
        },
        from: { type: Type.STRING, description: 'Optional explicit start date YYYY-MM-DD.' },
        to: { type: Type.STRING, description: 'Optional explicit end date YYYY-MM-DD.' },
        drug_type: {
          type: Type.STRING,
          enum: ['All', 'Ethical', 'Generic'],
          description: 'Optional filter by Ethical or Generic.',
        },
        limit: { type: Type.INTEGER, description: 'Number of medicines to return (1-25). Default 10.' },
      },
    },
  },
  {
    name: 'get_inventory_velocity_and_slow_movers',
    description:
      'Find fastest-selling medicines (units/day & days of stock cover) and/or slow-moving/dead-stock medicines that have stock on hand but have not sold recently.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        mode: {
          type: Type.STRING,
          enum: ['fastest', 'slow_or_dead', 'both'],
          description: 'Use "fastest" for fastest-selling, "slow_or_dead" for medicines not sold recently, or "both".',
        },
        days_window: {
          type: Type.INTEGER,
          description: 'Lookback window in days (7-365). Use ~30 for fastest, ~60-90 for slow/unsold.',
        },
        limit: { type: Type.INTEGER, description: 'Max items per list (1-25). Default 12.' },
      },
    },
  },
  {
    name: 'get_restock_recommendations',
    description:
      'Get medicines below minimum stock alert, out-of-stock items, or fast-moving items with low days of cover, including suggested reorder quantities and preferred wholesaler.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        limit: { type: Type.INTEGER, description: 'Max items to return (1-50). Default 20.' },
      },
    },
  },
  {
    name: 'get_expiry_alerts',
    description:
      'Get expired and near-expiry stock batches within the next 90 days, sorted soonest expiry first, with batch numbers, quantities, and distributor/wholesaler.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        include_expired: { type: Type.BOOLEAN, description: 'Include already expired batches. Default true.' },
        limit: { type: Type.INTEGER, description: 'Max batches to return (1-50). Default 25.' },
      },
    },
  },
  {
    name: 'get_monthly_sales_trend',
    description:
      'Get monthly finalized revenue, COGS, profit, profit margin %, and bill counts for the last 2 to 12 months. Admin-only.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        months: { type: Type.INTEGER, description: 'Number of months to retrieve (2-12). Default 6.' },
      },
    },
  },
  {
    name: 'get_business_overview_snapshot',
    description:
      'Get a comprehensive snapshot of current business health: month-over-month comparison, top profit medicines, restock count, expiry alerts, and slow-moving stock. Ideal when asked "What business improvements would you suggest?" or for an overall health check.',
    parameters: {
      type: Type.OBJECT,
      properties: {},
    },
  },
]

function buildSystemInstruction(session: PosSession, todayIst: string): string {
  const roleLabel = session.isAdmin ? 'Admin (full sales, cost & profit access)' : 'Cashier (inventory, restock, expiry & general guidance only; profit/cost/revenue analytics restricted)'
  return [
    `You are the AI Pharmacy Business Assistant for Udaipur Pharmacy POS (Indian retail pharmacy, currency INR ₹, timezone Asia/Kolkata).`,
    `Today's date (IST): ${todayIst}.`,
    `Active staff user: ${session.cashier.name} — Role: ${roleLabel}.`,
    '',
    'CORE OPERATING RULES:',
    '1. GENERAL PHARMACY QUESTIONS: For conceptual or general pharmacy-management questions (e.g., "What is FEFO?", "How can I improve inventory management?", "How can I reduce expired stock?", "How can I improve customer retention?"), answer naturally and thoroughly WITHOUT calling database tools unless the user specifically asks about their own shop data.',
    '2. SHOP DATA QUESTIONS: For ANY question about Udaipur Pharmacy’s sales, revenue, profit, margins, top medicines, slow movers, restocking, expiry, or data-backed improvement suggestions, you MUST call the read-only analytics tools first. NEVER invent numbers, medicine names, batch numbers, or trends.',
    'For questions about why this month’s sales are below expectations, use compare_sales_periods and lead with the same-days comparison. Explain observed changes in bill count, average bill value, and product mix. Treat explanations outside the data as hypotheses. If the user mentions a target without supplying its value, ask for the target.',
    'For the most profitable medicine, use get_top_medicines_performance with metric profit. Use the requested period or default to this month and show the period and total profit.',
    'For outstanding collections, credit balances, or money left to collect from the market, explain that the app does not track receivables. Do not infer amounts owed from sales, payment methods, or unfulfilled orders. If the user supplies anonymized balances, you may total those and label the result as based on supplied figures.',
    '3. ROLE PERMISSIONS: Respect Admin vs Cashier boundaries strictly. If a tool returns allowed: false, explain politely that profit, purchase cost, and revenue analytics are restricted to Admin (Megh) and can be unlocked by switching to Megh in the top header. Never guess restricted figures.',
    '4. FINANCIAL ACCURACY & TRANSPARENCY:',
    '   - Finalized bills use status IN (\'Billed\', \'Completed\'); PSO orders are excluded until delivered.',
    '   - Revenue uses post-discount net payable (`final_payable` / `line_total`, GST-inclusive MRP minus coupon/bill discounts).',
    '   - Profit = Net Revenue - COGS using snapshotted purchase cost at sale. If `missing_cost_count > 0` or `missing_cost_lines > 0`, explicitly warn that some items are missing purchase cost so profit may be overstated.',
    '   - When comparing a partial current month (e.g., month-to-date) against a full prior month, ALWAYS highlight BOTH the full-month comparison AND the equal-days pace comparison (`period_b_same_pace` and `avg_daily_revenue`) so the owner sees the true run-rate.',
    '5. CLEAR SEPARATION: Clearly separate **Database-Backed Findings** (exact figures from the tools) from **Recommended Actions / General Suggestions**.',
    '6. PRIVACY: Never request, fabricate, or expose customer personal details (phone numbers, addresses, patient names).',
    '7. FORMATTING: Structure responses clearly using Markdown headings (`##`, `###`), concise bullet points, bold key INR figures (`₹12,345.00`), and compact Markdown tables when comparing multiple items. Note that relevant charts/tables from your database lookups are also rendered visually alongside your answer.',
  ].join('\n')
}

function toGeminiContents(messages: ChatTurnInput[]): Content[] {
  return messages.map((m) => ({
    role: m.role === 'assistant' ? 'model' : 'user',
    parts: [{ text: m.content }],
  }))
}

export async function askPharmacyAssistant({
  messages,
  session,
}: {
  messages: ChatTurnInput[]
  session: PosSession
}): Promise<AssistantApiResponse> {
  const { isConfigured } = getGeminiConfig()
  if (!isConfigured) {
    throw new AssistantServiceError(
      'MISSING_API_KEY',
      'Gemini API key is not configured. Add GEMINI_API_KEY to .env or .env.local and restart the server.',
      503,
    )
  }

  const sanitized = messages
    .filter((m) => (m.role === 'user' || m.role === 'assistant') && typeof m.content === 'string' && m.content.trim().length > 0)
    .slice(-12)
    .map((m) => ({
      role: m.role,
      content: m.content.trim().slice(0, 2000),
    }))

  if (sanitized.length === 0 || sanitized[sanitized.length - 1].role !== 'user') {
    throw new AssistantServiceError('BAD_REQUEST', 'Please enter a question to ask the assistant.', 400)
  }

  const timeoutMs = 25000
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)

  try {
    const { ai, model } = createGeminiClient(timeoutMs)
    const systemInstruction = buildSystemInstruction(session, todayIstDate())
    const contents: Content[] = toGeminiContents(sanitized)

    const toolsUsed: string[] = []
    const visualsMap = new Map<string, AssistantVisual>()
    const maxToolRounds = 4

    let finalText = ''

    for (let round = 0; round <= maxToolRounds; round++) {
      const isFinalForcedSummary = round === maxToolRounds
      const response = await ai.models.generateContent({
        model,
        contents,
        config: {
          systemInstruction,
          temperature: 0.2,
          tools: [{ functionDeclarations: TOOL_DECLARATIONS }],
          toolConfig: {
            functionCallingConfig: {
              mode: isFinalForcedSummary ? FunctionCallingConfigMode.NONE : FunctionCallingConfigMode.AUTO,
            },
          },
          abortSignal: controller.signal,
        },
      })

      const calls = response.functionCalls ?? []
      if (calls.length === 0 || isFinalForcedSummary) {
        finalText = response.text?.trim() || ''
        break
      }

      const modelContent = response.candidates?.[0]?.content
      if (modelContent) {
        contents.push(modelContent)
      } else {
        contents.push({
          role: 'model',
          parts: calls.map((c) => ({ functionCall: c })),
        })
      }

      const executed = await Promise.all(
        calls.map(async (call) => {
          const toolName = call.name ?? 'unknown_tool'
          if (!toolsUsed.includes(toolName)) toolsUsed.push(toolName)
          const res = await executeAnalyticsTool(toolName, (call.args ?? {}) as Record<string, unknown>, session.isAdmin)
          for (const v of res.visuals) {
            if (!visualsMap.has(v.id)) visualsMap.set(v.id, v)
          }
          return { call, toolName, data: res.data }
        }),
      )

      const responseParts: Part[] = executed.map(({ call, toolName, data }) => ({
        functionResponse: {
          ...(call.id ? { id: call.id } : {}),
          name: toolName,
          response: { output: data },
        },
      }))

      contents.push({
        role: 'user',
        parts: responseParts,
      })
    }

    if (!finalText) {
      finalText = 'I retrieved the pharmacy records, but could not generate a summary. Please try rephrasing your question.'
    }

    return {
      reply: finalText,
      toolsUsed,
      visuals: Array.from(visualsMap.values()).slice(0, 4),
      role: session.isAdmin ? 'ADMIN' : 'CASHIER',
      generatedAt: new Date().toISOString(),
    }
  } catch (err) {
    if (err instanceof AssistantServiceError) throw err
    if (err instanceof Error && (err.name === 'AbortError' || err.message.toLowerCase().includes('timeout'))) {
      throw new AssistantServiceError(
        'TIMEOUT',
        'The AI assistant took too long to respond. Please try a more specific question.',
        504,
      )
    }
    const msg = err instanceof Error ? err.message : 'Unexpected error calling Gemini.'
    const lower = msg.toLowerCase()
    if (lower.includes('api key') || lower.includes('permission') || lower.includes('401') || lower.includes('403')) {
      throw new AssistantServiceError(
        'UPSTREAM_ERROR',
        'Gemini authentication failed. Please verify GEMINI_API_KEY and GEMINI_MODEL on the server.',
        502,
      )
    }
    if (lower.includes('429') || lower.includes('quota') || lower.includes('rate')) {
      throw new AssistantServiceError(
        'UPSTREAM_ERROR',
        'Gemini API rate limit reached. Please wait a moment and try again.',
        429,
      )
    }
    throw new AssistantServiceError('UPSTREAM_ERROR', 'Unable to complete AI analysis right now. Please try again.', 502)
  } finally {
    clearTimeout(timer)
  }
}
