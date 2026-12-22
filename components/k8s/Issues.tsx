"use client";

// Issues and guided diagnosis (docs/KUBE.md "Incident flow").
//
// Issue detected → what is affected → what changed recently → why it is
// unhealthy → the recommended safe action → confirm, execute, audit. The last
// step is the shared OperationDialog (impact preview + audit link), so an issue
// card only ever ORDERS what the cluster already said; it never runs anything.

import { useState } from "react";
import { CheckCircle2, ChevronDown, ChevronRight, History, Lightbulb, Search, Target } from "lucide-react";

import { EmptyState, Notice, StatusDot, StatusPill } from "@/components/ops";
import { Button } from "@/components/ui/button";
import type { IssueAction, K8sIssue } from "@/lib/k8s-workloads";
import { cn } from "@/lib/utils";

const CATEGORY_WORD: Record<K8sIssue["category"], string> = {
  workload: "application",
  capacity: "capacity",
  machine: "machine",
  traffic: "traffic",
  task: "task",
};

function Step({ n, title, icon, children }: { n: number; title: string; icon: React.ReactNode; children: React.ReactNode }) {
  return (
    <div className="grid grid-cols-[22px_1fr] gap-2.5">
      <span className="mt-0.5 flex size-5 items-center justify-center rounded-full bg-elev-3 text-[10px] tabular-nums text-muted-foreground">
        {n}
      </span>
      <div className="min-w-0 space-y-1">
        <p className="flex items-center gap-1.5 text-[11px] text-fg-subtle [&_svg]:size-3">
          {icon}
          {title}
        </p>
        <div className="text-[13px] text-foreground">{children}</div>
      </div>
    </div>
  );
}

/** The full diagnosis path for one issue. */
export function IssueDiagnosis({
  issue,
  onAction,
  canAct = true,
}: {
  issue: K8sIssue;
  onAction: (action: IssueAction) => void;
  /** false where no cluster is in reach of the action (fleet view) */
  canAct?: boolean;
}) {
  const [technical, setTechnical] = useState(false);
  const recommended = issue.actions.find((a) => a.recommended);
  const others = issue.actions.filter((a) => a !== recommended);

  return (
    <div className="space-y-3">
      <Step n={1} title="What is affected" icon={<Target />}>
        <p>{issue.summary}</p>
        {issue.affected.length > 0 && (
          <div className="mt-1.5 flex flex-wrap gap-1.5">
            {issue.affected.slice(0, 8).map((a) => (
              <button
                key={`${a.kind}/${a.namespace}/${a.name}`}
                type="button"
                disabled={!canAct}
                onClick={() => onAction({ id: "open", label: "Open", ref: a })}
                className="inline-flex items-center gap-1.5 rounded-md border border-border bg-elev-2 px-2 py-0.5 text-[11px] text-muted-foreground hover:text-foreground disabled:pointer-events-none"
                title={`${a.kind}/${a.name} · ${a.status}`}
              >
                <StatusDot status={issue.severity === "error" ? "error" : "warn"} />
                <span className="max-w-48 truncate">{a.name}</span>
              </button>
            ))}
            {issue.affected.length > 8 && (
              <span className="text-[11px] text-fg-subtle">+{issue.affected.length - 8} more</span>
            )}
          </div>
        )}
      </Step>

      <Step n={2} title="What changed recently" icon={<History />}>
        {issue.recentChange ? (
          <p>{issue.recentChange.text}</p>
        ) : (
          <p className="text-muted-foreground">No new version rolled out in the last two hours.</p>
        )}
      </Step>

      <Step n={3} title="Why it is unhealthy" icon={<Search />}>
        {issue.cause ? (
          <p>
            <span className="text-fg-subtle">Most likely cause: </span>
            {issue.cause}
          </p>
        ) : (
          <p className="text-muted-foreground">
            The cluster did not report a cause. The logs and events of the affected copies are the next place to look.
          </p>
        )}
      </Step>

      <Step n={4} title="Recommended" icon={<Lightbulb />}>
        {issue.recommendation && <p>{issue.recommendation}</p>}
        {canAct ? (
          <div className="mt-2 flex flex-wrap gap-1.5">
            {recommended && (
              <Button size="sm" onClick={() => onAction(recommended)}>
                {recommended.label}
              </Button>
            )}
            {others.map((a) => (
              <Button key={`${a.id}:${a.ref?.name ?? ""}`} size="sm" variant="outline" onClick={() => onAction(a)}>
                {a.label}
              </Button>
            ))}
          </div>
        ) : (
          <p className="mt-1 text-[11px] text-fg-subtle">Open the cluster to act on it.</p>
        )}
        <p className="mt-1.5 text-[11px] text-fg-subtle">
          Every action shows its impact first and is recorded in the operation audit.
        </p>
      </Step>

      {issue.evidence.length > 0 && (
        <div>
          <button
            type="button"
            onClick={() => setTechnical((v) => !v)}
            className="inline-flex items-center gap-1 text-[11px] text-fg-subtle hover:text-foreground"
          >
            {technical ? <ChevronDown className="size-3" /> : <ChevronRight className="size-3" />}
            Technical details
          </button>
          {technical && (
            <pre className="mt-1.5 overflow-x-auto rounded-md border border-border bg-elev-2 p-2.5 font-mono text-[11px] leading-relaxed text-muted-foreground">
              {issue.evidence.join("\n")}
            </pre>
          )}
        </div>
      )}
    </div>
  );
}

