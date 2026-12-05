import { pool } from "@/lib/database"
import { getUserPlan } from "@/lib/feature-gate"
import {
  maskTeamEmail,
  normalizeTeamEmail,
  resolveInviteRole,
  roleLabel,
  teamAccessForPlan,
  type TeamAccessPolicy,
  type TeamRole,
} from "@/lib/team-access-rules"

export interface TeamInvite {
  id: string
  email: string
  role: TeamRole
  token: string
  expiresAt: string
  createdAt: string
}

export interface TeamMember {
  id: string
  email: string
  name: string | null
  role: TeamRole
  createdAt: string
}

export interface TeamMembership {
  id: string
  ownerId: string
  ownerEmail: string | null
  ownerName: string | null
  role: TeamRole
  createdAt: string
}

export interface TeamWorkspace {
  policy: TeamAccessPolicy
  currentTier: number
  used: number
  invites: TeamInvite[]
  members: TeamMember[]
  memberships: TeamMembership[]
}

type Failure = {
  ok: false
  status: number
  error: string
  code?: string
  currentTier?: number
  requiredTier?: number
  limit?: number
  current?: number
}

let tablesReady: Promise<void> | null = null

export function ensureTeamAccessTables(): Promise<void> {
  if (!tablesReady) {
    tablesReady = createTeamAccessTables().catch((error) => {
      tablesReady = null
      throw error
    })
  }
  return tablesReady
}

async function createTeamAccessTables(): Promise<void> {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS team_access_invites (
      id TEXT PRIMARY KEY,
      owner_id TEXT NOT NULL,
      owner_email TEXT,
      owner_name TEXT,
      invitee_email TEXT NOT NULL,
      role TEXT NOT NULL DEFAULT 'member',
      token TEXT NOT NULL UNIQUE,
      status TEXT NOT NULL DEFAULT 'pending',
      expires_at TIMESTAMPTZ NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      accepted_at TIMESTAMPTZ,
      UNIQUE (owner_id, invitee_email)
    )
  `)
  await pool.query(`
    CREATE TABLE IF NOT EXISTS team_access_members (
      id TEXT PRIMARY KEY,
      owner_id TEXT NOT NULL,
      owner_email TEXT,
      owner_name TEXT,
      member_user_id TEXT,
      member_email TEXT NOT NULL,
      member_name TEXT,
      role TEXT NOT NULL DEFAULT 'member',
      status TEXT NOT NULL DEFAULT 'active',
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      UNIQUE (owner_id, member_email)
    )
  `)
  await pool.query(`CREATE INDEX IF NOT EXISTS idx_team_access_invites_owner ON team_access_invites (owner_id)`)
  await pool.query(`CREATE INDEX IF NOT EXISTS idx_team_access_members_owner ON team_access_members (owner_id)`)
  await pool.query(`CREATE INDEX IF NOT EXISTS idx_team_access_members_user ON team_access_members (member_user_id)`)
  await pool.query(`CREATE INDEX IF NOT EXISTS idx_team_access_members_email ON team_access_members (member_email)`)
}

function newId(): string {
  return crypto.randomUUID()
}

function newToken(): string {
  const bytes = new Uint8Array(32)
  crypto.getRandomValues(bytes)
  return Array.from(bytes).map((byte) => byte.toString(16).padStart(2, "0")).join("")
}

async function countSeats(ownerId: string): Promise<number> {
  const result = await pool.query(
    `SELECT COUNT(*)::int AS count FROM (
       SELECT member_email AS email
       FROM team_access_members
       WHERE owner_id = $1 AND status = 'active'
       UNION
       SELECT invitee_email
       FROM team_access_invites
       WHERE owner_id = $1 AND status = 'pending' AND expires_at > NOW()
     ) seats`,
    [ownerId]
  )
  return Number(result.rows[0]?.count || 0)
}

async function emailHoldsSeat(ownerId: string, email: string): Promise<boolean> {
  const result = await pool.query(
    `SELECT 1
     FROM team_access_members
     WHERE owner_id = $1 AND member_email = $2 AND status = 'active'
     UNION
     SELECT 1
     FROM team_access_invites
     WHERE owner_id = $1 AND invitee_email = $2 AND status = 'pending' AND expires_at > NOW()
     LIMIT 1`,
    [ownerId, email]
  )
  return result.rows.length > 0
}

async function loadPolicy(userId: string): Promise<{ policy: TeamAccessPolicy; currentTier: number }> {
  const plan = await getUserPlan(userId)
  const policy = teamAccessForPlan(plan)
  const currentTier = plan?.plan_type === "ltd" ? Number(plan.ltd_tier || 0) : 0
  return { policy, currentTier }
}

export async function getTeamWorkspace(userId: string, email: string | null | undefined): Promise<TeamWorkspace> {
  await ensureTeamAccessTables()
  await pool.query(
    `UPDATE team_access_invites
     SET status = 'expired'
     WHERE owner_id = $1 AND status = 'pending' AND expires_at <= NOW()`,
    [userId]
  )

  const policyResult = await loadPolicy(userId)

  const [invites, members, memberships, used] = await Promise.all([
    pool.query(
      `SELECT id, invitee_email, role, token, expires_at, created_at
       FROM team_access_invites
       WHERE owner_id = $1 AND status = 'pending' AND expires_at > NOW()
       ORDER BY created_at DESC`,
      [userId]
    ),
    pool.query(
      `SELECT id, member_email, member_name, role, created_at
       FROM team_access_members
       WHERE owner_id = $1 AND status = 'active'
       ORDER BY created_at DESC`,
      [userId]
    ),
    pool.query(
      `SELECT id, owner_id, owner_email, owner_name, role, created_at
       FROM team_access_members
       WHERE status = 'active'
         AND (member_user_id = $1 OR ($2 <> '' AND lower(member_email) = lower($2)))
       ORDER BY created_at DESC`,
      [userId, email || ""]
    ),
    countSeats(userId),
  ])

  return {
    policy: policyResult.policy,
    currentTier: policyResult.currentTier,
    used,
    invites: invites.rows.map((row) => ({
      id: row.id,
      email: row.invitee_email,
      role: row.role,
      token: row.token,
      expiresAt: new Date(row.expires_at).toISOString(),
      createdAt: new Date(row.created_at).toISOString(),
    })),
    members: members.rows.map((row) => ({
      id: row.id,
      email: row.member_email,
      name: row.member_name,
      role: row.role,
      createdAt: new Date(row.created_at).toISOString(),
    })),
    memberships: memberships.rows.map((row) => ({
      id: row.id,
      ownerId: row.owner_id,
      ownerEmail: row.owner_email,
      ownerName: row.owner_name,
      role: row.role,
      createdAt: new Date(row.created_at).toISOString(),
    })),
  }
}

export async function getTeamAccessNotice(userId: string, email: string | null | undefined): Promise<string | null> {
  await ensureTeamAccessTables()
  const result = await pool.query(
    `SELECT owner_name, owner_email, role
     FROM team_access_members
     WHERE status = 'active'
       AND (member_user_id = $1 OR ($2 <> '' AND lower(member_email) = lower($2)))
     ORDER BY created_at DESC
     LIMIT 1`,
    [userId, email || ""]
  )
  const row = result.rows[0]
  if (!row) return null
  const who = row.owner_name || row.owner_email || "your team"
  return `Team access: you belong to ${who}'s workspace as ${roleLabel(row.role)}.`
}

