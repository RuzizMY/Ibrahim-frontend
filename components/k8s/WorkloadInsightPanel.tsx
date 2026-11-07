"use client";

// What the rest of the platform knows about one workload (docs/KUBE.md phase 5):
// its release and build, the last load test, open security findings, live
// traffic from our own trace store, who owns it and who to escalate to, what
// it costs, and one change timeline. Every source is optional — a missing one
// says "not known" rather than drawing an empty number.

import { useState } from "react";
import Link from "next/link";
import { Pencil } from "lucide-react";

import { OwnerRuleDialog, type OwnerTarget } from "@/components/k8s/OwnerRuleDialog";
import { relTime } from "@/components/k8s/shared";
import { Panel, StatusDot, type Status } from "@/components/ops";
import { Button } from "@/components/ui/button";
import { useClusterCost, useOwnerRules, useWorkloadInsights } from "@/hooks/api/useK8s";
import type { WorkloadInsight } from "@/lib/api/endpoints/k8s";

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="grid grid-cols-[104px_1fr] gap-3 py-1.5 text-xs">
      <span className="text-fg-subtle">{label}</span>
      <span className="min-w-0 text-foreground">{children}</span>
    </div>
  );
}

const Unknown = ({ children }: { children: React.ReactNode }) => <span className="text-muted-foreground">{children}</span>;

const runTone = (status: string): Status =>
  /fail|error|unhealthy|cancel/i.test(status) ? "error" : /success|succeeded|passed|healthy|ready|done/i.test(status) ? "ok" : "info";

export function money(n: number, currency: string): string {
  try {
    return new Intl.NumberFormat(undefined, { style: "currency", currency, maximumFractionDigits: n >= 100 ? 0 : 2 }).format(n);
  } catch {
    return `${n.toFixed(2)} ${currency}`;
  }
}

/** "1.2k requests/min · 0.4% errors · p95 180 ms" */
export function trafficLine(t: WorkloadInsight["traffic"]): string | null {
  if (!t) return null;
  const rpm = t.requestsPerMinute >= 1000 ? `${(t.requestsPerMinute / 1000).toFixed(1)}k` : String(t.requestsPerMinute);
  return [`${rpm} requests/min`, t.errorRatePct != null ? `${t.errorRatePct}% errors` : null, t.p95Ms != null ? `p95 ${t.p95Ms} ms` : null]
    .filter(Boolean)
    .join(" · ");
}

