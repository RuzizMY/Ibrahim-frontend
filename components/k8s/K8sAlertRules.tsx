"use client";

// Kubernetes-native alert rules (PLAN_5 K3).
//
// These are rows in the SAME `alert_rules` table as every other rule — the alert
// engine, for-duration window, escalation and channels are untouched. All this
// component does is author the k8s-shaped condition and show the rules that use
// one, because a fleet operator should not have to hand-write a condition object
// to get told about a crashloop.
//
// Every check counts offending objects, so the whole rule reads as
// "<check> <operator> <threshold>" — `crashloop > 0` means "any pod crashlooping".

import { useMemo, useState } from "react";
import { Bell, BellRing, Loader2, Plus, Trash2 } from "lucide-react";

import { QueryState } from "@/components/api/QueryState";
import { toast } from "@/components/api/toast";
import { Frame, Meta, StatusPill, statusTone } from "@/components/ops";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  useAlertRules,
  useCreateAlertRule,
  useDeleteAlertRule,
  usePreviewAlertRule,
} from "@/hooks/api/useAlerts";
import { useK8sMeta } from "@/hooks/api/useK8s";
import { isApiError } from "@/lib/api";
import type { AlertOperator, AlertRule, K8sAlertQuery } from "@/lib/api/endpoints/alerts";
import type { Cluster, K8sAlertCheck } from "@/lib/api/endpoints/k8s";
import type { Severity } from "@/lib/api/types";

import { FrameTable, useWorkspaceSlug } from "./shared";

/** What each check counts, in the words an operator would use. */
const CHECK_COPY: Record<string, { label: string; counts: string; scope: "cluster" | "object" }> = {
  "cluster-unreachable": {
    label: "Cluster unreachable",
    counts: "clusters that failed their probe, or have not been probed recently",
    scope: "cluster",
  },
  "node-not-ready": { label: "Nodes not ready", counts: "nodes reporting NotReady", scope: "cluster" },
  crashloop: { label: "Crashlooping pods", counts: "pods in CrashLoopBackOff", scope: "object" },
  "pod-restarts": {
    label: "Pod restarts",
    counts: "pods whose cumulative restart count crossed the bar (not a rate — the cache holds one sample)",
    scope: "object",
  },
  "pods-pending": { label: "Pods pending", counts: "pods stuck in Pending", scope: "object" },
  "replicas-unavailable": {
    label: "Replicas unavailable",
    counts: "deployments, statefulsets and daemonsets with fewer ready than desired",
    scope: "object",
  },
  "pvc-unbound": {
    label: "PVCs unbound",
    counts: "persistent volume claims that are not Bound (fill level needs volume metrics — not yet collected)",
    scope: "object",
  },
  "cert-expiry": {
    label: "Certificates expiring",
    counts: "cert-manager Certificates expiring inside the window",
    scope: "object",
  },
  "version-below": {
    label: "Version below floor",
    counts: "clusters running below the version floor, or whose version is unknown",
    scope: "cluster",
  },
};

const SEVERITIES: Severity[] = ["critical", "warning", "info"];

/** Stands in for "no cluster filter" so the Select never carries an empty value. */
const FLEET_OPTION = "__fleet";

const isK8sRule = (rule: AlertRule): boolean => rule.condition?.query?.kind === "k8s";

