"use client";

import { useMemo, useState, type ReactNode } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useQuery } from "@tanstack/react-query";
import {
  Activity,
  Archive,
  BadgeCheck,
  Boxes,
  BrainCircuit,
  Code2,
  Database,
  GitFork,
  Globe,
  Layers,
  Gauge,
  Pencil,
  ShieldCheck,
  TriangleAlert,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  EmptyState,
  FilterChips,
  Frame,
  KpiTile,
  Legend,
  Panel,
  Pill,
  ProgressBar,
  SegmentBar,
  StatCard,
  StatDetail,
  StatusPill,
  TickStrip,
  type Status,
  ValueBars,
  ValueSkeleton,
} from "@/components/ops";
import { QueryState } from "@/components/api/QueryState";
import { api } from "@/lib/api";
import { queryKeys } from "@/hooks/api/queryKeys";
import { useAuthStore } from "@/lib/auth-store";
import { useModel, useModelMonitor } from "@/hooks/api/useModels";
import {
  DEPLOY_POLICY_LABEL,
  FRAMEWORK_LABEL,
  stageTone,
  RISK_LABEL,
  SECURITY_LABEL,
  SOURCE_KIND_LABEL,
  sourceSummary,
} from "@/lib/models";
import { modelLineageScore, modelNeedsApproval } from "@/lib/ml-lifecycle";

function asId(v: string | string[] | undefined): string {
  return Array.isArray(v) ? v[0] ?? "" : v ?? "";
}

function fmtDate(iso: string | null | undefined): string {
  if (!iso) return "-";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "-";
  return date.toLocaleString();
}

const fmtPct = (rate: number) => `${(rate * 100).toFixed(rate < 0.1 ? 2 : 1)}%`;

function kv(items: Array<[string, string | undefined | null]>) {
  return items.filter((item): item is [string, string] => Boolean(item[1]));
}

/** Production is the one stage that should read as "live" at a glance. */
type DetailTab =
  | "overview"
  | "versions"
  | "experiments"
  | "metrics"
  | "artifacts"
  | "lineage"
  | "deployments"
  | "monitoring"
  | "api"
  | "access"
  | "audit";

const TABS: { value: DetailTab; label: string }[] = [
  { value: "overview", label: "Overview" },
  { value: "versions", label: "Versions" },
  { value: "experiments", label: "Experiments" },
  { value: "metrics", label: "Metrics" },
  { value: "artifacts", label: "Artifacts" },
  { value: "lineage", label: "Lineage" },
  { value: "deployments", label: "Deployments" },
  { value: "monitoring", label: "Monitoring" },
  { value: "api", label: "API" },
  { value: "access", label: "Access" },
  { value: "audit", label: "Audit" },
];

/** Label-over-value tile inside a frame body. */
function Field({ label, children, className }: { label: string; children: ReactNode; className?: string }) {
  return (
    <div className={`rounded-lg border border-border bg-elev-2 px-3.5 py-3 ${className ?? ""}`}>
      <p className="text-[11px] text-fg-subtle">{label}</p>
      <div className="mt-1 text-[13px] text-foreground">{children}</div>
    </div>
  );
}

/** Title + subtle description at the top of a tab body. */
function TabHead({ title, description, icon }: { title: string; description?: string; icon?: ReactNode }) {
  return (
    <div>
      <p className="flex items-center gap-2 text-sm font-semibold text-foreground">
        {icon && <span className="text-fg-subtle [&_svg]:size-4">{icon}</span>}
        {title}
      </p>
      {description && <p className="mt-0.5 text-[13px] text-muted-foreground">{description}</p>}
    </div>
  );
}

