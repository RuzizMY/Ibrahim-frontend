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
import { Bell, Pencil, Plus, Trash2 } from "lucide-react";

import { QueryState } from "@/components/api/QueryState";
import { toast } from "@/components/api/toast";
import { Frame, Meta, StatusPill, confirmAction, statusTone } from "@/components/ops";
import { Button } from "@/components/ui/button";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { useAlertRules, useDeleteAlertRule } from "@/hooks/api/useAlerts";
import { K8S_CHECK_COPY, K8sAlertRuleSheet } from "@/components/alerts/K8sAlertRuleSheet";
import { apiErrorText } from "@/lib/api";
import type { AlertRule, K8sAlertQuery } from "@/lib/api/endpoints/alerts";
import type { Cluster } from "@/lib/api/endpoints/k8s";

import { FrameTable, useWorkspaceSlug } from "./shared";

const isK8sRule = (rule: AlertRule): boolean => rule.condition?.query?.kind === "k8s";

export function K8sAlertRules({ clusters }: { clusters: Cluster[] }) {
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState<AlertRule | null>(null);
  const workspaceSlug = useWorkspaceSlug();
  const rules = useAlertRules({ limit: 200 });
  const remove = useDeleteAlertRule();

  const k8sRules = useMemo(() => (rules.data?.items ?? []).filter(isK8sRule), [rules.data]);

  const runDelete = async (rule: AlertRule) => {
    if (
      !(await confirmAction({
        title: `Delete the rule ${rule.name}?`,
        description: "The rule stops being evaluated and will no longer alert on this cluster.",
        confirmLabel: "Delete rule",
        tone: "danger",
      }))
    )
      return;
    try {
      await remove.mutateAsync(rule.id);
      toast.success(`Deleted ${rule.name}`);
    } catch (err) {
      toast.error(apiErrorText(err, "Delete failed"));
    }
  };

  return (
    <Frame
      crumbs={[workspaceSlug, "kubernetes", "Alert rules"]}
      right={
        <>
          <Meta parts={[`${k8sRules.length} rule${k8sRules.length === 1 ? "" : "s"}`]} />
          <Button
            size="xs"
            variant="outline"
            onClick={() => {
              setEditing(null);
              setOpen(true);
            }}
          >
            <Plus className="size-3" />
            New rule
          </Button>
        </>
      }
    >
      <p className="text-[13px] text-muted-foreground">
        Ordinary alert rules with a Kubernetes condition — pick a channel (Slack, Telegram, email…) on each rule. They read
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
                        {K8S_CHECK_COPY[query.check]?.label ?? query.check}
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
                          onClick={() => {
                            setEditing(rule);
                            setOpen(true);
                          }}
                          title="Edit rule and notification channels"
                        >
                          <Pencil className="size-3.5" />
                        </Button>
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

      {open && (
        <K8sAlertRuleSheet key={editing?.id ?? "new"} open onOpenChange={setOpen} rule={editing} />
      )}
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
