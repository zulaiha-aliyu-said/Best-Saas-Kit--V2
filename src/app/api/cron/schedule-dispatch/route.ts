import { NextRequest, NextResponse } from 'next/server'
import { dispatchDueScheduledPosts } from '@/lib/schedule-webhooks'

export const runtime = 'edge'

export async function GET(request: NextRequest) {
  try {
    const authHeader = request.headers.get('authorization')
    const cronSecret = process.env.CRON_SECRET

    if (cronSecret && authHeader !== `Bearer ${cronSecret}`) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    }

    const result = await dispatchDueScheduledPosts(50)
    return NextResponse.json({
      success: true,
      ...result,
      message: `Processed ${result.processed} due posts`,
    })
  } catch (error) {
    console.error('Schedule dispatch cron failed:', error)
    return NextResponse.json(
      { error: 'Failed to dispatch scheduled posts' },
      { status: 500 }
    )
  }
}
