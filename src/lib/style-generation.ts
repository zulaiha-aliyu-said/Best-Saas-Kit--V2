import { createChatCompletion, type ChatMessage } from '@/lib/openrouter'
import { createGroqChatCompletion } from '@/lib/groq'
import { cleanAssistantText } from '@/lib/chat-reply'

const GROQ_MODELS = [
  process.env.GROQ_CHAT_MODEL || 'openai/gpt-oss-120b',
  'openai/gpt-oss-20b',
].filter((model, index, models) => models.indexOf(model) === index)

const PLATFORM_SHAPE: Record<string, string> = {
  twitter: 'Write a post for X. Keep it under 280 characters unless the sample is clearly a thread.',
  linkedin: 'Write a LinkedIn post of about 120 to 180 words, with short paragraphs.',
  instagram: 'Write an Instagram caption with line breaks. Add hashtags only if the sample uses them.',
  email: 'Write a short email the reader could send, with a subject line first.',
  general: 'Write one post they could publish as-is.',
}

export interface StyleProfileInput {
  name?: string
  sample_content?: string
  tone?: string
  vocabulary_level?: string
  sentence_structure?: string
  paragraph_length?: string
  use_of_emojis?: boolean
  use_of_hashtags?: boolean
  use_of_questions?: boolean
  common_phrases?: string[] | null
}

export function buildStyleMessages(
  profile: StyleProfileInput,
  topic: string,
  platform: string
): ChatMessage[] {
  const sample = String(profile.sample_content || '').trim().slice(0, 2500)
  const phrases = Array.isArray(profile.common_phrases)
    ? profile.common_phrases.filter(Boolean).slice(0, 8)
    : []
  const shape = PLATFORM_SHAPE[platform] || PLATFORM_SHAPE.general

  const notes = [
    profile.tone ? `Tone: ${profile.tone}` : '',
    profile.vocabulary_level ? `Vocabulary: ${profile.vocabulary_level}` : '',
    profile.sentence_structure ? `Sentences: ${profile.sentence_structure}` : '',
    profile.paragraph_length ? `Paragraphs: ${profile.paragraph_length}` : '',
    `Emojis: ${profile.use_of_emojis ? 'use them the way the sample does' : 'do not add emojis'}`,
    `Hashtags: ${profile.use_of_hashtags ? 'use them the way the sample does' : 'do not add hashtags'}`,
    `Questions: ${profile.use_of_questions ? 'questions are part of the voice' : 'do not force questions'}`,
    phrases.length ? `Phrases they repeat: ${phrases.join('; ')}` : '',
  ].filter(Boolean)

  return [
    {
      role: 'system',
      content: 'You write in another person\'s voice. Follow their sample more closely than any style label. Return only the finished post, with no commentary.',
    },
    {
      role: 'user',
      content: [
        `Topic: ${topic.trim()}`,
        shape,
        '',
        'Writing sample:',
        sample || '(no sample was saved)',
        '',
        'Style notes:',
        ...notes.map((note) => `- ${note}`),
      ].join('\n'),
    },
  ]
}

export async function writeInTrainedStyle(
  profile: StyleProfileInput,
  topic: string,
  platform: string
): Promise<string> {
  const messages = buildStyleMessages(profile, topic, platform)
  const options = { temperature: 0.6, max_tokens: 700 }

  try {
    const response = await createChatCompletion(messages, {
      ...options,
      model: process.env.OPENROUTER_CHAT_MODEL || 'meta-llama/llama-3.3-70b-instruct',
    })
    const content = cleanAssistantText(response.choices[0]?.message?.content || '')
    if (content) return content
  } catch (error) {
    console.error('Style OpenRouter failed:', error instanceof Error ? error.message : error)
  }

  let lastError: unknown
  for (const model of GROQ_MODELS) {
    try {
      const response = await createGroqChatCompletion(messages, { ...options, model })
      const content = cleanAssistantText(response.choices[0]?.message?.content || '')
      if (content) return content
      lastError = new Error('AI returned empty response')
    } catch (error) {
      lastError = error
      console.error('Style Groq model failed:', model, error instanceof Error ? error.message : error)
    }
  }

  throw lastError instanceof Error ? lastError : new Error('Style generation failed')
}
