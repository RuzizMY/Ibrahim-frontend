"use client";

// PLAN_10 Phase 1 — omnichannel inbox: queue views over the open cases.
import Link from "next/link";
import { useMemo, useState } from "react";
import { Inbox, Plus, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { QueryState } from "@/components/api/QueryState";
import { FilterChips, Frame, Meta, StatusDot } from "@/components/ops";
import { useSupportCases } from "@/hooks/api/useSupport";
import {
  CaseFormSheet,
  CaseStatusBadge,
  PriorityBadge,
  SlaBadge,
  STATUS_TONE,
  SupportHeader,
  TYPE_LABEL,
  timeAgo,
  useMemberNames,
  useWorkspaceSlug,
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
  const slug = useWorkspaceSlug();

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
    <div className="@container mx-auto w-full max-w-7xl space-y-5 p-4 lg:p-6">
      <SupportHeader
        eyebrow="support · inbox"
        title="Inbox"
        description="Open cases across every channel."
        actions={
          <>
            <Button variant="outline" size="sm" onClick={() => void cases.refetch()}>
              <RefreshCw className={`size-3.5 ${cases.isFetching ? "animate-spin" : ""}`} />
              Refresh
            </Button>
            <Button size="sm" className="cta" onClick={() => setCreateOpen(true)}>
              <Plus className="size-4" />
              New case
            </Button>
          </>
        }
      />

      <CaseSearchBar query={query} />

      <Frame
        crumbs={[slug, "support", "inbox"]}
        right={<Meta parts={[`${filtered.length} shown`, "newest first"]} />}
        bodyClassName="p-0 sm:p-0 space-y-0"
      >
        <FilterChips<QueueKey>
          className="flex-wrap"
          value={queue}
          onChange={setQueue}
          options={QUEUES.map((q) => ({ value: q.key, label: q.label, count: counts[q.key] ?? 0 }))}
        />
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
          <ul className="p-2">
            {filtered.map((c: SupportCase) => (
              <li key={c.id}>
                <Link
                  href={`/support/cases/${c.id}`}
                  className="group flex min-h-[52px] items-center gap-3 rounded-md px-2 py-1.5 transition-colors duration-200 hover:bg-elev-3"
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
                        TYPE_LABEL[c.type],
                        `opened ${timeAgo(c.createdAt)}`,
                        c.assigneeId ? (names.get(c.assigneeId) ?? "assigned") : "unassigned",
                        c.firstResponseDueAt && !c.firstResponseAt
                          ? `first response due ${timeAgo(c.firstResponseDueAt)}`
                          : null,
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

      <CaseFormSheet open={createOpen} onOpenChange={setCreateOpen} />
    </div>
  );
}
