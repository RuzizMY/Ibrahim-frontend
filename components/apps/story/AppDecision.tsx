"use client";

// docs/APPS.md "new app overview" — a decision dashboard, not deployment history:
// a verdict and the sentence behind it, what needs attention, how confident the
// delivery is, where it runs, and the next safe step. Every line is evidence-linked
// through `Evidence`, so it opens with the app, environment and range applied.
//
// Nothing is judged here. The verdict, the findings and the recommendations come
// from `GET /applications/:id/overview`, which reads them off rows the specialist
// modules own; the page only words and links them.

import Link from "next/link";
import { useQueryClient } from "@tanstack/react-query";
import { Boxes, Cloud, Globe, History, Loader2, Undo2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Eyebrow, Frame, Meta, Notice, StatusDot, StatusPill, Widget, type Status } from "@/components/ops";
import { QueryState } from "@/components/api/QueryState";
import { toast } from "@/components/api/toast";
import { ExplainWithAssistant } from "@/components/assistant/ExplainWithAssistant";
import { Evidence, useLinkContext } from "@/components/apps/story/Evidence";
import { ServiceMap } from "@/components/apps/story/ServiceMap";
import { SafetySetupAction } from "@/components/apps/story/SafetySetupSheet";
import { useAppOverview } from "@/hooks/api/useApplications";
import { useRollbackDeployment } from "@/hooks/api/useDeployments";
import { queryKeys } from "@/hooks/api/queryKeys";
import type { AppVerdict, ConfidenceItem, Recommendation, RuntimeFacet } from "@/lib/api/endpoints/applications";
import { useAppScope } from "@/lib/app-context";
import { relativeTime } from "@/lib/infra-format";

const VERDICT: Record<AppVerdict, { tone: Status; label: string }> = {
  healthy: { tone: "ok", label: "healthy" },
  attention: { tone: "warn", label: "needs attention" },
  failing: { tone: "error", label: "failing" },
  not_deployed: { tone: "neutral", label: "not deployed" },
};

const CONFIDENCE_TONE: Record<ConfidenceItem["state"], Status> = {
  pass: "ok",
  fail: "error",
  warn: "warn",
  running: "deploy",
  unknown: "neutral",
};

