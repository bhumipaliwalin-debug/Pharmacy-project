export type AssistantRole = 'user' | 'assistant'

export type AssistantVisual =
  | {
      id: string
      kind: 'bar_chart'
      title: string
      subtitle?: string
      xKey: string
      series: { key: string; label: string; color: string; format?: 'inr' | 'number' }[]
      data: Record<string, string | number>[]
    }
  | {
      id: string
      kind: 'trend_chart'
      title: string
      subtitle?: string
      xKey: string
      series: { key: string; label: string; color: string; format?: 'inr' | 'number' }[]
      data: Record<string, string | number>[]
    }
  | {
      id: string
      kind: 'pie_chart'
      title: string
      subtitle?: string
      nameKey: string
      valueKey: string
      format?: 'inr' | 'number'
      data: { name: string; value: number }[]
    }
  | {
      id: string
      kind: 'table'
      title: string
      subtitle?: string
      columns: {
        key: string
        label: string
        align?: 'left' | 'right'
        format?: 'inr' | 'number' | 'percent' | 'text'
      }[]
      rows: Record<string, string | number | null>[]
    }

export type AssistantMessage = {
  id: string
  role: AssistantRole
  content: string
  toolsUsed?: string[]
  visuals?: AssistantVisual[]
  createdAt?: string
  error?: string
}

export type AssistantApiResponse = {
  reply: string
  toolsUsed: string[]
  visuals: AssistantVisual[]
  role: 'ADMIN' | 'CASHIER'
  generatedAt: string
}
