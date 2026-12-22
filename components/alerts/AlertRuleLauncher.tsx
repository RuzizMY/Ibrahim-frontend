"use client";

// Create (or edit) an alert rule from anywhere — /alerts, an application's
// Metrics tab, or a monitored service's Alerts tab.
//
// A metric condition always reads a monitored service's own scrape mapping, so
// the only thing a caller has to supply is a service id. When it cannot (the
// /alerts page has no context of its own), the target picker resolves one:
// either a service directly, or the service an application is bound to.

import { useMemo, useState } from "react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetDescription, SheetFooter, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { EmbeddedRuleSheetProvider, useRuleSheetEmbedded } from "@/components/alerts/rule-sheet-frame";
import { Input } from "@/components/ui/input";
import { Activity, Archive, ArrowLeft, BarChart3, Check, Layers, Boxes, Container, FileText, Gauge, Loader2, MonitorSmartphone, Plus, Rocket, Search, Waypoints, Workflow } from "lucide-react";
import { cn } from "@/lib/utils";
import { Pill, StatusPill, statusTone } from "@/components/ops";
import { AlertRuleSheet } from "@/components/observe/AlertRuleSheet";
import {
  TelemetryAlertRuleSheet,
  type TelemetryAlertKind,
  type TelemetryAlertPreset,
} from "@/components/alerts/TelemetryAlertRuleSheet";
import { useService, useServices } from "@/hooks/api/useObserve";
import { useApplications } from "@/hooks/api/useApplications";
import { useLogFacets, useTraceOperations } from "@/hooks/api/useTelemetry";
import { useDatasets } from "@/hooks/api/useDatasets";
import {
  AnalyticsAlertRuleSheet,
  type AnalyticsAlertPreset,
} from "@/components/alerts/AnalyticsAlertRuleSheet";
import { CompositeAlertRuleSheet } from "@/components/alerts/CompositeAlertRuleSheet";
import { LoadTestAlertRuleSheet } from "@/components/alerts/LoadTestAlertRuleSheet";
import { CiAlertRuleSheet, type CiAlertPreset } from "@/components/alerts/CiAlertRuleSheet";
import { BackupAlertRuleSheet, type BackupAlertPreset } from "@/components/alerts/BackupAlertRuleSheet";
import { DeployAlertRuleSheet, type DeployAlertPreset } from "@/components/alerts/DeployAlertRuleSheet";
import { RumAlertRuleSheet, type RumAlertPreset } from "@/components/alerts/RumAlertRuleSheet";
import { K8sAlertRuleSheet, type K8sAlertPreset } from "@/components/alerts/K8sAlertRuleSheet";
import type { AlertRule } from "@/lib/api/endpoints/alerts";

/** A rule attached to a monitored service — its condition reads that service's metrics. */
export interface ServiceAlertTarget {
  serviceId: string;
  /** extra rule labels — an application target tags the app it came from */
  labels?: Record<string, string>;
}

/** PLAN_7 × alerts — a rule over collected logs or traces, not over a service. */
export interface TelemetryAlertTarget {
  telemetry: TelemetryAlertKind;
  preset?: TelemetryAlertPreset;
}

/**
 * PLAN_12 D6 §21 — a rule over a dataset's semantic layer. The condition is a
 * query model, so like a telemetry target there is nothing to resolve first.
 */
export interface AnalyticsAlertTarget {
  analytics: true;
  preset?: AnalyticsAlertPreset;
}

/** DATADOG_IMPLT_2 O4 — a rule over other rules; nothing to resolve first. */
export interface CompositeAlertTarget {
  composite: true;
}

/** K6_TESTING L3 — a rule over performance test runs; `testId` when opened from one test's page. */
export interface LoadTestAlertTarget {
  loadTest: true;
  testId?: string;
}

/** docs/CI.md — a rule over CI health; `preset` when opened from one job. */
export interface CiAlertTarget {
  ci: true;
  preset?: CiAlertPreset;
}

/** docs/BARE_HOST.md BK — a rule over host backups; `preset` when opened from a node's Backups. */
export interface BackupAlertTarget {
  backup: true;
  preset?: BackupAlertPreset;
}

/** A rule over application deployments that failed, rolled back or hung. */
export interface DeployAlertTarget {
  deploy: true;
  preset?: DeployAlertPreset;
}

