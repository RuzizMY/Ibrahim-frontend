"use client";

// PLAN_10 Phase 1 — support overview: queue health at a glance.
import Link from "next/link";
import { useState } from "react";
import { LifeBuoy, Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { QueryState } from "@/components/api/QueryState";
import { Frame, KpiRow, KpiTile, Meta, Panel, StatusDot, StatusMix } from "@/components/ops";
import { useSupportCases, useSupportOverview } from "@/hooks/api/useSupport";
import {
  CaseFormSheet,
  CaseStatusBadge,
  PriorityBadge,
  SlaBadge,
  STATUS_LABEL,
  STATUS_TONE,
  SupportHeader,
  timeAgo,
  useMemberNames,
  useWorkspaceSlug,
  worstSla,
} from "@/components/support/shared";
import type { CasePriority, CaseStatus } from "@/lib/api/endpoints/support";
import { CASE_PRIORITIES } from "@/lib/api/endpoints/support";

export default function SupportOverviewPage() {
  const overview = useSupportOverview();
  const recent = useSupportCases({ open: true, limit: 10 });
  const names = useMemberNames();
  const [createOpen, setCreateOpen] = useState(false);

  const data = overview.data;
  const recentItems = recent.data?.items ?? [];

  const slug = useWorkspaceSlug();
  const byStatus = Object.entries(data?.byStatus ?? {});
  const kpiLink = "block rounded-lg transition-colors [&>div]:hover:border-border-strong";

  return (
    <div className="@container mx-auto w-full max-w-7xl space-y-5 p-4 lg:p-6">
      <SupportHeader
        eyebrow="support · overview"
        title="Support"
        description="Cases, customers and SLA health for this workspace."
        actions={
          <Button size="sm" className="cta" onClick={() => setCreateOpen(true)}>
            <Plus className="size-4" />
            New case
          </Button>
        }
      />

      <KpiRow>
        <Link href="/support/inbox" className={kpiLink}>
          <KpiTile label="Open cases" status="info" value={data?.open ?? 0} hint="in the queue" />
        </Link>
        <Link href="/support/inbox" className={kpiLink}>
          <KpiTile
            label="Unassigned"
            status={(data?.unassigned ?? 0) > 0 ? "warn" : "neutral"}
            value={data?.unassigned ?? 0}
            hint="open with no owner"
          />
        </Link>
        <Link href="/support/inbox" className={kpiLink}>
          <KpiTile
            label="SLA at risk"
            status={(data?.slaAtRisk ?? 0) > 0 ? "warn" : "ok"}
            value={data?.slaAtRisk ?? 0}
            hint="close to a target"
          />
        </Link>
        <Link href="/support/inbox" className={kpiLink}>
          <KpiTile
            label="SLA breached"
            status={(data?.slaBreached ?? 0) > 0 ? "error" : "ok"}
            value={data?.slaBreached ?? 0}
            hint="past a target"
          />
        </Link>
      </KpiRow>

      <div className="grid gap-3 lg:grid-cols-3">
        <Frame
          className="lg:col-span-2"
          crumbs={[slug, "support", "open cases"]}
          right={<Meta parts={["newest first", <Link key="inbox" href="/support/inbox" className="hover:text-primary">inbox</Link>]} />}
        >
          <QueryState
            isLoading={recent.isLoading}
            isError={recent.isError}
            error={recent.error}
            isEmpty={recentItems.length === 0}
            emptyIcon={LifeBuoy}
            emptyTitle="No open cases"
            emptyText="Nothing in the queue. Create a case or connect a channel."
            onRetry={() => recent.refetch()}
          >
            <ul className="-mx-1">
              {recentItems.map((c) => (
                <li key={c.id}>
                  <Link
                    href={`/support/cases/${c.id}`}
                    className="group flex h-[52px] items-center gap-3 rounded-md px-2 transition-colors duration-200 hover:bg-elev-3"
                  >
                    <StatusDot status={STATUS_TONE[c.status] ?? "neutral"} />
                    <div className="min-w-0 flex-1">
                      <p className="flex items-center gap-2">
                        <span className="shrink-0 tabular-nums text-[11px] text-fg-subtle">{c.key}</span>
                        <span className="truncate text-[13px] text-foreground transition-colors group-hover:text-primary">
                          {c.title}
                        </span>
                      </p>
                      <Meta
                        className="block truncate"
                        parts={[
                          timeAgo(c.createdAt),
                          c.assigneeId ? (names.get(c.assigneeId) ?? "assigned") : "unassigned",
                        ]}
                      />
                    </div>
                    <div className="hidden shrink-0 items-center gap-2 sm:flex">
                      <SlaBadge state={worstSla(c)} />
                      <PriorityBadge priority={c.priority} />
                    </div>
                    <CaseStatusBadge status={c.status} className="shrink-0" />
                  </Link>
                </li>
              ))}
            </ul>
          </QueryState>
        </Frame>

        <div className="space-y-3">
          <Panel title="By status" meta={data ? `${data.open} open` : undefined}>
            {byStatus.length === 0 ? (
              <p className="text-[13px] text-muted-foreground">No open cases.</p>
            ) : (
              <StatusMix
                segments={byStatus.map(([status, count]) => ({
                  status: STATUS_TONE[status as CaseStatus] ?? "neutral",
                  label: (STATUS_LABEL[status as CaseStatus] ?? status).toLowerCase(),
                  value: count,
                }))}
              />
            )}
          </Panel>
          <Panel title="By priority">
            <ul className="divide-y divide-border">
              {CASE_PRIORITIES.map((p: CasePriority) => (
                <li key={p} className="flex h-8 items-center justify-between text-xs">
                  <PriorityBadge priority={p} />
                  <span className="tabular-nums text-foreground">{data?.byPriority?.[p] ?? 0}</span>
                </li>
              ))}
            </ul>
          </Panel>
        </div>
      </div>

      <CaseFormSheet open={createOpen} onOpenChange={setCreateOpen} />
    </div>
  );
}
