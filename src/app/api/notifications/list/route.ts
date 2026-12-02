import { NextRequest, NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import pool from '@/lib/db';

export const runtime = 'edge';

export async function GET(req: NextRequest) {
  try {
    const session = await auth();
    
    if (!session?.user?.email) {
      return NextResponse.json(
        { error: 'Unauthorized' },
        { status: 401 }
      );
    }

    // Get user
    const userResult = await pool.query(
      'SELECT id FROM users WHERE email = $1',
      [session.user.email]
    );

    if (userResult.rows.length === 0) {
      return NextResponse.json(
        { error: 'User not found' },
        { status: 404 }
      );
    }

    const userId = userResult.rows[0].id;
    const summaryOnly = req.nextUrl.searchParams.get('summary') === '1';

    // Badge poll: one COUNT query, no full notification list
    if (summaryOnly) {
      const unreadResult = await pool.query(
        `SELECT COUNT(*) as count FROM notifications 
         WHERE user_id = $1 AND is_read = FALSE`,
        [userId]
      );

      return NextResponse.json({
        success: true,
        notifications: [],
        unreadCount: parseInt(unreadResult.rows[0].count) || 0,
      });
    }

    const notificationsResult = await pool.query(
      `SELECT *,
         (SELECT COUNT(*) FROM notifications n2 WHERE n2.user_id = $1 AND n2.is_read = FALSE) as unread_count
       FROM notifications 
       WHERE user_id = $1 
       ORDER BY created_at DESC 
       LIMIT 50`,
      [userId]
    );

    return NextResponse.json({
      success: true,
      notifications: notificationsResult.rows,
      unreadCount: parseInt(notificationsResult.rows[0]?.unread_count) || 0,
    });
  } catch (error: any) {
    console.error('Error fetching notifications:', error);
    return NextResponse.json(
      { error: 'Failed to fetch notifications' },
      { status: 500 }
    );
  }
}


