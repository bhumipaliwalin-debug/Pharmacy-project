import { NextResponse, type NextRequest } from 'next/server'
import { AssistantServiceError, askPharmacyAssistant, type ChatTurnInput } from '@/lib/ai-assistant'
import { getGeminiConfig } from '@/lib/gemini-config'
import { requireSession } from '@/lib/session'

export async function GET() {
  const [session, gemini] = await Promise.all([requireSession(), Promise.resolve(getGeminiConfig())])
  return NextResponse.json({
    configured: gemini.isConfigured,
    model: gemini.model,
    cashierName: session.cashier.name,
    isAdmin: session.isAdmin,
  })
}

export async function POST(req: NextRequest) {
  try {
    const session = await requireSession()
    const body = (await req.json().catch(() => null)) as { messages?: unknown } | null
    if (!body || !Array.isArray(body.messages)) {
      return NextResponse.json({ error: 'Invalid request payload. Expected messages array.' }, { status: 400 })
    }

    const messages: ChatTurnInput[] = body.messages
      .filter((item): item is { role: string; content: string } => {
        return (
          typeof item === 'object' &&
          item !== null &&
          'role' in item &&
          'content' in item &&
          typeof (item as { content: unknown }).content === 'string'
        )
      })
      .map((item) => ({
        role: item.role === 'assistant' ? 'assistant' : 'user',
        content: item.content,
      }))

    const result = await askPharmacyAssistant({ messages, session })
    return NextResponse.json(result)
  } catch (err) {
    if (err instanceof AssistantServiceError) {
      return NextResponse.json({ error: err.message, code: err.code }, { status: err.status })
    }
    return NextResponse.json({ error: 'Unexpected error processing assistant request.' }, { status: 500 })
  }
}
