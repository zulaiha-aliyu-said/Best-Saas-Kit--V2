import { NextRequest, NextResponse } from 'next/server'
import { auth } from '@/lib/auth'
import { getUserByGoogleId } from '@/lib/database'
import {
  deleteScheduleWebhook,
  listScheduleWebhooks,
  upsertScheduleWebhook,
  type ScheduleWebhookProvider,
} from '@/lib/schedule-webhooks'

export const runtime = 'edge'

const PROVIDERS = new Set(['make', 'zapier'])

async function requireUserId() {
  const session = await auth()
  if (!session?.user?.id) return null
  const user = await getUserByGoogleId(session.user.id)
  if (!user) return null
  return String(user.id)
}

export async function GET() {
  try {
    const userId = await requireUserId()
    if (!userId) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    }

    const integrations = await listScheduleWebhooks(userId)
    return NextResponse.json({ success: true, integrations })
  } catch (error) {
    console.error('List schedule webhooks failed:', error)
    return NextResponse.json(
      { error: 'Failed to load webhook connections' },
      { status: 500 }
    )
  }
}

export async function PUT(req: NextRequest) {
  try {
    const userId = await requireUserId()
    if (!userId) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    }

    const body = await req.json()
    const provider = String(body.provider || '').toLowerCase()
    if (!PROVIDERS.has(provider)) {
      return NextResponse.json(
        { error: 'Provider must be make or zapier' },
        { status: 400 }
      )
    }

    if (!body.webhookUrl || typeof body.webhookUrl !== 'string') {
      return NextResponse.json(
        { error: 'Webhook URL is required' },
        { status: 400 }
      )
    }

    const integration = await upsertScheduleWebhook({
      userId,
      provider: provider as ScheduleWebhookProvider,
      webhookUrl: body.webhookUrl,
      signingSecret: body.signingSecret ?? null,
      enabled: body.enabled !== false,
    })

    return NextResponse.json({
      success: true,
      integration,
      message: `${provider === 'make' ? 'Make' : 'Zapier'} webhook saved`,
    })
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Failed to save webhook'
    const status = message.includes('HTTPS') || message.includes('valid') || message.includes('Local')
      ? 400
      : 500
    console.error('Save schedule webhook failed:', error)
    return NextResponse.json({ error: message }, { status })
  }
}

export async function DELETE(req: NextRequest) {
  try {
    const userId = await requireUserId()
    if (!userId) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    }

    const provider = String(
      req.nextUrl.searchParams.get('provider') || ''
    ).toLowerCase()
    if (!PROVIDERS.has(provider)) {
      return NextResponse.json(
        { error: 'Provider must be make or zapier' },
        { status: 400 }
      )
    }

    const deleted = await deleteScheduleWebhook(
      userId,
      provider as ScheduleWebhookProvider
    )
    return NextResponse.json({ success: deleted })
  } catch (error) {
    console.error('Delete schedule webhook failed:', error)
    return NextResponse.json(
      { error: 'Failed to remove webhook' },
      { status: 500 }
    )
  }
}