export function K8sAlertRules({ clusters }: { clusters: Cluster[] }) {
  const [open, setOpen] = useState(false);
  const workspaceSlug = useWorkspaceSlug();
  const rules = useAlertRules({ limit: 200 });
  const remove = useDeleteAlertRule();

  const k8sRules = useMemo(() => (rules.data?.items ?? []).filter(isK8sRule), [rules.data]);

  const runDelete = async (rule: AlertRule) => {
    if (!window.confirm(`Delete the rule "${rule.name}"?`)) return;
    try {
      await remove.mutateAsync(rule.id);
      toast.success(`Deleted ${rule.name}`);
    } catch (err) {
      toast.error(isApiError(err) ? err.message : "Delete failed");
    }
  };

  return (
    <Frame
      crumbs={[workspaceSlug, "kubernetes", "alert rules"]}
      right={
        <>
          <Meta parts={[`${k8sRules.length} rule${k8sRules.length === 1 ? "" : "s"}`]} />
          <Button size="xs" variant="outline" onClick={() => setOpen(true)}>
            <Plus className="size-3" />
            New rule
          </Button>
        </>
      }
    >
      <p className="text-[13px] text-muted-foreground">
        Ordinary alert rules with a Kubernetes condition — same engine, same channels, same escalation. They read
        the health and resource cache, so a rule over the whole fleet is one query, not one call per cluster.
      </p>
        <QueryState
          isLoading={rules.isLoading}
          isError={rules.isError}
          error={rules.error}
          isEmpty={k8sRules.length === 0}
          emptyIcon={Bell}
          emptyTitle="No Kubernetes rules yet"
          emptyText="Add one for crashloops, unavailable replicas, not-ready nodes or a version floor."
        >
          <FrameTable>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="pl-4">name</TableHead>
                  <TableHead>check</TableHead>
                  <TableHead>scope</TableHead>
                  <TableHead>condition</TableHead>
                  <TableHead>state</TableHead>
                  <TableHead className="pr-4 text-right">actions</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {k8sRules.map((rule) => {
                  const query = rule.condition.query as K8sAlertQuery;
                  const cluster = clusters.find((c) => c.id === query.clusterId);
                  return (
                    <TableRow key={rule.id}>
                      <TableCell className="pl-4 text-xs text-foreground">
                        {rule.name}
                        {!rule.enabled && (
                          <StatusPill status="neutral" className="ml-2">
                            disabled
                          </StatusPill>
                        )}
                      </TableCell>
                      <TableCell className="text-xs text-muted-foreground">
                        {CHECK_COPY[query.check]?.label ?? query.check}
                      </TableCell>
                      <TableCell className="text-xs text-muted-foreground">
                        {query.clusterId ? (cluster?.name ?? "one cluster") : "whole fleet"}
                        {query.namespace ? <span className="text-fg-subtle"> · {query.namespace}</span> : ""}
                      </TableCell>
                      <TableCell className="tabular-nums text-xs text-muted-foreground">
                        {query.check} {rule.condition.operator} {rule.condition.threshold}
                        {rule.condition.forDuration && rule.condition.forDuration !== "0s"
                          ? ` for ${rule.condition.forDuration}`
                          : ""}
                      </TableCell>
                      <TableCell>
                        <RuleState rule={rule} />
                      </TableCell>
                      <TableCell className="pr-4 text-right">
                        <Button
                          variant="ghost"
                          size="icon-sm"
                          className="hover:bg-error/12 hover:text-error"
                          onClick={() => runDelete(rule)}
                          title="Delete rule"
                        >
                          <Trash2 className="size-3.5" />
                        </Button>
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </FrameTable>
        </QueryState>

      <K8sAlertRuleDialog open={open} onOpenChange={setOpen} clusters={clusters} />
    </Frame>
  );
}

/** Evaluator state, including its last error — a rule that cannot evaluate is not a quiet rule. */
function RuleState({ rule }: { rule: AlertRule }) {
  if (rule.state?.lastError) {
    return (
      <StatusPill status="error" className="w-[74px] justify-center" title={rule.state.lastError}>
        eval error
      </StatusPill>
    );
  }
  const status = rule.state?.status ?? "ok";
  return (
    <span className="flex items-center gap-2">
      <StatusPill status={statusTone(status)} className="w-[74px] justify-center">
        {status}
      </StatusPill>
      {rule.state?.lastValue !== null && rule.state?.lastValue !== undefined && (
        <span className="tabular-nums text-[11px] text-fg-subtle">{rule.state.lastValue}</span>
      )}
    </span>
  );
}

function K8sAlertRuleDialog({
  open,
  onOpenChange,
  clusters,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  clusters: Cluster[];
}) {
  const meta = useK8sMeta();
  const create = useCreateAlertRule();
  const preview = usePreviewAlertRule();

  const [check, setCheck] = useState<K8sAlertCheck | string>("crashloop");
  const [name, setName] = useState("");
  const [severity, setSeverity] = useState<Severity>("warning");
  const [clusterId, setClusterId] = useState("");
  const [namespace, setNamespace] = useState("");
  const [operator, setOperator] = useState<AlertOperator>(">");
  const [threshold, setThreshold] = useState(0);
  const [forDuration, setForDuration] = useState("5m");
  const [evaluateEvery, setEvaluateEvery] = useState("1m");
  const [minRestarts, setMinRestarts] = useState(5);
  const [withinDays, setWithinDays] = useState(14);
  const [minVersion, setMinVersion] = useState("1.28");
  const [previewValue, setPreviewValue] = useState<string | null>(null);

  const checks = meta.data?.alertChecks ?? (Object.keys(CHECK_COPY) as K8sAlertCheck[]);
  const copy = CHECK_COPY[check];
  const needsVersion = check === "version-below";
  const objectScoped = copy?.scope === "object";

  const buildQuery = (): K8sAlertQuery => ({
    kind: "k8s",
    check,
    ...(clusterId ? { clusterId } : {}),
    ...(objectScoped && namespace.trim() ? { namespace: namespace.trim() } : {}),
    ...(check === "pod-restarts" ? { minRestarts } : {}),
    ...(check === "cert-expiry" ? { withinDays } : {}),
    ...(needsVersion ? { minVersion: minVersion.trim() } : {}),
  });

  const condition = () => ({ query: buildQuery(), operator, threshold, forDuration, evaluateEvery });

  const suggestedName = () =>
    `${copy?.label ?? check}${clusterId ? ` · ${clusters.find((c) => c.id === clusterId)?.name ?? ""}` : " · fleet"}`;

  const runPreview = async () => {
    setPreviewValue(null);
    try {
      // dry-run against the real data, so "would this fire right now" is answered
      // before the rule exists rather than after it pages someone
      const res = await preview.mutateAsync({ condition: condition(), severity, name: name || suggestedName() });
      setPreviewValue(
        res.error
          ? `could not evaluate: ${res.error}`
          : `${res.value} right now — ${res.wouldFire ? "would fire" : "would not fire"}`,
      );
    } catch (err) {
      setPreviewValue(isApiError(err) ? err.message : "Preview failed");
    }
  };

  const submit = async () => {
    try {
      await create.mutateAsync({
        name: name.trim() || suggestedName(),
        severity,
        condition: condition(),
        labels: { source: "kubernetes", check },
      });
      toast.success("Rule created");
      onOpenChange(false);
      setName("");
      setPreviewValue(null);
    } catch (err) {
      toast.error(isApiError(err) ? err.message : "Create failed");
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>New Kubernetes alert rule</DialogTitle>
          <DialogDescription>
            The check produces a count; the operator and threshold turn it into a rule. Notification channels and
            escalation are edited on the rule afterwards, exactly like any other rule.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-3">
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label>Check</Label>
              <Select
                value={check}
                onValueChange={(v) => {
                  setCheck(v ?? "crashloop");
                  setPreviewValue(null);
                }}
              >
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {checks.map((c) => (
                    <SelectItem key={c} value={c}>
                      {CHECK_COPY[c]?.label ?? c}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              {copy && <p className="text-[11px] text-fg-subtle">Counts {copy.counts}.</p>}
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="rule-name">Name</Label>
              <Input
                id="rule-name"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder={suggestedName()}
              />
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-3">
            <div className="space-y-1.5">
              <Label>Cluster</Label>
              {/* a sentinel rather than "" — an empty value reads as "unset" to the
                  Select, and "whole fleet" is a deliberate choice, not the absence of one */}
              <Select value={clusterId || FLEET_OPTION} onValueChange={(v) => setClusterId(v === FLEET_OPTION ? "" : (v ?? ""))}>
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={FLEET_OPTION}>Whole fleet</SelectItem>
                  {clusters.map((c) => (
                    <SelectItem key={c.id} value={c.id}>
                      {c.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            {objectScoped && (
              <div className="space-y-1.5">
                <Label htmlFor="rule-ns">Namespace</Label>
                <Input
                  id="rule-ns"
                  value={namespace}
                  onChange={(e) => setNamespace(e.target.value)}
                  placeholder="all — or team-*"
                />
              </div>
            )}
            <div className="space-y-1.5">
              <Label>Severity</Label>
              <Select value={severity} onValueChange={(v) => setSeverity((v ?? "warning") as Severity)}>
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {SEVERITIES.map((s) => (
                    <SelectItem key={s} value={s}>
                      {s}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>

          {(check === "pod-restarts" || check === "cert-expiry" || needsVersion) && (
            <div className="grid gap-3 sm:grid-cols-2">
              {check === "pod-restarts" && (
                <div className="space-y-1.5">
                  <Label htmlFor="rule-restarts">Restarts per pod</Label>
                  <Input
                    id="rule-restarts"
                    type="number"
                    min={1}
                    value={minRestarts}
                    onChange={(e) => setMinRestarts(Math.max(1, Number(e.target.value) || 1))}
                  />
                </div>
              )}
              {check === "cert-expiry" && (
                <div className="space-y-1.5">
                  <Label htmlFor="rule-days">Expiring within (days)</Label>
                  <Input
                    id="rule-days"
                    type="number"
                    min={1}
                    value={withinDays}
                    onChange={(e) => setWithinDays(Math.max(1, Number(e.target.value) || 1))}
                  />
                </div>
              )}
              {needsVersion && (
                <div className="space-y-1.5">
                  <Label htmlFor="rule-version">Version floor</Label>
                  <Input
                    id="rule-version"
                    value={minVersion}
                    onChange={(e) => setMinVersion(e.target.value)}
                    placeholder="1.28"
                  />
                </div>
              )}
            </div>
          )}

          <div className="grid gap-3 sm:grid-cols-4">
            <div className="space-y-1.5">
              <Label>Operator</Label>
              <Select value={operator} onValueChange={(v) => setOperator((v ?? ">") as AlertOperator)}>
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {([">", ">=", "<", "<=", "==", "!="] as AlertOperator[]).map((op) => (
                    <SelectItem key={op} value={op}>
                      {op}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="rule-threshold">Threshold</Label>
              <Input
                id="rule-threshold"
                type="number"
                value={threshold}
                onChange={(e) => setThreshold(Number(e.target.value) || 0)}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="rule-for">For</Label>
              <Input id="rule-for" value={forDuration} onChange={(e) => setForDuration(e.target.value)} placeholder="5m" />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="rule-every">Evaluate every</Label>
              <Input
                id="rule-every"
                value={evaluateEvery}
                onChange={(e) => setEvaluateEvery(e.target.value)}
                placeholder="1m"
              />
            </div>
          </div>

          {previewValue && (
            <div className="flex items-start gap-2 rounded-md border border-border bg-elev-2 px-3 py-2 text-xs text-muted-foreground">
              <BellRing className="mt-0.5 size-3.5 shrink-0 text-fg-subtle" />
              <span className="tabular-nums">{previewValue}</span>
            </div>
          )}
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={runPreview} disabled={preview.isPending}>
            {preview.isPending ? <Loader2 className="mr-2 size-4 animate-spin" /> : null}
            Evaluate now
          </Button>
          <Button onClick={submit} disabled={create.isPending || (needsVersion && !minVersion.trim())}>
            {create.isPending ? <Loader2 className="mr-2 size-4 animate-spin" /> : null}
            Create rule
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