/** docs/ANALYTICS.md R5 — a rule over one application's real users. */
export interface RumAlertTarget {
  rum: true;
  preset?: RumAlertPreset;
}

/** PLAN_5 K3 — a rule over Kubernetes cluster health and resources. */
export interface K8sAlertTarget {
  k8s: true;
  preset?: K8sAlertPreset;
}

/** What a rule is being attached to. */
export type AlertTarget =
  | DeployAlertTarget
  | RumAlertTarget
  | K8sAlertTarget
  | BackupAlertTarget
  | ServiceAlertTarget
  | TelemetryAlertTarget
  | AnalyticsAlertTarget
  | CompositeAlertTarget
  | LoadTestAlertTarget
  | CiAlertTarget;

export function isDeployTarget(t: AlertTarget): t is DeployAlertTarget {
  return "deploy" in t;
}

export function isRumTarget(t: AlertTarget): t is RumAlertTarget {
  return "rum" in t;
}

export function isK8sTarget(t: AlertTarget): t is K8sAlertTarget {
  return "k8s" in t;
}

export function isBackupTarget(t: AlertTarget): t is BackupAlertTarget {
  return "backup" in t;
}

export function isCiTarget(t: AlertTarget): t is CiAlertTarget {
  return "ci" in t;
}

export function isLoadTestTarget(t: AlertTarget): t is LoadTestAlertTarget {
  return "loadTest" in t;
}

export function isCompositeTarget(t: AlertTarget): t is CompositeAlertTarget {
  return "composite" in t;
}

export function isTelemetryTarget(t: AlertTarget): t is TelemetryAlertTarget {
  return "telemetry" in t;
}

export function isAnalyticsTarget(t: AlertTarget): t is AnalyticsAlertTarget {
  return "analytics" in t;
}

/** Loads the target service, then hands it to the shared rule editor. */
export function AlertRuleSheetHost({
  target,
  rule,
  open,
  onOpenChange,
  onSaved,
}: {
  target: AlertTarget | null;
  /** null when creating */
  rule?: AlertRule | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSaved?: (rule: AlertRule) => void;
}) {
  const embedded = useRuleSheetEmbedded();
  const telemetry = target && isTelemetryTarget(target) ? target : null;
  const analytics = target && isAnalyticsTarget(target) ? target : null;
  const composite = target && isCompositeTarget(target) ? target : null;
  const loadTest = target && isLoadTestTarget(target) ? target : null;
  const ciTarget = target && isCiTarget(target) ? target : null;
  const backupTarget = target && isBackupTarget(target) ? target : null;
  const deployTarget = target && isDeployTarget(target) ? target : null;
  const k8sTarget = target && isK8sTarget(target) ? target : null;
  const rumTarget = target && isRumTarget(target) ? target : null;
  const serviceQuery = useService(
    open && target && !telemetry && !analytics && !composite && !loadTest && !ciTarget && !backupTarget && !deployTarget && !k8sTarget && !rumTarget ? (target as ServiceAlertTarget).serviceId : "",
  );
  const service = serviceQuery.data;

  if (!open || !target) return null;

  if (composite) {
    return <CompositeAlertRuleSheet open onOpenChange={onOpenChange} rule={rule ?? null} onSaved={onSaved} />;
  }

  // a performance test rule reads the platform's own run rows — nothing to resolve first
  if (loadTest) {
    return <LoadTestAlertRuleSheet open onOpenChange={onOpenChange} rule={rule ?? null} testId={loadTest.testId} onSaved={onSaved} />;
  }

  // a CI health rule reads pipeline runs — nothing to resolve first either
  if (ciTarget) {
    return <CiAlertRuleSheet open onOpenChange={onOpenChange} rule={rule ?? null} preset={ciTarget.preset} onSaved={onSaved} />;
  }

  // deployment and Kubernetes rules read the platform's own rows — nothing to resolve first
  if (deployTarget) {
    return <DeployAlertRuleSheet open onOpenChange={onOpenChange} rule={rule ?? null} preset={deployTarget.preset} onSaved={onSaved} />;
  }
  if (rumTarget) {
    return <RumAlertRuleSheet open onOpenChange={onOpenChange} rule={rule ?? null} preset={rumTarget.preset} onSaved={onSaved} />;
  }
  if (k8sTarget) {
    return <K8sAlertRuleSheet open onOpenChange={onOpenChange} rule={rule ?? null} preset={k8sTarget.preset} onSaved={onSaved} />;
  }

  // a backup rule reads the backup rows — nothing to resolve first
  if (backupTarget) {
    return <BackupAlertRuleSheet open onOpenChange={onOpenChange} rule={rule ?? null} preset={backupTarget.preset} onSaved={onSaved} />;
  }

  // an analytics rule has nothing to resolve either — the condition is the model
  if (analytics) {
    return (
      <AnalyticsAlertRuleSheet
        open
        onOpenChange={onOpenChange}
        preset={analytics.preset}
        rule={rule ?? null}
        onSaved={onSaved}
      />
    );
  }

  // a log/trace rule has nothing to resolve — the condition is the search
  if (telemetry) {
    return (
      <TelemetryAlertRuleSheet
        open
        onOpenChange={onOpenChange}
        kind={telemetry.telemetry}
        preset={telemetry.preset}
        rule={rule ?? null}
        onSaved={onSaved}
      />
    );
  }

  if (!service) {
    if (embedded) {
      return (
        <div className="flex flex-1 items-center gap-2 px-6 py-10 text-[13px] text-muted-foreground">
          {!serviceQuery.isError && <Loader2 className="size-4 animate-spin" />}
          {serviceQuery.isError
            ? "Could not load the service — the monitored service behind this target is unavailable."
            : "Reading the metrics this service collects…"}
        </div>
      );
    }
    return (
      <Dialog open onOpenChange={onOpenChange}>
        <DialogContent className="sm:max-w-sm">
          <DialogHeader>
            <DialogTitle>
              {serviceQuery.isError ? "Could not load the service" : "Loading service…"}
            </DialogTitle>
            <DialogDescription>
              {serviceQuery.isError
                ? "The monitored service behind this target is unavailable."
                : "Reading the metrics this target collects."}
            </DialogDescription>
          </DialogHeader>
          {!serviceQuery.isError && (
            <Loader2 className="size-4 animate-spin text-fg-subtle" />
          )}
        </DialogContent>
      </Dialog>
    );
  }

  return (
    <AlertRuleSheet
      open
      onOpenChange={onOpenChange}
      service={service}
      rule={rule ?? null}
      extraLabels={(target as ServiceAlertTarget).labels}
      onSaved={onSaved}
    />
  );
}

