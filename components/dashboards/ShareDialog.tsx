"use client";

// PLAN_12 D4 §17/§18 — sharing, in one place.
//
// Three ways out of a dashboard, in order of how far each one reaches:
//   People      — a teammate, at an access no larger than their workspace role.
//   Public link — anyone holding the URL. Unchanged from what shipped.
//   Embed       — someone else's customer, through a token their server signs.
//
// The order is the point: each tab hands the dashboard to a wider audience than
// the one above it, and the copy says so rather than presenting three
// equivalent buttons.

import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Copy, Link2, RefreshCw, Trash2 } from "lucide-react";
import { StatusPill, confirmAction } from "@/components/ops";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { QueryState } from "@/components/api/QueryState";
import { toast } from "@/components/api/toast";
import { api, isApiError } from "@/lib/api";
import { useMembers } from "@/hooks/api";
import { cn } from "@/lib/utils";
import type { DashboardAccess, EmbedOptions } from "@/lib/api/endpoints/dashboards";

const ACCESS_LABEL: Record<DashboardAccess, string> = {
  view: "Can view",
  edit: "Can edit",
  admin: "Can manage",
};

function copy(text: string, what: string) {
  navigator.clipboard?.writeText(text).then(
    () => toast.success(`${what} copied`),
    () => toast.error(`Could not copy the ${what.toLowerCase()}`),
  );
}

