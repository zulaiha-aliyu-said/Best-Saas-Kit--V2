import { NextRequest, NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import {
  addMessage,
  refundChatCredit,
  reserveChatCredit,
  saveUserMessageAndHistory,
} from '@/lib/database';
import { generateChatReply } from '@/lib/chat-reply';
import { checkUsageLimits, incrementMessageCount } from '@/lib/usage-tracking';
import { incrementChatUsage } from '@/lib/tier-usage';

export const runtime = 'edge';

const SOFT_ERROR_REPLY = 'I could not finish that reply. Please try again in a moment.';

// POST /api/chat/conversations/[id]/messages - Add message and get AI response
export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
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

    const resolvedParams = await params;
    const conversationId = parseInt(resolvedParams.id);
    if (isNaN(conversationId)) {
      return NextResponse.json(
        { error: 'Invalid conversation ID' },
        { status: 400 }
      );
    }

    const body = await request.json();
    const { message } = body;

    if (!message || typeof message !== 'string' || !message.trim()) {
      return NextResponse.json(
        { error: 'Message is required' },
        { status: 400 }
      );
    }

    // Align with /api/chat: usage + tier/credit gate before any DB write or model call.
    const usageLimits = checkUsageLimits(googleId);
    if (!usageLimits.canSendMessage) {
      return NextResponse.json(
        {
          error: 'Usage limit exceeded. Please try again tomorrow or upgrade your plan.',
          code: 'USAGE_LIMIT_EXCEEDED',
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
          upgradeUrl: '/redeem',
        }, { status: 403 });
      }
      if (credit.code === 'LIMIT_EXCEEDED') {
        return NextResponse.json({
          error: 'Chat Limit Reached',
          message: credit.reason,
          code: 'LIMIT_EXCEEDED',
          current: credit.current,
          limit: credit.limit,
          tier: credit.currentTier,
        }, { status: 429 });
      }
      if (credit.code === 'INSUFFICIENT_CREDITS') {
        return NextResponse.json(
          {
            error: 'Insufficient credits. You need at least 1 credit to send a message.',
            code: 'INSUFFICIENT_CREDITS',
            credits: credit.credits,
          },
          { status: 402 }
        );
      }
      return NextResponse.json({ error: 'User not found' }, { status: 404 });
    }

    reserved = true;

    const trimmed = message.trim().slice(0, 4000);
    const saved = await saveUserMessageAndHistory(googleId, conversationId, trimmed);
    if (!saved) {
      await refundChatCredit(googleId);
      reserved = false;
      return NextResponse.json(
        { error: 'Conversation not found' },
        { status: 404 }
      );
    }

    try {
      const reply = await generateChatReply(saved.history);
      const assistantMessage = await addMessage({
        conversation_id: conversationId,
        role: 'assistant',
        content: reply.content,
        tokens_used: reply.tokens,
        model: reply.model
      });

      reserved = false;
      incrementMessageCount(googleId, reply.tokens);
      if (credit.planType === 'ltd') {
        await incrementChatUsage(credit.userId, 1);
      }

      return NextResponse.json({
        success: true,
        userMessage: saved.userMessage,
        assistantMessage,
        usage: {
          total_tokens: reply.tokens,
          model: reply.model,
          fallback: reply.fallback
        },
        credits: credit.credits,
      });
    } catch (aiError) {
      console.error('Chat providers failed:', aiError instanceof Error ? aiError.message : aiError);

      if (reserved) {
        try {
          await refundChatCredit(googleId);
        } catch (refundError) {
          console.error('Failed to refund chat credit:', refundError);
        }
        reserved = false;
      }

      const errorMessage = await addMessage({
        conversation_id: conversationId,
        role: 'assistant',
        content: SOFT_ERROR_REPLY,
        tokens_used: 0,
        model: 'error'
      });

      // Keep HTTP 200 so the client can render the saved user turn, but mark failure clearly.
      return NextResponse.json({
        success: false,
        userMessage: saved.userMessage,
        assistantMessage: errorMessage,
        error: 'Failed to generate AI response'
      });
    }
  } catch (error) {
    console.error('Error processing message:', error);
    if (reserved && googleId) {
      try {
        await refundChatCredit(googleId);
      } catch (refundError) {
        console.error('Failed to refund chat credit:', refundError);
      }
    }
    return NextResponse.json(
      { error: 'Failed to process message' },
      { status: 500 }
    );
  }
}
