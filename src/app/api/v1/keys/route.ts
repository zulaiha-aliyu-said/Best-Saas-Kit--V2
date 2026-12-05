import { auth } from "@/lib/auth"
import { apiJson, apiOptions } from "@/lib/public-api-http"
import { issueApiKey, readApiKeyStatus, revokeApiKeys } from "@/lib/public-api"
import { createApiKeyMaterial } from "@/lib/public-api-rules"

export const runtime = "edge"

export function OPTIONS() {
  return apiOptions()
}

export async function GET() {
  const session = await auth()
  if (!session?.user?.id) return apiJson({ error: "Unauthorized" }, 401)

  try {
    const status = await readApiKeyStatus(session.user.id)
    if (!status) return apiJson({ error: "Account not found." }, 404)
    return apiJson({
      allowed: status.allowed,
      limit: status.limit,
      calls: status.calls,
      remaining: Math.max(status.limit - status.calls, 0),
      credits: status.credits,
      prefix: status.prefix,
      createdAt: status.createdAt,
      currentTier: status.currentTier,
      requiredTier: 4,
    })
  } catch (error) {
    console.error("API key status failed:", error)
    return apiJson({ error: "Could not load API access." }, 500)
  }
}

export async function POST() {
  const session = await auth()
  if (!session?.user?.id) return apiJson({ error: "Unauthorized" }, 401)

  try {
    const status = await readApiKeyStatus(session.user.id)
    if (!status?.userId) return apiJson({ error: "Account not found." }, 404)
    if (!status.allowed) {
      return apiJson({
        error: "API access is included with Tier 4.",
        code: "TIER_RESTRICTED",
        requiredTier: 4,
      }, 403)
    }
    const material = createApiKeyMaterial()
    await issueApiKey(status.userId, material.key, material.prefix)
    return apiJson({
      key: material.key,
      prefix: material.prefix,
      message: "Copy this key now. It is stored only as a hash.",
    })
  } catch (error) {
    console.error("API key issue failed:", error)
    return apiJson({ error: "Could not create an API key." }, 500)
  }
}

export async function DELETE() {
  const session = await auth()
  if (!session?.user?.id) return apiJson({ error: "Unauthorized" }, 401)

  try {
    const status = await readApiKeyStatus(session.user.id)
    if (!status?.userId) return apiJson({ error: "Account not found." }, 404)
    await revokeApiKeys(status.userId)
    return apiJson({ success: true })
  } catch (error) {
    console.error("API key revoke failed:", error)
    return apiJson({ error: "Could not revoke the API key." }, 500)
  }
}