function Row({
  title,
  subtitle,
  icon: Icon,
  badge,
  badgeIsStatus,
  disabled,
  hint,
  active,
  onClick,
  onDoubleClick,
}: {
  title: string;
  subtitle: string;
  icon: typeof Activity;
  badge?: string;
  /** the badge is a state word (an application's status) — render it as a status chip */
  badgeIsStatus?: boolean;
  disabled?: boolean;
  hint?: string;
  /** the row currently chosen — Next continues with it */
  active?: boolean;
  onClick: () => void;
  onDoubleClick?: () => void;
}) {
  return (
    <button
      type="button"
      disabled={disabled}
      onClick={onClick}
      onDoubleClick={onDoubleClick}
      aria-pressed={active}
      title={disabled ? hint : undefined}
      className={cn(
        "flex min-h-[52px] w-full items-center gap-3 rounded-md border px-2.5 py-2 text-left transition-colors duration-200",
        active ? "border-border-strong bg-elev-3" : "border-transparent",
        disabled ? "cursor-not-allowed opacity-50" : "hover:bg-elev-3",
      )}
    >
      <Icon className="size-3.5 shrink-0 text-fg-subtle" />
      <div className="min-w-0 flex-1">
        <p className="truncate text-[13px] text-foreground">{title}</p>
        <p className="truncate text-[11px] text-fg-subtle">{disabled ? hint : subtitle}</p>
      </div>
      {badge &&
        (badgeIsStatus ? (
          <StatusPill status={statusTone(badge)} className="w-[74px] justify-center">
            {badge}
          </StatusPill>
        ) : (
          <Pill className="shrink-0 py-0 tabular-nums text-[11px]">{badge}</Pill>
        ))}
      {active && <Check className="size-4 shrink-0 text-foreground" aria-hidden />}
    </button>
  );
}

type TargetKind = "services" | "apps" | "logs" | "traces" | "analytics" | "composite" | "loadtest" | "ci" | "deploy" | "rum" | "k8s" | "backup";

