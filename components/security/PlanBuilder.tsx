"use client";

// BURPSUITE Phase 3/4 — the plan of one target: every check a run would make,
// why, and whether it sends anything. Checks can be switched off before a run.
// A passive run is one click; a run that SENDS requests goes through
// ActiveRunDialog, and a check no run executes yet is shown as plan-only.
import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { ChevronDown, ChevronRight, ListChecks, Loader2, Play, RefreshCw, Send, ShieldCheck, Sparkles } from "lucide-react";
import { Button } from "@/components/ui/button";
import { EmptyState, FilterChips, Meta, Notice, Pill, StatusMix, confirmAction } from "@/components/ops";
import { toast } from "@/components/api/toast";
import { useAnalyzeSecurityPlan, useApproveSecurityTarget, useSecurityPlan, useSecurityRole, useSecuritySettings, useStartSecurityRun } from "@/hooks/api/useSecurity";
import { isApiError } from "@/lib/api/errors";
import type { SecurityPlanCheck, SecurityTarget } from "@/lib/api/endpoints/security";
import { cn } from "@/lib/utils";
import { ActiveRunDialog } from "./ActiveRunDialog";
import { aiError } from "./AiAnalysis";
import { CONFIDENCE_HINT, EndpointLabel, SEVERITIES, SEVERITY_RANK, SeverityPill, categoryLabel, plannedRequests, severitySegments } from "./shared";

type GroupBy = "category" | "severity";

const message = (err: unknown, fallback: string): string => (isApiError(err) ? err.message : fallback);

function CheckRow({
  check,
  selected,
  onToggle,
}: {
  check: SecurityPlanCheck;
  /** undefined for a check no run can execute yet */
  selected?: boolean;
  onToggle?: () => void;
}) {
  const [open, setOpen] = useState(false);
  return (
    <li className="border-t border-border first:border-t-0">
      <div className="flex items-center gap-3 px-3 py-2 sm:px-4">
        {onToggle ? (
          <input type="checkbox" className="size-3.5 shrink-0 accent-primary" checked={!!selected} onChange={onToggle} aria-label={`Include: ${check.title}`} />
        ) : (
          <span className="size-3.5 shrink-0" aria-hidden />
        )}
        <button type="button" onClick={() => setOpen((v) => !v)} className="flex min-w-0 flex-1 items-center gap-3 text-left" aria-expanded={open}>
          <SeverityPill severity={check.severity} />
          <span className="min-w-0 flex-1">
            <span className={cn("block truncate text-[13px]", selected === false ? "text-fg-subtle line-through" : "text-foreground")}>{check.title}</span>
            <Meta parts={[<EndpointLabel key="e" method={check.method} path={check.path} className="text-[11px]" />, `${check.confidence} confidence`]} />
          </span>
          {check.requiresActive && (check.runnable ? <Pill className="shrink-0 bg-warn/12 text-warn">sends a request</Pill> : <Pill className="shrink-0">plan only</Pill>)}
          {open ? <ChevronDown className="size-4 shrink-0 text-fg-subtle" /> : <ChevronRight className="size-4 shrink-0 text-fg-subtle" />}
        </button>
      </div>
      {open && (
        <div className="space-y-3 border-t border-border bg-elev-2 px-4 py-3 text-xs sm:pl-[52px]">
          <div>
            <p className="text-[11px] text-fg-subtle">Why this check</p>
            <p className="mt-0.5 text-muted-foreground">{check.explanation}</p>
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <p className="text-[11px] text-fg-subtle">What would confirm it</p>
              <p className="mt-0.5 text-muted-foreground">{check.expectedEvidence}</p>
            </div>
            <div>
              <p className="text-[11px] text-fg-subtle">If confirmed</p>
              <p className="mt-0.5 text-muted-foreground">{check.remediation}</p>
            </div>
          </div>
          {check.preconditions.length > 0 && (
            <div>
              <p className="text-[11px] text-fg-subtle">Needs</p>
              <ul className="mt-0.5 list-disc pl-4 text-muted-foreground">
                {check.preconditions.map((p) => (
                  <li key={p}>{p}</li>
                ))}
              </ul>
            </div>
          )}
          <Meta
            parts={[
              check.owasp,
              CONFIDENCE_HINT[check.confidence],
              !check.requiresActive
                ? "Safety: reads the specification only"
                : check.runnable
                  ? "Safety: one unauthenticated read request"
                  : "Not executed by any run yet — it needs more than one low-impact request",
            ]}
          />
        </div>
      )}
    </li>
  );
}

