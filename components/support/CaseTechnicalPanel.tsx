"use client";

// PLAN_10 Phase 6 — the case ↔ technical-signal panel.
//
// Three views over the same seam: what the platform *suggests* is related, what
// somebody has actually linked, and the merged technical timeline. The suggestion
// list never links anything by itself — every candidate shows the deterministic
// signals that surfaced it and waits for a human to accept it.
import { useState } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  Activity,
  BellRing,
  ExternalLink,
  FileText,
  GitBranch,
  GitCommitHorizontal,
  Link2,
  ListTree,
  Loader2,
  Radar,
  RefreshCw,
  Trash2,
  Waypoints,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { QueryState } from "@/components/api/QueryState";
import { toast } from "@/components/api/toast";
import { isApiError } from "@/lib/api";
import type {
  CorrelationCandidate,
  SupportCaseLink,
  TechnicalTimelineEntry,
} from "@/lib/api/endpoints/support";
import {
  useCaseCorrelations,
  useCaseTechnicalLinks,
  useCaseTechnicalTimeline,
  useDeleteSupportCaseLink,
  useLinkTechnicalResource,
} from "@/hooks/api/useSupport";
import { timeAgo } from "./shared";

type Tab = "suggested" | "linked" | "timeline";

const KIND_ICON: Record<string, typeof FileText> = {
  log: FileText,
  trace: Waypoints,
  deployment: GitBranch,
  alert: BellRing,
  commit: GitCommitHorizontal,
  evidence: Radar,
  case: Activity,
};

const KIND_LABEL: Record<string, string> = {
  log: "Log",
  trace: "Trace",
  deployment: "Deployment",
  alert: "Alert",
  commit: "Commit",
  application: "Application",
  service: "Service",
  pod: "Pod",
  dashboard: "Dashboard",
  case: "Case",
  evidence: "Evidence",
};

function ConfidenceBadge({ confidence }: { confidence: CorrelationCandidate["confidence"] }) {
  const cls =
    confidence === "high"
      ? "border-emerald-500 text-emerald-500"
      : confidence === "medium"
        ? "border-amber-500 text-amber-500"
        : "border-border/60 text-muted-foreground";
  return (
    <Badge variant="outline" className={cls}>
      {confidence} confidence
    </Badge>
  );
}

function KindIcon({ kind, className }: { kind: string; className?: string }) {
  const Icon = KIND_ICON[kind] ?? Link2;
  return <Icon className={className ?? "h-4 w-4 text-muted-foreground"} />;
}

