"use client";

// PLAN_10 Phase 1 — support overview: queue health at a glance.
import Link from "next/link";
import { useState } from "react";
import { LifeBuoy, Plus, Timer, UserX, AlertTriangle, Inbox } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { QueryState } from "@/components/api/QueryState";
import { useSupportCases, useSupportOverview } from "@/hooks/api/useSupport";
import {
  CaseFormSheet,
  CaseStatusBadge,
  PriorityBadge,
  SlaBadge,
  STATUS_LABEL,
  timeAgo,
  useMemberNames,
  worstSla,
} from "@/components/support/shared";
import type { CasePriority, CaseStatus } from "@/lib/api/endpoints/support";
import { CASE_PRIORITIES } from "@/lib/api/endpoints/support";

function StatCard({
  label,
  value,
  icon: Icon,
  tone,
  href,
}: {
  label: string;
  value: number;
  icon: typeof LifeBuoy;
  tone?: "destructive" | "warning";
  href: string;
}) {
  const toneClass =
    tone === "destructive" && value > 0
      ? "text-destructive"
      : tone === "warning" && value > 0
        ? "text-amber-500"
        : "text-foreground";
  return (
    <Link href={href}>
      <Card className="transition-colors hover:border-primary/40">
        <CardContent className="flex items-center justify-between p-4">
          <div>
            <p className="text-xs text-muted-foreground">{label}</p>
            <p className={`text-2xl font-semibold ${toneClass}`}>{value}</p>
          </div>
          <Icon className="h-5 w-5 text-muted-foreground" />
        </CardContent>
      </Card>
    </Link>
  );
}

export default function SupportOverviewPage() {
  const overview = useSupportOverview();
  const recent = useSupportCases({ open: true, limit: 10 });
  const names = useMemberNames();
  const [createOpen, setCreateOpen] = useState(false);

  const data = overview.data;
  const recentItems = recent.data?.items ?? [];

  return (
    <div className="p-6 space-y-6">
      <div className="flex items-start justify-between gap-4">
        <div>
          <h1 className="text-3xl font-bold tracking-tight">Support</h1>
          <p className="text-sm text-muted-foreground">
            Cases, customers and SLA health for this workspace.
          </p>
        </div>
        <Button onClick={() => setCreateOpen(true)}>
          <Plus className="mr-1.5 h-4 w-4" />
          New case
        </Button>
      </div>

      <div className="grid grid-cols-2 gap-4 md:grid-cols-4">
        <StatCard label="Open cases" value={data?.open ?? 0} icon={Inbox} href="/support/inbox" />
        <StatCard
          label="Unassigned"
          value={data?.unassigned ?? 0}
          icon={UserX}
          tone="warning"
          href="/support/inbox"
        />
        <StatCard
          label="SLA at risk"
          value={data?.slaAtRisk ?? 0}
          icon={Timer}
          tone="warning"
          href="/support/inbox"
        />
        <StatCard
          label="SLA breached"
          value={data?.slaBreached ?? 0}
          icon={AlertTriangle}
          tone="destructive"
          href="/support/inbox"
        />
      </div>

      <div className="grid gap-6 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHeader>
            <CardTitle>Recent open cases</CardTitle>
            <CardDescription>Newest first. The inbox has the full queue.</CardDescription>
          </CardHeader>
          <CardContent>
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
              <div className="divide-y divide-border/60">
                {recentItems.map((c) => (
                  <Link
                    key={c.id}
                    href={`/support/cases/${c.id}`}
                    className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 py-3 hover:bg-muted/50 -mx-2 px-2 rounded-md"
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="font-mono text-xs text-muted-foreground">{c.key}</span>
                        <span className="truncate text-sm font-medium">{c.title}</span>
                      </div>
                      <p className="mt-0.5 text-xs text-muted-foreground">
                        {timeAgo(c.createdAt)} ·{" "}
                        {c.assigneeId ? (names.get(c.assigneeId) ?? "assigned") : "unassigned"}
                      </p>
                    </div>
                    <div className="flex items-center gap-2">
                      <SlaBadge state={worstSla(c)} />
                      <PriorityBadge priority={c.priority} />
                      <CaseStatusBadge status={c.status} />
                    </div>
                  </Link>
                ))}
              </div>
            </QueryState>
          </CardContent>
        </Card>

        <div className="space-y-6">
          <Card>
            <CardHeader>
              <CardTitle>By status</CardTitle>
            </CardHeader>
            <CardContent className="space-y-2">
              {Object.entries(data?.byStatus ?? {}).length === 0 && (
                <p className="text-sm text-muted-foreground">No open cases.</p>
              )}
              {Object.entries(data?.byStatus ?? {}).map(([status, count]) => (
                <div key={status} className="flex items-center justify-between text-sm">
                  <span className="text-muted-foreground">
                    {STATUS_LABEL[status as CaseStatus] ?? status}
                  </span>
                  <span className="font-medium">{count}</span>
                </div>
              ))}
            </CardContent>
          </Card>
          <Card>
            <CardHeader>
              <CardTitle>By priority</CardTitle>
            </CardHeader>
            <CardContent className="space-y-2">
              {CASE_PRIORITIES.map((p: CasePriority) => (
                <div key={p} className="flex items-center justify-between text-sm">
                  <PriorityBadge priority={p} />
                  <span className="font-medium">{data?.byPriority?.[p] ?? 0}</span>
                </div>
              ))}
            </CardContent>
          </Card>
        </div>
      </div>

      <CaseFormSheet open={createOpen} onOpenChange={setCreateOpen} />
    </div>
  );
}
