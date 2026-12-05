"use client"

import { useCallback, useEffect, useState } from "react"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { UpgradePrompt } from "@/components/upgrade/UpgradePrompt"
import { roleLabel, rolePermissions, type TeamRole } from "@/lib/team-access-rules"
import { Check, Copy, Loader2, Shield, UserMinus, UserPlus, Users } from "lucide-react"
import { toast } from "sonner"

interface TeamInvite {
  id: string
  email: string
  role: TeamRole
  token: string
  expiresAt: string
}

interface TeamMember {
  id: string
  email: string
  name: string | null
  role: TeamRole
}

interface TeamMembership {
  id: string
  ownerEmail: string | null
  ownerName: string | null
  role: TeamRole
}

interface Workspace {
  policy: { allowed: boolean; limit: number; roles: boolean; requiredTier: number }
  currentTier: number
  used: number
  invites: TeamInvite[]
  members: TeamMember[]
  memberships: TeamMembership[]
}

export default function TeamPage() {
  const [workspace, setWorkspace] = useState<Workspace | null>(null)
  const [loading, setLoading] = useState(true)
  const [email, setEmail] = useState("")
  const [role, setRole] = useState<TeamRole>("member")
  const [saving, setSaving] = useState(false)
  const [freshLink, setFreshLink] = useState("")
  const [copied, setCopied] = useState("")

  const load = useCallback(async () => {
    try {
      const response = await fetch("/api/team")
      const data = await response.json()
      if (!response.ok) throw new Error(data.error || "Could not load team access")
      setWorkspace(data)
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not load team access")
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    load()
  }, [load])

  const inviteLink = (token: string) => {
    if (typeof window === "undefined") return `/team/accept/${token}`
    return `${window.location.origin}/team/accept/${token}`
  }

  const copyLink = async (token: string) => {
    try {
      await navigator.clipboard.writeText(inviteLink(token))
      setCopied(token)
      setTimeout(() => setCopied(""), 2000)
    } catch {
      toast.error("Could not copy the invitation link")
    }
  }

  const sendInvite = async () => {
    setSaving(true)
    setFreshLink("")
    try {
      const response = await fetch("/api/team/invite", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, role }),
      })
      const data = await response.json()
      if (!response.ok) throw new Error(data.error || data.message || "Could not create the invitation")
      const link = inviteLink(data.token)
      setFreshLink(link)
      setEmail("")
      toast.success("Invitation ready. Copy the link and send it to your teammate.")
      await load()
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not create the invitation")
    } finally {
      setSaving(false)
    }
  }

  const remove = async (type: "invite" | "member", id: string) => {
    const response = await fetch("/api/team", {
      method: "DELETE",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ type, id }),
    })
    const data = await response.json()
    if (!response.ok) {
      toast.error(data.error || "Could not update team access")
      return
    }
    toast.success(type === "invite" ? "Invitation revoked" : "Teammate removed")
    await load()
  }

  if (loading) {
    return (
      <div className="flex items-center gap-2 text-foreground">
        <Loader2 className="h-4 w-4 animate-spin" />
        Loading team access
      </div>
    )
  }

  if (!workspace?.policy) {
    return (
      <p className="text-sm text-foreground">Team access could not be loaded. Refresh the page and try again.</p>
    )
  }

  const policy = workspace.policy
  const seatText = policy?.limit === 1 ? "1 seat" : `${policy?.limit || 0} seats`

  return (
    <div className="space-y-6 text-foreground">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <div className="mb-2 flex items-center gap-2">
            <Users className="h-8 w-8 text-blue-600" />
            <h1 className="text-3xl font-bold tracking-tight text-foreground">Team access</h1>
            <Badge className="bg-purple-600 text-white">Tier 3+</Badge>
          </div>
          <p className="text-muted-foreground">
            Invite a teammate with their email. They accept the link while signed in with that Google account.
          </p>
        </div>
      </div>

      {workspace && workspace.memberships.length > 0 && (
        <Card>
          <CardHeader>
            <CardTitle className="text-base text-foreground">Workspaces you belong to</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            {workspace.memberships.map((membership) => (
              <div key={membership.id} className="rounded-lg border border-border p-3">
                <p className="font-medium text-foreground">
                  {membership.ownerName || membership.ownerEmail || "Team workspace"}
                </p>
                <p className="text-sm text-muted-foreground">
                  {roleLabel(membership.role)} · {rolePermissions(membership.role)}
                </p>
              </div>
            ))}
          </CardContent>
        </Card>
      )}

      {policy && !policy.allowed ? (
        <UpgradePrompt
          featureName="Team access"
          currentTier={workspace.currentTier || 1}
          requiredTier={policy.requiredTier}
          variant="inline"
          benefits={[
            "1 teammate on Tier 3",
            "3 teammates and roles on Tier 4",
            "Invite by email and share a private link",
            "Remove access whenever you want",
          ]}
        />
      ) : (
        <>
          <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2 text-base text-foreground">
                  <Users className="h-4 w-4" />
                  Seats
                </CardTitle>
              </CardHeader>
              <CardContent>
                <div className="text-3xl font-bold text-foreground">{workspace.used}/{policy.limit}</div>
                <p className="text-sm text-muted-foreground">{seatText} on this plan</p>
              </CardContent>
            </Card>
            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2 text-base text-foreground">
                  <UserPlus className="h-4 w-4" />
                  Pending
                </CardTitle>
              </CardHeader>
              <CardContent>
                <div className="text-3xl font-bold text-foreground">{workspace.invites.length}</div>
                <p className="text-sm text-muted-foreground">Invitations waiting to be accepted</p>
              </CardContent>
            </Card>
            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2 text-base text-foreground">
                  <Shield className="h-4 w-4" />
                  Roles
                </CardTitle>
              </CardHeader>
              <CardContent>
                <div className="text-3xl font-bold text-foreground">{policy.roles ? "On" : "Member"}</div>
                <p className="text-sm text-muted-foreground">
                  {policy.roles ? "Admin, Member, and Viewer" : "Tier 4 adds Admin and Viewer"}
                </p>
              </CardContent>
            </Card>
          </div>

          <Card>
            <CardHeader>
              <CardTitle className="text-foreground">Invite a teammate</CardTitle>
              <CardDescription>
                We do not ask for their password. Send them the invitation link. It expires in 7 days.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="grid gap-4 md:grid-cols-[1fr_180px_auto] md:items-end">
                <div className="space-y-2">
                  <Label htmlFor="team-email" className="text-foreground">Email</Label>
                  <Input
                    id="team-email"
                    type="email"
                    value={email}
                    placeholder="teammate@email.com"
                    className="bg-background text-foreground"
                    onChange={(event) => setEmail(event.target.value)}
                  />
                </div>
                {policy.roles && (
                  <div className="space-y-2">
                    <Label htmlFor="team-role" className="text-foreground">Role</Label>
                    <select
                      id="team-role"
                      value={role}
                      onChange={(event) => setRole(event.target.value as TeamRole)}
                      className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm text-foreground"
                    >
                      <option value="admin">Admin</option>
                      <option value="member">Member</option>
                      <option value="viewer">Viewer</option>
                    </select>
                  </div>
                )}
                <Button onClick={sendInvite} disabled={saving || !email.trim()} className="bg-blue-600 text-white hover:bg-blue-700">
                  {saving ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <UserPlus className="mr-2 h-4 w-4" />}
                  Create invite
                </Button>
              </div>
              {freshLink && (
                <div className="space-y-2">
                  <Label className="text-foreground">Invitation link</Label>
                  <div className="flex gap-2">
                    <Input readOnly value={freshLink} className="bg-background text-foreground" />
                    <Button type="button" variant="outline" onClick={() => navigator.clipboard.writeText(freshLink)}>
                      <Copy className="h-4 w-4" />
                    </Button>
                  </div>
                </div>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="text-foreground">People with access</CardTitle>
            </CardHeader>
            <CardContent className="space-y-3">
              {workspace.members.length === 0 && workspace.invites.length === 0 && (
                <p className="text-sm text-muted-foreground">No teammates yet. Invite someone to share this workspace.</p>
              )}
              {workspace.invites.map((invite) => (
                <div key={invite.id} className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border p-3">
                  <div>
                    <p className="font-medium text-foreground">{invite.email}</p>
                    <p className="text-sm text-muted-foreground">
                      Pending · {roleLabel(invite.role)} · expires {new Date(invite.expiresAt).toLocaleDateString()}
                    </p>
                  </div>
                  <div className="flex gap-2">
                    <Button type="button" variant="outline" onClick={() => copyLink(invite.token)}>
                      {copied === invite.token ? <Check className="mr-2 h-4 w-4" /> : <Copy className="mr-2 h-4 w-4" />}
                      Copy link
                    </Button>
                    <Button type="button" variant="outline" onClick={() => remove("invite", invite.id)}>
                      Revoke
                    </Button>
                  </div>
                </div>
              ))}
              {workspace.members.map((member) => (
                <div key={member.id} className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border p-3">
                  <div>
                    <p className="font-medium text-foreground">{member.name || member.email}</p>
                    <p className="text-sm text-muted-foreground">
                      {member.name ? `${member.email} · ` : ""}
                      {roleLabel(member.role)} · {rolePermissions(member.role)}
                    </p>
                  </div>
                  <Button type="button" variant="outline" onClick={() => remove("member", member.id)}>
                    <UserMinus className="mr-2 h-4 w-4" />
                    Remove
                  </Button>
                </div>
              ))}
            </CardContent>
          </Card>
        </>
      )}
    </div>
  )
}
