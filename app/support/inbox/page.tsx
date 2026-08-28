"use client";

// PLAN_10 Phase 1 — omnichannel inbox: queue views over the open cases.
import Link from "next/link";
import { useMemo, useState } from "react";
import { Inbox, Plus, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { QueryState } from "@/components/api/QueryState";
import { useSupportCases } from "@/hooks/api/useSupport";
import {
  CaseFormSheet,
  CaseStatusBadge,
  PriorityBadge,
  SlaBadge,
  TYPE_LABEL,
  timeAgo,
  useMemberNames,
  worstSla,
} from "@/components/support/shared";
import type { CaseListFilters, SupportCase } from "@/lib/api/endpoints/support";
import { CaseSearchBar, useCaseQuery } from "@/components/support/CaseSearchBar";
import { useAuthStore } from "@/lib/auth-store";

type QueueKey = "unassigned" | "mine" | "all" | "sla" | "waiting" | "incidents";

/** module-level so the shared query control sees a stable base object */
const INBOX_BASE: CaseListFilters = { open: true, limit: 200 };

const QUEUES: { key: QueueKey; label: string }[] = [
  { key: "all", label: "All open" },
  { key: "unassigned", label: "Unassigned" },
  { key: "mine", label: "My cases" },
  { key: "sla", label: "SLA risk" },
  { key: "waiting", label: "Waiting customer" },
  { key: "incidents", label: "Incidents" },
];

export default function SupportInboxPage() {
  const [queue, setQueue] = useState<QueueKey>("all");
  const [createOpen, setCreateOpen] = useState(false);
  const userId = useAuthStore((s) => s.user?.id);
  const names = useMemberNames();

  // one open-cases fetch, filtered client-side per queue — the queues are views
  // over the same working set, not separate searches. Search, column filters and
  // sort narrow that working set on the server, so the queue counts below are
  // counts *within the current search*, which is what a filtered inbox should say.
  const query = useCaseQuery(INBOX_BASE);
  const cases = useSupportCases(query.params);
  const items = cases.data?.items ?? [];

  const filtered = useMemo(() => {
    switch (queue) {
      case "unassigned":
        return items.filter((c) => !c.assigneeId);
      case "mine":
        return items.filter((c) => c.assigneeId === userId);
      case "sla":
        return items.filter((c) => {
          const s = worstSla(c);
          return s === "breached" || s === "at_risk";
        });
      case "waiting":
        return items.filter((c) => c.status === "waiting_customer");
      case "incidents":
        return items.filter((c) => c.type === "incident");
      default:
        return items;
    }
  }, [items, queue, userId]);

  const counts = useMemo(() => {
    const bySla = items.filter((c) => ["breached", "at_risk"].includes(worstSla(c))).length;
    return {
      all: items.length,
      unassigned: items.filter((c) => !c.assigneeId).length,
      mine: items.filter((c) => c.assigneeId === userId).length,
      sla: bySla,
      waiting: items.filter((c) => c.status === "waiting_customer").length,
      incidents: items.filter((c) => c.type === "incident").length,
    } as Record<QueueKey, number>;
  }, [items, userId]);

  return (
    <div className="p-6 space-y-6">
      <div className="flex items-start justify-between gap-4">
        <div>
          <h1 className="text-3xl font-bold tracking-tight">Inbox</h1>
          <p className="text-sm text-muted-foreground">Open cases across every channel.</p>
        </div>
        <div className="flex items-center gap-2">
          <Button variant="outline" size="sm" onClick={() => void cases.refetch()}>
            <RefreshCw className={`mr-1.5 h-3.5 w-3.5 ${cases.isFetching ? "animate-spin" : ""}`} />
            Refresh
          </Button>
          <Button size="sm" onClick={() => setCreateOpen(true)}>
            <Plus className="mr-1.5 h-4 w-4" />
            New case
          </Button>
        </div>
      </div>

      <CaseSearchBar query={query} />

      <Tabs value={queue} onValueChange={(v) => setQueue((v as QueueKey) ?? "all")}>
        <TabsList>
          {QUEUES.map((q) => (
            <TabsTrigger key={q.key} value={q.key}>
              {q.label}
              <span className="ml-1.5 text-xs text-muted-foreground">{counts[q.key] ?? 0}</span>
            </TabsTrigger>
          ))}
        </TabsList>
      </Tabs>

      <Card>
        <CardContent className="p-0">
          <QueryState
            isLoading={cases.isLoading}
            isError={cases.isError}
            error={cases.error}
            isEmpty={filtered.length === 0}
            emptyIcon={Inbox}
            emptyTitle="Queue is clear"
            emptyText="No cases match this view."
            onRetry={() => cases.refetch()}
            className="p-6"
          >
            <div className="divide-y divide-border/60">
              {filtered.map((c: SupportCase) => (
                <Link
                  key={c.id}
                  href={`/support/cases/${c.id}`}
                  className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 px-4 py-3 hover:bg-muted/50"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="font-mono text-xs text-muted-foreground">{c.key}</span>
                      <span className="truncate text-sm font-medium">{c.title}</span>
                    </div>
                    <p className="mt-0.5 text-xs text-muted-foreground">
                      {TYPE_LABEL[c.type]} · opened {timeAgo(c.createdAt)} ·{" "}
                      {c.assigneeId ? (names.get(c.assigneeId) ?? "assigned") : "unassigned"}
                      {c.firstResponseDueAt && !c.firstResponseAt
                        ? ` · first response due ${timeAgo(c.firstResponseDueAt)}`
                        : ""}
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

      <CaseFormSheet open={createOpen} onOpenChange={setCreateOpen} />
    </div>
  );
}
