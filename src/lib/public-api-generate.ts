import { cleanAssistantText } from "@/lib/chat-reply"
import { createGroqChatCompletion } from "@/lib/groq"
import { createChatCompletion, type ChatMessage } from "@/lib/openrouter"

const OPTIONS = { temperature: 0.4, max_tokens: 450 }
const GROQ_MODELS = [
  process.env.GROQ_CHAT_MODEL || "openai/gpt-oss-120b",
  "openai/gpt-oss-20b",
].filter((model, index, models) => models.indexOf(model) === index)

export function publicAiConfigured(): boolean {
  return Boolean(process.env.OPENROUTER_API_KEY || process.env.GROQ_API_KEY)
}

export async function generatePublicText(system: string, user: string): Promise<string> {
  const messages: ChatMessage[] = [
    { role: "system", content: system },
    { role: "user", content: user },
  ]

  if (process.env.OPENROUTER_API_KEY) {
    try {
      const response = await createChatCompletion(messages, {
        ...OPTIONS,
        model: process.env.OPENROUTER_CHAT_MODEL || "meta-llama/llama-3.3-70b-instruct",
      })
      const content = cleanAssistantText(response.choices[0]?.message?.content || "")
      if (content) return content
    } catch (error) {
      console.error("Public API OpenRouter failed:", error instanceof Error ? error.message : error)
    }
  }

  if (process.env.GROQ_API_KEY) {
    for (const model of GROQ_MODELS) {
      try {
        const response = await createGroqChatCompletion(messages, { ...OPTIONS, model })
        const content = cleanAssistantText(response.choices[0]?.message?.content || "")
        if (content) return content
      } catch (error) {
        console.error("Public API Groq failed:", model, error instanceof Error ? error.message : error)
      }
    }
  }

  throw new Error("The writing service is unavailable.")
}