export async function createTeamInvite(input: {
  ownerId: string
  ownerEmail?: string | null
  ownerName?: string | null
  email: unknown
  role?: unknown
}): Promise<{ ok: true; token: string; expiresAt: string; role: TeamRole } | Failure> {
  await ensureTeamAccessTables()
  const { policy, currentTier } = await loadPolicy(input.ownerId)
  if (!policy.allowed) {
    return {
      ok: false,
      status: 403,
      error: "Team access is included with Tier 3 and above.",
      code: "TIER_RESTRICTED",
      currentTier,
      requiredTier: policy.requiredTier,
    }
  }

  const email = normalizeTeamEmail(input.email)
  if (!email) {
    return { ok: false, status: 400, error: "Enter a valid email address." }
  }
  if (input.ownerEmail && email === input.ownerEmail.trim().toLowerCase()) {
    return { ok: false, status: 400, error: "You are already on this team." }
  }

  const role = resolveInviteRole(input.role, policy.roles)
  if (!role) {
    return { ok: false, status: 400, error: "Choose Admin, Member, or Viewer." }
  }

  const holdsSeat = await emailHoldsSeat(input.ownerId, email)
  const used = await countSeats(input.ownerId)
  if (!holdsSeat && used >= policy.limit) {
    return {
      ok: false,
      status: 429,
      error: `This plan includes ${policy.limit} team ${policy.limit === 1 ? "seat" : "seats"}.`,
      code: "LIMIT_EXCEEDED",
      limit: policy.limit,
      current: used,
    }
  }

  const token = newToken()
  const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000)
  await pool.query(
    `INSERT INTO team_access_invites (
       id, owner_id, owner_email, owner_name, invitee_email, role, token, status, expires_at
     ) VALUES ($1, $2, $3, $4, $5, $6, $7, 'pending', $8)
     ON CONFLICT (owner_id, invitee_email)
     DO UPDATE SET
       owner_email = COALESCE(EXCLUDED.owner_email, team_access_invites.owner_email),
       owner_name = COALESCE(EXCLUDED.owner_name, team_access_invites.owner_name),
       role = EXCLUDED.role,
       token = EXCLUDED.token,
       status = 'pending',
       expires_at = EXCLUDED.expires_at,
       accepted_at = NULL,
       created_at = NOW()`,
    [
      newId(),
      input.ownerId,
      input.ownerEmail || null,
      input.ownerName || null,
      email,
      role,
      token,
      expiresAt.toISOString(),
    ]
  )

  return { ok: true, token, expiresAt: expiresAt.toISOString(), role }
}

