import { apiJson, apiOptions } from "@/lib/public-api-http"
import { readApiAccount } from "@/lib/public-api"
import { readApiCredential } from "@/lib/public-api-rules"

export const runtime = "edge"

export function OPTIONS() {
  return apiOptions()
}

export async function GET(request: Request) {
  const key = readApiCredential(request)
  if (!key) return apiJson({ error: "Send Authorization: Bearer <api key>." }, 401)

  try {
    const account = await readApiAccount(key)
    if (!account) return apiJson({ error: "API key is invalid." }, 401)
    if (!account.allowed) return apiJson({ error: "API access is included with Tier 4." }, 403)
    return apiJson({
      calls: account.calls,
      limit: account.limit,
      remaining: Math.max(account.limit - account.calls, 0),
      credits: account.credits,
    })
  } catch (error) {
    console.error("API usage lookup failed:", error)
    return apiJson({ error: "Could not read API usage." }, 500)
  }
}