const TARGET_KINDS: { value: TargetKind; label: string; description: string; icon: typeof Activity }[] = [
  { value: "services", label: "Services", description: "Metrics a monitored service collects", icon: Activity },
  { value: "apps", label: "Applications", description: "The service an application is bound to", icon: Boxes },
  { value: "logs", label: "Logs", description: "Lines a log search matches", icon: FileText },
  { value: "traces", label: "Traces", description: "Failures, latency or volume of spans", icon: Waypoints },
  { value: "analytics", label: "Business metric", description: "A metric from a dataset", icon: BarChart3 },
  { value: "composite", label: "Other rules", description: "Combine rules that already exist", icon: Layers },
  { value: "loadtest", label: "Performance test", description: "A load test failed or got slower", icon: Gauge },
  { value: "ci", label: "CI health", description: "Builds failing, flaky jobs, slow queues", icon: Workflow },
  { value: "deploy", label: "Deployments", description: "A deploy failed, rolled back or hung", icon: Rocket },
  { value: "rum", label: "Real users", description: "Visitors hitting errors, slow pages, traffic dropping", icon: MonitorSmartphone },
  { value: "k8s", label: "Kubernetes", description: "Crashloops, unavailable replicas, nodes down", icon: Container },
  { value: "backup", label: "Backups", description: "A host backup is overdue or failing", icon: Archive },
];

/** A target chosen on step 1, with the words step 2 shows for it. */
export interface PickedTarget {
  target: AlertTarget;
  label: string;
  /** `<kind>:<row title>` — which row is highlighted */
  key: string;
}

/** The kinds with exactly one starting point: choosing the tile chooses it. */
const SINGLE_TARGET: Partial<Record<TargetKind, { target: AlertTarget; label: string }>> = {
  composite: { target: { composite: true }, label: "Combine existing rules" },
  loadtest: { target: { loadTest: true }, label: "Watch performance test runs" },
  backup: { target: { backup: true }, label: "Watch host backups" },
  deploy: { target: { deploy: true }, label: "Watch application deployments" },
  rum: { target: { rum: true }, label: "Watch an application's real users" },
  k8s: { target: { k8s: true }, label: "Watch Kubernetes" },
  ci: { target: { ci: true }, label: "Watch CI health" },
};

/**
 * Step 1 of New alert rule — pick what the rule watches. A row CHOOSES (Next
 * continues with it); a double-click chooses and continues.
 */
