import { NextRequest, NextResponse } from "next/server"
import { auth } from "@/lib/auth"
import { getTeamWorkspace, removeTeamMember, revokeTeamInvite } from "@/lib/team-access"

export const runtime = "edge"

export async function GET() {
  const session = await auth()
  if (!session?.user?.id) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  }

  try {
    const workspace = await getTeamWorkspace(session.user.id, session.user.email)
    return NextResponse.json({ success: true, ...workspace })
  } catch (error) {
    console.error("Failed to load team access:", error)
    return NextResponse.json({ error: "Could not load team access." }, { status: 500 })
  }
}

export async function DELETE(request: NextRequest) {
  const session = await auth()
  if (!session?.user?.id) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  }

  try {
    const body = await request.json()
    const id = typeof body?.id === "string" ? body.id : ""
    const type = body?.type === "member" ? "member" : body?.type === "invite" ? "invite" : ""
    if (!id || !type) {
      return NextResponse.json({ error: "Choose an invite or member to remove." }, { status: 400 })
    }

    const result = type === "invite"
      ? await revokeTeamInvite(session.user.id, id)
      : await removeTeamMember(session.user.id, id)

    if (!result.ok) {
      return NextResponse.json({ error: result.error }, { status: result.status })
    }
    return NextResponse.json({ success: true })
  } catch (error) {
    console.error("Failed to update team access:", error)
    return NextResponse.json({ error: "Could not update team access." }, { status: 500 })
  }
}
