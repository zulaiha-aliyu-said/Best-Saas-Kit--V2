"use client"

import { useEffect, useState } from "react"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Switch } from "@/components/ui/switch"
import { Badge } from "@/components/ui/badge"
import { toast } from "sonner"
import { Link2, Loader2, PlugZap, RefreshCw, Trash2 } from "lucide-react"

type Provider = "make" | "zapier"

interface WebhookIntegration {
  id: string
  provider: Provider
  webhookUrlMasked: string
  hasSigningSecret: boolean
  enabled: boolean
  lastTestedAt: string | null
  lastSuccessAt: string | null
  lastError: string | null
  updatedAt: string
}

const PROVIDERS: Array<{
  id: Provider
  name: string
  help: string
  docs: string
}> = [
  {
    id: "make",
    name: "Make",
    help: "Create a Custom webhook module in Make, copy the HTTPS URL, then paste it here.",
    docs: "https://www.make.com/en/help/tools/webhooks",
  },
  {
    id: "zapier",
    name: "Zapier",
    help: "Create a Zap with Webhooks by Zapier → Catch Hook, copy the HTTPS URL, then paste it here.",
    docs: "https://zapier.com/apps/webhook/integrations",
  },
]

export function ScheduleWebhookConnections() {
  const [integrations, setIntegrations] = useState<WebhookIntegration[]>([])
  const [loading, setLoading] = useState(true)
  const [urls, setUrls] = useState<Record<Provider, string>>({ make: "", zapier: "" })
  const [secrets, setSecrets] = useState<Record<Provider, string>>({ make: "", zapier: "" })
  const [enabled, setEnabled] = useState<Record<Provider, boolean>>({ make: true, zapier: true })
  const [saving, setSaving] = useState<Provider | null>(null)
  const [testing, setTesting] = useState<Provider | null>(null)
  const [removing, setRemoving] = useState<Provider | null>(null)

  const load = async () => {
    try {
      setLoading(true)
      const response = await fetch("/api/schedule/webhooks")
      if (response.status === 401) {
        setIntegrations([])
        return
      }
      const data = await response.json()
      if (!response.ok) {
        throw new Error(data.error || "Failed to load connections")
      }
      const list = (data.integrations || []) as WebhookIntegration[]
      setIntegrations(list)
      setEnabled({
        make: list.find((item) => item.provider === "make")?.enabled ?? true,
        zapier: list.find((item) => item.provider === "zapier")?.enabled ?? true,
      })
    } catch (error) {
      console.error(error)
      toast.error(error instanceof Error ? error.message : "Failed to load webhook connections")
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    load()
  }, [])

  const savedFor = (provider: Provider) =>
    integrations.find((item) => item.provider === provider)

  const handleSave = async (provider: Provider) => {
    const webhookUrl = urls[provider].trim()
    if (!webhookUrl) {
      toast.error("Paste the webhook URL from Make or Zapier")
      return
    }
    if (!webhookUrl.startsWith("https://")) {
      toast.error("Webhook URL must use HTTPS")
      return
    }

    setSaving(provider)
    try {
      const response = await fetch("/api/schedule/webhooks", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          provider,
          webhookUrl,
          signingSecret: secrets[provider].trim() || null,
          enabled: enabled[provider],
        }),
      })
      const data = await response.json()
      if (!response.ok) {
        throw new Error(data.error || "Could not save webhook")
      }
      toast.success(data.message || "Webhook saved")
      setUrls((current) => ({ ...current, [provider]: "" }))
      setSecrets((current) => ({ ...current, [provider]: "" }))
      await load()
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not save webhook")
    } finally {
      setSaving(null)
    }
  }

  const handleTest = async (provider: Provider) => {
    setTesting(provider)
    try {
      const response = await fetch("/api/schedule/webhooks/test", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ provider }),
      })
      const data = await response.json()
      if (!response.ok) {
        throw new Error(data.error || "Test failed")
      }
      toast.success(data.message || "Test sent")
      await load()
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Test failed")
      await load()
    } finally {
      setTesting(null)
    }
  }

  const handleRemove = async (provider: Provider) => {
    setRemoving(provider)
    try {
      const response = await fetch(`/api/schedule/webhooks?provider=${provider}`, {
        method: "DELETE",
      })
      const data = await response.json()
      if (!response.ok) {
        throw new Error(data.error || "Could not remove webhook")
      }
      toast.success(`${provider === "make" ? "Make" : "Zapier"} connection removed`)
      await load()
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not remove webhook")
    } finally {
      setRemoving(null)
    }
  }

  return (
    <Card className="border-0 bg-card shadow-sm">
      <CardHeader className="pb-2">
        <div className="flex items-center justify-between gap-3 flex-wrap">
          <div className="flex items-center gap-2">
            <div className="w-7 h-7 rounded-lg bg-indigo-100 dark:bg-indigo-950 flex items-center justify-center">
              <PlugZap className="w-4 h-4 text-indigo-600" />
            </div>
            <div>
              <CardTitle className="text-sm font-semibold">Auto-post with Make & Zapier</CardTitle>
              <CardDescription className="text-xs">
                Paste your webhook URL so scheduled posts can auto-publish through your Make or Zapier scenario
              </CardDescription>
            </div>
          </div>
          <Button variant="outline" size="sm" className="h-7 gap-1" onClick={load} disabled={loading}>
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? "animate-spin" : ""}`} />
            Refresh
          </Button>
        </div>
      </CardHeader>
      <CardContent className="pt-0 pb-4 space-y-4">
        <div className="rounded-lg border border-border bg-muted/30 p-3 text-xs text-muted-foreground space-y-1">
          <p>
            When you schedule a post, Repurposely sends the content, platforms, and time to your webhook.
            Make or Zapier can delay until that time, then post to LinkedIn, X, Instagram, and more.
          </p>
          <p>
            We never ask for your Make or Zapier password. Only the HTTPS webhook URL (and an optional signing secret) is stored.
          </p>
        </div>

        {loading ? (
          <div className="flex items-center justify-center py-8 text-sm text-muted-foreground gap-2">
            <Loader2 className="w-4 h-4 animate-spin" />
            Loading connections…
          </div>
        ) : (
          <div className="grid gap-4 lg:grid-cols-2">
            {PROVIDERS.map((provider) => {
              const saved = savedFor(provider.id)
              return (
                <div
                  key={provider.id}
                  className="rounded-xl border border-border bg-background p-4 space-y-3"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <div className="flex items-center gap-2">
                        <h3 className="font-semibold text-sm">{provider.name}</h3>
                        {saved ? (
                          <Badge variant="outline" className="text-[10px]">
                            {saved.enabled ? "Connected" : "Paused"}
                          </Badge>
                        ) : (
                          <Badge variant="secondary" className="text-[10px]">
                            Not connected
                          </Badge>
                        )}
                      </div>
                      <p className="text-xs text-muted-foreground mt-1">{provider.help}</p>
                      <a
                        href={provider.docs}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1 text-xs text-primary mt-1 hover:underline"
                      >
                        <Link2 className="w-3 h-3" />
                        Open {provider.name} webhook docs
                      </a>
                    </div>
                    <div className="flex items-center gap-2">
                      <Label htmlFor={`${provider.id}-enabled`} className="text-xs text-muted-foreground">
                        On
                      </Label>
                      <Switch
                        id={`${provider.id}-enabled`}
                        checked={enabled[provider.id]}
                        onCheckedChange={(checked) =>
                          setEnabled((current) => ({ ...current, [provider.id]: checked }))
                        }
                      />
                    </div>
                  </div>

                  {saved && (
                    <div className="rounded-lg bg-muted/40 px-3 py-2 text-xs space-y-1">
                      <p>
                        <span className="text-muted-foreground">Saved URL:</span>{" "}
                        <span className="font-mono text-foreground">{saved.webhookUrlMasked}</span>
                      </p>
                      {saved.hasSigningSecret && (
                        <p className="text-muted-foreground">Signing secret on file</p>
                      )}
                      {saved.lastSuccessAt && (
                        <p className="text-muted-foreground">
                          Last success: {new Date(saved.lastSuccessAt).toLocaleString()}
                        </p>
                      )}
                      {saved.lastError && (
                        <p className="text-red-600 dark:text-red-400">Last error: {saved.lastError}</p>
                      )}
                    </div>
                  )}

                  <div className="space-y-2">
                    <Label htmlFor={`${provider.id}-url`} className="text-xs">
                      Webhook URL
                    </Label>
                    <Input
                      id={`${provider.id}-url`}
                      type="url"
                      placeholder="https://hook…make.com/… or https://hooks.zapier.com/…"
                      value={urls[provider.id]}
                      onChange={(event) =>
                        setUrls((current) => ({ ...current, [provider.id]: event.target.value }))
                      }
                      className="bg-background text-foreground"
                    />
                  </div>

                  <div className="space-y-2">
                    <Label htmlFor={`${provider.id}-secret`} className="text-xs">
                      Signing secret (optional)
                    </Label>
                    <Input
                      id={`${provider.id}-secret`}
                      type="password"
                      placeholder="Shared secret for X-Repurposely-Signature"
                      value={secrets[provider.id]}
                      onChange={(event) =>
                        setSecrets((current) => ({ ...current, [provider.id]: event.target.value }))
                      }
                      className="bg-background text-foreground"
                    />
                  </div>

                  <div className="flex flex-wrap gap-2 pt-1">
                    <Button
                      size="sm"
                      className="repurpose-gradient"
                      onClick={() => handleSave(provider.id)}
                      disabled={saving === provider.id}
                    >
                      {saving === provider.id ? (
                        <Loader2 className="w-3.5 h-3.5 mr-1 animate-spin" />
                      ) : null}
                      Save {provider.name}
                    </Button>
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => handleTest(provider.id)}
                      disabled={!saved || testing === provider.id}
                    >
                      {testing === provider.id ? (
                        <Loader2 className="w-3.5 h-3.5 mr-1 animate-spin" />
                      ) : null}
                      Send test
                    </Button>
                    {saved && (
                      <Button
                        size="sm"
                        variant="ghost"
                        className="text-destructive"
                        onClick={() => handleRemove(provider.id)}
                        disabled={removing === provider.id}
                      >
                        {removing === provider.id ? (
                          <Loader2 className="w-3.5 h-3.5 mr-1 animate-spin" />
                        ) : (
                          <Trash2 className="w-3.5 h-3.5 mr-1" />
                        )}
                        Remove
                      </Button>
                    )}
                  </div>
                </div>
              )
            })}
          </div>
        )}
      </CardContent>
    </Card>
  )
}
