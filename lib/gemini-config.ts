import 'server-only'
import { GoogleGenAI } from '@google/genai'

export const DEFAULT_GEMINI_MODEL = 'gemini-3.5-flash-lite'

export function getGeminiConfig() {
  const apiKey = process.env.GEMINI_API_KEY?.trim() || ''
  const model = process.env.GEMINI_MODEL?.trim() || DEFAULT_GEMINI_MODEL
  return {
    apiKey,
    model,
    isConfigured: apiKey.length > 0,
  }
}

export function createGeminiClient(timeoutMs = 20000) {
  const { apiKey, model } = getGeminiConfig()
  if (!apiKey) {
    throw new Error('GEMINI_API_KEY is not configured on the server.')
  }
  return {
    ai: new GoogleGenAI({ apiKey, httpOptions: { timeout: timeoutMs } }),
    model,
  }
}