export function CaseTechnicalPanel({ caseId }: { caseId: string }) {
  const [tab, setTab] = useState<Tab>("suggested");
  const correlations = useCaseCorrelations(caseId, tab === "suggested");
  const links = useCaseTechnicalLinks(caseId);
  const timeline = useCaseTechnicalTimeline(caseId, tab === "timeline");
  const linkResource = useLinkTechnicalResource();
  const removeLink = useDeleteSupportCaseLink();

  const report = correlations.data;
  const linked = new Set(report?.linked ?? []);
  // the linked set from the correlation report only refreshes with the report;
  // the links query is the live one, so union the two to keep the button honest
  for (const link of links.data?.items ?? []) linked.add(`${link.targetType}:${link.targetId}`);

  // Deliberately the four correlated kinds only. A commit is never a *candidate*
  // — nothing about a case implies which commit fixed it — so it arrives through
  // the picker or a token in a note, never from this list.
  const accept = (candidate: CorrelationCandidate) => {
    if (
      candidate.targetType !== "log" &&
      candidate.targetType !== "trace" &&
      candidate.targetType !== "deployment" &&
      candidate.targetType !== "alert"
    ) {
      return;
    }
    void linkResource
      .mutateAsync({ caseId, targetType: candidate.targetType, targetId: candidate.targetId })
      .then(() => toast.success(`${KIND_LABEL[candidate.targetType]} linked to the case`))
      .catch((err) => toast.error(isApiError(err) ? err.message : "Link failed"));
  };

  return (
    <Card>
      <CardHeader className="pb-2">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <CardTitle className="flex items-center gap-2 text-sm">
              <Radar className="h-4 w-4" />
              Technical correlation
            </CardTitle>
            <CardDescription>
              Logs, traces, deployments and alerts around this case. Correlation is evidence, not cause.
            </CardDescription>
          </div>
          <div className="flex items-center gap-1">
            {(["suggested", "linked", "timeline"] as Tab[]).map((t) => (
              <Button
                key={t}
                size="sm"
                variant={tab === t ? "default" : "ghost"}
                onClick={() => setTab(t)}
                className="h-8 capitalize"
              >
                {t}
                {t === "linked" && (links.data?.items.length ?? 0) > 0 && (
                  <span className="ml-1 text-xs opacity-70">{links.data?.items.length}</span>
                )}
              </Button>
            ))}
          </div>
        </div>
      </CardHeader>

      <CardContent className="space-y-4">
        {tab === "suggested" && (
          <>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-xs text-muted-foreground">
                {report
                  ? `Anchored on the first symptom at ${new Date(report.firstSymptomAt).toLocaleString()}`
                  : "Matching trace ids, request ids, services and deploy windows…"}
              </p>
              <Button
                size="sm"
                variant="outline"
                className="h-8"
                onClick={() => void correlations.refetch()}
                disabled={correlations.isFetching}
              >
                {correlations.isFetching ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <RefreshCw className="h-3.5 w-3.5" />
                )}
                <span className="ml-1">Re-run</span>
              </Button>
            </div>

            {report && report.subject.serviceNames.length === 0 && !report.identifiers.traceIds.length && (
              <div className="flex items-start gap-2 rounded-lg border border-amber-500/30 bg-amber-500/5 p-3 text-xs">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-500" />
                <span className="text-muted-foreground">
                  This case names no application or service and its evidence carries no trace id, so only
                  workspace-wide deployment and alert windows could be searched. Setting the application on
                  the case sharpens every suggestion below.
                </span>
              </div>
            )}

            {report && report.degraded.length > 0 && (
              <div className="rounded-lg border border-destructive/30 bg-destructive/5 p-3 text-xs text-muted-foreground">
                Some sources could not be searched: {report.degraded.join("; ")}
              </div>
            )}

            <QueryState
              isLoading={correlations.isLoading}
              isError={correlations.isError}
              error={correlations.error}
              isEmpty={(report?.candidates.length ?? 0) === 0}
              emptyIcon={Radar}
              emptyTitle="Nothing correlated"
              emptyText="No logs, traces, deployments or alerts matched this case's identifiers or time window."
              onRetry={() => correlations.refetch()}
            >
              <div className="space-y-2">
                {(report?.candidates ?? []).map((candidate) => {
                  const key = `${candidate.targetType}:${candidate.targetId}`;
                  const already = linked.has(key);
                  return (
                    <div
                      key={key}
                      className="rounded-lg border border-border/60 bg-muted/30 p-3 transition-colors hover:border-border"
                    >
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div className="flex min-w-0 items-start gap-2">
                          <KindIcon kind={candidate.targetType} className="mt-0.5 h-4 w-4 text-muted-foreground" />
                          <div className="min-w-0">
                            <p className="truncate text-sm font-medium">{candidate.title}</p>
                            <p className="truncate text-xs text-muted-foreground">{candidate.detail}</p>
                          </div>
                        </div>
                        <div className="flex shrink-0 items-center gap-2">
                          <ConfidenceBadge confidence={candidate.confidence} />
                          <Link
                            href={candidate.href}
                            className="text-muted-foreground hover:text-primary"
                            title={`Open in ${KIND_LABEL[candidate.targetType] ?? candidate.targetType}`}
                          >
                            <ExternalLink className="h-3.5 w-3.5" />
                          </Link>
                          <Button
                            size="sm"
                            variant={already ? "ghost" : "outline"}
                            className="h-7"
                            disabled={already || linkResource.isPending}
                            onClick={() => accept(candidate)}
                          >
                            {already ? "Linked" : "Link"}
                          </Button>
                        </div>
                      </div>
                      <ul className="mt-2 space-y-0.5 pl-6">
                        {candidate.signals.map((signal) => (
                          <li key={signal} className="text-xs text-muted-foreground">
                            · {signal}
                          </li>
                        ))}
                      </ul>
                      {candidate.at && (
                        <p className="mt-1 pl-6 text-xs text-muted-foreground">{timeAgo(candidate.at)}</p>
                      )}
                    </div>
                  );
                })}
              </div>
            </QueryState>
          </>
        )}

        {tab === "linked" && (
          <QueryState
            isLoading={links.isLoading}
            isError={links.isError}
            error={links.error}
            isEmpty={(links.data?.items.length ?? 0) === 0}
            emptyIcon={Link2}
            emptyTitle="Nothing linked yet"
            emptyText="Accept a suggestion, or link a log line or trace from its own page."
            onRetry={() => links.refetch()}
          >
            <div className="space-y-2">
              {(links.data?.items ?? []).map((link: SupportCaseLink) => (
                <div key={link.id} className="group flex items-start gap-2 rounded-lg border border-border/60 p-3">
                  <KindIcon kind={link.targetType} className="mt-0.5 h-4 w-4 text-muted-foreground" />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium">
                      {link.data?.title ?? `${KIND_LABEL[link.targetType] ?? link.targetType} ${link.targetId}`}
                    </p>
                    <p className="truncate text-xs text-muted-foreground">{link.data?.detail ?? link.note}</p>
                    <p className="mt-0.5 text-xs text-muted-foreground">
                      {KIND_LABEL[link.targetType] ?? link.targetType}
                      {link.data?.at ? ` · ${timeAgo(String(link.data.at))}` : ""} · linked{" "}
                      {timeAgo(link.createdAt)}
                    </p>
                  </div>
                  <div className="flex shrink-0 items-center gap-2">
                    {link.data?.href && (
                      <Link href={String(link.data.href)} className="text-muted-foreground hover:text-primary">
                        <ExternalLink className="h-3.5 w-3.5" />
                      </Link>
                    )}
                    {/* a commit's link is the provider's, not a route of ours */}
                    {!link.data?.href && typeof link.data?.url === "string" && link.data.url && (
                      <a
                        href={link.data.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="text-muted-foreground hover:text-primary"
                      >
                        <ExternalLink className="h-3.5 w-3.5" />
                      </a>
                    )}
                    <button
                      className="opacity-0 transition-opacity group-hover:opacity-100"
                      onClick={() =>
                        void removeLink
                          .mutateAsync(link.id)
                          .catch((err) => toast.error(isApiError(err) ? err.message : "Unlink failed"))
                      }
                    >
                      <Trash2 className="h-3.5 w-3.5 text-muted-foreground hover:text-destructive" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </QueryState>
        )}

        {tab === "timeline" && (
          <QueryState
            isLoading={timeline.isLoading}
            isError={timeline.isError}
            error={timeline.error}
            isEmpty={(timeline.data?.items.length ?? 0) === 0}
            emptyIcon={ListTree}
            emptyTitle="No technical timeline yet"
            emptyText="Case events, evidence and linked resources appear here in time order."
            onRetry={() => timeline.refetch()}
          >
            <div className="space-y-0">
              {(timeline.data?.items ?? []).map((entry: TechnicalTimelineEntry, i) => (
                <div key={`${entry.at}-${i}`} className="flex gap-3 pb-4 last:pb-0">
                  <div className="flex flex-col items-center pt-1">
                    <KindIcon kind={entry.kind} className="h-3.5 w-3.5 text-muted-foreground" />
                    <span className="mt-1 w-px flex-1 bg-border/60" />
                  </div>
                  <div className="min-w-0 flex-1 pb-1">
                    <div className="flex items-start justify-between gap-2">
                      <p className="text-sm">{entry.title}</p>
                      {entry.href && (
                        <Link href={entry.href} className="shrink-0 text-muted-foreground hover:text-primary">
                          <ExternalLink className="h-3.5 w-3.5" />
                        </Link>
                      )}
                    </div>
                    {entry.detail && (
                      <p className="truncate text-xs text-muted-foreground">{entry.detail}</p>
                    )}
                    <p className="text-xs text-muted-foreground">
                      {KIND_LABEL[entry.kind] ?? entry.kind} · {new Date(entry.at).toLocaleString()}
                    </p>
                  </div>
                </div>
              ))}
            </div>
          </QueryState>
        )}
      </CardContent>
    </Card>
  );
}