export function ShareDialog({
  open,
  onOpenChange,
  dashboardId,
  workspaceId,
  shareUrl,
  onShare,
  sharing,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  dashboardId: string;
  workspaceId: string;
  shareUrl: string | null;
  onShare: (rotate: boolean) => void;
  sharing: boolean;
}) {
  const qc = useQueryClient();
  const invalidate = () => {
    void qc.invalidateQueries({ queryKey: ["dashboard-grants", dashboardId] });
    void qc.invalidateQueries({ queryKey: ["dashboard-embeds", dashboardId] });
  };

  // ── people ────────────────────────────────────────────────────────────────
  const grants = useQuery({
    queryKey: ["dashboard-grants", dashboardId],
    queryFn: () => api.dashboards.grants.list(dashboardId),
    enabled: open,
  });
  const members = useMembers(workspaceId);
  const [subjectId, setSubjectId] = useState("");
  const [access, setAccess] = useState<DashboardAccess>("view");

  const addGrant = useMutation({
    mutationFn: (body: { subjectType: "user" | "workspace"; subjectId: string; access: DashboardAccess }) =>
      api.dashboards.grants.create(dashboardId, body),
    onSuccess: () => {
      setSubjectId("");
      invalidate();
      toast.success("Shared");
    },
    onError: (err) => toast.error(isApiError(err) ? err.message : "Could not share this dashboard"),
  });

  const removeGrant = useMutation({
    mutationFn: (grantId: string) => api.dashboards.grants.remove(dashboardId, grantId),
    onSuccess: invalidate,
    onError: (err) => toast.error(isApiError(err) ? err.message : "Could not remove that share"),
  });

  const grantItems = grants.data?.items ?? [];
  const memberItems = members.data?.items ?? [];
  const alreadyShared = new Set(grantItems.filter((g) => g.subjectType === "user").map((g) => g.subjectId));

  // ── embeds ────────────────────────────────────────────────────────────────
  const embeds = useQuery({
    queryKey: ["dashboard-embeds", dashboardId],
    queryFn: () => api.dashboards.embeds.list(dashboardId),
    enabled: open,
  });
  const [embedName, setEmbedName] = useState("");
  const [newKey, setNewKey] = useState<{ id: string; key: string } | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);

  const createEmbed = useMutation({
    mutationFn: (name: string) => api.dashboards.embeds.create(dashboardId, { name }),
    onSuccess: (created) => {
      setEmbedName("");
      setNewKey({ id: created.id, key: created.signingKey });
      invalidate();
    },
    onError: (err) => toast.error(isApiError(err) ? err.message : "Could not create the embed"),
  });

  const revokeEmbed = useMutation({
    mutationFn: (embedId: string) => api.dashboards.embeds.revoke(dashboardId, embedId),
    onSuccess: () => {
      invalidate();
      toast.success("Embed revoked — every token it signed has stopped working");
    },
    onError: (err) => toast.error(isApiError(err) ? err.message : "Could not revoke the embed"),
  });

  const preview = useMutation({
    mutationFn: (embedId: string) => api.dashboards.embeds.previewToken(dashboardId, embedId),
    onSuccess: (res) => setPreviewUrl(`/embed/dashboards#token=${res.token}`),
    onError: (err) => toast.error(isApiError(err) ? err.message : "Could not mint a preview token"),
  });

  const embedItems = embeds.data?.items ?? [];

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>Share this dashboard</DialogTitle>
          <DialogDescription>
            Each tab reaches further than the one before it.
          </DialogDescription>
        </DialogHeader>

        <Tabs defaultValue="people" className="space-y-4">
          <TabsList>
            <TabsTrigger value="people">
              People
            </TabsTrigger>
            <TabsTrigger value="link">
              Public link
            </TabsTrigger>
            <TabsTrigger value="embed">
              Embed
            </TabsTrigger>
          </TabsList>

          {/* ── people ────────────────────────────────────────────────────── */}
          <TabsContent value="people" className="space-y-3">
            <div className="flex flex-wrap items-end gap-2">
              <div className="min-w-48 flex-1 space-y-1.5">
                <Label className="text-[11px] font-normal text-fg-subtle">Teammate</Label>
                <Select value={subjectId || null} onValueChange={(v) => setSubjectId(v ?? "")}>
                  <SelectTrigger className="h-8 w-full text-xs">
                    <SelectValue placeholder="Pick a member" />
                  </SelectTrigger>
                  <SelectContent>
                    {memberItems
                      .filter((m) => !alreadyShared.has(m.userId))
                      .map((member) => (
                        <SelectItem key={member.userId} value={member.userId}>
                          {member.name || member.email} · {member.role}
                        </SelectItem>
                      ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1.5">
                <Label className="text-[11px] font-normal text-fg-subtle">Access</Label>
                <Select value={access} onValueChange={(v) => setAccess((v as DashboardAccess) ?? "view")}>
                  <SelectTrigger className="h-8 w-36 text-xs">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {(Object.keys(ACCESS_LABEL) as DashboardAccess[]).map((a) => (
                      <SelectItem key={a} value={a}>
                        {ACCESS_LABEL[a]}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <Button
                size="sm"
                disabled={!subjectId || addGrant.isPending}
                onClick={() => addGrant.mutate({ subjectType: "user", subjectId, access })}
              >
                Share
              </Button>
            </div>

            <p className="text-[11px] text-fg-subtle">
              A share never grants more than someone&apos;s workspace role already allows — giving a
              viewer &ldquo;can edit&rdquo; still leaves them a viewer.
            </p>

            <div className="max-h-56 space-y-1.5 overflow-y-auto">
              <QueryState
                isLoading={grants.isLoading}
                isError={grants.isError}
                error={grants.error}
                isEmpty={grantItems.length === 0}
                emptyTitle="Shared with the whole workspace"
                emptyText="Everyone here can open it, at whatever their role allows. Share it with someone specific to restrict it to them."
              >
                {grantItems.map((grant) => {
                  const member = memberItems.find((m) => m.userId === grant.subjectId);
                  return (
                    <div
                      key={grant.id}
                      className="flex items-center justify-between gap-3 rounded-md border border-border bg-elev-2 px-3 py-2"
                    >
                      <div className="min-w-0">
                        <p className="truncate text-xs text-foreground">
                          {grant.subjectType === "workspace"
                            ? "Everyone in this workspace"
                            : (member?.name ?? member?.email ?? grant.subjectId)}
                        </p>
                        <p className="text-[11px] text-fg-subtle">{ACCESS_LABEL[grant.access]}</p>
                      </div>
                      <Button
                        variant="ghost"
                        size="sm"
                        className="text-error"
                        onClick={() => removeGrant.mutate(grant.id)}
                      >
                        <Trash2 className="size-3.5" />
                      </Button>
                    </div>
                  );
                })}
              </QueryState>
            </div>

            {grantItems.length > 0 &&
              !grantItems.some((g) => g.subjectType === "workspace") && (
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() =>
                    addGrant.mutate({ subjectType: "workspace", subjectId: workspaceId, access: "view" })
                  }
                >
                  Also let everyone in the workspace view it
                </Button>
              )}
          </TabsContent>

          {/* ── public link ───────────────────────────────────────────────── */}
          <TabsContent value="link" className="space-y-3">
            <p className="text-[13px] text-muted-foreground">
              Anyone with this URL can read the dashboard, without signing in. Rotating it revokes
              the old one.
            </p>
            {shareUrl ? (
              <div className="flex flex-wrap items-center gap-2">
                <code className="min-w-0 flex-1 truncate rounded-md border border-border bg-elev-2 px-2 py-1.5 text-xs">
                  {shareUrl}
                </code>
                <Button variant="outline" size="sm" onClick={() => copy(shareUrl, "Link")}>
                  <Copy className="mr-2 size-3.5" />
                  Copy
                </Button>
                <Button variant="ghost" size="sm" disabled={sharing} onClick={() => onShare(true)}>
                  <RefreshCw className="mr-2 size-3.5" />
                  Rotate
                </Button>
              </div>
            ) : (
              <Button size="sm" disabled={sharing} onClick={() => onShare(false)}>
                <Link2 className="mr-2 size-3.5" />
                Create a public link
              </Button>
            )}
          </TabsContent>

          {/* ── embed ─────────────────────────────────────────────────────── */}
          <TabsContent value="embed" className="space-y-3">
            <p className="text-[13px] text-muted-foreground">
              Your application signs a short-lived token with the embed&apos;s key and drops it into
              an iframe. We never see who your viewer is, and they never hold a credential of ours.
            </p>

            <div className="flex items-end gap-2">
              <div className="flex-1 space-y-1.5">
                <Label className="text-[11px] font-normal text-fg-subtle">Name</Label>
                <Input
                  value={embedName}
                  onChange={(e) => setEmbedName(e.target.value)}
                  placeholder="Customer portal"
                  className="h-8 text-xs"
                />
              </div>
              <Button
                size="sm"
                disabled={!embedName.trim() || createEmbed.isPending}
                onClick={() => createEmbed.mutate(embedName.trim())}
              >
                Create
              </Button>
            </div>

            {newKey && (
              <div className="space-y-2 rounded-md bg-warn/12 p-3">
                <p className="text-xs font-medium text-warn">
                  Copy this signing key now — it is not shown again.
                </p>
                <code className="block break-all rounded-md border border-border bg-elev-2 px-2 py-1.5 text-[11px] text-foreground">
                  {newKey.key}
                </code>
                <Button variant="outline" size="sm" onClick={() => copy(newKey.key, "Signing key")}>
                  <Copy className="mr-2 size-3.5" />
                  Copy key
                </Button>
              </div>
            )}

            <div className="max-h-56 space-y-1.5 overflow-y-auto">
              <QueryState
                isLoading={embeds.isLoading}
                isError={embeds.isError}
                error={embeds.error}
                isEmpty={embedItems.length === 0}
                emptyTitle="No embeds yet"
                emptyText="Create one to put this dashboard inside your own product."
              >
                {embedItems.map((embed) => (
                  <div key={embed.id} className="space-y-2 rounded-md border border-border bg-elev-2 px-3 py-2">
                    <div className="flex items-center justify-between gap-3">
                      <div className="min-w-0">
                        <p className="truncate text-xs text-foreground">{embed.name}</p>
                        <p className="truncate tabular-nums text-[11px] text-fg-subtle">{embed.id}</p>
                      </div>
                      <div className="flex shrink-0 items-center gap-1">
                        {embed.revokedAt ? (
                          <StatusPill status="error" className="w-[74px] justify-center">
                            revoked
                          </StatusPill>
                        ) : (
                          <>
                            <Button
                              variant="ghost"
                              size="sm"
                              disabled={preview.isPending}
                              onClick={() => preview.mutate(embed.id)}
                            >
                              Preview
                            </Button>
                            <Button
                              variant="ghost"
                              size="sm"
                              className="text-error"
                              onClick={() => {
                                void (async () => {
                                  if (
                                    await confirmAction({
                                      title: `Revoke embed "${embed.name}"?`,
                                      description:
                                        "Every token it signed stops working immediately, including ones already in a page.",
                                      confirmLabel: "Revoke embed",
                                      tone: "danger",
                                    })
                                  ) {
                                    revokeEmbed.mutate(embed.id);
                                  }
                                })();
                              }}
                            >
                              <Trash2 className="size-3.5" />
                            </Button>
                          </>
                        )}
                      </div>
                    </div>
                    {!embed.revokedAt && (
                      <details className="text-[11px] text-fg-subtle">
                        <summary className="cursor-pointer hover:text-foreground">How to embed it</summary>
                        <pre className="mt-2 overflow-x-auto rounded-md border border-border bg-card p-2 font-mono text-[11px] leading-relaxed text-muted-foreground">
{`<script src="${typeof window === "undefined" ? "" : window.location.origin}/embed/embed.js"></script>
<div id="report"></div>
<script>
  IbrahimEmbed.mount("#report", {
    url: "${embed.url}",
    // minted by YOUR backend with this embed's signing key (HS256):
    //   { kid: "${embed.id}" } . { embedId: "${embed.id}", exp, filters }
    token: "<signed-token>",
  });
</script>`}
                        </pre>
                      </details>
                    )}
                  </div>
                ))}
              </QueryState>
            </div>

            {previewUrl && (
              <div className="flex items-center gap-2">
                <a
                  href={previewUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className={cn("text-xs text-primary underline underline-offset-2")}
                >
                  Open the preview
                </a>
                <span className="text-[11px] text-fg-subtle">expires in 15 minutes</span>
              </div>
            )}
          </TabsContent>
        </Tabs>
      </DialogContent>
    </Dialog>
  );
}
