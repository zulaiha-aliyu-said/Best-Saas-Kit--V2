"use client"

import { useEffect, useRef, useState } from "react"
import Link from "next/link"
import { useParams } from "next/navigation"
import { useSession } from "next-auth/react"
import { SignInButton } from "@/components/auth/signin-button"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { roleLabel } from "@/lib/team-access-rules"
import { Loader2, Users } from "lucide-react"

export default function AcceptTeamInvitePage() {
  const params = useParams<{ token: string }>()
  const token = typeof params.token === "string" ? params.token : ""
  const { status } = useSession()
  const started = useRef(false)
  const [message, setMessage] = useState("Checking your invitation")
  const [error, setError] = useState("")
  const [joined, setJoined] = useState("")

  useEffect(() => {
    if (status !== "authenticated" || !token || started.current) return
    started.current = true
    const accept = async () => {
      setMessage("Joining the team")
      try {
        const response = await fetch("/api/team/accept", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ token }),
        })
        const data = await response.json()
        if (!response.ok) throw new Error(data.error || "Could not accept the invitation")
        const who = data.ownerName || data.ownerEmail || "the workspace"
        setJoined(`You now have ${roleLabel(data.role)} access to ${who}'s workspace.`)
      } catch (acceptError) {
        setError(acceptError instanceof Error ? acceptError.message : "Could not accept the invitation")
      }
    }
    accept()
  }, [status, token])

  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-4 py-12 text-foreground">
      <Card className="w-full max-w-md">
        <CardHeader>
          <div className="mb-2 flex items-center gap-2">
            <Users className="h-6 w-6 text-blue-600" />
            <CardTitle className="text-foreground">Team invitation</CardTitle>
          </div>
          <CardDescription>
            Sign in with the Google account that received this invite.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          {status === "loading" && (
            <p className="flex items-center gap-2 text-sm text-muted-foreground">
              <Loader2 className="h-4 w-4 animate-spin" />
              {message}
            </p>
          )}
          {status === "unauthenticated" && (
            <SignInButton callbackUrl={token ? `/team/accept/${token}` : "/dashboard"} className="w-full" />
          )}
          {status === "authenticated" && !joined && !error && (
            <p className="flex items-center gap-2 text-sm text-muted-foreground">
              <Loader2 className="h-4 w-4 animate-spin" />
              {message}
            </p>
          )}
          {joined && (
            <>
              <p className="text-sm text-foreground">{joined}</p>
              <Button asChild className="w-full">
                <Link href="/dashboard/team">Open team access</Link>
              </Button>
            </>
          )}
          {error && <p className="text-sm text-red-600 dark:text-red-400">{error}</p>}
        </CardContent>
      </Card>
    </div>
  )
}
