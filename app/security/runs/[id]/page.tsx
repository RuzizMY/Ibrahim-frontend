"use client";

// BURPSUITE Phase 3 — one run: when it ran, the target as it was, the plan it
// followed, and what it filed.
import Link from "next/link";
import { useParams } from "next/navigation";
import { ArrowLeft, OctagonX } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Frame, KpiRow, KpiTile, LiveIndicator, Notice, PageHeader, Panel, Pill, StatusDot, StatusMix, confirmAction, type Status } from "@/components/ops";
import { toast } from "@/components/api/toast";
import { isActiveSecurityRun, useCancelSecurityRun, useSecurityFindings, useSecurityRole, useSecurityRun } from "@/hooks/api/useSecurity";
import { isApiError } from "@/lib/api/errors";
import type { SecurityRun } from "@/lib/api/endpoints/security";
import { useWorkspaceSlug } from "@/lib/auth-store";
import {
  EndpointLabel,
  Field,
  FindingStatusPill,
  OutcomePill,
  SecurityRunStatusPill,
  SeverityPill,
  categoryLabel,
  severitySegments,
  when,
} from "@/components/security/shared";

const message = (err: unknown, fallback: string): string => (isApiError(err) ? err.message : fallback);

const STATUS_LINE: Record<SecurityRun["status"], string> = {
  queued: "Waiting to start",
  planning: "Building the plan from the API catalog",
  awaiting_approval: "Waiting for someone to approve the checks that send requests",
  running: "Running checks",
  completed: "Finished",
  failed: "The run did not complete",
  cancelled: "Stopped before it finished",
};

const duration = (from: string | null, to: string | null): string => {
  if (!from || !to) return "—";
  const ms = new Date(to).getTime() - new Date(from).getTime();
  return ms < 1000 ? `${Math.max(ms, 0)} ms` : `${(ms / 1000).toFixed(1)} s`;
};

/** Created → started → ended, each with when it happened; the step not reached yet is hollow. */
function Timeline({ run }: { run: SecurityRun }) {
  const ended: Status = run.status === "completed" ? "ok" : run.status === "failed" ? "error" : "neutral";
  const steps: Array<{ label: string; at: string | null; tone: Status }> = [
    { label: "Created", at: run.createdAt, tone: "ok" },
    { label: "Started", at: run.startedAt, tone: "ok" },
    { label: run.finishedAt ? (run.status === "completed" ? "Completed" : run.status === "failed" ? "Failed" : "Cancelled") : "Finishes", at: run.finishedAt, tone: ended },
  ];
  return (
    <ol className="grid grid-cols-3 gap-3">
      {steps.map((step) => (
        <li key={step.label} className="min-w-0">
          <div className="flex items-center gap-2 text-xs">
            {step.at ? <StatusDot status={step.tone} /> : <span className="size-2 rounded-full border border-border-strong" aria-hidden />}
            <span className={step.at ? "text-foreground" : "text-fg-subtle"}>{step.label}</span>
          </div>
          <p className="mt-0.5 truncate pl-4 text-[11px] tabular-nums text-fg-subtle">{step.at ? when(step.at) : "not yet"}</p>
        </li>
      ))}
    </ol>
  );
}

