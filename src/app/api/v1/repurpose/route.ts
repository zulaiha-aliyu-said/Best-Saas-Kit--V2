import { generatePublicText, publicAiConfigured } from "@/lib/public-api-generate"
import { apiJson, apiOptions } from "@/lib/public-api-http"
import { readApiAccount, settleApiCall } from "@/lib/public-api"
import { readApiCredential, REPURPOSE_CREDIT_COST, validateRepurposeInput } from "@/lib/public-api-rules"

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
    return apiJson({ error: "Send JSON with content and platform." }, 400)
  }
  const input = validateRepurposeInput(body)
  if (typeof input === "string") return apiJson({ error: input }, 400)

  try {
    const account = await readApiAccount(key)
    if (!account) return apiJson({ error: "API key is invalid." }, 401)
    if (!account.allowed) return apiJson({ error: "API access is included with Tier 4." }, 403)
    if (account.calls >= account.limit) {
      return apiJson({ error: "Monthly API limit reached.", calls: account.calls, limit: account.limit }, 429)
    }
    if (account.credits < REPURPOSE_CREDIT_COST) {
      return apiJson({ error: "Not enough credits.", credits: account.credits, required: REPURPOSE_CREDIT_COST }, 402)
    }
    if (!publicAiConfigured()) return apiJson({ error: "The writing service is unavailable." }, 503)

    const text = await generatePublicText(
      "Rewrite the user's source into one post for the requested platform. Return only the post. No title, no quotes, no explanation.",
      `Platform: ${input.platform}\n\nSource:\n${input.content}`
    )
    const settled = await settleApiCall(account.userId, "repurpose", REPURPOSE_CREDIT_COST)
    if (!settled) {
      return apiJson({ error: "API limit or credits changed before the post could be saved." }, 409)
    }
    return apiJson({
      platform: input.platform,
      text,
      credits: settled.credits,
      calls: settled.calls,
      limit: account.limit,
    })
  } catch (error) {
    console.error("Public repurpose failed:", error)
    return apiJson({ error: "Could not write the post. No credits were used." }, 502)
  }
}