/** A list of issues, each expandable into its diagnosis. */
export function IssueList({
  issues,
  onAction,
  canAct = true,
  limit,
  emptyTitle = "Nothing needs attention",
  emptyText = "No unhealthy applications, machines or routes were found.",
  defaultOpen,
  prefix,
}: {
  issues: K8sIssue[];
  onAction: (issue: K8sIssue, action: IssueAction) => void;
  canAct?: boolean | ((issue: K8sIssue) => boolean);
  limit?: number;
  emptyTitle?: string;
  emptyText?: string;
  /** an issue id to open on mount */
  defaultOpen?: string;
  /** shown before each title — a cluster name on the fleet overview */
  prefix?: (issue: K8sIssue) => React.ReactNode;
}) {
  const [open, setOpen] = useState<string | null>(defaultOpen ?? null);
  const [showAll, setShowAll] = useState(false);
  if (issues.length === 0) {
    return <EmptyState icon={<CheckCircle2 />} title={emptyTitle} description={emptyText} />;
  }
  const shown = limit && !showAll ? issues.slice(0, limit) : issues;
  return (
    <div className="divide-y divide-border">
      {shown.map((issue) => {
        const expanded = open === issue.id;
        const act = typeof canAct === "function" ? canAct(issue) : canAct;
        return (
          <div key={issue.id} className="py-1">
            <button
              type="button"
              onClick={() => setOpen(expanded ? null : issue.id)}
              aria-expanded={expanded}
              className="flex w-full items-start gap-2.5 rounded-md px-2 py-2 text-left hover:bg-muted/40"
            >
              <StatusDot status={issue.severity === "error" ? "error" : issue.severity === "warn" ? "warn" : "info"} className="mt-1.5" />
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[13px] font-medium text-foreground">
                  {prefix?.(issue)}
                  {issue.title}
                </span>
                <span className="block truncate text-xs text-muted-foreground">
                  {issue.cause ?? issue.summary}
                </span>
              </span>
              <StatusPill
                status={issue.severity === "error" ? "error" : "warn"}
                className="mt-0.5 hidden w-[84px] justify-center sm:inline-flex"
              >
                {CATEGORY_WORD[issue.category]}
              </StatusPill>
              {expanded ? (
                <ChevronDown className="mt-1 size-3.5 text-fg-subtle" />
              ) : (
                <ChevronRight className="mt-1 size-3.5 text-fg-subtle" />
              )}
            </button>
            {expanded && (
              <div className={cn("px-2 pb-3 pt-1 sm:pl-8")}>
                <IssueDiagnosis issue={issue} canAct={act} onAction={(a) => onAction(issue, a)} />
              </div>
            )}
          </div>
        );
      })}
      {limit && issues.length > limit && !showAll && (
        <div className="pt-2">
          <Button variant="ghost" size="sm" onClick={() => setShowAll(true)}>
            Show all {issues.length}
          </Button>
        </div>
      )}
    </div>
  );
}

/** "3 sources could not be read" — every check that needed one was skipped, never passed. */
export function UnreadNotice({ unread }: { unread: string[] }) {
  if (unread.length === 0) return null;
  return (
    <Notice tone="warn">
      Could not read {unread.join(", ")} — issues that depend on {unread.length === 1 ? "it" : "them"} are not shown, which is
      not the same as healthy.
    </Notice>
  );
}
