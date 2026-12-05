"use client"

import { useEffect, useState } from "react"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { UpgradePrompt } from "@/components/upgrade/UpgradePrompt"
import { Check, Copy, Key, Loader2, Trash2 } from "lucide-react"
import { toast } from "sonner"

interface ApiStatus {
  allowed: boolean
  limit: number
  calls: number
  remaining: number
  credits: number
  prefix: string | null
  createdAt: string | null
  currentTier: number
  requiredTier: number
}

export function ApiAccessCard() {
  const [status, setStatus] = useState<ApiStatus | null>(null)
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)
  const [freshKey, setFreshKey] = useState("")
  const [copied, setCopied] = useState(false)

  const load = async () => {
    try {
      const response = await fetch("/api/v1/keys")
      const data = await response.json()
      if (response.status === 403 || data.allowed === false) {
        setStatus({
          allowed: false,
          limit: 2500,
          calls: 0,
          remaining: 2500,
          credits: 0,
          prefix: null,
          createdAt: null,
          currentTier: data.currentTier || 1,
          requiredTier: data.requiredTier || 4,
        })
        return
      }
      if (!response.ok) throw new Error(data.error || "Could not load API access")
      setStatus(data)
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not load API access")
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    load()
  }, [])

  const createKey = async () => {
    setBusy(true)
    try {
      const response = await fetch("/api/v1/keys", { method: "POST" })
      const data = await response.json()
      if (!response.ok) throw new Error(data.error || "Could not create an API key")
      setFreshKey(data.key)
      toast.success("API key created. Copy it now.")
      await load()
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not create an API key")
    } finally {
      setBusy(false)
    }
  }

  const revoke = async () => {
    setBusy(true)
    try {
      const response = await fetch("/api/v1/keys", { method: "DELETE" })
      const data = await response.json()
      if (!response.ok) throw new Error(data.error || "Could not revoke the API key")
      setFreshKey("")
      toast.success("API key revoked")
      await load()
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not revoke the API key")
    } finally {
      setBusy(false)
    }
  }

  const copy = async (value: string) => {
    await navigator.clipboard.writeText(value)
    setCopied(true)
    setTimeout(() => setCopied(false), 2000)
  }

  if (loading) {
    return (
      <Card>
        <CardContent className="flex items-center gap-2 py-6 text-foreground">
          <Loader2 className="h-4 w-4 animate-spin" />
          Loading API access
        </CardContent>
      </Card>
    )
  }

  if (!status) {
    return <p className="text-sm text-foreground">API access could not be loaded. Refresh the page and try again.</p>
  }

  if (!status.allowed) {
    return (
      <UpgradePrompt
        featureName="API access"
        currentTier={status.currentTier || 1}
        requiredTier={4}
        variant="inline"
        benefits={[
          "2,500 API calls each month",
          "Repurpose text and generate hooks",
          "One database write per successful call",
          "Usage checks do not spend a call",
        ]}
      />
    )
  }

  const example = freshKey || "YOUR_API_KEY"

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-foreground">
          <Key className="h-5 w-5" />
          API access
          <Badge className="bg-amber-600 text-white">Tier 4</Badge>
        </CardTitle>
        <CardDescription>
          2,500 calls a month. A successful repurpose uses 1 credit. Hooks use 2. Checking usage does not use a call or credits.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4 text-foreground">
        <div className="grid gap-3 sm:grid-cols-3">
          <div className="rounded-lg border border-border p-3">
            <p className="text-sm text-muted-foreground">Calls this month</p>
            <p className="text-2xl font-bold">{status.calls}/{status.limit}</p>
          </div>
          <div className="rounded-lg border border-border p-3">
            <p className="text-sm text-muted-foreground">Credits</p>
            <p className="text-2xl font-bold">{status.credits}</p>
          </div>
          <div className="rounded-lg border border-border p-3">
            <p className="text-sm text-muted-foreground">Active key</p>
            <p className="truncate font-mono text-sm">{status.prefix ? `${status.prefix}…` : "None"}</p>
          </div>
        </div>

        {freshKey && (
          <div className="space-y-2">
            <p className="text-sm text-foreground">Copy this key now. It will not be shown again.</p>
            <div className="flex gap-2">
              <code className="flex-1 overflow-x-auto rounded-md border border-border bg-background px-3 py-2 text-xs text-foreground">{freshKey}</code>
              <Button type="button" variant="outline" onClick={() => copy(freshKey)}>
                {copied ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
              </Button>
            </div>
          </div>
        )}

        <div className="flex flex-wrap gap-2">
          <Button type="button" onClick={createKey} disabled={busy} className="bg-blue-600 text-white hover:bg-blue-700">
            {busy ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Key className="mr-2 h-4 w-4" />}
            {status.prefix ? "Rotate key" : "Create key"}
          </Button>
          {status.prefix && (
            <Button type="button" variant="outline" onClick={revoke} disabled={busy}>
              <Trash2 className="mr-2 h-4 w-4" />
              Revoke
            </Button>
          )}
        </div>

        <div className="space-y-2 text-sm text-muted-foreground">
          <p className="font-medium text-foreground">Usage, no credit charge</p>
          <pre className="overflow-x-auto rounded-md border border-border bg-background p-3 text-xs text-foreground">{`curl https://reporposeme.vercel.app/api/v1/usage \\
  -H "Authorization: Bearer ${example}"`}</pre>
          <p className="font-medium text-foreground">Repurpose</p>
          <pre className="overflow-x-auto rounded-md border border-border bg-background p-3 text-xs text-foreground">{`curl https://reporposeme.vercel.app/api/v1/repurpose \\
  -H "Authorization: Bearer ${example}" \\
  -H "Content-Type: application/json" \\
  -d '{"content":"Your source text here, at least twenty characters.","platform":"linkedin"}'`}</pre>
          <p className="font-medium text-foreground">Hooks</p>
          <pre className="overflow-x-auto rounded-md border border-border bg-background p-3 text-xs text-foreground">{`curl https://reporposeme.vercel.app/api/v1/hooks \\
  -H "Authorization: Bearer ${example}" \\
  -H "Content-Type: application/json" \\
  -d '{"topic":"launch week"}'`}</pre>
        </div>
      </CardContent>
    </Card>
  )
}
