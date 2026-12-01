import { NextResponse } from 'next/server'
import { auth } from '@/lib/auth'
import { getDashboardBootstrap } from '@/lib/database'
import { isAdminEmail } from '@/lib/admin-config'
import { withCache } from '@/lib/cache'

export const runtime = 'edge'

export async function GET() {
  try {
    const session = await auth()
    if (!session?.user?.id) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    }

    const isAdmin = isAdminEmail(session.user.email)
    const data = await withCache(
      `dashboard-bootstrap:${session.user.id}:${isAdmin ? 'admin' : 'user'}`,
      () => getDashboardBootstrap(session.user.id, isAdmin),
      30_000
    )

    if (!data) {
      return NextResponse.json({ error: 'User not found' }, { status: 404 })
    }

    return NextResponse.json(
      {
        ...data,
        isAdmin,
      },
      {
        headers: {
          'Cache-Control': 'private, max-age=30, stale-while-revalidate=60',
        },
      }
    )
  } catch (error) {
    console.error('Dashboard bootstrap error:', error)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}
