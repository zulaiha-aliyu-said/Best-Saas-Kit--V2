import { NextRequest, NextResponse } from "next/server"
import { auth } from "@/lib/auth"
import { createTeamInvite } from "@/lib/team-access"

export const runtime = "edge"

export async function POST(request: NextRequest) {
  const session = await auth()
  if (!session?.user?.id) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  }

  try {
    const body = await request.json()
    const result = await createTeamInvite({
      ownerId: session.user.id,
      ownerEmail: session.user.email,
      ownerName: session.user.name,
      email: body?.email,
      role: body?.role,
    })

    if (!result.ok) {
      return NextResponse.json({
        error: result.error,
        message: result.error,
        code: result.code,
        currentTier: result.currentTier,
        requiredTier: result.requiredTier,
        limit: result.limit,
        current: result.current,
      }, { status: result.status })
    }

    const path = `/team/accept/${result.token}`
    return NextResponse.json({
      success: true,
      token: result.token,
      path,
      role: result.role,
      expiresAt: result.expiresAt,
    })
  } catch (error) {
    console.error("Failed to invite teammate:", error)
    return NextResponse.json({ error: "Could not create the invitation." }, { status: 500 })
  }
}
