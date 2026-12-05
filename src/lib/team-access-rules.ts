export type TeamRole = "admin" | "member" | "viewer"

export interface TeamAccessPolicy {
  allowed: boolean
  limit: number
  roles: boolean
  requiredTier: 3
}

const ROLES: TeamRole[] = ["admin", "member", "viewer"]

export function teamAccessForPlan(plan: {
  plan_type?: string | null
  ltd_tier?: number | string | null
  subscription_status?: string | null
} | null): TeamAccessPolicy {
  const denied: TeamAccessPolicy = { allowed: false, limit: 0, roles: false, requiredTier: 3 }
  if (!plan) return denied

  const tier = Number(plan.ltd_tier)
  if (plan.plan_type === "ltd" && Number.isFinite(tier)) {
    if (tier >= 4) return { allowed: true, limit: 3, roles: true, requiredTier: 3 }
    if (tier >= 3) return { allowed: true, limit: 1, roles: false, requiredTier: 3 }
    return denied
  }

  if (plan.subscription_status === "enterprise") {
    return { allowed: true, limit: 3, roles: true, requiredTier: 3 }
  }

  return denied
}

export function normalizeTeamEmail(email: unknown): string | null {
  if (typeof email !== "string") return null
  const value = email.trim().toLowerCase()
  if (value.length < 3 || value.length > 255) return null
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)) return null
  return value
}

export function resolveInviteRole(requested: unknown, rolesEnabled: boolean): TeamRole | null {
  if (!rolesEnabled || requested == null || requested === "") return "member"
  if (typeof requested !== "string") return null
  const role = requested.trim().toLowerCase()
  return ROLES.includes(role as TeamRole) ? (role as TeamRole) : null
}

export function maskTeamEmail(email: string): string {
  const [name, domain] = email.split("@")
  if (!name || !domain) return "the invited email"
  return `${name.slice(0, 1)}***@${domain}`
}

export function roleLabel(role: string): string {
  if (role === "admin") return "Admin"
  if (role === "viewer") return "Viewer"
  return "Member"
}

export function rolePermissions(role: string): string {
  if (role === "admin") return "Can generate, schedule, view analytics, and invite teammates"
  if (role === "viewer") return "Can view analytics"
  return "Can generate, schedule, and view analytics"
}
