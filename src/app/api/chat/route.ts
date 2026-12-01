import { NextRequest, NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { generateChatReply } from '@/lib/chat-reply';
import { incrementMessageCount, checkUsageLimits } from '@/lib/usage-tracking';
import { refundChatCredit, reserveChatCredit } from '@/lib/database';
import { incrementChatUsage } from '@/lib/tier-usage';

export const runtime = 'edge';

export async function POST(request: NextRequest) {
  let reserved = false;
  let googleId = '';

  try {
    const session = await auth();
    if (!session?.user?.id) {
      return NextResponse.json(
        { error: 'Unauthorized' },
        { status: 401 }
      );
    }

    googleId = session.user.id;

    const body = await request.json();
    const { messages } = body;

    if (!messages || !Array.isArray(messages) || messages.length === 0) {
      return NextResponse.json(
        { error: 'Messages array is required and cannot be empty' },
        { status: 400 }
      );
    }

    for (const message of messages) {
      if (!message.role || !message.content) {
        return NextResponse.json(
          { error: 'Each message must have role and content' },
          { status: 400 }
        );
      }
      if (!['system', 'user', 'assistant'].includes(message.role)) {
        return NextResponse.json(
          { error: 'Message role must be system, user, or assistant' },
          { status: 400 }
        );
      }
    }

    const usageLimits = checkUsageLimits(googleId);
    if (!usageLimits.canSendMessage) {
      return NextResponse.json(
        {
          error: 'Usage limit exceeded. Please try again tomorrow or upgrade your plan.',
          code: 'USAGE_LIMIT_EXCEEDED'
        },
        { status: 429 }
      );
    }

    const credit = await reserveChatCredit(googleId);
    if (!credit.ok) {
      if (credit.code === 'TIER_RESTRICTED') {
        return NextResponse.json({
          error: 'Tier 3+ Required',
          message: credit.reason,
          code: 'TIER_RESTRICTED',
          currentTier: credit.currentTier,
          requiredTier: credit.requiredTier,
          upgradeUrl: '/redeem'
        }, { status: 403 });
      }
      if (credit.code === 'LIMIT_EXCEEDED') {
        return NextResponse.json({
          error: 'Chat Limit Reached',
          message: credit.reason,
          code: 'LIMIT_EXCEEDED',
          current: credit.current,
          limit: credit.limit,
          tier: credit.currentTier
        }, { status: 429 });
      }
      if (credit.code === 'INSUFFICIENT_CREDITS') {
        return NextResponse.json(
          {
            error: 'Insufficient credits. You need at least 1 credit to send a message.',
            code: 'INSUFFICIENT_CREDITS',
            credits: credit.credits
          },
          { status: 402 }
        );
      }
      return NextResponse.json({ error: 'User not found' }, { status: 404 });
    }

    reserved = true;

    let reply;
    try {
      reply = await generateChatReply(messages);
    } catch (aiError) {
      await refundChatCredit(googleId);
      reserved = false;
      throw aiError;
    }

    reserved = false;
    incrementMessageCount(googleId, reply.tokens);
    if (credit.planType === 'ltd') {
      await incrementChatUsage(credit.userId, 1);
    }

    return NextResponse.json({
      message: { role: 'assistant', content: reply.content },
      usage: { total_tokens: reply.tokens },
      model: reply.model,
      credits: credit.credits,
    });
  } catch (error) {
    console.error('Chat API error:', error);
    if (reserved && googleId) {
      try {
        await refundChatCredit(googleId);
      } catch (refundError) {
        console.error('Failed to refund chat credit:', refundError);
      }
    }

    if (error instanceof Error) {
      return NextResponse.json(
        { error: error.message },
        { status: 500 }
      );
    }

    return NextResponse.json(
      { error: 'Internal server error' },
      { status: 500 }
    );
  }
}

export async function OPTIONS() {
  return new NextResponse(null, {
    status: 200,
    headers: {
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Methods': 'POST, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type, Authorization',
    },
  });
}
