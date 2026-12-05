import { generatePublicText, publicAiConfigured } from "@/lib/public-api-generate"
import { apiJson, apiOptions } from "@/lib/public-api-http"
import { readApiAccount, settleApiCall } from "@/lib/public-api"
import { HOOK_CREDIT_COST, parseHookLines, readApiCredential, validateHooksInput } from "@/lib/public-api-rules"

export const runtime = "edge"

export function OPTIONS() {
  return apiOptions()
}

export async function POST(request: Request) {
  const key = readApiCredential(request)
  if (!key) return apiJson({ error: "Send Authorization: Bearer <api key>." }, 401)

  let body: unknown
  try {
    body = await request.json()
  } catch {
    return apiJson({ error: "Send JSON with topic." }, 400)
  }
  const input = validateHooksInput(body)
  if (typeof input === "string") return apiJson({ error: input }, 400)

  try {
    const account = await readApiAccount(key)
    if (!account) return apiJson({ error: "API key is invalid." }, 401)
    if (!account.allowed) return apiJson({ error: "API access is included with Tier 4." }, 403)
    if (account.calls >= account.limit) {
      return apiJson({ error: "Monthly API limit reached.", calls: account.calls, limit: account.limit }, 429)
    }
    if (account.credits < HOOK_CREDIT_COST) {
      return apiJson({ error: "Not enough credits.", credits: account.credits, required: HOOK_CREDIT_COST }, 402)
    }
    if (!publicAiConfigured()) return apiJson({ error: "The writing service is unavailable." }, 503)

    const raw = await generatePublicText(
      "Write 5 short viral hooks for the topic. One hook per line. No numbering, no intro, no extra lines.",
      input.topic
    )
    const hooks = parseHookLines(raw)
    if (hooks.length === 0) return apiJson({ error: "Could not write hooks. No credits were used." }, 502)

    const settled = await settleApiCall(account.userId, "hooks", HOOK_CREDIT_COST)
    if (!settled) {
      return apiJson({ error: "API limit or credits changed before the hooks could be saved." }, 409)
    }
    return apiJson({
      topic: input.topic,
      hooks,
      credits: settled.credits,
      calls: settled.calls,
      limit: account.limit,
    })
  } catch (error) {
    console.error("Public hooks failed:", error)
    return apiJson({ error: "Could not write hooks. No credits were used." }, 502)
  }
}