function TargetPickerBody({
  selected,
  onSelect,
  onConfirm,
}: {
  selected: PickedTarget | null;
  onSelect: (picked: PickedTarget) => void;
  onConfirm: (picked: PickedTarget) => void;
}) {
  const open = true;
  const [tab, setTab] = useState<TargetKind>("services");
  const keyOf = (title: string) => `${tab}:${title}`;
  const isActive = (title: string) => selected?.key === keyOf(title);
  const pick = (title: string, target: AlertTarget) => onSelect({ target, label: title, key: keyOf(title) });
  const go = (title: string, target: AlertTarget) => onConfirm({ target, label: title, key: keyOf(title) });
  const [q, setQ] = useState("");

  const servicesQuery = useServices({ limit: 100 });
  const appsQuery = useApplications({ limit: 100 });
  // the services that actually appear in collected telemetry — a shortcut to a
  // prefilled rule, not a second registry
  const logFacets = useLogFacets({ from: "now-24h", size: 8 }, open && tab === "logs");
  const traceOps = useTraceOperations(undefined);
  // PLAN_12 D6 — a business-metric rule watches a dataset, not a service
  const datasetsQuery = useDatasets();

  const needle = q.trim().toLowerCase();
  const services = useMemo(
    () =>
      (servicesQuery.data?.items ?? []).filter(
        (s) => !needle || s.name.toLowerCase().includes(needle) || s.slug.toLowerCase().includes(needle),
      ),
    [servicesQuery.data, needle],
  );
  const apps = useMemo(
    () =>
      (appsQuery.data?.items ?? []).filter(
        (a) => !needle || a.name.toLowerCase().includes(needle) || a.slug.toLowerCase().includes(needle),
      ),
    [appsQuery.data, needle],
  );
  const datasets = useMemo(
    () =>
      (datasetsQuery.data?.items ?? []).filter(
        (d) => !needle || d.label.toLowerCase().includes(needle),
      ),
    [datasetsQuery.data, needle],
  );

  /** services seen in the last 24h of logs / in collected spans */
  const logServices = useMemo(
    () =>
      (logFacets.data?.items?.["service.name"] ?? []).filter(
        (b) => !needle || b.value.toLowerCase().includes(needle),
      ),
    [logFacets.data, needle],
  );
  const traceServices = useMemo(
    () => (traceOps.data?.services ?? []).filter((s) => !needle || s.toLowerCase().includes(needle)),
    [traceOps.data, needle],
  );

  const loading =
    tab === "services"
      ? servicesQuery.isLoading
      : tab === "apps"
        ? appsQuery.isLoading
        : tab === "logs"
          ? logFacets.isLoading
          : tab === "analytics"
            ? datasetsQuery.isLoading
            : tab === "composite" || tab === "loadtest" || tab === "ci" || tab === "deploy" || tab === "rum" || tab === "k8s" || tab === "backup"
              ? false
              : traceOps.isLoading;
  // logs and traces always offer the unscoped row, so those tabs are never empty
  const empty =
    tab === "services" ? services.length === 0 : tab === "apps" ? apps.length === 0 : false;

  const placeholder: Record<typeof tab, string> = {
    services: "Search services",
    apps: "Search applications",
    logs: "Search services that are logging",
    traces: "Search services that are tracing",
    analytics: "Search datasets",
    composite: "",
    loadtest: "",
    ci: "",
    deploy: "",
    rum: "",
    k8s: "",
    backup: "",
  };

  return (
    <div className="space-y-3">

        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
          {TARGET_KINDS.map((k) => {
            const active = tab === k.value;
            return (
              <button
                key={k.value}
                type="button"
                aria-pressed={active}
                onClick={() => {
                  setTab(k.value);
                  const only = SINGLE_TARGET[k.value];
                  if (only) onSelect({ ...only, key: `${k.value}:${only.label}` });
                }}
                className={cn(
                  "rounded-lg border p-3 text-left transition-colors duration-200",
                  active
                    ? "border-border-strong bg-elev-3"
                    : "border-border bg-card hover:border-border-strong",
                )}
              >
                <k.icon className={cn("size-4", active ? "text-foreground" : "text-fg-subtle")} />
                <p className="mt-2 text-[13px] text-foreground">{k.label}</p>
                <p className="mt-0.5 text-[11px] leading-4 text-fg-subtle">{k.description}</p>
              </button>
            );
          })}
        </div>

        <div className={tab === "composite" || tab === "loadtest" || tab === "ci" || tab === "deploy" || tab === "rum" || tab === "k8s" || tab === "backup" ? "hidden" : "relative"}>
          <Search className="absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-fg-subtle" />
          <Input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder={placeholder[tab]}
            className="pl-8"
          />
        </div>

        <div className="space-y-0.5 rounded-lg border border-border bg-elev-2 p-1">
          {loading && (
            <div className="flex items-center gap-2 px-2 py-6 tabular-nums text-[11px] text-fg-subtle">
              <Loader2 className="size-3.5 animate-spin" />
              Loading…
            </div>
          )}

          {!loading && empty && (
            <p className="px-2 py-6 text-center text-xs text-fg-subtle">
              {tab === "services"
                ? "No monitored services yet — add one under Observe."
                : "No applications yet — create one under My Apps."}
            </p>
          )}

          {!loading &&
            tab === "services" &&
            services.map((s) => {
              const metrics = Object.keys(s.scrape?.mapping ?? {}).length;
              return (
                <Row
                  key={s.id}
                  icon={Activity}
                  title={s.name}
                  subtitle={`${s.slug} · ${metrics} metric${metrics === 1 ? "" : "s"} mapped`}
                  badge={String(s.env)}
                  active={isActive(s.name)}
                  onClick={() => pick(s.name, { serviceId: s.id })}
                  onDoubleClick={() => go(s.name, { serviceId: s.id })}
                />
              );
            })}

          {!loading &&
            tab === "apps" &&
            apps.map((a) => (
              <Row
                key={a.id}
                icon={Boxes}
                title={a.name}
                subtitle={a.repo?.repo ?? a.slug}
                badge={a.status}
                badgeIsStatus
                disabled={!a.serviceId}
                hint="No monitoring yet — deploy it with a domain, or send it telemetry, to alert on it"
                active={isActive(a.name)}
                onClick={() =>
                  a.serviceId &&
                  pick(a.name, { serviceId: a.serviceId, labels: { app: a.slug, appId: a.id } })
                }
                onDoubleClick={() =>
                  a.serviceId &&
                  go(a.name, { serviceId: a.serviceId, labels: { app: a.slug, appId: a.id } })
                }
              />
            ))}

          {/* PLAN_7 × alerts — the condition is a search, so the only thing to
              pick here is what it starts scoped to. Everything is editable in
              the sheet, and `/logs` has its own "Alert on this search" seam. */}
          {!loading && tab === "logs" && (
            <>
              <Row
                icon={FileText}
                title="Any log line"
                subtitle="Start from an empty search and narrow it in the rule"
                active={isActive("Any log line")}
                onClick={() => pick("Any log line", { telemetry: "logs" })}
                onDoubleClick={() => go("Any log line", { telemetry: "logs" })}
              />
              <Row
                icon={FileText}
                title="Errors across every service"
                subtitle="severity is ERROR or FATAL"
                badge="preset"
                active={isActive("Errors across every service")}
                onClick={() =>
                  pick("Errors across every service", {
                    telemetry: "logs",
                    preset: {
                      name: "Errors across every service",
                      filters: [{ field: "severity", op: "in", value: "ERROR,FATAL" }],
                      label: "the error severities",
                    },
                  })
                }
                onDoubleClick={() =>
                  go("Errors across every service", {
                    telemetry: "logs",
                    preset: {
                      name: "Errors across every service",
                      filters: [{ field: "severity", op: "in", value: "ERROR,FATAL" }],
                      label: "the error severities",
                    },
                  })
                }
              />
              {logServices.map((s) => (
                <Row
                  key={s.value}
                  icon={FileText}
                  title={s.value}
                  subtitle={`${s.count.toLocaleString()} line${s.count === 1 ? "" : "s"} in the last 24h`}
                  active={isActive(s.value)}
                  onClick={() =>
                    pick(s.value, {
                      telemetry: "logs",
                      preset: {
                        name: `Errors in ${s.value}`,
                        filters: [
                          { field: "service.name", op: "eq", value: s.value },
                          { field: "severity", op: "in", value: "ERROR,FATAL" },
                        ],
                        label: `${s.value} errors`,
                      },
                    })
                  }
                  onDoubleClick={() =>
                    go(s.value, {
                      telemetry: "logs",
                      preset: {
                        name: `Errors in ${s.value}`,
                        filters: [
                          { field: "service.name", op: "eq", value: s.value },
                          { field: "severity", op: "in", value: "ERROR,FATAL" },
                        ],
                        label: `${s.value} errors`,
                      },
                    })
                  }
                />
              ))}
            </>
          )}

          {!loading && tab === "traces" && (
            <>
              <Row
                icon={Waypoints}
                title="Any span"
                subtitle="Start unscoped — pick what to measure in the rule"
                active={isActive("Any span")}
                onClick={() => pick("Any span", { telemetry: "traces" })}
                onDoubleClick={() => go("Any span", { telemetry: "traces" })}
              />
              {traceServices.map((s) => (
                <Row
                  key={s}
                  icon={Waypoints}
                  title={s}
                  subtitle="Error rate over this service's server spans"
                  active={isActive(s)}
                  onClick={() =>
                    pick(s, {
                      telemetry: "traces",
                      preset: { name: `${s} error rate`, service: s, label: s },
                    })
                  }
                  onDoubleClick={() =>
                    go(s, {
                      telemetry: "traces",
                      preset: { name: `${s} error rate`, service: s, label: s },
                    })
                  }
                />
              ))}
              {traceServices.length === 0 && (
                <p className="px-2 py-4 text-center text-xs text-fg-subtle">
                  No services have reported spans yet — a rule can still be built unscoped.
                </p>
              )}
            </>
          )}

          {tab === "composite" && (
            <Row
              icon={Layers}
              title="Combine existing rules"
              subtitle="Fire when all — or any — of the rules you pick are firing"
              active={isActive("Combine existing rules")}
              onClick={() => pick("Combine existing rules", { composite: true })}
              onDoubleClick={() => go("Combine existing rules", { composite: true })}
            />
          )}

          {tab === "loadtest" && (
            <Row
              icon={Gauge}
              title="Watch performance test runs"
              subtitle="A run failed, or the latest run was too slow or slower than its baseline"
              active={isActive("Watch performance test runs")}
              onClick={() => pick("Watch performance test runs", { loadTest: true })}
              onDoubleClick={() => go("Watch performance test runs", { loadTest: true })}
            />
          )}

          {tab === "backup" && (
            <Row
              icon={Archive}
              title="Watch host backups"
              subtitle="The last good backup got too old, or runs keep failing"
              active={isActive("Watch host backups")}
              onClick={() => pick("Watch host backups", { backup: true })}
              onDoubleClick={() => go("Watch host backups", { backup: true })}
            />
          )}

          {tab === "deploy" && (
            <Row
              icon={Rocket}
              title="Watch application deployments"
              subtitle="A deployment failed or went unhealthy, was rolled back, or is stuck"
              active={isActive("Watch application deployments")}
              onClick={() => pick("Watch application deployments", { deploy: true })}
              onDoubleClick={() => go("Watch application deployments", { deploy: true })}
            />
          )}

          {tab === "rum" && (
            <Row
              icon={MonitorSmartphone}
              title="Watch an application's real users"
              subtitle="Share of sessions hitting an error, a Web Vital's p75, traffic dropping against the window before"
              active={isActive("Watch an application's real users")}
              onClick={() => pick("Watch an application's real users", { rum: true })}
              onDoubleClick={() => go("Watch an application's real users", { rum: true })}
            />
          )}

          {tab === "k8s" && (
            <Row
              icon={Container}
              title="Watch Kubernetes"
              subtitle="Crashlooping or failing pods, unavailable replicas, nodes not ready, cluster unreachable"
              active={isActive("Watch Kubernetes")}
              onClick={() => pick("Watch Kubernetes", { k8s: true })}
              onDoubleClick={() => go("Watch Kubernetes", { k8s: true })}
            />
          )}

          {tab === "ci" && (
            <Row
              icon={Workflow}
              title="Watch CI health"
              subtitle="Success rate, failed builds, broken or flaky jobs, queue time or slower jobs"
              active={isActive("Watch CI health")}
              onClick={() => pick("Watch CI health", { ci: true })}
              onDoubleClick={() => go("Watch CI health", { ci: true })}
            />
          )}

          {!loading && tab === "analytics" && (
            <>
              {datasets.map((d) => (
                <Row
                  key={d.id}
                  icon={BarChart3}
                  title={d.label}
                  subtitle="Threshold or change on one of this dataset's metrics"
                  active={isActive(d.label)}
                  onClick={() => pick(d.label, { analytics: true, preset: { datasetId: d.id } })}
                  onDoubleClick={() => go(d.label, { analytics: true, preset: { datasetId: d.id } })}
                />
              ))}
              {datasets.length === 0 && (
                <p className="px-2 py-4 text-center text-xs text-fg-subtle">
                  No datasets yet — create one, then give it metrics on its Fields tab.
                </p>
              )}
            </>
          )}
        </div>
    </div>
  );
}

