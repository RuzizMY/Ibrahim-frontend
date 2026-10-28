"use client";

// PLAN_10 Phase 7 — staff-side configuration for the customer portal.
import { useEffect, useState } from "react";
import Link from "next/link";
import { Check, Copy, ExternalLink, Globe, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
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
import { Frame, Meta, Panel, StatusDot, StatusPill } from "@/components/ops";
import { toast } from "@/components/api/toast";
import { isApiError } from "@/lib/api";
import type { UpdatePortalSettingsInput } from "@/lib/api/endpoints/support";
import {
  usePortalCases,
  usePortalSettings,
  useSupportChannels,
  useUpdatePortalSettings,
} from "@/hooks/api/useSupport";
import {
  Notice,
  NONE,
  STATUS_LABEL,
  STATUS_TONE,
  SupportHeader,
  timeAgo,
  useWorkspaceSlug,
} from "@/components/support/shared";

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
  const slug = useWorkspaceSlug();

  const copyUrl = () => {
    if (!settings) return;
    void navigator.clipboard.writeText(settings.portalUrl).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    });
  };

  const toggleRow = (label: string, hint: string, checked: boolean, onChange: (next: boolean) => void) => (
    <div className="flex items-start justify-between gap-4">
      <div>
        <Label>{label}</Label>
        <p className="mt-1 text-[11px] text-fg-subtle">{hint}</p>
      </div>
      <input
        type="checkbox"
        className="mt-1 size-4 shrink-0 accent-primary"
        checked={checked}
        onChange={(e) => onChange(e.target.checked)}
      />
    </div>
  );

  return (
    <div className="@container mx-auto w-full max-w-7xl space-y-5 p-4 lg:p-6">
      <SupportHeader
        eyebrow="support · portal"
        title="Customer portal"
        description="Where customers track their own cases. They see the conversation, the status and the resolution — never internal notes, evidence, telemetry or AI analysis."
        actions={
          dirty && (
            <Button size="sm" onClick={save} disabled={update.isPending}>
              {update.isPending ? <Loader2 className="size-4 animate-spin" /> : "Save changes"}
            </Button>
          )
        }
      />

      <QueryState
        isLoading={settingsQuery.isLoading}
        isError={settingsQuery.isError}
        error={settingsQuery.error}
        onRetry={() => settingsQuery.refetch()}
      >
        {settings && (
          <div className="grid gap-3 lg:grid-cols-3">
            <Frame
              className="lg:col-span-2"
              crumbs={[slug, "support", "portal"]}
              right={dirty ? <StatusPill status="warn">unsaved</StatusPill> : undefined}
            >
              <Panel title="Availability" meta="single-use emailed link">
                <div className="space-y-4">
                  <p className="text-[13px] text-muted-foreground">
                    Sign-in is by single-use emailed link — customers never get a password.
                  </p>
                  {toggleRow(
                    "Portal enabled",
                    "Turning this off signs every customer out on their next request.",
                    Boolean(value("enabled")),
                    (next) => set("enabled", next),
                  )}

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
                      <Notice>
                        No email channel yet —{" "}
                        <Link href="/support/channels" className="underline">
                          connect one
                        </Link>{" "}
                        before enabling the portal.
                      </Notice>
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
                      className="w-32 tabular-nums"
                    />
                  </div>
                </div>
              </Panel>

              <Panel title="Branding" meta="top of the portal">
                <div className="space-y-4">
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
                        className="w-40 tabular-nums"
                      />
                      {value("brandColor") && (
                        // the customer's own brand colour, previewed as data — not a UI colour
                        <span
                          className="size-6 rounded-md border border-border"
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
                </div>
              </Panel>

              <Panel title="What customers can do">
                <div className="space-y-4">
                  {toggleRow(
                    "Open new cases",
                    "Off, the portal is read-and-reply only.",
                    Boolean(value("allowCaseCreation")),
                    (next) => set("allowCaseCreation", next),
                  )}
                  {toggleRow(
                    "Show the task checklist",
                    "Task titles and done-state only — no assignee, no internal detail.",
                    Boolean(value("showTasks")),
                    (next) => set("showTasks", next),
                  )}
                  {toggleRow(
                    "Help articles",
                    "Only knowledge documents published to the portal are searchable.",
                    Boolean(value("knowledgeEnabled")),
                    (next) => set("knowledgeEnabled", next),
                  )}
                </div>
              </Panel>
            </Frame>

            <div className="space-y-3">
              <Panel
                title="Portal address"
                icon={<Globe />}
                meta={
                  <StatusPill status={settings.enabled ? "ok" : "neutral"}>
                    {settings.enabled ? "live" : "disabled"}
                  </StatusPill>
                }
              >
                <div className="space-y-3">
                  <p className="text-[13px] text-muted-foreground">
                    Hand this to customers, or link it from your product.
                  </p>
                  <code className="block break-all rounded-md border border-border bg-card p-2 font-mono text-xs text-muted-foreground">
                    {settings.portalUrl}
                  </code>
                  <div className="flex gap-2">
                    <Button size="sm" variant="outline" onClick={copyUrl}>
                      {copied ? <Check className="size-3.5 text-ok" /> : <Copy className="size-3.5" />}
                      {copied ? "Copied" : "Copy"}
                    </Button>
                    <Link href="/portal/support" target="_blank">
                      <Button size="sm" variant="ghost">
                        <ExternalLink className="size-3.5" />
                        Preview
                      </Button>
                    </Link>
                  </div>
                </div>
              </Panel>

              <Panel
                title="Cases from the portal"
                meta={casesQuery.data ? casesQuery.data.items.length : undefined}
              >
                <QueryState
                  isLoading={casesQuery.isLoading}
                  isError={casesQuery.isError}
                  error={casesQuery.error}
                  isEmpty={(casesQuery.data?.items.length ?? 0) === 0}
                  emptyTitle="Nothing yet"
                  emptyText="Cases customers open here will show up in this list."
                  onRetry={() => casesQuery.refetch()}
                >
                  <ul className="-mx-1">
                    {(casesQuery.data?.items ?? []).map((row) => (
                      <li key={row.id}>
                        <Link
                          href={`/support/cases/${row.id}`}
                          className="group flex items-center gap-2.5 rounded-md px-1.5 py-1.5 transition-colors duration-200 hover:bg-elev-3"
                        >
                          <StatusDot status={STATUS_TONE[row.status] ?? "neutral"} />
                          <div className="min-w-0 flex-1">
                            <p className="truncate text-xs text-foreground group-hover:text-primary">{row.title}</p>
                            <Meta
                              className="block truncate"
                              parts={[row.key, STATUS_LABEL[row.status] ?? row.status, timeAgo(row.createdAt)]}
                            />
                          </div>
                        </Link>
                      </li>
                    ))}
                  </ul>
                </QueryState>
              </Panel>
            </div>
          </div>
        )}
      </QueryState>
    </div>
  );
}
