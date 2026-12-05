import { pool } from '@/lib/database'

export type ScheduleWebhookProvider = 'make' | 'zapier'

export interface ScheduleWebhookIntegration {
  id: string
  user_id: string
  provider: ScheduleWebhookProvider
  webhook_url: string
  signing_secret: string | null
  enabled: boolean
  last_tested_at: string | null
  last_success_at: string | null
  last_error: string | null
  created_at: string
  updated_at: string
}

export interface ScheduleWebhookPublic {
  id: string
  provider: ScheduleWebhookProvider
  webhookUrlMasked: string
  hasSigningSecret: boolean
  enabled: boolean
  lastTestedAt: string | null
  lastSuccessAt: string | null
  lastError: string | null
  updatedAt: string
}

export interface ScheduledPostPayload {
  id: string
  content: string
  platforms: string[]
  scheduledAt: string
  mediaUrls?: string[]
  hashtags?: string[]
  status?: string
}

let ensured = false

export async function ensureScheduleWebhookTables(): Promise<void> {
  if (ensured) return
  const client = await pool.connect()
  try {
    await client.query(`
      CREATE TABLE IF NOT EXISTS schedule_webhook_integrations (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        user_id VARCHAR(255) NOT NULL,
        provider VARCHAR(20) NOT NULL CHECK (provider IN ('make', 'zapier')),
        webhook_url TEXT NOT NULL,
        signing_secret TEXT,
        enabled BOOLEAN NOT NULL DEFAULT TRUE,
        last_tested_at TIMESTAMP WITH TIME ZONE,
        last_success_at TIMESTAMP WITH TIME ZONE,
        last_error TEXT,
        created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
        updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
        UNIQUE (user_id, provider)
      )
    `)
    await client.query(`
      CREATE TABLE IF NOT EXISTS scheduled_posts (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        user_id VARCHAR(255) NOT NULL,
        account_id VARCHAR(255) NOT NULL DEFAULT 'manual',
        platform VARCHAR(50) NOT NULL,
        content TEXT NOT NULL,
        scheduled_time TIMESTAMP WITH TIME ZONE NOT NULL,
        media JSONB DEFAULT '[]'::jsonb,
        hashtags TEXT[] DEFAULT ARRAY[]::TEXT[],
        options JSONB DEFAULT '{}'::jsonb,
        status VARCHAR(50) DEFAULT 'scheduled',
        posted_at TIMESTAMP WITH TIME ZONE,
        error_message TEXT,
        delivery_channel VARCHAR(40) DEFAULT 'local',
        webhook_dispatched_at TIMESTAMP WITH TIME ZONE,
        webhook_last_error TEXT,
        created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
        updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
      )
    `)
    await client.query(`
      ALTER TABLE scheduled_posts
        ADD COLUMN IF NOT EXISTS delivery_channel VARCHAR(40) DEFAULT 'local',
        ADD COLUMN IF NOT EXISTS webhook_dispatched_at TIMESTAMP WITH TIME ZONE,
        ADD COLUMN IF NOT EXISTS webhook_last_error TEXT
    `)
    ensured = true
  } finally {
    client.release()
  }
}

export function maskWebhookUrl(url: string): string {
  try {
    const parsed = new URL(url)
    const path = parsed.pathname
    const tail = path.length > 8 ? path.slice(-6) : path
    return `${parsed.protocol}//${parsed.host}/…${tail}`
  } catch {
    return '••••••••'
  }
}

export function toPublicWebhook(row: ScheduleWebhookIntegration): ScheduleWebhookPublic {
  return {
    id: row.id,
    provider: row.provider,
    webhookUrlMasked: maskWebhookUrl(row.webhook_url),
    hasSigningSecret: Boolean(row.signing_secret),
    enabled: row.enabled,
    lastTestedAt: row.last_tested_at,
    lastSuccessAt: row.last_success_at,
    lastError: row.last_error,
    updatedAt: row.updated_at,
  }
}

export function assertWebhookUrl(url: string): string {
  const trimmed = url.trim()
  let parsed: URL
  try {
    parsed = new URL(trimmed)
  } catch {
    throw new Error('Enter a valid webhook URL from Make or Zapier')
  }
  if (parsed.protocol !== 'https:') {
    throw new Error('Webhook URL must use HTTPS')
  }
  const host = parsed.hostname.toLowerCase()
  if (host === 'localhost' || host === '127.0.0.1' || host.endsWith('.local')) {
    throw new Error('Local webhook URLs are not allowed')
  }
  return trimmed
}

async function signBody(body: string, secret: string): Promise<string> {
  const key = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  )
  const signature = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(body))
  return Array.from(new Uint8Array(signature))
    .map((byte) => byte.toString(16).padStart(2, '0'))
    .join('')
}