/** Two dots — where the reader is in the two steps. */
function StepMarker({ step }: { step: 1 | 2 }) {
  return (
    <span className="flex items-center gap-1.5 text-xs text-muted-foreground">
      <span className="tabular-nums">Step {step} of 2</span>
      <span className="flex gap-1" aria-hidden>
        {[1, 2].map((n) => (
          <span key={n} className={cn("h-1 w-5 rounded-full", n <= step ? "bg-foreground" : "bg-border")} />
        ))}
      </span>
    </span>
  );
}

/**
 * New alert rule as ONE drawer: step 1 picks what the rule watches, step 2 is
 * that kind's editor rendered inside the same drawer (`EmbeddedRuleSheetProvider`
 * makes the editor skip opening a sheet of its own). Back keeps the choice.
 */
export function NewAlertRuleDrawer({
  open,
  onOpenChange,
  onSaved,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSaved?: (rule: AlertRule) => void;
}) {
  const [step, setStep] = useState<1 | 2>(1);
  const [selected, setSelected] = useState<PickedTarget | null>(null);

  const close = () => {
    onOpenChange(false);
    // reset once the drawer has slid away, so it does not flash back to step 1
    setTimeout(() => {
      setStep(1);
      setSelected(null);
    }, 250);
  };

  return (
    <Sheet open={open} onOpenChange={(o) => (o ? onOpenChange(true) : close())}>
      <SheetContent side="right" className="w-full gap-0 p-0 sm:max-w-2xl data-[side=right]:sm:max-w-2xl">
        {step === 1 || !selected ? (
          <>
            <SheetHeader className="gap-1.5 border-b border-border py-4 pl-4 pr-12 sm:pl-6">
              <StepMarker step={1} />
              <SheetTitle>What should this alert watch?</SheetTitle>
              <SheetDescription>
                Pick a source and a starting point. Next sets the condition, who to notify and the
                severity.
              </SheetDescription>
            </SheetHeader>
            <div className="min-h-0 flex-1 overflow-y-auto px-4 py-4 sm:px-6">
              <TargetPickerBody
                selected={selected}
                onSelect={setSelected}
                onConfirm={(p) => {
                  setSelected(p);
                  setStep(2);
                }}
              />
            </div>
            <SheetFooter className="flex-row items-center justify-between gap-2 border-t border-border px-4 py-4 sm:px-6">
              <span className="min-w-0 truncate text-xs text-muted-foreground">
                {selected ? (
                  <>
                    Watching <span className="text-foreground">{selected.label}</span>
                  </>
                ) : (
                  "Nothing chosen yet"
                )}
              </span>
              <div className="flex shrink-0 gap-2">
                <Button variant="outline" onClick={close}>
                  Cancel
                </Button>
                <Button disabled={!selected} onClick={() => setStep(2)}>
                  Next
                </Button>
              </div>
            </SheetFooter>
          </>
        ) : (
          <>
            {/* where step 2 came from, and the way back */}
            <div className="flex items-center gap-3 border-b border-border py-2.5 pl-2 pr-12 sm:pl-4">
              <Button variant="ghost" size="sm" onClick={() => setStep(1)}>
                <ArrowLeft className="size-3.5" /> Back
              </Button>
              <StepMarker step={2} />
              <span className="min-w-0 truncate text-xs text-muted-foreground">
                · Watching <span className="text-foreground">{selected.label}</span>
              </span>
            </div>
            <EmbeddedRuleSheetProvider>
              <AlertRuleSheetHost
                key={selected.key}
                target={selected.target}
                rule={null}
                open
                onOpenChange={(o) => {
                  if (!o) close();
                }}
                onSaved={onSaved}
              />
            </EmbeddedRuleSheetProvider>
          </>
        )}
      </SheetContent>
    </Sheet>
  );
}

