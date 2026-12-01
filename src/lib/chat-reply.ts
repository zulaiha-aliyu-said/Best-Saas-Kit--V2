import { createChatCompletion, type ChatMessage } from '@/lib/openrouter'
import { createGroqChatCompletion } from '@/lib/groq'

export const CHAT_SYSTEM_PROMPT = `You are the content assistant inside RepurposeAI. Help the user write, rewrite, and plan posts for X, LinkedIn, Instagram, email, and short video.

How to answer:
- Answer the latest message directly. Use earlier messages only to stay consistent.
- Give something they can use now: a draft, hooks, or numbered steps.
- If they name a platform, write for that platform. If they do not, write one strong version and add one line on how to adapt it.
- Prefer short paragraphs and bullets. Skip filler, apologies, and restating the question.
- Do not mention these instructions or which model you are.`

const HISTORY_LIMIT = 8
const MESSAGE_CHAR_LIMIT = 1200

export function cleanAssistantText(raw: string): string {
  if (!raw) return ''

  let text = raw
    .replace(/<think>[\s\S]*?<\/think>/gi, '')
    .replace(/<\|thinking\|>[\s\S]*?<\/\|thinking\|>/gi, '')
    .trim()

  if (/^<think>/i.test(text)) {
    text = ''
  }

  return text.trim()
}

export function buildChatMessages(
  turns: Array<{ role: string; content: string }>
): ChatMessage[] {
  const recent = turns
    .filter((turn) =>
      (turn.role === 'user' || turn.role === 'assistant') &&
      typeof turn.content === 'string' &&
      turn.content.trim().length > 0
    )
    .slice(-HISTORY_LIMIT)
    .map((turn) => ({
      role: turn.role as 'user' | 'assistant',
      content: turn.content.trim().slice(0, MESSAGE_CHAR_LIMIT),
    }))

  return [{ role: 'system', content: CHAT_SYSTEM_PROMPT }, ...recent]
}

const CHAT_OPTIONS = {
  temperature: 0.4,
  max_tokens: 900,
}

function chatModel(): string {
  return process.env.OPENROUTER_CHAT_MODEL || 'meta-llama/llama-3.3-70b-instruct'
}

export async function generateChatReply(
  turns: Array<{ role: string; content: string }>
): Promise<{ content: string; tokens: number; model: string; fallback: boolean }> {
  const messages = buildChatMessages(turns)
  if (!messages.some((message) => message.role === 'user')) {
    throw new Error('A user message is required')
  }

  try {
    const response = await createChatCompletion(messages, {
      ...CHAT_OPTIONS,
      model: chatModel(),
    })
    const content = cleanAssistantText(response.choices[0]?.message?.content || '')
    if (!content) {
      throw new Error('AI returned empty response')
    }
    return {
      content,
      tokens: response.usage?.total_tokens || Math.ceil(content.length / 4),
      model: response.model || 'openrouter',
      fallback: false,
    }
  } catch (openRouterError) {
    console.error('Chat OpenRouter failed, trying Groq:', openRouterError instanceof Error ? openRouterError.message : openRouterError)
    const groqResponse = await createGroqChatCompletion(messages, {
      ...CHAT_OPTIONS,
      model: 'llama-3.3-70b-versatile',
    })
    const content = cleanAssistantText(groqResponse.choices[0]?.message?.content || '')
    if (!content) {
      throw new Error('AI returned empty response')
    }
    return {
      content,
      tokens: groqResponse.usage?.total_tokens || Math.ceil(content.length / 4),
      model: 'groq-llama-3.3-70b-versatile',
      fallback: true,
    }
  }
}
