import type { Metadata } from 'next'
import { AssistantClient } from '@/components/ai-assistant/assistant-client'
import { PageShell } from '@/components/pos-ui'
import { getGeminiConfig } from '@/lib/gemini-config'
import { getSession } from '@/lib/session'

export const metadata: Metadata = { title: 'AI Business Assistant' }
export const dynamic = 'force-dynamic'

export default async function AssistantPage() {
  const [session, gemini] = await Promise.all([getSession(), Promise.resolve(getGeminiConfig())])

  return (
    <PageShell
      title="AI Business Assistant"
      description="Ask natural-language questions about revenue, profits, inventory velocity, restock priorities, expiry risks, or pharmacy management."
    >
      <AssistantClient
        cashierName={session?.cashier.name ?? 'Staff'}
        isAdmin={Boolean(session?.isAdmin)}
        geminiConfigured={gemini.isConfigured}
        geminiModel={gemini.model}
      />
    </PageShell>
  )
}