/**
 * The "New alert rule" button. Pass a `serviceId` (optionally with the app that
 * owns it) to skip the picker; pass nothing and the user chooses the target.
 * Pass `appId` without `serviceId` to render the disabled "not monitored yet"
 * state on an application screen.
 */
export function NewAlertRuleButton({
  serviceId,
  appId,
  appSlug,
  label = "New alert rule",
  variant = "default",
  size = "sm",
  className,
  onSaved,
}: {
  serviceId?: string | null;
  appId?: string;
  appSlug?: string;
  label?: string;
  variant?: "default" | "outline" | "ghost";
  size?: "sm" | "xs" | "default";
  className?: string;
  onSaved?: (rule: AlertRule) => void;
}) {
  const [pickerOpen, setPickerOpen] = useState(false);
  const [target, setTarget] = useState<AlertTarget | null>(null);

  // an application screen that has no monitored service cannot alert yet
  const blocked = !!appId && !serviceId;

  function start() {
    if (serviceId) {
      setTarget({
        serviceId,
        labels: appId ? { appId, ...(appSlug ? { app: appSlug } : {}) } : undefined,
      });
      return;
    }
    setPickerOpen(true);
  }

  return (
    <>
      <Button
        variant={variant}
        size={size}
        className={className}
        disabled={blocked}
        title={blocked ? "This application is not monitored yet — deploy it or send telemetry first" : undefined}
        onClick={start}
      >
        <Plus className="mr-1 size-3.5" />
        {label}
      </Button>

      <NewAlertRuleDrawer open={pickerOpen} onOpenChange={setPickerOpen} onSaved={onSaved} />

      <AlertRuleSheetHost
        target={target}
        rule={null}
        open={!!target}
        onOpenChange={(o) => {
          if (!o) setTarget(null);
        }}
        onSaved={onSaved}
      />
    </>
  );
}
