export const API_MONTHLY_LIMIT = 2500
export const REPURPOSE_CREDIT_COST = 1
export const HOOK_CREDIT_COST = 2

const PLATFORMS = ["x", "linkedin", "instagram", "facebook", "email", "tiktok"] as const
export type PublicPlatform = (typeof PLATFORMS)[number]

export function monthKey(now = new Date()): string {
  return now.toISOString().slice(0, 7)
}

export function apiAccessAllowed(plan: {
  plan_type?: string | null
  ltd_tier?: number | string | null
  subscription_status?: string | null
} | null): boolean {
  if (!plan) return false
  const tier = Number(plan.ltd_tier)
  if (plan.plan_type === "ltd" && Number.isFinite(tier) && tier >= 4) return true
  return plan.subscription_status === "enterprise"
}

export async function hashApiKey(key: string): Promise<string> {
  const bytes = new TextEncoder().encode(key)
  const digest = await crypto.subtle.digest("SHA-256", bytes)
  return Array.from(new Uint8Array(digest))
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("")
}

export function createApiKeyMaterial(): { key: string; prefix: string } {
  const bytes = new Uint8Array(24)
  crypto.getRandomValues(bytes)
  const secret = Array.from(bytes).map((byte) => byte.toString(16).padStart(2, "0")).join("")
  const key = `rp_live_${secret}`
  return { key, prefix: key.slice(0, 16) }
}

export function readApiCredential(request: { headers: Headers }): string | null {
  const header = request.headers.get("authorization") || ""
  const bearer = header.match(/^Bearer\s+(\S+)$/i)
  if (bearer?.[1]) return bearer[1].trim()
  const alt = request.headers.get("x-api-key")
  return alt?.trim() || null
}

export function validateRepurposeInput(body: unknown): { content: string; platform: PublicPlatform } | string {
  if (!body || typeof body !== "object") return "Send JSON with content and platform."
  const record = body as { content?: unknown; platform?: unknown }
  if (typeof record.content !== "string") return "content must be text."
  const content = record.content.trim()
  if (content.length < 20) return "content must be at least 20 characters."
  if (content.length > 4000) return "content must be 4000 characters or fewer."
  const platform = typeof record.platform === "string" ? record.platform.trim().toLowerCase() : ""
  if (!PLATFORMS.includes(platform as PublicPlatform)) {
    return `platform must be one of: ${PLATFORMS.join(", ")}.`
  }
  return { content, platform: platform as PublicPlatform }
}

export function validateHooksInput(body: unknown): { topic: string } | string {
  if (!body || typeof body !== "object") return "Send JSON with topic."
  const topic = (body as { topic?: unknown }).topic
  if (typeof topic !== "string") return "topic must be text."
  const value = topic.trim()
  if (value.length < 2) return "topic must be at least 2 characters."
  if (value.length > 200) return "topic must be 200 characters or fewer."
  return { topic: value }
}

export function parseHookLines(text: string): string[] {
  return text
    .split("\n")
    .map((line) => line.replace(/^\s*(?:[-*]|\d+[.)])\s*/, "").trim())
    .filter((line) => line.length > 0)
    .slice(0, 5)
}