export default function ModelDetailPage() {
  const params = useParams();
  const id = asId(params.id);
  const modelQuery = useModel(id);
  const model = modelQuery.data;
  const versionsQuery = useQuery({
    queryKey: [...queryKeys.models({ id }), "versions"],
    queryFn: () => api.models.versions.list(id),
    enabled: !!id,
  });
  // the same 24h summary (and cache entry) the registry's API panel reads
  const statsQuery = useQuery({
    queryKey: queryKeys.models({ id, stats: true }),
    queryFn: () => api.models.stats(id),
    enabled: !!id,
  });
  const monitor = useModelMonitor(id);
  const [now] = useState(() => Date.now());
  const workspace = useAuthStore((st) => st.workspaces.find((w) => w.id === st.activeWorkspaceId) ?? null);
  const [tab, setTab] = useState<DetailTab>("overview");

  const lineage = model ? modelLineageScore(model) : { complete: 0, total: 5 };
  const metrics = useMemo(() => Object.entries(model?.registry?.metrics ?? {}), [model]);

  // card evidence
  const stats = statsQuery.data;
  const failedCalls = stats ? Math.round(stats.errorRate * stats.predictions24h) : 0;
  const errorTone: Status = !stats ? "neutral" : stats.errorRate >= 0.05 ? "error" : stats.errorRate >= 0.01 ? "warn" : "ok";
  const lineageLinks = [
    model?.registry?.lineage?.datasetVersionId,
    model?.registry?.lineage?.featureSetId,
    model?.registry?.lineage?.experimentRunId,
    model?.registry?.lineage?.trainingJobId,
    model?.registry?.lineage?.workflowRunId,
  ];
  const versions = versionsQuery.data?.items ?? [];
  const latestVersion = [...versions].sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0] ?? null;
  const WEEK_MS = 7 * 24 * 60 * 60 * 1000;
  const versionWeeks = Array.from({ length: 12 }, (_, i) => {
    const start = now - (12 - i) * WEEK_MS;
    return versions.filter((v) => {
      const t = Date.parse(v.createdAt);
      return t >= start && t < start + WEEK_MS;
    }).length;
  });
  const versionsThisQuarter = versionWeeks.reduce((n, c) => n + c, 0);
  // errors and latency open the model's Observe service when one watches it
  const observed = (card: ReactNode) =>
    monitor.data?.monitored && monitor.data.serviceId ? (
      <Link
        href={`/observe/${monitor.data.serviceId}`}
        className="flex min-w-0 rounded-xl outline-none focus-visible:ring-2 focus-visible:ring-ring [&>*]:flex-1"
      >
        {card}
      </Link>
    ) : (
      <button
        type="button"
        onClick={() => setTab("monitoring")}
        className="flex min-w-0 rounded-xl text-left outline-none focus-visible:ring-2 focus-visible:ring-ring [&>*]:flex-1"
      >
        {card}
      </button>
    );

  return (
    <div className="@container w-full space-y-5 p-3 sm:p-4">
      <QueryState
        isLoading={modelQuery.isLoading}
        isError={modelQuery.isError}
        error={modelQuery.error}
        isEmpty={!model}
        emptyIcon={BrainCircuit}
        emptyTitle="Model not found"
        emptyText="This registry entry may have been removed or you may not have access."
        onRetry={() => modelQuery.refetch()}
      >
        {model && (
          <div className="space-y-6">
            <div className="flex flex-wrap items-end justify-between gap-4">
              <div>
                <div className="mt-1.5 flex flex-wrap items-center gap-2">
                  <h1 className="text-2xl font-semibold tracking-tight">{model.name}</h1>
                  <StatusPill status={model.registry?.stage ? stageTone(model.registry.stage) : "neutral"}>
                    {model.registry?.stage ?? "development"}
                  </StatusPill>
                </div>
                <p className="mt-1 text-[13px] text-muted-foreground">
                  {SOURCE_KIND_LABEL[model.source.kind]} · v{model.version} · {model.task ?? "general"}
                </p>
              </div>
              <div className="flex flex-wrap gap-2">
                <Link href={`/models/${model.id}/edit`}>
                  <Button variant="outline" size="sm">
                    <Pencil className="size-3.5" />
                    Edit
                  </Button>
                </Link>
                <Link href="/apps?tab=activity">
                  <Button variant="outline" size="sm">
                    <Layers className="size-3.5" />
                    Deployments
                  </Button>
                </Link>
                <Link href="/observe">
                  <Button size="sm">
                    <Activity className="size-3.5" />
                    Monitoring
                  </Button>
                </Link>
              </div>
            </div>

            <div className="grid gap-3 sm:grid-cols-2 @5xl:grid-cols-3 @7xl:grid-cols-5">
              <StatCard
                icon={<Globe />}
                title="Calls"
                subtitle="last 24 hours"
                value={statsQuery.isLoading ? <ValueSkeleton /> : stats ? stats.predictions24h.toLocaleString() : "—"}
                context={stats ? "calls" : statsQuery.isError ? "not reported" : undefined}
                badge={model.apiEnabled ? { status: "ok", label: "API live" } : { status: "neutral", label: "API off" }}
                detail={
                  stats ? (
                    <StatDetail label="Via" aside={stats.workflowCalls24h ? `${stats.workflowCalls24h} from workflows` : undefined}>
                      {stats.predictRequests24h.toLocaleString()} API · {stats.assistantTurns24h.toLocaleString()} assistant
                    </StatDetail>
                  ) : undefined
                }
                footer={<span className="truncate">POST /models/{model.slug}/predict</span>}
                onClick={() => setTab("api")}
                pressed={tab === "api"}
              />
              {observed(
                <StatCard
                  className="transition-colors hover:border-border-strong"
                  icon={<TriangleAlert />}
                  title="Errors"
                  subtitle="share of calls, last 24 hours"
                  value={statsQuery.isLoading ? <ValueSkeleton /> : stats ? fmtPct(stats.errorRate) : "—"}
                  context={!stats ? (statsQuery.isError ? "not reported" : undefined) : stats.predictions24h === 0 ? "no calls" : undefined}
                  badge={stats && stats.predictions24h > 0 ? { status: errorTone, label: errorTone === "ok" ? "normal" : errorTone === "warn" ? "elevated" : "failing" } : null}
                  detail={
                    stats && stats.predictions24h > 0 ? (
                      <StatDetail label="Failed" aside={`of ${stats.predictions24h.toLocaleString()}`}>
                        {failedCalls.toLocaleString()} calls
                      </StatDetail>
                    ) : undefined
                  }
                  chart={stats ? <SegmentBar parts={[{ status: "ok", value: stats.predictions24h - failedCalls }, { status: "error", value: failedCalls }]} /> : undefined}
                  footer={
                    stats && stats.predictions24h > 0 ? (
                      <Legend
                        keepZero
                        items={[
                          { status: "error", label: "failed", value: failedCalls },
                          { status: "ok", label: "succeeded", value: stats.predictions24h - failedCalls },
                        ]}
                      />
                    ) : (
                      <span>No calls to count</span>
                    )
                  }
                />,
              )}
              {observed(
                <StatCard
                  className="transition-colors hover:border-border-strong"
                  icon={<Gauge />}
                  title="Latency"
                  subtitle="p95, last 24 hours"
                  value={statsQuery.isLoading ? <ValueSkeleton /> : stats && stats.predictions24h > 0 ? `${Math.round(stats.p95LatencyMs)} ms` : "—"}
                  context={stats && stats.predictions24h === 0 ? "no calls" : !stats && statsQuery.isError ? "not reported" : undefined}
                  detail={
                    <StatDetail label="Monitoring" aside={monitor.data?.monitored ? "open in Observe" : undefined}>
                      {monitor.isLoading ? "…" : monitor.data?.monitored ? "watched by a service" : "not monitored"}
                    </StatDetail>
                  }
                  footer={<span>{monitor.data?.monitored ? "SLO, uptime and charts live in Observe" : "Monitor this model for trends and alerts"}</span>}
                />,
              )}
              <StatCard
                icon={<GitFork />}
                title="Lineage"
                subtitle="dataset to workflow run"
                value={lineage.complete}
                context={`of ${lineage.total} linked`}
                badge={
                  lineage.complete === lineage.total
                    ? { status: "ok", label: "complete" }
                    : { status: "neutral", label: `${lineage.total - lineage.complete} missing` }
                }
                detail={
                  <StatDetail
                    label="Approval"
                    aside={model.registry?.governance?.riskLevel ? `${RISK_LABEL[model.registry.governance.riskLevel]} risk` : undefined}
                  >
                    {modelNeedsApproval(model) ? (
                      <span className="text-warn">Required</span>
                    ) : (
                      "Open"
                    )}
                  </StatDetail>
                }
                chart={<TickStrip items={lineageLinks.map((v): Status => (v ? "ok" : "neutral"))} />}
                footer={
                  <Legend
                    keepZero
                    items={[
                      { status: "ok", label: "linked", value: lineage.complete },
                      { status: "neutral", label: "not linked", value: lineage.total - lineage.complete },
                    ]}
                  />
                }
                onClick={() => setTab("lineage")}
                pressed={tab === "lineage"}
              />
              <StatCard
                icon={<Archive />}
                title="Versions"
                subtitle="immutable rows"
                value={versionsQuery.isLoading ? <ValueSkeleton /> : versionsQuery.data ? versions.length : "—"}
                context={versionsQuery.isError ? "not reported" : `head v${model.version}`}
                detail={
                  latestVersion ? (
                    <StatDetail label="Latest" aside={new Date(latestVersion.createdAt).toLocaleDateString()}>
                      v{latestVersion.version}
                    </StatDetail>
                  ) : undefined
                }
                chart={<ValueBars values={versionWeeks} points={12} />}
                footer={<span>{versionsThisQuarter} in the last 12 weeks</span>}
                onClick={() => setTab("versions")}
                pressed={tab === "versions"}
              />
            </div>

            <Frame
              crumbs={[workspace?.slug ?? "workspace", "models", model.name, tab.charAt(0).toUpperCase() + tab.slice(1)]}
              bodyClassName="p-0 sm:p-0 space-y-0"
            >
              <FilterChips options={TABS} value={tab} onChange={setTab} className="flex-wrap" />
              <div className="space-y-3 p-3 sm:p-4">
                {tab === "overview" && (
                  <>
                    <TabHead title="Registry metadata" />
                    <div className="grid gap-3 md:grid-cols-2">
                      {kv([
                        ["Framework", model.registry?.framework ? FRAMEWORK_LABEL[model.registry.framework] : undefined],
                        ["Runtime", model.registry?.runtime],
                        ["Container", model.registry?.containerImage],
                        ["Risk", model.registry?.governance?.riskLevel ? RISK_LABEL[model.registry.governance.riskLevel] : undefined],
                        [
                          "Security",
                          model.registry?.governance?.securityStatus
                            ? SECURITY_LABEL[model.registry.governance.securityStatus]
                            : undefined,
                        ],
                        [
                          "Deployment policy",
                          model.registry?.governance?.deploymentPolicy
                            ? DEPLOY_POLICY_LABEL[model.registry.governance.deploymentPolicy]
                            : undefined,
                        ],
                      ]).map(([label, value]) => (
                        <Field key={label} label={label}>
                          <span className="font-medium">{value}</span>
                        </Field>
                      ))}
                      <Field label="Source" className="md:col-span-2">
                        <p className="truncate text-xs text-muted-foreground">{sourceSummary(model.source)}</p>
                      </Field>
                    </div>
                  </>
                )}

                {tab === "versions" && (
                  <>
                    <TabHead
                      icon={<Archive />}
                      title="Immutable versions"
                      description="New versions are appended through the model version API."
                    />
                    <QueryState
                      isLoading={versionsQuery.isLoading}
                      isError={versionsQuery.isError}
                      error={versionsQuery.error}
                      isEmpty={(versionsQuery.data?.items.length ?? 0) === 0}
                      emptyIcon={Archive}
                      emptyTitle="No version rows"
                      emptyText="This model is still represented by the registry head only."
                      onRetry={() => versionsQuery.refetch()}
                    >
                      <ul className="-mx-1 divide-y divide-border">
                        {(versionsQuery.data?.items ?? []).map((version) => (
                          <li key={version.id} className="flex h-[52px] items-center gap-3 px-1">
                            <StatusPill status="deploy" className="w-[74px] shrink-0 justify-center tabular-nums">
                              v{version.version}
                            </StatusPill>
                            <p className="min-w-0 flex-1 truncate text-xs text-muted-foreground">
                              {sourceSummary(version.source)}
                            </p>
                            <span className="shrink-0 tabular-nums text-[11px] text-fg-subtle">
                              {fmtDate(version.createdAt)}
                            </span>
                          </li>
                        ))}
                      </ul>
                    </QueryState>
                  </>
                )}

                {tab === "experiments" && (
                  <>
                    <TabHead title="Experiment link" />
                    <Link href="/experiments">
                      <Button variant="outline" size="sm">Open Experiments</Button>
                    </Link>
                  </>
                )}

                {tab === "metrics" && (
                  <>
                    <TabHead title="Evaluation metrics" />
                    {metrics.length === 0 ? (
                      <EmptyState icon={<Activity />} title="No evaluation metrics saved yet." />
                    ) : (
                      <div className="grid gap-3 md:grid-cols-3">
                        {metrics.map(([key, value]) => (
                          <KpiTile key={key} label={key} value={String(value)} />
                        ))}
                      </div>
                    )}
                  </>
                )}

                {tab === "artifacts" && (
                  <>
                    <TabHead icon={<Code2 />} title="Artifacts" />
                    <Field label="Model source">
                      <p className="truncate text-xs text-muted-foreground">{sourceSummary(model.source)}</p>
                    </Field>
                    {model.registry?.dependencies?.length ? (
                      <div className="flex flex-wrap gap-1.5">
                        {model.registry.dependencies.map((dependency) => (
                          <Pill key={dependency} className="px-2 text-[11px]">
                            {dependency}
                          </Pill>
                        ))}
                      </div>
                    ) : null}
                  </>
                )}

                {tab === "lineage" && (
                  <>
                    <TabHead icon={<GitFork />} title="Lineage" />
                    <ProgressBar
                      label={`${lineage.complete}/${lineage.total} linked`}
                      pct={lineage.total ? (lineage.complete / lineage.total) * 100 : 0}
                    />
                    <div className="grid gap-3 md:grid-cols-5">
                      {[
                        ["Dataset", model.registry?.lineage?.datasetVersionId, Database],
                        ["Feature", model.registry?.lineage?.featureSetId, Boxes],
                        ["Experiment", model.registry?.lineage?.experimentRunId, BadgeCheck],
                        ["Training", model.registry?.lineage?.trainingJobId, Activity],
                        ["Workflow", model.registry?.lineage?.workflowRunId, GitFork],
                      ].map(([label, value, Icon]) => {
                        const LineageIcon = Icon as typeof Database;
                        return (
                          <Panel key={label as string}>
                            <LineageIcon className={`size-4 ${value ? "text-primary" : "text-fg-subtle"}`} />
                            <p className="mt-3 text-xs font-medium text-foreground">{label as string}</p>
                            <p className="mt-1 truncate text-[11px] text-fg-subtle">{(value as string) || "Not linked"}</p>
                          </Panel>
                        );
                      })}
                    </div>
                  </>
                )}

                {tab === "deployments" && (
                  <>
                    <TabHead title="Deployment path" description="Model serving reuses the existing deployment system." />
                    <Link href="/apps?tab=activity">
                      <Button variant="outline" size="sm">Open Deployments</Button>
                    </Link>
                  </>
                )}

                {tab === "monitoring" && (
                  <>
                    <TabHead title="Monitoring" description="Latency, throughput, errors and drift live in Observe." />
                    <Link href="/observe">
                      <Button variant="outline" size="sm">Open Observe</Button>
                    </Link>
                  </>
                )}

                {tab === "api" && (
                  <>
                    <TabHead icon={<Globe />} title="Prediction API" />
                    <div className="flex items-center gap-2 rounded-md border border-border bg-elev-2 px-2.5 py-1.5">
                      <StatusPill status={model.apiEnabled ? "ok" : "neutral"}>POST</StatusPill>
                      <span className="truncate text-xs text-muted-foreground">/models/{model.slug}/predict</span>
                    </div>
                  </>
                )}

                {tab === "access" && (
                  <>
                    <TabHead icon={<ShieldCheck />} title="Access" />
                    <p className="text-[13px] text-muted-foreground">
                      Access is governed by workspace roles and the model&apos;s registry policy.
                    </p>
                  </>
                )}

                {tab === "audit" && (
                  <>
                    <TabHead title="Audit" />
                    <p className="tabular-nums text-[13px] text-muted-foreground">
                      Created {fmtDate(model.createdAt)} · updated {fmtDate(model.updatedAt)}
                    </p>
                  </>
                )}
              </div>
            </Frame>
          </div>
        )}
      </QueryState>
    </div>
  );
}
