"use client";

// docs/CI_GAPS.md B6 — a preview environment per pull request. A green PR build
// deploys its release to a workload of its own (`<app>-pr-<n>`), the URL lands
// on the PR comment, and closing or merging the PR removes it. Kubernetes and
// Vercel only — the targets where removing exactly what we made is one call.
// A pull request from a fork never gets one.

import { useState } from "react";
import Link from "next/link";
import { ExternalLink, Eye, Loader2, Trash2 } from "lucide-react";
import { EmptyState, Frame, Notice, StatusPill, type Status } from "@/components/ops";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { toast } from "@/components/api/toast";
import { useAppPreviews, useRemoveAppPreview, useSaveAppPreviewSettings } from "@/hooks/api/useApplications";
import { useDeployTargets } from "@/hooks/api/useDeployments";
import { isApiError } from "@/lib/api";
import type { AppPreviewSettings, AppPreviewStatus } from "@/lib/api/endpoints/applications";

const FOLLOW = "__follow__";
const SUPPORTED = new Set(["kubernetes", "vercel"]);

const TONE: Record<AppPreviewStatus, Status> = {
  deploying: "deploy",
  live: "ok",
  failed: "error",
  removing: "deploy",
  removed: "neutral",
  refused: "warn",
};

export function PreviewsCard({ appId, appName, projectId }: { appId: string; appName: string; projectId: string | null }) {
  const q = useAppPreviews(appId);
  const save = useSaveAppPreviewSettings(appId);
  const remove = useRemoveAppPreview(appId);
  const targets = (useDeployTargets({ limit: 100 }).data?.items ?? []).filter((t) => SUPPORTED.has(t.type));
  // null = untouched: the form shows what the server holds until somebody edits it
  const [edited, setDraft] = useState<AppPreviewSettings | null>(null);

  if (!projectId) return null;
  const state = q.data;
  const draft = edited ?? state?.settings ?? null;
  const previews = (state?.previews ?? []).filter((p) => p.status !== "removed").concat((state?.previews ?? []).filter((p) => p.status === "removed").slice(0, 5));
  const dirty = !!draft && !!state && JSON.stringify(draft) !== JSON.stringify(state.settings);

  const submit = (next: AppPreviewSettings) =>
    save.mutate(next, {
      onSuccess: (res) => {
        setDraft(res.settings);
        toast.success(res.settings.enabled ? "Previews on" : "Previews off");
      },
      onError: (err) => toast.error(isApiError(err) ? err.message : "Could not save preview settings"),
    });

  return (
    <Frame crumbs={[appName, "settings", "previews"]} bodyClassName="space-y-4">
      <div>
        <p className="flex items-center gap-2 text-xs font-medium text-foreground">
          <Eye className="size-4 text-fg-subtle" /> Pull request previews
        </p>
        <p className="mt-0.5 text-[13px] text-muted-foreground">
          Each pull request that builds green gets its own copy of the application, with its URL on the pull request.
          Closing or merging the pull request removes it. Previews use the staging environment&apos;s variables, and a
          pull request from a fork never gets one.
        </p>
      </div>

      {q.isLoading || !draft || !state ? (
        <div className="h-24 animate-pulse rounded bg-muted/50" />
      ) : (
        <>
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label className="text-xs">Runs on</Label>
              <Select
                value={draft.targetId ?? FOLLOW}
                onValueChange={(v) => setDraft({ ...draft, targetId: !v || v === FOLLOW ? null : v })}
              >
                <SelectTrigger className="h-8 w-full text-[13px]">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={FOLLOW}>Same target as staging</SelectItem>
                  {targets.map((t) => (
                    <SelectItem key={t.id} value={t.id}>
                      {t.name} · {t.type}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              {state.target && !draft.targetId && (
                <p className="text-[11px] text-fg-subtle">
                  Currently {state.target.name} · {state.target.type}
                </p>
              )}
            </div>
            <div className="space-y-1.5">
              <Label className="text-xs" htmlFor="preview-domain">Preview domain</Label>
              <Input
                id="preview-domain"
                className="h-8 text-[13px]"
                placeholder="preview.example.com"
                value={draft.baseDomain ?? ""}
                onChange={(e) => setDraft({ ...draft, baseDomain: e.target.value.trim() || null })}
              />
              <p className="text-[11px] text-fg-subtle">
                {draft.baseDomain
                  ? `Pull request 42 answers on pr-42.${draft.baseDomain} — point *.${draft.baseDomain} at the cluster's ingress. Vercel uses its own URL.`
                  : "Kubernetes previews get a URL only with a domain. Vercel uses its own."}
              </p>
            </div>
            <div className="space-y-1.5">
              <Label className="text-xs" htmlFor="preview-ttl">Remove after (hours)</Label>
              <Input
                id="preview-ttl"
                type="number"
                min={1}
                max={720}
                className="h-8 text-[13px] tabular-nums"
                value={draft.ttlHours}
                onChange={(e) => setDraft({ ...draft, ttlHours: Math.max(1, Math.min(720, Number(e.target.value) || 1)) })}
              />
            </div>
            <div className="space-y-1.5">
              <Label className="text-xs" htmlFor="preview-max">At most open at once</Label>
              <Input
                id="preview-max"
                type="number"
                min={1}
                max={50}
                className="h-8 text-[13px] tabular-nums"
                value={draft.maxOpen}
                onChange={(e) => setDraft({ ...draft, maxOpen: Math.max(1, Math.min(50, Number(e.target.value) || 1)) })}
              />
            </div>
          </div>

          {state.refusal && <Notice tone="warn">{state.refusal}</Notice>}
          {state.settings.enabled && state.pipelineRunsOnPullRequests === false && (
            <Notice tone="warn">
              This pipeline does not build pull requests, so no preview will ever start. Add a{" "}
              <code className="font-mono">pullRequest</code> trigger in the{" "}
              <Link className="underline" href={`/apps/${appId}/pipeline?mode=yaml`}>
                pipeline YAML
              </Link>
              .
            </Notice>
          )}
          {state.settings.enabled && state.pipelineRunsOnPullRequests === null && (
            <Notice tone="info">
              The pipeline file lives in the repository — it needs a pull-request trigger for previews to start.
            </Notice>
          )}

          <div className="flex flex-wrap items-center gap-2">
            {state.settings.enabled ? (
              <>
                <Button size="sm" disabled={!dirty || save.isPending} onClick={() => submit(draft)}>
                  {save.isPending && <Loader2 className="size-3.5 animate-spin" />} Save
                </Button>
                <Button size="sm" variant="outline" disabled={save.isPending} onClick={() => submit({ ...draft, enabled: false })}>
                  Turn off
                </Button>
              </>
            ) : (
              <Button size="sm" disabled={save.isPending} onClick={() => submit({ ...draft, enabled: true })}>
                {save.isPending && <Loader2 className="size-3.5 animate-spin" />} Turn on previews
              </Button>
            )}
            {state.settings.enabled && (
              <span className="text-[11px] text-fg-subtle">Turning off stops new previews; open ones stay until their pull request closes.</span>
            )}
          </div>

          {previews.length === 0 ? (
            state.settings.enabled && (
              <EmptyState icon={<Eye />} title="No previews yet" description="The next green pull-request build will make one." />
            )
          ) : (
            <ul className="divide-y divide-border rounded-lg border border-border bg-elev-2">
              {previews.map((p) => (
                <li key={p.id} className="flex flex-wrap items-center gap-2 px-3 py-2 text-xs">
                  <StatusPill status={TONE[p.status]} className="w-[74px] justify-center">
                    {p.status}
                  </StatusPill>
                  <span className="font-medium tabular-nums text-foreground">
                    {p.prUrl ? (
                      <a href={p.prUrl} target="_blank" rel="noreferrer" className="hover:underline">
                        #{p.prNumber}
                      </a>
                    ) : (
                      `#${p.prNumber}`
                    )}
                  </span>
                  <span className="text-muted-foreground">{p.branch}</span>
                  {p.runNumber && <span className="text-fg-subtle tabular-nums">build #{p.runNumber}</span>}
                  {p.url && p.status === "live" && (
                    <a href={p.url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-foreground hover:underline">
                      {p.url.replace(/^https?:\/\//, "")} <ExternalLink className="size-3" />
                    </a>
                  )}
                  {p.status !== "removed" && p.status !== "removing" && p.status !== "refused" && (
                    <Button
                      variant="ghost"
                      size="icon"
                      className="ml-auto size-7"
                      aria-label={`Remove preview of pull request ${p.prNumber}`}
                      disabled={remove.isPending}
                      onClick={() =>
                        remove.mutate(p.id, {
                          onSuccess: () => toast.success(`Removing the preview of #${p.prNumber}`),
                          onError: (err) => toast.error(isApiError(err) ? err.message : "Could not remove the preview"),
                        })
                      }
                    >
                      <Trash2 className="size-3.5" />
                    </Button>
                  )}
                  {p.error && <p className="w-full text-[11px] text-muted-foreground">{p.error}</p>}
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </Frame>
  );
}
