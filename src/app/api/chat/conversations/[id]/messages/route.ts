import { NextRequest, NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { addMessage, saveUserMessageAndHistory } from '@/lib/database';
import { generateChatReply } from '@/lib/chat-reply';

export const runtime = 'edge';

// POST /api/chat/conversations/[id]/messages - Add message and get AI response
export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const session = await auth();
    if (!session?.user?.id) {
      return NextResponse.json(
        { error: 'Unauthorized' },
        { status: 401 }
      );
    }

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

    const trimmed = message.trim().slice(0, 4000);
    const saved = await saveUserMessageAndHistory(session.user.id, conversationId, trimmed);
    if (!saved) {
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

      return NextResponse.json({
        success: true,
        userMessage: saved.userMessage,
        assistantMessage,
        usage: {
          total_tokens: reply.tokens,
          model: reply.model,
          fallback: reply.fallback
        }
      });
    } catch (aiError) {
      console.error('Chat providers failed:', aiError instanceof Error ? aiError.message : aiError);
      const errorMessage = await addMessage({
        conversation_id: conversationId,
        role: 'assistant',
        content: 'I could not finish that reply. Please try again in a moment.',
        tokens_used: 0,
        model: 'error'
      });

      return NextResponse.json({
        success: true,
        userMessage: saved.userMessage,
        assistantMessage: errorMessage,
        error: 'Failed to generate AI response'
      });
    }
  } catch (error) {
    console.error('Error processing message:', error);
    return NextResponse.json(
      { error: 'Failed to process message' },
      { status: 500 }
    );
  }
}
