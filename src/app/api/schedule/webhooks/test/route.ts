import { NextRequest, NextResponse } from 'next/server'
import { auth } from '@/lib/auth'
import { getUserByGoogleId } from '@/lib/database'
import {
  testScheduleWebhook,
  type ScheduleWebhookProvider,
} from '@/lib/schedule-webhooks'

export const runtime = 'edge'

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
    const provider = String(body.provider || '').toLowerCase()
    if (provider !== 'make' && provider !== 'zapier') {
      return NextResponse.json(
        { error: 'Provider must be make or zapier' },
        { status: 400 }
      )
    }

    const result = await testScheduleWebhook(
      String(user.id),
      provider as ScheduleWebhookProvider
    )

    if (!result.ok) {
      return NextResponse.json(
        { success: false, error: result.error || 'Test failed' },
        { status: 502 }
      )
    }

    return NextResponse.json({
      success: true,
      message: `Test event sent to ${provider === 'make' ? 'Make' : 'Zapier'}`,
    })
  } catch (error) {
    console.error('Test schedule webhook failed:', error)
    return NextResponse.json(
      { error: 'Failed to test webhook' },
      { status: 500 }
    )
  }
}