export async function listScheduleWebhooks(userId: string): Promise<ScheduleWebhookPublic[]> {
  await ensureScheduleWebhookTables()
  const result = await pool.query(
    `SELECT * FROM schedule_webhook_integrations
     WHERE user_id = $1
     ORDER BY provider ASC`,
    [userId]
  )
  return result.rows.map((row) => toPublicWebhook(row as ScheduleWebhookIntegration))
}

export async function upsertScheduleWebhook(params: {
  userId: string
  provider: ScheduleWebhookProvider
  webhookUrl: string
  signingSecret?: string | null
  enabled?: boolean
}): Promise<ScheduleWebhookPublic> {
  await ensureScheduleWebhookTables()
  const webhookUrl = assertWebhookUrl(params.webhookUrl)
  const signingSecret =
    typeof params.signingSecret === 'string' && params.signingSecret.trim()
      ? params.signingSecret.trim()
      : null
  const enabled = params.enabled !== false

  const result = await pool.query(
    `INSERT INTO schedule_webhook_integrations (
       user_id, provider, webhook_url, signing_secret, enabled, updated_at
     ) VALUES ($1, $2, $3, $4, $5, NOW())
     ON CONFLICT (user_id, provider)
     DO UPDATE SET
       webhook_url = EXCLUDED.webhook_url,
       signing_secret = COALESCE(EXCLUDED.signing_secret, schedule_webhook_integrations.signing_secret),
       enabled = EXCLUDED.enabled,
       last_error = NULL,
       updated_at = NOW()
     RETURNING *`,
    [params.userId, params.provider, webhookUrl, signingSecret, enabled]
  )

  return toPublicWebhook(result.rows[0] as ScheduleWebhookIntegration)
}

export async function deleteScheduleWebhook(
  userId: string,
  provider: ScheduleWebhookProvider
): Promise<boolean> {
  await ensureScheduleWebhookTables()
  const result = await pool.query(
    `DELETE FROM schedule_webhook_integrations
     WHERE user_id = $1 AND provider = $2`,
    [userId, provider]
  )
  return (result.rowCount ?? 0) > 0
}

export async function deliverScheduleWebhook(params: {
  integration: ScheduleWebhookIntegration
  event: 'post.scheduled' | 'post.due' | 'post.test'
  post: ScheduledPostPayload
}): Promise<{ ok: boolean; status: number; error?: string }> {
  const body = JSON.stringify({
    event: params.event,
    provider: params.integration.provider,
    deliveredAt: new Date().toISOString(),
    post: params.post,
  })

  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    'User-Agent': 'Repurposely-ScheduleWebhook/1.0',
    'X-Repurposely-Event': params.event,
    'X-Repurposely-Provider': params.integration.provider,
  }

  if (params.integration.signing_secret) {
    headers['X-Repurposely-Signature'] = await signBody(
      body,
      params.integration.signing_secret
    )
  }

  try {
    const response = await fetch(params.integration.webhook_url, {
      method: 'POST',
      headers,
      body,
    })

    if (!response.ok) {
      const text = await response.text().catch(() => '')
      return {
        ok: false,
        status: response.status,
        error: text.slice(0, 300) || `Webhook returned ${response.status}`,
      }
    }

    return { ok: true, status: response.status }
  } catch (error) {
    return {
      ok: false,
      status: 0,
      error: error instanceof Error ? error.message : 'Webhook request failed',
    }
  }
}

export async function testScheduleWebhook(
  userId: string,
  provider: ScheduleWebhookProvider
): Promise<{ ok: boolean; error?: string }> {
  await ensureScheduleWebhookTables()
  const result = await pool.query(
    `SELECT * FROM schedule_webhook_integrations
     WHERE user_id = $1 AND provider = $2`,
    [userId, provider]
  )
  const integration = result.rows[0] as ScheduleWebhookIntegration | undefined
  if (!integration) {
    return { ok: false, error: 'Save a webhook URL first' }
  }

  const delivery = await deliverScheduleWebhook({
    integration,
    event: 'post.test',
    post: {
      id: 'test-post',
      content: 'Repurposely test post from the scheduler. Safe to ignore.',
      platforms: ['twitter'],
      scheduledAt: new Date().toISOString(),
      mediaUrls: [],
      hashtags: ['repurposely'],
      status: 'test',
    },
  })

  if (delivery.ok) {
    await pool.query(
      `UPDATE schedule_webhook_integrations
       SET last_tested_at = NOW(),
           last_success_at = NOW(),
           last_error = NULL,
           updated_at = NOW()
       WHERE id = $1`,
      [integration.id]
    )
    return { ok: true }
  }

  await pool.query(
    `UPDATE schedule_webhook_integrations
     SET last_tested_at = NOW(),
         last_error = $2,
         updated_at = NOW()
     WHERE id = $1`,
    [integration.id, delivery.error || 'Test failed']
  )
  return { ok: false, error: delivery.error || 'Test failed' }
}

