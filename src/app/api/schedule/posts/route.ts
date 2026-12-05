import { NextRequest, NextResponse } from 'next/server'
import { auth } from '@/lib/auth'
import { getUserByGoogleId, pool } from '@/lib/database'
import {
  ensureScheduleWebhookTables,
  notifyEnabledWebhooks,
  saveScheduledPostForWebhooks,
} from '@/lib/schedule-webhooks'

export const runtime = 'edge'

export async function GET(request: NextRequest) {
  try {
    const session = await auth()
    if (!session?.user?.id) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    }

    const user = await getUserByGoogleId(session.user.id)
    if (!user) {
      return NextResponse.json({ error: 'User not found' }, { status: 400 })
    }

    await ensureScheduleWebhookTables()
    const { searchParams } = new URL(request.url)
    const platform = searchParams.get('platform')
    const status = searchParams.get('status')

    const clauses = ['user_id = $1']
    const values: Array<string> = [String(user.id)]

    if (platform && platform !== 'all') {
      values.push(platform)
      clauses.push(`platform = $${values.length}`)
    }
    if (status && status !== 'all') {
      values.push(status)
      clauses.push(`status = $${values.length}`)
    }

    const result = await pool.query(
      `SELECT *
       FROM scheduled_posts
       WHERE ${clauses.join(' AND ')}
       ORDER BY scheduled_time ASC`,
      values
    )

    return NextResponse.json({
      success: true,
      posts: result.rows,
      total: result.rows.length,
    })
  } catch (error) {
    console.error('Error fetching scheduled posts:', error)
    return NextResponse.json(
      { error: 'Failed to fetch scheduled posts' },
      { status: 500 }
    )
  }
}

export async function POST(req: NextRequest) {
  try {
    const session = await auth()
    if (!session?.user?.id) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    }

    const user = await getUserByGoogleId(session.user.id)
    if (!user) {
      return NextResponse.json({ error: 'User not found' }, { status: 400 })
    }

    const body = await req.json()
    const content = String(body.content || '').trim()
    const platform = String(body.platform || body.platforms?.[0] || '').trim()
    const scheduledAt = body.scheduledAt ? new Date(body.scheduledAt) : new Date()
    const mediaUrls = Array.isArray(body.mediaUrls) ? body.mediaUrls : []
    const hashtags = Array.isArray(body.hashtags) ? body.hashtags : []

    if (!content) {
      return NextResponse.json({ error: 'Content is required' }, { status: 400 })
    }
    if (!platform) {
      return NextResponse.json({ error: 'Platform is required' }, { status: 400 })
    }
    if (Number.isNaN(scheduledAt.getTime())) {
      return NextResponse.json({ error: 'Invalid schedule time' }, { status: 400 })
    }

    const saved = await saveScheduledPostForWebhooks({
      userId: String(user.id),
      platform,
      content,
      scheduledAt,
      mediaUrls,
      hashtags,
    })

    const webhook = await notifyEnabledWebhooks({
      userId: String(user.id),
      event: 'post.scheduled',
      post: {
        id: saved.id,
        content,
        platforms: [platform],
        scheduledAt: scheduledAt.toISOString(),
        mediaUrls,
        hashtags,
        status: 'scheduled',
      },
    })

    return NextResponse.json({
      success: true,
      post: {
        id: saved.id,
        platform,
        content,
        scheduledAt: scheduledAt.toISOString(),
        status: 'scheduled',
      },
      webhooks: webhook,
      message:
        webhook.sent > 0
          ? `Post scheduled and sent to ${webhook.sent} webhook${webhook.sent === 1 ? '' : 's'}`
          : 'Post scheduled. Connect Make or Zapier to auto-post.',
    })
  } catch (error) {
    console.error('Create scheduled post failed:', error)
    return NextResponse.json(
      { error: 'Failed to save scheduled post' },
      { status: 500 }
    )
  }
}