export function PlanBuilder({ target }: { target: SecurityTarget }) {
  const router = useRouter();
  const { canWrite, canApprove } = useSecurityRole();
  const plan = useSecurityPlan(target.id, "safe_active");
  const start = useStartSecurityRun();
  const approve = useApproveSecurityTarget();
  const [groupBy, setGroupBy] = useState<GroupBy>("category");
  // checks switched OFF, by id — everything is on until someone says otherwise,
  // and a check that appears after a spec change is on by default
  const [excluded, setExcluded] = useState<Set<string>>(new Set());

  const [confirming, setConfirming] = useState(false);
  const analyze = useAnalyzeSecurityPlan();
  // some checks ask more than once: the confirmation promises requests, not checks
  const settings = useSecuritySettings();
  const analysis = analyze.data?.analysis;

  const checks = useMemo(() => plan.data?.checks ?? [], [plan.data]);
  // what a run can execute: everything read from the specification, plus the active checks that are one safe request
  const runnable = useMemo(() => checks.filter((c) => c.runnable), [checks]);
  const passive = useMemo(() => runnable.filter((c) => !c.requiresActive), [runnable]);
  const selected = passive.filter((c) => !excluded.has(c.id));
  const selectedActive = runnable.filter((c) => c.requiresActive && !excluded.has(c.id));
  const selectedAll = runnable.filter((c) => !excluded.has(c.id));

  const groups = useMemo(() => {
    const map = new Map<string, SecurityPlanCheck[]>();
    for (const check of checks) {
      const key = groupBy === "category" ? check.category : check.severity;
      map.set(key, [...(map.get(key) ?? []), check]);
    }
    const entries = [...map.entries()];
    if (groupBy === "severity") return entries.sort((a, b) => SEVERITIES.indexOf(a[0] as never) - SEVERITIES.indexOf(b[0] as never));
    // most severe group first; the API already orders checks that way inside each
    return entries.sort((a, b) => SEVERITY_RANK[a[1][0]!.severity] - SEVERITY_RANK[b[1][0]!.severity] || a[0].localeCompare(b[0]));
  }, [checks, groupBy]);

  const toggle = (id: string) =>
    setExcluded((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const setGroup = (items: SecurityPlanCheck[], on: boolean) =>
    setExcluded((current) => {
      const next = new Set(current);
      for (const c of items) if (c.runnable) (on ? next.delete(c.id) : next.add(c.id));
      return next;
    });

  const run = async () => {
    try {
      const created = await start.mutateAsync({
        targetId: target.id,
        mode: "passive",
        // everything selected = no filter, so the run also covers checks added since this preview
        ...(selected.length === passive.length ? {} : { checkIds: selected.map((c) => c.id) }),
      });
      if (created.status === "failed") toast.error(created.error ?? "The check failed");
      else toast.success(`Check finished — ${created.summary?.findingsCreated ?? 0} new issue${created.summary?.findingsCreated === 1 ? "" : "s"}, ${created.summary?.findingsUpdated ?? 0} seen again`);
      router.push(`/security/runs/${created.id}`);
    } catch (err) {
      toast.error(message(err, "Could not start the check"));
    }
  };

  const runActive = async (confirmProduction: boolean) => {
    try {
      const created = await start.mutateAsync({
        targetId: target.id,
        mode: "safe_active",
        // always the explicit list: an active run sends exactly what was on screen when it was confirmed
        checkIds: selectedAll.map((c) => c.id),
        confirmActive: true,
        ...(confirmProduction ? { confirmProduction: true } : {}),
      });
      setConfirming(false);
      toast.info("Live check started — results appear as each one is answered");
      router.push(`/security/runs/${created.id}`);
    } catch (err) {
      toast.error(message(err, "Could not start the check"));
    }
  };

  const onApprove = async () => {
    if (
      !(await confirmAction({
        title: `Mark ${target.name} as safe to check?`,
        description: (
          <>
            This confirms the workspace may check <span className="font-medium text-foreground">{target.baseUrl}</span>{" "}
            within these limits — request types: {target.scope.allowedMethods.join(", ")}.
            {target.environment === "production" && " This is PRODUCTION — the live app your customers use."}
          </>
        ),
        confirmLabel: "Mark safe to check",
        typed: target.environment === "production" ? target.name : undefined,
      }))
    )
      return;
    approve.mutate(target.id, {
      onSuccess: () => toast.success(`${target.name} is ready to check`),
      onError: (err) => toast.error(message(err, "Could not approve this app")),
    });
  };

  if (plan.isLoading) return <p className="p-4 text-xs text-fg-subtle">Building the plan…</p>;
  if (plan.error) return <p className="p-4 text-xs text-error">{message(plan.error, "Could not build the plan")}</p>;
  if (!plan.data) return null;

  const { riskSummary, source } = plan.data;
  const approved = target.approvalStatus === "approved";

  return (
    <div>
      <div className="space-y-3 border-b border-border p-3 sm:p-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="text-[13px] text-foreground">
              <span className="tabular-nums font-medium">{riskSummary.total}</span> check{riskSummary.total === 1 ? "" : "s"} ·{" "}
              <span className="tabular-nums">{riskSummary.passive}</span> safe review (sends nothing) ·{" "}
              <span className="tabular-nums">{riskSummary.active}</span> live (sends approved test requests)
            </p>
            <Meta
              className="mt-0.5 block"
              parts={[
                source ? `from API description version ${source.version}` : "no API description — whole-app checks only",
                source ? `${riskSummary.endpointsConsidered} endpoint${riskSummary.endpointsConsidered === 1 ? "" : "s"} included` : null,
                riskSummary.endpointsOutOfScope > 0 ? `${riskSummary.endpointsOutOfScope} skipped by your settings` : null,
              ]}
            />
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button
              variant="ghost"
              size="sm"
              className="h-8 text-xs"
              disabled={analyze.isPending || checks.length === 0}
              onClick={() => analyze.mutate({ targetId: target.id }, { onError: (err) => toast.error(aiError(err, "Could not analyse the plan")) })}
            >
              {analyze.isPending ? <Loader2 className="mr-1.5 size-3.5 animate-spin" /> : <Sparkles className="mr-1.5 size-3.5" />}
              {analysis ? "Explain again" : "Explain this plan"}
            </Button>
            <Button variant="ghost" size="sm" className="h-8 text-xs" onClick={() => plan.refetch()} disabled={plan.isFetching}>
              <RefreshCw className={cn("mr-1.5 size-3.5", plan.isFetching && "animate-spin")} />
              Rebuild
            </Button>
            {canWrite && (
              <>
                {selectedActive.length > 0 && (
                  <Button variant="outline" size="sm" className="h-8 text-xs" onClick={() => setConfirming(true)} disabled={!approved || start.isPending}>
                    <Send className="mr-1.5 size-3.5" />
                    Include {selectedActive.length} live check{selectedActive.length === 1 ? "" : "s"}…
                  </Button>
                )}
                <Button size="sm" className="cta h-8 text-xs" onClick={run} disabled={!approved || selected.length === 0 || start.isPending}>
                  {start.isPending && !confirming ? <Loader2 className="mr-1.5 size-3.5 animate-spin" /> : <Play className="mr-1.5 size-3.5" />}
                  Start safe review ({selected.length})
                </Button>
              </>
            )}
          </div>
        </div>
        <StatusMix segments={severitySegments(riskSummary.bySeverity)} />

        {analysis && (
          <div className="rounded-lg border border-border bg-elev-2 p-3.5 text-xs">
            <p className="flex items-center gap-1.5 font-medium text-foreground">
              <Sparkles className="size-3.5 text-fg-subtle" />
              What this plan focuses on
            </p>
            <p className="mt-2 text-muted-foreground">{analysis.overview}</p>
            {analysis.priorities.length > 0 && (
              <>
                <p className="mt-3 text-[11px] text-fg-subtle">Work through these first</p>
                <ol className="mt-1 space-y-1.5">
                  {analysis.priorities.slice(0, 6).map((p) => {
                    const check = checks.find((c) => c.id === p.checkId);
                    // a brief can outlive a rebuilt plan; a check that is gone is simply not listed
                    if (!check) return null;
                    return (
                      <li key={p.checkId} className="flex items-start gap-2">
                        <span className="w-4 shrink-0 tabular-nums text-fg-subtle">{p.rank}.</span>
                        <span className="min-w-0">
                          <span className="text-foreground">{check.title}</span>
                          <span className="block text-muted-foreground">{p.reason}</span>
                        </span>
                      </li>
                    );
                  })}
                </ol>
              </>
            )}
            {analysis.focus.length > 0 && (
              <>
                <p className="mt-3 text-[11px] text-fg-subtle">Keep in mind</p>
                <ul className="mt-1 list-disc space-y-0.5 pl-4 text-muted-foreground">
                  {analysis.focus.map((item) => (
                    <li key={item}>{item}</li>
                  ))}
                </ul>
              </>
            )}
            <Meta
              className="mt-3 block"
              parts={[
                "AI-generated",
                analysis.modelName,
                analysis.considered < checks.length ? `read the ${analysis.considered} most severe checks` : null,
                "it reorders and explains this plan — it cannot add to it",
              ]}
            />
          </div>
        )}
        {!approved && (
          <Notice tone="warn">
            <div className="flex flex-wrap items-center gap-2">
              <span>
                {target.approvalStatus === "archived"
                  ? "This app is archived. Restore it, then have a workspace admin approve it before checking."
                  : "This app needs approval. You can read what would be checked, but nothing runs until a workspace admin confirms it is safe to check."}
              </span>
              {canApprove && target.approvalStatus === "draft" && (
                <Button variant="outline" size="sm" className="h-7 text-xs" onClick={onApprove} disabled={approve.isPending}>
                  <ShieldCheck className="mr-1.5 size-3.5" />
                  Approve as safe to check
                </Button>
              )}
            </div>
          </Notice>
        )}
        {approved && passive.length === 0 && (
          <Notice tone="neutral">
            Everything here needs a live check, so a safe review would find nothing.
            {!source && " Link this app to an API in the catalog to check its API description too."}
          </Notice>
        )}
        {riskSummary.active > 0 && (
          <Notice tone="info">
            Live checks (marked “sends a request”) each send one read-only GET, HEAD or OPTIONS request to{" "}
            <span className="font-mono">{target.baseUrl}</span>, and only after you confirm. A safe review never includes them.
            {checks.some((c) => !c.runnable) && " Checks marked “plan only” are explained here but do not run yet."}
          </Notice>
        )}
      </div>

      {checks.length === 0 ? (
        <EmptyState icon={<ListChecks />} title="Nothing to check" description="The plan is empty for this target and scope." />
      ) : (
        <>
          <FilterChips
            value={groupBy}
            onChange={setGroupBy}
            options={[
              { value: "category", label: "By category" },
              { value: "severity", label: "By severity" },
            ]}
            right={
              runnable.length > 0 ? (
                <span className="text-[11px] tabular-nums text-fg-subtle">
                  {selected.length} of {passive.length} passive · {selectedActive.length} of {runnable.length - passive.length} active selected
                </span>
              ) : undefined
            }
          />
          {groups.map(([key, items]) => {
            const selectable = items.filter((c) => c.runnable);
            const allOn = selectable.length > 0 && selectable.every((c) => !excluded.has(c.id));
            return (
              <section key={key} className="border-b border-border last:border-b-0">
                <header className="flex items-center gap-3 bg-elev-2 px-3 py-2 sm:px-4">
                  {selectable.length > 0 ? (
                    <input
                      type="checkbox"
                      className="size-3.5 shrink-0 accent-primary"
                      checked={allOn}
                      onChange={() => setGroup(items, !allOn)}
                      aria-label={`Include every runnable check in ${key}`}
                    />
                  ) : (
                    <span className="size-3.5 shrink-0" aria-hidden />
                  )}
                  <span className="text-xs font-medium text-foreground">{groupBy === "category" ? categoryLabel(key) : key}</span>
                  <span className="text-[11px] tabular-nums text-fg-subtle">{items.length}</span>
                </header>
                <ul>
                  {items.map((check) => (
                    <CheckRow
                      key={check.id}
                      check={check}
                      selected={check.runnable ? !excluded.has(check.id) : undefined}
                      onToggle={check.runnable ? () => toggle(check.id) : undefined}
                    />
                  ))}
                </ul>
              </section>
            );
          })}
        </>
      )}
      {confirming && (
        <ActiveRunDialog
          target={target}
          activeCount={plannedRequests(selectedActive, settings.data?.limits.scanners)}
          passiveCount={selected.length}
          pending={start.isPending}
          onConfirm={runActive}
          onClose={() => setConfirming(false)}
        />
      )}
    </div>
  );
}