export function AppDecision({ appId, appName }: { appId: string; appName: string }) {
  const scope = useAppScope(appId);
  const ctx = useLinkContext(appId);
  const query = useAppOverview(appId, {
    ...(scope.environmentId ? { environmentId: scope.environmentId } : {}),
    range: scope.range,
  });
  const o = query.data;
  const rollbackRec = o?.recommendations.find((r) => r.action?.kind === "rollback") ?? null;

  return (
    <QueryState isLoading={query.isLoading} isError={query.isError} error={query.error} onRetry={() => query.refetch()} className="py-8">
      {o && (
        <div className="space-y-3">
          <Frame
            crumbs={[appName, o.environmentName ?? "environment", "now"]}
            right={<Meta parts={[`refreshed ${relativeTime(o.generatedAt)}`]} />}
          >
            <div className="space-y-3 rounded-lg border border-border bg-card p-4 surface-highlight">
              <div className="flex flex-wrap items-center gap-2">
                <StatusPill status={VERDICT[o.verdict].tone}>{VERDICT[o.verdict].label}</StatusPill>
                {o.live && <StatusPill status="ok">{o.live.version} live</StatusPill>}
              </div>
              <p className="max-w-3xl text-[15px] leading-relaxed text-foreground">{o.headline}</p>
              <div className="flex flex-wrap items-center gap-2">
                <ExplainWithAssistant
                  scope={{ kind: "application", id: appId, label: appName }}
                  seed={o.attention[0] ? `${o.attention[0].title} — what is causing this?` : undefined}
                />
                {rollbackRec && <RollbackButton appId={appId} rec={rollbackRec} />}
                <Button variant="outline" size="sm" render={<Link href={`/apps/${appId}/timeline`} />}>
                  <History className="size-3.5" />
                  View evidence
                </Button>
              </div>
            </div>
          </Frame>

          <div className="grid gap-3 lg:grid-cols-3">
            <Widget title="What needs attention" meta={o.attention.length ? `${o.attention.length}` : "nothing"}>
              {o.attention.length === 0 ? (
                <p className="text-xs text-muted-foreground">
                  {o.verdict === "not_deployed" ? "Deploy it and this fills in." : "Nothing on this environment needs a look."}
                </p>
              ) : (
                <ul className="space-y-2.5">
                  {o.attention.map((a) => (
                    <li key={a.id} className="flex items-start gap-2 text-xs">
                      <StatusDot status={a.severity === "info" ? "info" : a.severity} className="mt-1.5" />
                      <div className="min-w-0">
                        <Evidence link={a.link} ctx={ctx} className="text-foreground">
                          {a.title}
                        </Evidence>
                        {a.evidence && <div className="mt-0.5 text-[11px] text-fg-subtle">{a.evidence}</div>}
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </Widget>

            <Widget title="Delivery confidence" meta="what is live, and what vouches for it">
              <ul className="space-y-2">
                {o.confidence.map((c) => (
                  <li key={c.id} className="flex items-start gap-2 text-xs">
                    <StatusDot status={CONFIDENCE_TONE[c.state]} className="mt-1.5" />
                    <div className="min-w-0 flex-1">
                      <span className="text-fg-subtle">{c.label} · </span>
                      <Evidence link={c.link} ctx={ctx} className="text-foreground">
                        {c.detail}
                      </Evidence>
                    </div>
                    <SafetySetupAction appId={appId} item={c} />
                  </li>
                ))}
              </ul>
            </Widget>

            <Widget title="Runtime" meta="where it runs right now">
              <ul className="space-y-2.5">
                <RuntimeRow icon={<Boxes className="size-3.5" />} facet={o.runtime.kubernetes} empty="Not on a Kubernetes target" ctx={ctx} />
                <RuntimeRow icon={<Cloud className="size-3.5" />} facet={o.runtime.cloud} empty="No cloud account linked" ctx={ctx} />
                <RuntimeRow icon={<Globe className="size-3.5" />} facet={o.runtime.edge} empty="No domain attached" ctx={ctx} />
              </ul>
            </Widget>
          </div>

          {o.recommendations.length > 0 && (
            <Widget title="Suggested next steps" meta="only where the evidence for it is on this page">
              <ul className="space-y-2.5">
                {o.recommendations.map((r) => (
                  <li key={r.id} className="flex flex-wrap items-start justify-between gap-3 text-xs">
                    <div className="min-w-0">
                      <Evidence link={r.link} ctx={ctx} className="text-foreground">
                        {r.title}
                      </Evidence>
                      <div className="mt-0.5 text-[11px] text-fg-subtle">{r.reason}</div>
                    </div>
                    {r.action?.kind === "rollback" && <RollbackButton appId={appId} rec={r} />}
                  </li>
                ))}
              </ul>
            </Widget>
          )}

          {o.map.nodes.length > 1 && <ServiceMap nodes={o.map.nodes} edges={o.map.edges} ctx={ctx} />}

          {(o.gaps.length > 0 || o.freshness.length > 0) && (
            <div className="space-y-1.5">
              {o.freshness.length > 0 && (
                <Meta
                  className="block text-[11px]"
                  parts={o.freshness.map((f) => `${f.source} ${f.observedAt ? relativeTime(f.observedAt) : "never"}`)}
                />
              )}
              {o.gaps.map((g) => (
                <Notice key={g} tone="neutral">
                  {g}
                </Notice>
              ))}
            </div>
          )}
        </div>
      )}
    </QueryState>
  );
}

function RuntimeRow({
  icon,
  facet,
  empty,
  ctx,
}: {
  icon: React.ReactNode;
  facet: RuntimeFacet | null;
  empty: string;
  ctx: ReturnType<typeof useLinkContext>;
}) {
  return (
    <li className="flex items-start gap-2 text-xs">
      <span className="mt-0.5 text-fg-subtle">{icon}</span>
      {facet ? (
        <div className="min-w-0">
          <div className="flex items-center gap-1.5">
            <StatusDot status={facet.tone} />
            <span className="text-fg-subtle">{facet.label}</span>
          </div>
          <Evidence link={facet.link} ctx={ctx} className="mt-0.5 block text-foreground">
            {facet.summary}
          </Evidence>
        </div>
      ) : (
        <span className="text-muted-foreground">{empty}</span>
      )}
    </li>
  );
}

function RollbackButton({ appId, rec }: { appId: string; rec: Recommendation }) {
  const rollback = useRollbackDeployment();
  const qc = useQueryClient();
  if (rec.action?.kind !== "rollback") return null;
  const { fromDeploymentId, toVersion } = rec.action;
  return (
    <Button
      variant="outline"
      size="sm"
      disabled={rollback.isPending}
      onClick={() => {
        if (!window.confirm(`Roll back to ${toVersion}? The current version stops serving.`)) return;
        rollback.mutate(fromDeploymentId, {
          onSuccess: () => {
            toast.success(`Rolling back to ${toVersion}`);
            void qc.invalidateQueries({ queryKey: queryKeys.application(appId) });
          },
          onError: (err) => toast.error(err instanceof Error ? err.message : "Rollback failed to start"),
        });
      }}
    >
      {rollback.isPending ? <Loader2 className="size-3.5 animate-spin" /> : <Undo2 className="size-3.5" />}
      Roll back to {toVersion}
    </Button>
  );
}