export default function SecurityRunPage() {
  const { id } = useParams<{ id: string }>();
  const slug = useWorkspaceSlug();
  const { canWrite } = useSecurityRole();
  const { data: run, isLoading, error } = useSecurityRun(id);
  const findings = useSecurityFindings({ runId: id, limit: 200 }, { enabled: !!run && !isActiveSecurityRun(run.status) });
  const cancel = useCancelSecurityRun();

  if (isLoading) return <p className="p-6 text-xs text-fg-subtle">Loading…</p>;
  if (error || !run) {
    return (
      <div className="p-6 space-y-3">
        <p className="text-xs text-error">{message(error, "Could not load the run")}</p>
        <Link href="/security/runs" className="text-xs underline underline-offset-2">
          Back to runs
        </Link>
      </div>
    );
  }

  const active = isActiveSecurityRun(run.status);
  const snapshot = run.targetSnapshot;
  const checks = run.plan?.checks ?? [];
  const found = findings.data?.items ?? [];
  const filedTotal = (run.summary?.findingsCreated ?? 0) + (run.summary?.findingsUpdated ?? 0);
  const isActiveMode = run.mode !== "passive";
  const resultOf = new Map(run.results.map((r) => [r.checkId, r]));

  const stop = async () => {
    if (
      !(await confirmAction({
        title: "Stop this run?",
        description: "What it has not checked yet stays unchecked. Findings already filed are kept.",
        confirmLabel: "Stop run",
        tone: "danger",
      }))
    )
      return;
    cancel.mutate(run.id, { onError: (err) => toast.error(message(err, "Could not stop the run")) });
  };

  return (
    <div className="@container w-full space-y-5 p-3 sm:p-4">
      <PageHeader
        eyebrow={
          <Link href="/security/runs" className="inline-flex items-center gap-1 hover:text-foreground">
            <ArrowLeft className="size-3" />
            security · runs
          </Link>
        }
        title={
          <span className="flex flex-wrap items-center gap-3">
            {run.targetName || "Run"}
            <SecurityRunStatusPill status={run.status} />
            {active && <LiveIndicator />}
          </span>
        }
        actions={
          <>
            <Link href={`/security/targets/${run.targetId}`}>
              <Button variant="outline">Open target</Button>
            </Link>
            {active && canWrite && (
              <Button variant="outline" onClick={stop} disabled={cancel.isPending}>
                <OctagonX className="mr-1.5 size-4 text-error" />
                Stop
              </Button>
            )}
          </>
        }
      >
        <p className="text-[13px] text-muted-foreground">{STATUS_LINE[run.status]}</p>
      </PageHeader>

      {run.error && <Notice tone="error">{run.error}</Notice>}
      {run.summary?.stoppedEarly && <Notice tone="warn">This run stopped before its plan did: {run.summary.stoppedEarly}</Notice>}

      <KpiRow>
        <KpiTile
          label={isActiveMode ? "Requests sent" : "Checks run"}
          value={isActiveMode ? (run.summary?.requestsSent ?? (active ? 0 : "—")) : (run.summary?.checks ?? "—")}
          hint={isActiveMode ? `${run.summary?.checks ?? run.plan?.checks.length ?? 0} checks · unauthenticated reads only` : "passive — nothing sent"}
        />
        <KpiTile label="New findings" value={run.summary?.findingsCreated ?? "—"} status={(run.summary?.findingsCreated ?? 0) > 0 ? "warn" : undefined} hint="not seen before" />
        <KpiTile label="Seen again" value={run.summary?.findingsUpdated ?? "—"} hint="already on file" />
        <KpiTile label="Took" value={duration(run.startedAt, run.finishedAt)} hint={`trigger: ${run.trigger}`} />
      </KpiRow>

      <Frame crumbs={[slug, "security", "runs", run.id.slice(0, 8)]}>
        <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
          <Panel title="Timeline">
            <Timeline run={run} />
            {run.summary && filedTotal > 0 && <StatusMix className="mt-4" segments={severitySegments(run.summary.bySeverity)} />}
          </Panel>
          <Panel title="Target as it was" meta="snapshot at run time">
            <div className="grid grid-cols-2 gap-x-4 gap-y-3">
              <Field label="Base URL" className="col-span-2">
                <span className="break-all font-mono text-xs">{snapshot.baseUrl}</span>
              </Field>
              <Field label="Environment">{snapshot.environment}</Field>
              <Field label="Approval">{snapshot.approvalStatus}</Field>
              <Field label="Methods" className="col-span-2">
                <span className="font-mono text-xs">{snapshot.scope.allowedMethods.join(" ")}</span>
              </Field>
              <Field label="Paths" className="col-span-2">
                <span className="text-xs text-muted-foreground">
                  {snapshot.scope.allowedPaths.length === 0 ? "all paths" : `${snapshot.scope.allowedPaths.length} allowed`}
                  {snapshot.scope.blockedPaths.length > 0 ? ` · ${snapshot.scope.blockedPaths.length} blocked` : ""}
                  {run.plan?.source ? ` · specification ${run.plan.source.version}` : " · no specification"}
                </span>
              </Field>
            </div>
          </Panel>
        </div>
      </Frame>

      <Frame
        crumbs={[slug, "security", "runs", run.id.slice(0, 8), "Findings"]}
        bodyClassName="p-0 space-y-0 sm:p-0"
        right={
          <Link href={`/security/findings?run=${run.id}`} className="text-fg-subtle hover:text-foreground">
            Open in findings
          </Link>
        }
      >
        {active ? (
          <p className="p-4 text-xs text-fg-subtle">Findings appear when the run ends.</p>
        ) : found.length === 0 ? (
          <p className="p-4 text-xs text-fg-subtle">
            {findings.isLoading
              ? "Loading…"
              : filedTotal > 0
                ? "A later run has seen these findings since — they are listed under that run and under Findings."
                : "This run filed nothing."}
          </p>
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="w-[82px]">Severity</TableHead>
                <TableHead>Finding</TableHead>
                <TableHead>Category</TableHead>
                <TableHead>Status</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {found.map((f) => (
                <TableRow key={f.id}>
                  <TableCell>
                    <SeverityPill severity={f.severity} />
                  </TableCell>
                  <TableCell className="max-w-0">
                    <Link href={`/security/findings?run=${run.id}&finding=${f.id}`} className="block truncate text-foreground hover:underline">
                      {f.title}
                    </Link>
                    <EndpointLabel method={f.method} path={f.path} className="text-[11px]" />
                  </TableCell>
                  <TableCell className="text-xs text-muted-foreground">{categoryLabel(f.category)}</TableCell>
                  <TableCell>
                    <FindingStatusPill status={f.status} />
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </Frame>

      <Frame crumbs={[slug, "security", "runs", run.id.slice(0, 8), "Check plan"]} bodyClassName="p-0 space-y-0 sm:p-0">
        {checks.length === 0 ? (
          <p className="p-4 text-xs text-fg-subtle">{run.plan ? "The plan held no checks for this target and scope." : "No plan was recorded for this run."}</p>
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="w-[82px]">Severity</TableHead>
                <TableHead>Check</TableHead>
                <TableHead>Category</TableHead>
                <TableHead>Confidence</TableHead>
                <TableHead>Outcome</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {checks.map((check) => {
                // a check that sent a request has its own result; for the rest, the rule the runner
                // applies: only what the specification itself proves is filed
                const result = resultOf.get(check.id);
                const filed = !check.requiresActive && check.confidence === "high";
                return (
                  <TableRow key={check.id}>
                    <TableCell>
                      <SeverityPill severity={check.severity} />
                    </TableCell>
                    <TableCell className="max-w-0">
                      <span className="block truncate text-foreground" title={check.explanation}>
                        {check.title}
                      </span>
                      <EndpointLabel method={check.method} path={check.path} className="text-[11px]" />
                      {result && (
                        <p className="truncate text-[11px] text-fg-subtle" title={result.detail}>
                          {result.status != null && <span className="tabular-nums">HTTP {result.status} · </span>}
                          {result.detail}
                        </p>
                      )}
                    </TableCell>
                    <TableCell className="text-xs text-muted-foreground">{categoryLabel(check.category)}</TableCell>
                    <TableCell className="text-xs text-muted-foreground">{check.confidence}</TableCell>
                    <TableCell>
                      {result ? (
                        <OutcomePill outcome={result.outcome} />
                      ) : check.requiresActive ? (
                        <Pill>{active ? "waiting" : "not run"}</Pill>
                      ) : filed ? (
                        <Pill className="bg-warn/12 text-warn">filed</Pill>
                      ) : (
                        <Pill>for review</Pill>
                      )}
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        )}
      </Frame>
    </div>
  );
}