export async function notifyEnabledWebhooks(params: {
  userId: string
  event: 'post.scheduled' | 'post.due'
  post: ScheduledPostPayload
}): Promise<{ sent: number; failed: number }> {
  await ensureScheduleWebhookTables()
  const result = await pool.query(
    `SELECT * FROM schedule_webhook_integrations
     WHERE user_id = $1 AND enabled = TRUE`,
    [params.userId]
  )

  let sent = 0
  let failed = 0

  for (const row of result.rows as ScheduleWebhookIntegration[]) {
    const delivery = await deliverScheduleWebhook({
      integration: row,
      event: params.event,
      post: params.post,
    })

    if (delivery.ok) {
      sent += 1
      await pool.query(
        `UPDATE schedule_webhook_integrations
         SET last_success_at = NOW(), last_error = NULL, updated_at = NOW()
         WHERE id = $1`,
        [row.id]
      )
    } else {
      failed += 1
      await pool.query(
        `UPDATE schedule_webhook_integrations
         SET last_error = $2, updated_at = NOW()
         WHERE id = $1`,
        [row.id, delivery.error || 'Delivery failed']
      )
    }
  }

  return { sent, failed }
}

export async function saveScheduledPostForWebhooks(params: {
  userId: string
  platform: string
  content: string
  scheduledAt: Date
  mediaUrls?: string[]
  hashtags?: string[]
}): Promise<{ id: string }> {
  await ensureScheduleWebhookTables()
  const result = await pool.query(
    `INSERT INTO scheduled_posts (
       user_id, account_id, platform, content, scheduled_time,
       media, hashtags, options, status, delivery_channel
     ) VALUES ($1, 'manual', $2, $3, $4, $5::jsonb, $6, $7::jsonb, 'scheduled', 'webhook')
     RETURNING id`,
    [
      params.userId,
      params.platform,
      params.content,
      params.scheduledAt.toISOString(),
      JSON.stringify(params.mediaUrls || []),
      params.hashtags || [],
      JSON.stringify({ source: 'dashboard-schedule' }),
    ]
  )
  return { id: result.rows[0].id as string }
}

export async function dispatchDueScheduledPosts(limit = 50): Promise<{
  processed: number
  sent: number
  failed: number
}> {
  await ensureScheduleWebhookTables()
  const due = await pool.query(
    `SELECT *
     FROM scheduled_posts
     WHERE status = 'scheduled'
       AND scheduled_time <= NOW()
       AND webhook_dispatched_at IS NULL
       AND delivery_channel IN ('webhook', 'local')
     ORDER BY scheduled_time ASC
     LIMIT $1`,
    [limit]
  )

  let processed = 0
  let sent = 0
  let failed = 0

  for (const row of due.rows) {
    processed += 1
    const platforms = String(row.platform || 'twitter')
      .split(',')
      .map((value: string) => value.trim())
      .filter(Boolean)

    const result = await notifyEnabledWebhooks({
      userId: row.user_id,
      event: 'post.due',
      post: {
        id: row.id,
        content: row.content,
        platforms,
        scheduledAt: new Date(row.scheduled_time).toISOString(),
        mediaUrls: Array.isArray(row.media) ? row.media : [],
        hashtags: Array.isArray(row.hashtags) ? row.hashtags : [],
        status: 'due',
      },
    })

    if (result.sent > 0) {
      sent += result.sent
      await pool.query(
        `UPDATE scheduled_posts
         SET webhook_dispatched_at = NOW(),
             status = 'posted',
             posted_at = NOW(),
             webhook_last_error = NULL,
             updated_at = NOW()
         WHERE id = $1`,
        [row.id]
      )
    } else if (result.failed > 0) {
      failed += result.failed
      await pool.query(
        `UPDATE scheduled_posts
         SET webhook_last_error = 'Webhook delivery failed',
             status = 'failed',
             error_message = 'Webhook delivery failed',
             updated_at = NOW()
         WHERE id = $1`,
        [row.id]
      )
    } else {
      // No webhook configured; leave for local / Ayrshare handling.
      await pool.query(
        `UPDATE scheduled_posts
         SET webhook_dispatched_at = NOW(),
             webhook_last_error = 'No enabled Make/Zapier webhook',
             updated_at = NOW()
         WHERE id = $1`,
        [row.id]
      )
    }
  }

  return { processed, sent, failed }
}
