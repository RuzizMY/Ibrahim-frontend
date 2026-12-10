"use client";

// Activity — one stream of what happened across the workspace: deployments,
// workflow runs and alerts, newest first. It was the "Recent activity" card on
// the overview; as a page it keeps far more than ten rows and each row opens
// the screen that owns it. Nothing here is stored: it reads the same three
// lists the module pages read.

import { useMemo, useState } from "react";
import Link from "next/link";
import { AlertTriangle, ChevronRight, Clock, Rocket, Search, Workflow as WorkflowIcon, type LucideIcon } from "lucide-react";
import { Input } from "@/components/ui/input";
import { QueryState } from "@/components/api/QueryState";
import { FilterChips, Frame, LiveIndicator, Meta, PageHeader, StatusPill, type Status } from "@/components/ops";
import { useAlertRules, useAlerts } from "@/hooks/api/useAlerts";
import { useDeployments } from "@/hooks/api/useDeployments";
import { useAllWorkflowRuns } from "@/hooks/api/useWorkflows";
import { useWorkspaceSlug } from "@/lib/auth-store";

const PAGE = 100;
const NONE: never[] = [];

type Kind = "deploy" | "run" | "alert";
type Filter = "all" | Kind;

interface ActivityEvent {
  id: string;
  at: string;
  kind: Kind;
  title: string;
  meta: string[];
  status: Status;
  href: string;
}

const KIND_ICON: Record<Kind, LucideIcon> = {
  deploy: Rocket,
  run: WorkflowIcon,
  alert: AlertTriangle,
};

