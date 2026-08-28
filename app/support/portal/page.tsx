"use client";

// PLAN_10 Phase 7 — staff-side configuration for the customer portal.
import { useEffect, useState } from "react";
import Link from "next/link";
import { Check, Copy, ExternalLink, Globe, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { QueryState } from "@/components/api/QueryState";
import { toast } from "@/components/api/toast";
import { isApiError } from "@/lib/api";
import type { UpdatePortalSettingsInput } from "@/lib/api/endpoints/support";
import {
  usePortalCases,
  usePortalSettings,
  useSupportChannels,
  useUpdatePortalSettings,
} from "@/hooks/api/useSupport";
import { NONE, STATUS_LABEL, timeAgo } from "@/components/support/shared";

export default function SupportPortalSettingsPage() {
  const settingsQuery = usePortalSettings();
  const channelsQuery = useSupportChannels();
  const casesQuery = usePortalCases();
  const update = useUpdatePortalSettings();

  const settings = settingsQuery.data;
  const [draft, setDraft] = useState<UpdatePortalSettingsInput>({});
  const [copied, setCopied] = useState(false);

  // reset the local draft whenever the server's version changes underneath
  useEffect(() => {
    setDraft({});
  }, [settings?.updatedAt]);

  const value = <K extends keyof UpdatePortalSettingsInput>(key: K): UpdatePortalSettingsInput[K] =>
    (draft[key] !== undefined ? draft[key] : (settings?.[key] as UpdatePortalSettingsInput[K]));

  const set = <K extends keyof UpdatePortalSettingsInput>(key: K, next: UpdatePortalSettingsInput[K]) =>
    setDraft((prev) => ({ ...prev, [key]: next }));

  const dirty = Object.keys(draft).length > 0;

  const save = () => {
    if (!dirty) return;
    void update
      .mutateAsync(draft)
      .then(() => {
        setDraft({});
        toast.success("Portal settings saved");
      })
      .catch((err) => toast.error(isApiError(err) ? err.message : "Save failed"));
  };

  const emailChannels = (channelsQuery.data?.items ?? []).filter((c) => c.kind === "email");

  const copyUrl = () => {
    if (!settings) return;
    void navigator.clipboard.writeText(settings.portalUrl).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    });
  };

  return (
    <div className="space-y-6 p-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Customer portal</h1>
          <p className="text-sm text-muted-foreground">
            Where customers track their own cases. They see the conversation, the status and the
            resolution — never internal notes, evidence, telemetry or AI analysis.
          </p>
        </div>
        {dirty && (
          <Button onClick={save} disabled={update.isPending}>
            {update.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : "Save changes"}
          </Button>
        )}
      </div>

      <QueryState
        isLoading={settingsQuery.isLoading}
        isError={settingsQuery.isError}
        error={settingsQuery.error}
        onRetry={() => settingsQuery.refetch()}
      >
        {settings && (
          <div className="grid gap-6 lg:grid-cols-3">
            <div className="space-y-6 lg:col-span-2">
              <Card>
                <CardHeader className="pb-2">
                  <CardTitle className="text-sm">Availability</CardTitle>
                  <CardDescription>
                    Sign-in is by single-use emailed link — customers never get a password.
                  </CardDescription>
                </CardHeader>
                <CardContent className="space-y-4">
                  <div className="flex items-start justify-between gap-4">
                    <div>
                      <Label>Portal enabled</Label>
                      <p className="text-xs text-muted-foreground">
                        Turning this off signs every customer out on their next request.
                      </p>
                    </div>
                    <input
                      type="checkbox"
                      className="mt-1 h-4 w-4 shrink-0"
                      checked={Boolean(value("enabled"))}
                      onChange={(e) => set("enabled", e.target.checked)}
                    />
                  </div>

                  <div className="space-y-1.5">
                    <Label>Sign-in link channel</Label>
                    <Select
                      value={(value("loginChannelId") as string | null) ?? NONE}
                      onValueChange={(v) => set("loginChannelId", !v || v === NONE ? null : v)}
                    >
                      <SelectTrigger>
                        <SelectValue placeholder="Pick an email channel" />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value={NONE}>None — sign-in disabled</SelectItem>
                        {emailChannels.map((channel) => (
                          <SelectItem key={channel.id} value={channel.id}>
                            {channel.name}
                            {channel.enabled ? "" : " (disabled)"}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                    {emailChannels.length === 0 && (
                      <p className="text-xs text-amber-500">
                        No email channel yet —{" "}
                        <Link href="/support/channels" className="underline">
                          connect one
                        </Link>{" "}
                        before enabling the portal.
                      </p>
                    )}
                  </div>

                  <div className="space-y-1.5">
                    <Label htmlFor="ttl">Link lifetime (minutes)</Label>
                    <Input
                      id="ttl"
                      type="number"
                      min={5}
                      max={1440}
                      value={String(value("linkTtlMinutes") ?? 30)}
                      onChange={(e) => set("linkTtlMinutes", Number(e.target.value))}
                      className="w-32"
                    />
                  </div>
                </CardContent>
              </Card>

              <Card>
                <CardHeader className="pb-2">
                  <CardTitle className="text-sm">Branding</CardTitle>
                  <CardDescription>What the customer sees at the top of the portal.</CardDescription>
                </CardHeader>
                <CardContent className="space-y-4">
                  <div className="space-y-1.5">
                    <Label htmlFor="brand">Name</Label>
                    <Input
                      id="brand"
                      value={String(value("brandName") ?? "")}
                      onChange={(e) => set("brandName", e.target.value)}
                      placeholder="Acme Support"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="color">Accent colour</Label>
                    <div className="flex items-center gap-2">
                      <Input
                        id="color"
                        value={String(value("brandColor") ?? "")}
                        onChange={(e) => set("brandColor", e.target.value)}
                        placeholder="#3b82f6"
                        className="w-40 font-mono"
                      />
                      {value("brandColor") && (
                        <span
                          className="h-6 w-6 rounded border border-border/60"
                          style={{ background: String(value("brandColor")) }}
                        />
                      )}
                    </div>
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="welcome">Welcome message</Label>
                    <Textarea
                      id="welcome"
                      rows={2}
                      value={String(value("welcomeMessage") ?? "")}
                      onChange={(e) => set("welcomeMessage", e.target.value)}
                      placeholder="Sign in to see your support cases and reply to your team."
                    />
                  </div>
                </CardContent>
              </Card>

              <Card>
                <CardHeader className="pb-2">
                  <CardTitle className="text-sm">What customers can do</CardTitle>
                </CardHeader>
                <CardContent className="space-y-4">
                  <div className="flex items-start justify-between gap-4">
                    <div>
                      <Label>Open new cases</Label>
                      <p className="text-xs text-muted-foreground">
                        Off, the portal is read-and-reply only.
                      </p>
                    </div>
                    <input
                      type="checkbox"
                      className="mt-1 h-4 w-4 shrink-0"
                      checked={Boolean(value("allowCaseCreation"))}
                      onChange={(e) => set("allowCaseCreation", e.target.checked)}
                    />
                  </div>
                  <div className="flex items-start justify-between gap-4">
                    <div>
                      <Label>Show the task checklist</Label>
                      <p className="text-xs text-muted-foreground">
                        Task titles and done-state only — no assignee, no internal detail.
                      </p>
                    </div>
                    <input
                      type="checkbox"
                      className="mt-1 h-4 w-4 shrink-0"
                      checked={Boolean(value("showTasks"))}
                      onChange={(e) => set("showTasks", e.target.checked)}
                    />
                  </div>
                  <div className="flex items-start justify-between gap-4">
                    <div>
                      <Label>Help articles</Label>
                      <p className="text-xs text-muted-foreground">
                        Only knowledge documents published to the portal are searchable.
                      </p>
                    </div>
                    <input
                      type="checkbox"
                      className="mt-1 h-4 w-4 shrink-0"
                      checked={Boolean(value("knowledgeEnabled"))}
                      onChange={(e) => set("knowledgeEnabled", e.target.checked)}
                    />
                  </div>
                </CardContent>
              </Card>
            </div>

            <div className="space-y-6">
              <Card>
                <CardHeader className="pb-2">
                  <CardTitle className="flex items-center gap-2 text-sm">
                    <Globe className="h-4 w-4" />
                    Portal address
                  </CardTitle>
                  <CardDescription>Hand this to customers, or link it from your product.</CardDescription>
                </CardHeader>
                <CardContent className="space-y-3">
                  <code className="block break-all rounded-lg bg-muted/50 p-2 text-xs">
                    {settings.portalUrl}
                  </code>
                  <div className="flex gap-2">
                    <Button size="sm" variant="outline" onClick={copyUrl}>
                      {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                      <span className="ml-1">{copied ? "Copied" : "Copy"}</span>
                    </Button>
                    <Link href="/portal/support" target="_blank">
                      <Button size="sm" variant="ghost">
                        <ExternalLink className="h-3.5 w-3.5" />
                        <span className="ml-1">Preview</span>
                      </Button>
                    </Link>
                  </div>
                  <Badge
                    variant="outline"
                    className={
                      settings.enabled
                        ? "border-emerald-500 text-emerald-500"
                        : "border-border/60 text-muted-foreground"
                    }
                  >
                    {settings.enabled ? "live" : "disabled"}
                  </Badge>
                </CardContent>
              </Card>

              <Card>
                <CardHeader className="pb-2">
                  <CardTitle className="text-sm">Cases from the portal</CardTitle>
                </CardHeader>
                <CardContent>
                  <QueryState
                    isLoading={casesQuery.isLoading}
                    isError={casesQuery.isError}
                    error={casesQuery.error}
                    isEmpty={(casesQuery.data?.items.length ?? 0) === 0}
                    emptyTitle="Nothing yet"
                    emptyText="Cases customers open here will show up in this list."
                    onRetry={() => casesQuery.refetch()}
                  >
                    <div className="space-y-2">
                      {(casesQuery.data?.items ?? []).map((row) => (
                        <Link key={row.id} href={`/support/cases/${row.id}`} className="block">
                          <p className="truncate text-sm hover:text-primary">{row.title}</p>
                          <p className="text-xs text-muted-foreground">
                            {row.key} · {STATUS_LABEL[row.status] ?? row.status} · {timeAgo(row.createdAt)}
                          </p>
                        </Link>
                      ))}
                    </div>
                  </QueryState>
                </CardContent>
              </Card>
            </div>
          </div>
        )}
      </QueryState>
    </div>
  );
}
