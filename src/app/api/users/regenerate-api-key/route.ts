import { NextResponse } from 'next/server';

export const runtime = 'edge';

export async function POST() {
  return NextResponse.json({
    error: 'Create an API key from Settings. Keys are hashed and are not stored in preferences.',
  }, { status: 410 });
}
