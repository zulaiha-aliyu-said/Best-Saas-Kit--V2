import { NextRequest, NextResponse } from "next/server"
import { auth } from "@/lib/auth"
import { acceptTeamInvite } from "@/lib/team-access"

export const runtime = "edge"

export async function POST(request: NextRequest) {
  const session = await auth()
  if (!session?.user?.id) {
    return NextResponse.json({ error: "Sign in to accept this invitation." }, { status: 401 })
  }

  try {
    const body = await request.json()
    const token = typeof body?.token === "string" ? body.token.trim() : ""
    if (!token) {
      return NextResponse.json({ error: "Invitation link is incomplete." }, { status: 400 })
    }

    const result = await acceptTeamInvite({
      token,
      userId: session.user.id,
      email: session.user.email,
      name: session.user.name,
    })

    if (!result.ok) {
      return NextResponse.json({ error: result.error }, { status: result.status })
    }

    return NextResponse.json({
      success: true,
      ownerName: result.ownerName,
      ownerEmail: result.ownerEmail,
      role: result.role,
    })
  } catch (error) {
    console.error("Failed to accept team invitation:", error)
    return NextResponse.json({ error: "Could not accept the invitation." }, { status: 500 })
  }
}