export async function revokeTeamInvite(ownerId: string, inviteId: string): Promise<{ ok: true } | Failure> {
  await ensureTeamAccessTables()
  const result = await pool.query(
    `UPDATE team_access_invites
     SET status = 'revoked'
     WHERE id = $1 AND owner_id = $2 AND status = 'pending'`,
    [inviteId, ownerId]
  )
  if ((result.rowCount || 0) === 0) {
    return { ok: false, status: 404, error: "Invitation not found." }
  }
  return { ok: true }
}

export async function removeTeamMember(ownerId: string, memberId: string): Promise<{ ok: true } | Failure> {
  await ensureTeamAccessTables()
  const result = await pool.query(
    `UPDATE team_access_members
     SET status = 'removed'
     WHERE id = $1 AND owner_id = $2 AND status = 'active'`,
    [memberId, ownerId]
  )
  if ((result.rowCount || 0) === 0) {
    return { ok: false, status: 404, error: "Team member not found." }
  }
  return { ok: true }
}

export async function acceptTeamInvite(input: {
  token: string
  userId: string
  email?: string | null
  name?: string | null
}): Promise<{ ok: true; ownerName: string | null; ownerEmail: string | null; role: TeamRole } | Failure> {
  await ensureTeamAccessTables()
  const email = normalizeTeamEmail(input.email)
  if (!email) {
    return { ok: false, status: 400, error: "Your account needs an email address before you can join a team." }
  }

  const inviteResult = await pool.query(
    `SELECT id, owner_id, owner_email, owner_name, invitee_email, role, status, expires_at
     FROM team_access_invites
     WHERE token = $1`,
    [input.token]
  )
  const invite = inviteResult.rows[0]
  if (!invite || invite.status === "revoked" || invite.status === "expired") {
    return { ok: false, status: 404, error: "This invitation is no longer valid." }
  }
  if (new Date(invite.expires_at).getTime() <= Date.now()) {
    await pool.query(`UPDATE team_access_invites SET status = 'expired' WHERE id = $1`, [invite.id])
    return { ok: false, status: 404, error: "This invitation has expired." }
  }
  if (invite.status === "accepted") {
    return { ok: false, status: 409, error: "This invitation has already been used." }
  }
  if (invite.invitee_email !== email) {
    return {
      ok: false,
      status: 403,
      error: `Sign in with ${maskTeamEmail(invite.invitee_email)} to accept this invitation.`,
    }
  }
  if (invite.owner_id === input.userId) {
    return { ok: false, status: 400, error: "You cannot join your own team." }
  }

  await pool.query(
    `INSERT INTO team_access_members (
       id, owner_id, owner_email, owner_name, member_user_id, member_email, member_name, role, status
     ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 'active')
     ON CONFLICT (owner_id, member_email)
     DO UPDATE SET
       member_user_id = EXCLUDED.member_user_id,
       member_name = EXCLUDED.member_name,
       owner_email = EXCLUDED.owner_email,
       owner_name = EXCLUDED.owner_name,
       role = EXCLUDED.role,
       status = 'active'`,
    [
      newId(),
      invite.owner_id,
      invite.owner_email,
      invite.owner_name,
      input.userId,
      email,
      input.name || null,
      invite.role,
    ]
  )
  await pool.query(
    `UPDATE team_access_invites
     SET status = 'accepted', accepted_at = NOW()
     WHERE id = $1`,
    [invite.id]
  )

  return {
    ok: true,
    ownerName: invite.owner_name,
    ownerEmail: invite.owner_email,
    role: invite.role,
  }
}