export function WorkloadInsightPanel({
  clusterId,
  namespace,
  workloadKey,
  target,
}: {
  clusterId: string;
  namespace?: string;
  workloadKey: string;
  target: OwnerTarget;
}) {
  const insights = useWorkloadInsights(clusterId, namespace);
  const cost = useClusterCost(clusterId);
  const rules = useOwnerRules({ clusterId, namespace: target.namespace });
  const [editingOwner, setEditingOwner] = useState(false);

  const w = insights.data?.workloads.find((x) => x.key === workloadKey);
  const costLine = cost.data?.workloads.find((x) => x.key === workloadKey);
  const rule = w?.owner?.ruleId ? (rules.data?.items.find((r) => r.id === w.owner!.ruleId) ?? null) : null;

  if (insights.isLoading) return <Panel title="Delivery & health"><p className="text-xs text-fg-subtle">Reading builds, releases, tests and traffic…</p></Panel>;
  if (!w) {
    return (
      <Panel title="Delivery & health">
        <p className="text-xs text-muted-foreground">
          {insights.isError ? "Could not read what the platform knows about this workload." : "Nothing recorded for this workload yet."}
        </p>
      </Panel>
    );
  }
  const unread = insights.data?.unread ?? [];
  const cur = w.release?.current;
  const prev = w.release?.previous;

  return (
    <div className="space-y-3">
      <Panel title="Delivery & health" className="py-1.5">
        <Row label="Application">
          {w.application ? (
            <Link href={`/apps/${w.application.id}`} className="hover:text-primary">
              {w.application.name}
              {w.application.environment ? <span className="text-fg-subtle"> · {w.application.environment}</span> : null}
            </Link>
          ) : (
            <Unknown>Not deployed by the platform — no app identity on its pods</Unknown>
          )}
        </Row>
        {w.release && (
          <Row label="Release">
            {cur ? (
              <span className="inline-flex flex-wrap items-center gap-1.5">
                <StatusDot status={runTone(cur.status)} />
                {cur.version}
                {cur.commitSha ? <span className="font-mono text-[11px] text-fg-subtle">{cur.commitSha.slice(0, 7)}</span> : null}
                {cur.finishedAt ? <span className="text-fg-subtle">· {relTime(cur.finishedAt)} ago</span> : null}
                {prev ? <span className="text-fg-subtle">· before: {prev.version}</span> : null}
              </span>
            ) : (
              <Unknown>No platform deploy recorded</Unknown>
            )}
          </Row>
        )}
        {cur?.scan && (
          <Row label="Image scan">
            {cur.scan.critical + cur.scan.high === 0 ? (
              <span className="text-ok">No critical or high vulnerabilities</span>
            ) : (
              <span className="text-warn">
                {cur.scan.critical} critical · {cur.scan.high} high
              </span>
            )}
          </Row>
        )}
        {w.application && (
          <Row label="Last build">
            {w.ci ? (
              <span className="inline-flex flex-wrap items-center gap-1.5">
                <StatusDot status={runTone(w.ci.status)} />#{w.ci.number} {w.ci.status}
                {w.ci.message ? <span className="max-w-56 truncate text-fg-subtle">· {w.ci.message}</span> : null}
              </span>
            ) : (
              <Unknown>No build</Unknown>
            )}
          </Row>
        )}
        {w.application && (
          <Row label="Load test">
            {w.loadTest ? (
              <Link href={`/performance/runs/${w.loadTest.runId}`} className="inline-flex flex-wrap items-center gap-1.5 hover:text-primary">
                <StatusDot status={w.loadTest.thresholdsPassed === false ? "error" : w.loadTest.thresholdsPassed ? "ok" : runTone(w.loadTest.status)} />
                {w.loadTest.testName}
                <span className="text-fg-subtle">
                  {w.loadTest.thresholdsPassed === false ? "· thresholds failed" : w.loadTest.thresholdsPassed ? "· passed" : `· ${w.loadTest.status}`}
                  {w.loadTest.p95Ms != null ? ` · p95 ${Math.round(w.loadTest.p95Ms)} ms` : ""}
                  {w.loadTest.finishedAt ? ` · ${relTime(w.loadTest.finishedAt)} ago` : ""}
                </span>
              </Link>
            ) : (
              <Unknown>No load test watches this application</Unknown>
            )}
          </Row>
        )}
        {w.security && (
          <Row label="Security">
            {w.security.open === 0 ? (
              <span className="text-ok">No open findings</span>
            ) : (
              <Link href="/security/findings" className={w.security.critical + w.security.high > 0 ? "text-error hover:underline" : "text-warn hover:underline"}>
                {w.security.open} open · {w.security.critical} critical · {w.security.high} high
              </Link>
            )}
          </Row>
        )}
        <Row label="Live traffic">
          {w.traffic ? (
            <span>
              {trafficLine(w.traffic)}
              <span className="text-fg-subtle"> · last {w.traffic.windowMinutes} min{w.traffic.basis === "application" ? " · whole application" : ""}</span>
            </span>
          ) : (
            <Unknown>No traces matched in the last 15 min — not instrumented, or idle</Unknown>
          )}
        </Row>
        {w.logs && (
          <Row label="Error logs">
            {w.logs.errorLines === 0 ? (
              <Unknown>None in the last {w.logs.windowMinutes} min</Unknown>
            ) : (
              <Link href={`/logs`} className="text-warn hover:underline">
                {w.logs.errorLines} error line{w.logs.errorLines === 1 ? "" : "s"} in the last {w.logs.windowMinutes} min
              </Link>
            )}
          </Row>
        )}
        <Row label="Cost">
          {costLine && cost.data ? (
            <span>
              {money(costLine.monthly, cost.data.currency)}/month
              <span className="text-fg-subtle"> · what it reserves{cost.data.basis.prices === "rate" ? " at your rate" : " at list price"}</span>
            </span>
          ) : cost.isLoading ? (
            <Unknown>Pricing…</Unknown>
          ) : (
            <Unknown>{cost.data?.basis.prices === "none" ? "Unpriced — set a rate on Infrastructure" : "Not priced"}</Unknown>
          )}
        </Row>
      </Panel>

      <Panel
        title="Owner & escalation"
        meta={
          <Button variant="ghost" size="sm" onClick={() => setEditingOwner(true)}>
            <Pencil className="mr-1 size-3" />
            {w.owner?.ruleId ? "Edit" : "Set owner"}
          </Button>
        }
        className="py-1.5"
      >
        {w.owner ? (
          <>
            <Row label="Team">
              {w.owner.team ?? <Unknown>—</Unknown>}
              <span className="text-fg-subtle">
                {" "}
                · {w.owner.source === "label" ? "from its labels" : w.owner.source === "namespace" ? "team space default" : "set for this application"}
                {w.owner.anyCluster ? ", every cluster" : ""}
              </span>
            </Row>
            {w.owner.contact && <Row label="First contact">{w.owner.contact}</Row>}
            {w.owner.escalation.map((s, i) => (
              <Row key={i} label={i === 0 ? "Escalation" : ""}>
                after {s.afterMinutes} min → {s.channel} {s.contact}
              </Row>
            ))}
            {w.owner.runbookUrl && (
              <Row label="Runbook">
                <a href={w.owner.runbookUrl} target="_blank" rel="noreferrer" className="break-all hover:text-primary">
                  {w.owner.runbookUrl}
                </a>
              </Row>
            )}
          </>
        ) : (
          <p className="py-1 text-xs text-muted-foreground">Nobody owns this yet. Set an owner so issues on it name who to call.</p>
        )}
      </Panel>

      {w.changes.length > 0 && (
        <Panel title="What changed" meta="last 24 hours">
          <div className="space-y-1.5">
            {w.changes.map((c, i) => (
              <div key={i} className="flex items-start gap-2 text-xs">
                <StatusDot status={c.status ? runTone(c.status) : "neutral"} className="mt-1" />
                <span className="min-w-0 flex-1 text-foreground">{c.text}</span>
                <span className="shrink-0 tabular-nums text-[11px] text-fg-subtle">{relTime(c.at)} ago</span>
              </div>
            ))}
          </div>
        </Panel>
      )}

      {unread.length > 0 && (
        <p className="text-[11px] text-fg-subtle">Not read: {unread.map((u) => u.what).join(", ")} — those fields show as unknown.</p>
      )}

      {editingOwner && <OwnerRuleDialog target={target} rule={rule} onClose={() => setEditingOwner(false)} />}
    </div>
  );
}
