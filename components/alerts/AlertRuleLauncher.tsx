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
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Activity, BarChart3, Layers, Boxes, FileText, Loader2, Plus, Search, Waypoints } from "lucide-react";
import { cn } from "@/lib/utils";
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

/** What a rule is being attached to. */
export type AlertTarget = ServiceAlertTarget | TelemetryAlertTarget | AnalyticsAlertTarget | CompositeAlertTarget;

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
  const telemetry = target && isTelemetryTarget(target) ? target : null;
  const analytics = target && isAnalyticsTarget(target) ? target : null;
  const composite = target && isCompositeTarget(target) ? target : null;
  const serviceQuery = useService(
    open && target && !telemetry && !analytics && !composite ? (target as ServiceAlertTarget).serviceId : "",
  );
  const service = serviceQuery.data;

  if (!open || !target) return null;

  if (composite) {
    return <CompositeAlertRuleSheet open onOpenChange={onOpenChange} rule={rule ?? null} onSaved={onSaved} />;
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
            <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" />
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
  disabled,
  hint,
  onClick,
}: {
  title: string;
  subtitle: string;
  icon: typeof Activity;
  badge?: string;
  disabled?: boolean;
  hint?: string;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      disabled={disabled}
      onClick={onClick}
      title={disabled ? hint : undefined}
      className={cn(
        "flex w-full items-center gap-3 rounded-lg border border-border/60 px-3 py-2 text-left transition-colors",
        disabled ? "cursor-not-allowed opacity-50" : "hover:border-border hover:bg-muted/50",
      )}
    >
      <Icon className="h-4 w-4 shrink-0 text-muted-foreground" />
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm font-medium">{title}</p>
        <p className="truncate text-xs text-muted-foreground">{disabled ? hint : subtitle}</p>
      </div>
      {badge && (
        <Badge variant="outline" className="shrink-0 border-border/60 text-[10px]">
          {badge}
        </Badge>
      )}
    </button>
  );
}

/** Pick what the rule watches: a monitored service, or an application's. */
function TargetPicker({
  open,
  onOpenChange,
  onPick,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onPick: (target: AlertTarget) => void;
}) {
  const [tab, setTab] = useState<"services" | "apps" | "logs" | "traces" | "analytics" | "composite">("services");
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
            : tab === "composite"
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
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>What should this alert watch?</DialogTitle>
          <DialogDescription>
            A service or application rule reads the metrics its target already collects; a log or
            trace rule counts what the telemetry store matched.
          </DialogDescription>
        </DialogHeader>

        <div className="flex flex-wrap items-center gap-1">
          <Button
            variant={tab === "services" ? "default" : "ghost"}
            size="sm"
            onClick={() => setTab("services")}
          >
            <Activity className="mr-1 h-3.5 w-3.5" />
            Services
          </Button>
          <Button variant={tab === "apps" ? "default" : "ghost"} size="sm" onClick={() => setTab("apps")}>
            <Boxes className="mr-1 h-3.5 w-3.5" />
            Applications
          </Button>
          <Button variant={tab === "logs" ? "default" : "ghost"} size="sm" onClick={() => setTab("logs")}>
            <FileText className="mr-1 h-3.5 w-3.5" />
            Logs
          </Button>
          <Button
            variant={tab === "traces" ? "default" : "ghost"}
            size="sm"
            onClick={() => setTab("traces")}
          >
            <Waypoints className="mr-1 h-3.5 w-3.5" />
            Traces
          </Button>
          <Button
            variant={tab === "analytics" ? "default" : "ghost"}
            size="sm"
            onClick={() => setTab("analytics")}
          >
            <BarChart3 className="mr-1 h-3.5 w-3.5" />
            Business metric
          </Button>
          <Button
            variant={tab === "composite" ? "default" : "ghost"}
            size="sm"
            onClick={() => setTab("composite")}
          >
            <Layers className="mr-1 h-3.5 w-3.5" />
            Other rules
          </Button>
        </div>

        <div className={tab === "composite" ? "hidden" : "relative"}>
          <Search className="absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder={placeholder[tab]}
            className="pl-8"
          />
        </div>

        <div className="max-h-80 space-y-1.5 overflow-y-auto pr-1">
          {loading && (
            <div className="flex items-center gap-2 px-1 py-6 text-xs text-muted-foreground">
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
              Loading…
            </div>
          )}

          {!loading && empty && (
            <p className="px-1 py-6 text-center text-xs text-muted-foreground">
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
                  onClick={() => onPick({ serviceId: s.id })}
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
                disabled={!a.serviceId}
                hint="No monitoring yet — deploy it with a domain, or send it telemetry, to alert on it"
                onClick={() =>
                  a.serviceId &&
                  onPick({ serviceId: a.serviceId, labels: { app: a.slug, appId: a.id } })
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
                onClick={() => onPick({ telemetry: "logs" })}
              />
              <Row
                icon={FileText}
                title="Errors across every service"
                subtitle="severity is ERROR or FATAL"
                badge="preset"
                onClick={() =>
                  onPick({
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
                  onClick={() =>
                    onPick({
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
                onClick={() => onPick({ telemetry: "traces" })}
              />
              {traceServices.map((s) => (
                <Row
                  key={s}
                  icon={Waypoints}
                  title={s}
                  subtitle="Error rate over this service's server spans"
                  onClick={() =>
                    onPick({
                      telemetry: "traces",
                      preset: { name: `${s} error rate`, service: s, label: s },
                    })
                  }
                />
              ))}
              {traceServices.length === 0 && (
                <p className="px-1 py-4 text-center text-xs text-muted-foreground">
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
              onClick={() => onPick({ composite: true })}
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
                  onClick={() => onPick({ analytics: true, preset: { datasetId: d.id } })}
                />
              ))}
              {datasets.length === 0 && (
                <p className="px-1 py-4 text-center text-xs text-muted-foreground">
                  No datasets yet — create one, then give it metrics on its Fields tab.
                </p>
              )}
            </>
          )}
        </div>
      </DialogContent>
    </Dialog>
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
        <Plus className="mr-1 h-3.5 w-3.5" />
        {label}
      </Button>

      <TargetPicker
        open={pickerOpen}
        onOpenChange={setPickerOpen}
        onPick={(t) => {
          setPickerOpen(false);
          setTarget(t);
        }}
      />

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
