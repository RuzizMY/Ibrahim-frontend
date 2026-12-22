"use client";

// docs/APPS.md "unified change timeline" — commits, builds, tests, scans, releases,
// deploys, canary steps, approvals, load tests, alerts, security findings,
// Kubernetes actions + live warnings and Cloudflare changes made here, on
// one axis, newest first. It turns "something is wrong" into a sequence somebody
// can defend. Colour is the entry's state; its kind is the icon (STYLING.md).

import { useMemo, useState } from "react";
import {
  Bell,
  Boxes,
  CloudCog,
  HardDrive,
  FlaskConical,
  Gauge,
  Hammer,
  Package,
  Rocket,
  ScanSearch,
  ShieldAlert,
  Siren,
  Split,
  TriangleAlert,
  UserCheck,
} from "lucide-react";
import { FilterChips, Frame, Meta, Notice, StatusDot } from "@/components/ops";
import { QueryState } from "@/components/api/QueryState";
import { Evidence, useLinkContext } from "@/components/apps/story/Evidence";
import { useAppStory } from "@/hooks/api/useApplications";
import type { StoryEntry, StoryKind } from "@/lib/api/endpoints/applications";
import { useAppScope } from "@/lib/app-context";

const ICON: Record<StoryKind, typeof Rocket> = {
  build: Hammer,
  tests: FlaskConical,
  scan: ScanSearch,
  release: Package,
  deploy: Rocket,
  canary: Split,
  approval: UserCheck,
  failure: TriangleAlert,
  load_test: Gauge,
  alert: Bell,
  security: ShieldAlert,
  k8s_operation: Boxes,
  k8s_event: Siren,
  edge_change: CloudCog,
  storage_change: HardDrive,
};

type Filter = "all" | "delivery" | "runtime" | "protect";

const FILTER_KINDS: Record<Exclude<Filter, "all">, StoryKind[]> = {
  delivery: ["build", "tests", "release", "deploy", "canary", "approval"],
  runtime: ["failure", "alert", "canary", "k8s_operation", "k8s_event", "edge_change", "storage_change"],
  protect: ["scan", "security", "load_test"],
};

const dayOf = (iso: string) =>
  new Date(iso).toLocaleDateString(undefined, { weekday: "short", day: "numeric", month: "short" });
const timeOf = (iso: string) => new Date(iso).toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" });

export function AppStoryTimeline({
  appId,
  limit,
  crumbs,
  allEnvironments,
}: {
  appId: string;
  /** a compact excerpt (the overview) shows this many and no filters */
  limit?: number;
  crumbs: string[];
  /** ignore the scoped environment */
  allEnvironments?: boolean;
}) {
  const scope = useAppScope(appId);
  const ctx = useLinkContext(appId);
  const [filter, setFilter] = useState<Filter>("all");
  // the context range is a metrics window; a timeline of the last 15 minutes is
  // usually empty, so it reads at least a day
  const range = scope.range === "15m" || scope.range === "1h" || scope.range === "6h" ? "24h" : scope.range;
  const query = useAppStory(appId, {
    ...(scope.environmentId && !allEnvironments ? { environmentId: scope.environmentId } : {}),
    range: limit ? "7d" : range,
  });

  const entries = useMemo(() => {
    const all = query.data?.entries ?? [];
    const kept = filter === "all" ? all : all.filter((e) => FILTER_KINDS[filter].includes(e.kind));
    return limit ? kept.slice(0, limit) : kept;
  }, [query.data, filter, limit]);

  const days = useMemo(() => {
    const out: { day: string; items: StoryEntry[] }[] = [];
    for (const e of entries) {
      const day = dayOf(e.at);
      const last = out[out.length - 1];
      if (last?.day === day) last.items.push(e);
      else out.push({ day, items: [e] });
    }
    return out;
  }, [entries]);

  return (
    <Frame
      crumbs={crumbs}
      right={<Meta parts={[limit ? "last 7 days" : `last ${range}`, query.data?.truncated ? "truncated" : "newest first"]} />}
    >
      {!limit && (
        <FilterChips<Filter>
          options={[
            { value: "all", label: "Everything" },
            { value: "delivery", label: "Delivery" },
            { value: "runtime", label: "Runtime" },
            { value: "protect", label: "Security & performance" },
          ]}
          value={filter}
          onChange={setFilter}
        />
      )}
      <QueryState
        isLoading={query.isLoading}
        isError={query.isError}
        error={query.error}
        isEmpty={entries.length === 0}
        emptyIcon={Rocket}
        emptyTitle="Nothing happened in this window"
        className="py-8"
      >
        <div className="space-y-3">
          {days.map((d) => (
            <div key={d.day}>
              <div className="mb-1 text-[11px] text-fg-subtle">{d.day}</div>
              <ul className="-mx-1">
                {d.items.map((e) => {
                  const Icon = ICON[e.kind];
                  return (
                    <li key={e.id} className="flex min-h-9 items-start gap-3 border-b border-border px-1 py-2 text-xs last:border-b-0">
                      <span className="w-11 shrink-0 tabular-nums text-fg-subtle">{timeOf(e.at)}</span>
                      <Icon className="mt-px size-3.5 shrink-0 text-fg-subtle" />
                      <StatusDot status={e.tone} className="mt-1.5" />
                      <div className="min-w-0 flex-1">
                        <Evidence link={e.link} ctx={ctx} className="text-foreground">
                          {e.title}
                        </Evidence>
                        {e.detail && <div className="mt-0.5 truncate text-[11px] text-fg-subtle">{e.detail}</div>}
                      </div>
                    </li>
                  );
                })}
              </ul>
            </div>
          ))}
        </div>
      </QueryState>
      {!limit &&
        (query.data?.gaps ?? []).map((g) => (
          <Notice key={g} tone="neutral" className="mt-2">
            {g}
          </Notice>
        ))}
    </Frame>
  );
}