function relTime(iso: string): string {
  const ms = Date.now() - new Date(iso).getTime();
  if (Number.isNaN(ms)) return "—";
  const m = Math.round(ms / 60_000);
  if (m < 1) return "just now";
  if (m < 60) return `${m}m ago`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h}h ago`;
  return `${Math.round(h / 24)}d ago`;
}

function duration(ms: number): string {
  if (ms < 1000) return `${ms}ms`;
  const s = Math.round(ms / 1000);
  if (s < 60) return `${s}s`;
  return `${Math.floor(s / 60)}m ${s % 60}s`;
}

export default function ActivityPage() {
  const slug = useWorkspaceSlug();
  const [filter, setFilter] = useState<Filter>("all");
  const [q, setQ] = useState("");

  const deployments = useDeployments({ limit: PAGE });
  const runs = useAllWorkflowRuns({ limit: PAGE });
  const alerts = useAlerts({ limit: PAGE });
  const rules = useAlertRules({ limit: PAGE });

  const events = useMemo(() => {
    const ruleName = new Map((rules.data?.items ?? NONE).map((r) => [r.id, r.name] as const));
    const out: ActivityEvent[] = [];
    for (const d of deployments.data?.items ?? NONE) {
      const bad = d.status === "failed" || d.status === "unhealthy" || d.status === "rolled_back";
      out.push({
        id: `dep-${d.id}`,
        at: d.createdAt,
        kind: "deploy",
        title: d.commitMessage?.split("\n")[0] || d.version || d.commitSha.slice(0, 7),
        meta: [d.environment, d.version || d.commitSha.slice(0, 7), d.status.replace(/_/g, " ")],
        status: bad ? "error" : d.status === "healthy" ? "ok" : "deploy",
        href: "/apps?tab=activity",
      });
    }
    for (const r of runs.data?.items ?? NONE) {
      out.push({
        id: `run-${r.id}`,
        at: r.createdAt,
        kind: "run",
        title: r.workflowName ?? r.workflowId,
        meta: [r.status, ...(r.durationMs ? [duration(r.durationMs)] : [])],
        status: r.status === "error" ? "error" : r.status === "success" ? "ok" : "info",
        href: `/workflows/runs/${r.id}`,
      });
    }
    for (const a of alerts.data?.items ?? NONE) {
      out.push({
        id: `alert-${a.id}`,
        at: a.triggeredAt,
        kind: "alert",
        title: ruleName.get(a.ruleId) ?? a.ruleId,
        meta: [a.severity, a.status],
        status: a.severity === "critical" ? "error" : "warn",
        href: "/alerts",
      });
    }
    return out
      .filter((e) => !Number.isNaN(new Date(e.at).getTime()))
      .sort((a, b) => new Date(b.at).getTime() - new Date(a.at).getTime());
  }, [deployments.data, runs.data, alerts.data, rules.data]);

  const counts = {
    deploy: events.filter((e) => e.kind === "deploy").length,
    run: events.filter((e) => e.kind === "run").length,
    alert: events.filter((e) => e.kind === "alert").length,
  };
  const needle = q.trim().toLowerCase();
  const visible = events.filter(
    (e) =>
      (filter === "all" || e.kind === filter) &&
      (!needle || e.title.toLowerCase().includes(needle) || e.meta.some((m) => m.toLowerCase().includes(needle))),
  );
  const inFlight = (runs.data?.items ?? NONE).some((r) => r.status === "running" || r.status === "queued");
  const loading = deployments.isLoading && runs.isLoading && alerts.isLoading;

  return (
    <div className="@container w-full space-y-5 p-3 sm:p-4">
      <PageHeader
        title="Activity"
        description="Deployments, workflow runs and alerts across the workspace, newest first."
      />

      <Frame
        crumbs={[slug, "Everything that happened"]}
        description="The latest 100 of each kind, merged into one stream. A row opens the screen that owns it."
        bodyClassName="p-0 space-y-0 sm:p-0"
      >
        <FilterChips<Filter>
          value={filter}
          onChange={setFilter}
          options={[
            { value: "all", label: "All", count: events.length },
            { value: "deploy", label: "Deploys", count: counts.deploy },
            { value: "run", label: "Runs", count: counts.run },
            { value: "alert", label: "Alerts", count: counts.alert },
          ]}
          right={
            <div className="flex items-center gap-3">
              <div className="relative">
                <Search aria-hidden className="pointer-events-none absolute top-1/2 left-2 size-3.5 -translate-y-1/2 text-muted-foreground" />
                <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Filter activity" className="h-7 w-48 pl-7 text-sm" />
              </div>
              <LiveIndicator status={inFlight ? "deploy" : "ok"} />
            </div>
          }
        />
        <QueryState
          isLoading={loading}
          isEmpty={visible.length === 0}
          emptyIcon={Clock}
          emptyTitle={events.length === 0 ? "Nothing has happened yet" : "No activity matches"}
          emptyText={
            events.length === 0
              ? "Deployments, runs and alerts will appear here as they occur."
              : "Try another kind or clear the filter."
          }
        >
          <ul>
            {visible.map((e) => {
              const Icon = KIND_ICON[e.kind];
              return (
                <li key={e.id} className="border-b border-border last:border-b-0">
                  <Link
                    href={e.href}
                    className="group flex h-[52px] items-center gap-3 px-3 text-[13px] hover:bg-muted/40 sm:px-4"
                  >
                    <StatusPill status={e.status} className="w-[74px] shrink-0 justify-center">
                      {e.kind}
                    </StatusPill>
                    <div className="min-w-0 flex-1">
                      <p className="flex items-center gap-2 truncate text-foreground">
                        <Icon aria-hidden className="size-3.5 shrink-0 text-muted-foreground" />
                        <span className="truncate">{e.title}</span>
                      </p>
                      <Meta parts={e.meta} className="block truncate" />
                    </div>
                    <span className="shrink-0 text-[11px] tabular-nums text-muted-foreground" title={new Date(e.at).toLocaleString()}>
                      {relTime(e.at)}
                    </span>
                    <ChevronRight aria-hidden className="size-4 shrink-0 text-muted-foreground opacity-0 group-hover:opacity-100" />
                  </Link>
                </li>
              );
            })}
          </ul>
        </QueryState>
      </Frame>
    </div>
  );
}
