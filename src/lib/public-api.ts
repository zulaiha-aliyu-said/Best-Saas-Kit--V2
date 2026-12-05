import { pool } from "@/lib/database"
import { API_MONTHLY_LIMIT, apiAccessAllowed, hashApiKey, monthKey } from "@/lib/public-api-rules"

export interface ApiAccount {
  userId: string
  credits: number
  calls: number
  limit: number
  allowed: boolean
  planType: string | null
  ltdTier: number | null
}

let tablesReady: Promise<void> | null = null

export function ensurePublicApiTables(): Promise<void> {
  if (!tablesReady) {
    tablesReady = createPublicApiTables().catch((error) => {
      tablesReady = null
      throw error
    })
  }
  return tablesReady
}

async function createPublicApiTables(): Promise<void> {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS user_api_keys (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      key_hash TEXT NOT NULL UNIQUE,
      key_prefix TEXT NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      revoked_at TIMESTAMPTZ
    )
  `)
  await pool.query(`
    CREATE INDEX IF NOT EXISTS idx_user_api_keys_active_hash
    ON user_api_keys (key_hash)
    WHERE revoked_at IS NULL
  `)
  await pool.query(`
    CREATE TABLE IF NOT EXISTS api_usage (
      id BIGSERIAL PRIMARY KEY,
      user_id TEXT NOT NULL,
      month_year TEXT NOT NULL,
      api_calls INTEGER NOT NULL DEFAULT 0,
      endpoints JSONB NOT NULL DEFAULT '{}'::jsonb,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      UNIQUE (user_id, month_year)
    )
  `)
}

function asNumber(value: unknown): number {
  const number = Number(value)
  return Number.isFinite(number) ? number : 0
}

export async function readApiAccount(key: string): Promise<ApiAccount | null> {
  await ensurePublicApiTables()
  const keyHash = await hashApiKey(key)
  const result = await pool.query(
    `SELECT u.id, u.credits, u.plan_type, u.ltd_tier, u.subscription_status,
            COALESCE(a.api_calls, 0) AS api_calls
     FROM user_api_keys k
     JOIN users u ON u.id = k.user_id
     LEFT JOIN api_usage a ON a.user_id = u.id AND a.month_year = $2
     WHERE k.key_hash = $1 AND k.revoked_at IS NULL
     LIMIT 1`,
    [keyHash, monthKey()]
  )
  const row = result.rows[0]
  if (!row) return null
  return {
    userId: String(row.id),
    credits: asNumber(row.credits),
    calls: asNumber(row.api_calls),
    limit: API_MONTHLY_LIMIT,
    allowed: apiAccessAllowed({
      plan_type: row.plan_type,
      ltd_tier: row.ltd_tier,
      subscription_status: row.subscription_status,
    }),
    planType: row.plan_type,
    ltdTier: row.ltd_tier == null ? null : asNumber(row.ltd_tier),
  }
}

export async function settleApiCall(
  userId: string,
  endpoint: string,
  creditCost: number
): Promise<{ credits: number; calls: number } | null> {
  await ensurePublicApiTables()
  const result = await pool.query(
    `WITH gate AS (
       SELECT id
       FROM users
       WHERE id = $1
         AND credits >= $4
         AND COALESCE((
           SELECT api_calls FROM api_usage
           WHERE user_id = $1 AND month_year = $2
         ), 0) < $5
     ),
     bumped AS (
       INSERT INTO api_usage (user_id, month_year, api_calls, endpoints)
       SELECT id, $2, 1, jsonb_build_object($3::text, 1)
       FROM gate
       ON CONFLICT (user_id, month_year)
       DO UPDATE SET
         api_calls = api_usage.api_calls + 1,
         endpoints = COALESCE(api_usage.endpoints, '{}'::jsonb) || jsonb_build_object(
           $3::text,
           COALESCE((api_usage.endpoints->>$3::text)::int, 0) + 1
         ),
         updated_at = NOW()
       WHERE api_usage.api_calls < $5
       RETURNING api_calls, user_id
     ),
     charged AS (
       UPDATE users
       SET credits = credits - $4, updated_at = NOW()
       WHERE id = (SELECT user_id FROM bumped)
         AND credits >= $4
       RETURNING credits
     )
     SELECT
       (SELECT api_calls FROM bumped) AS api_calls,
       (SELECT credits FROM charged) AS credits`,
    [userId, monthKey(), endpoint, creditCost, API_MONTHLY_LIMIT]
  )
  const row = result.rows[0]
  if (!row || row.api_calls == null || row.credits == null) return null
  return { credits: asNumber(row.credits), calls: asNumber(row.api_calls) }
}

export interface ApiKeyStatus {
  allowed: boolean
  limit: number
  calls: number
  credits: number
  prefix: string | null
  createdAt: string | null
  userId: string | null
  currentTier: number
}

export async function readApiKeyStatus(sessionUserId: string): Promise<ApiKeyStatus | null> {
  await ensurePublicApiTables()
  const result = await pool.query(
    `SELECT u.id, u.credits, u.plan_type, u.ltd_tier, u.subscription_status,
            k.key_prefix, k.created_at,
            COALESCE(a.api_calls, 0) AS api_calls
     FROM users u
     LEFT JOIN user_api_keys k ON k.user_id = u.id AND k.revoked_at IS NULL
     LEFT JOIN api_usage a ON a.user_id = u.id AND a.month_year = $2
     WHERE u.id = $1 OR u.google_id = $1
     ORDER BY k.created_at DESC NULLS LAST
     LIMIT 1`,
    [sessionUserId, monthKey()]
  )
  const row = result.rows[0]
  if (!row) return null
  return {
    allowed: apiAccessAllowed({
      plan_type: row.plan_type,
      ltd_tier: row.ltd_tier,
      subscription_status: row.subscription_status,
    }),
    limit: API_MONTHLY_LIMIT,
    calls: asNumber(row.api_calls),
    credits: asNumber(row.credits),
    prefix: row.key_prefix || null,
    createdAt: row.created_at ? new Date(row.created_at).toISOString() : null,
    userId: String(row.id),
    currentTier: row.plan_type === "ltd" ? asNumber(row.ltd_tier) : 0,
  }
}

export async function issueApiKey(userId: string, key: string, prefix: string): Promise<void> {
  await ensurePublicApiTables()
  const keyHash = await hashApiKey(key)
  await pool.query(
    `WITH revoked AS (
       UPDATE user_api_keys
       SET revoked_at = NOW()
       WHERE user_id = $1 AND revoked_at IS NULL
       RETURNING id
     )
     INSERT INTO user_api_keys (id, user_id, key_hash, key_prefix)
     SELECT $2, $1, $3, $4
     WHERE (SELECT COUNT(*) FROM revoked) >= 0`,
    [userId, crypto.randomUUID(), keyHash, prefix]
  )
}

export async function revokeApiKeys(userId: string): Promise<void> {
  await ensurePublicApiTables()
  await pool.query(
    `UPDATE user_api_keys SET revoked_at = NOW() WHERE user_id = $1 AND revoked_at IS NULL`,
    [userId]
  )
}
