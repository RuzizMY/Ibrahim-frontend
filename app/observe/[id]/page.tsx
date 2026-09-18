"use client";

// Per-service dashboard. Panels are user-defined and stored on the service, so
// this page renders whatever the operator built rather than a fixed set of six
// charts. A service with metrics but no saved panels falls back to an
// auto-generated layout (one chart per mapped metric) until one is saved.

import { useEffect, useMemo, useState, use } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useQuery } from "@tanstack/react-query";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Activity,
  AlertTriangle,
  ArrowLeft,
  Bell,
  CheckCircle2,
  Gauge,
  LayoutTemplate,
  MoreVertical,
  Pencil,
  Plus,
  RefreshCw,
  Settings2,
  SlidersHorizontal,
  Trash2,
  TrendingDown,
  TrendingUp,
  X,
  XCircle,
  Zap,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { api, isApiError } from "@/lib/api";
import { QueryState } from "@/components/api/QueryState";
import { ExplainWithAssistant } from "@/components/assistant/ExplainWithAssistant";
import { toast } from "@/components/api/toast";
import {
  useApplyTemplate,
  useDeleteService,
  useObserveTemplate,
  useService,
  useServiceMetricsBatch,
  useUpdateService,
} from "@/hooks/api/useObserve";
import { useServiceAlertRules } from "@/hooks/api/useAlerts";
import { hostFromUrl, useCloudflareZoneForHost } from "@/hooks/api/useCloudflare";
import { HostEdgePanel } from "@/components/cloudflare/HostEdgePanel";
import { CloudflareMark } from "@/components/cloudflare/shared";
import { MetricPanel } from "@/components/observe/MetricPanel";
import { ServiceAlerts } from "@/components/observe/ServiceAlerts";
import { PanelEditorSheet } from "@/components/observe/PanelEditorSheet";
import { ServiceFormSheet } from "@/components/observe/ServiceFormSheet";
import { TemplatePicker } from "@/components/observe/TemplatePicker";
import {
  MetricsEditor,
  entriesToMapping,
  mappingToEntries,
  validateEntries,
  type MetricEntry,
} from "@/components/observe/MetricsEditor";
import {
  autoDashboard,
  dashboardMetricKeys,
  emptyPanel,
  movePanel,
  reflowPanels,
  sortPanels,
} from "@/components/observe/panel-utils";
import type {
  DashboardConfig,
  MonitoredService,
  ObserveRange,
  PanelConfig,
  ScrapeConfigInput,
} from "@/lib/api/endpoints/observe";
import {
  EMPTY_DASHBOARD,
  OBSERVE_RANGES,
  isUrlScrape,
  withTelemetrySources,
} from "@/lib/api/endpoints/observe";

// ─── Types + readers for opaque summary/event shapes ──────────────────────────

type ServiceStatus = "healthy" | "degraded" | "critical";

function pickNum(obj: Record<string, unknown> | undefined, keys: string[]): number | undefined {
  if (!obj) return undefined;
  for (const k of keys) {
    const v = obj[k];
    if (typeof v === "number" && Number.isFinite(v)) return v;
    if (typeof v === "string" && v.trim() !== "" && Number.isFinite(Number(v))) return Number(v);
  }
  return undefined;
}

function pickStr(obj: Record<string, unknown> | undefined, keys: string[]): string | undefined {
  if (!obj) return undefined;
  for (const k of keys) {
    const v = obj[k];
    if (typeof v === "string" && v.trim() !== "") return v;
  }
  return undefined;
}

function formatDateTime(raw: unknown): string {
  if (raw == null) return "—";
  let d: Date | null = null;
  if (typeof raw === "number") {
    d = new Date(raw < 1e12 ? raw * 1000 : raw);
  } else if (typeof raw === "string") {
    const n = Number(raw);
    d = raw.trim() !== "" && Number.isFinite(n) ? new Date(n < 1e12 ? n * 1000 : n) : new Date(raw);
  }
  if (!d || isNaN(d.getTime())) return typeof raw === "string" ? raw : "—";
  return d.toLocaleString();
}

function formatRate(n: number | undefined): string {
  if (n == null || !Number.isFinite(n) || n <= 0) return "—";
  if (n >= 1000) return `${(n / 1000).toFixed(1)}k/s`;
  return `${n.toFixed(0)}/s`;
}

function normalizeStatus(s: string | undefined): ServiceStatus {
  const v = (s ?? "").toLowerCase();
  if (["crit", "down", "error", "unhealthy", "fail"].some((k) => v.includes(k))) return "critical";
  if (["degrad", "warn"].some((k) => v.includes(k))) return "degraded";
  return "healthy";
}

function eventTone(level: string): string {
  if (["critical", "error", "down", "failed", "fail"].some((k) => level.includes(k)))
    return "border-destructive text-destructive";
  if (["warn", "degrad"].some((k) => level.includes(k))) return "border-amber-500 text-amber-500";
  return "border-emerald-500 text-emerald-500";
}

const STATUS_CONFIG = {
  healthy: {
    label: "Healthy",
    icon: CheckCircle2,
    badge: "border-emerald-500 text-emerald-500",
    dot: "bg-emerald-500",
  },
  degraded: {
    label: "Degraded",
    icon: AlertTriangle,
    badge: "border-amber-500 text-amber-500",
    dot: "bg-amber-500 animate-pulse",
  },
  critical: {
    label: "Critical",
    icon: XCircle,
    badge: "border-destructive text-destructive",
    dot: "bg-destructive animate-pulse",
  },
};

const DRIVER_LABEL: Record<MonitoredService["scrape"]["type"], string> = {
  http: "HTTP check",
  prometheus: "Prometheus scrape",
  promql: "PromQL query API",
  elasticsearch: "Elasticsearch agg",
  telemetry: "Own telemetry",
  model: "Model traffic",
};

/** Only the scheme is ever returned by the API — token/password stay vaulted. */
function scrapeAuthLabel(scrape: MonitoredService["scrape"]): string {
  if (!scrape || scrape.type === "elasticsearch") return "data source";
  // telemetry reads our own datastreams — there is nothing outbound to authenticate
  if (!isUrlScrape(scrape)) return "none";
  const auth = scrape.auth;
  if (!auth || auth.type === "none") return "none";
  return auth.type === "bearer" ? "bearer token" : `basic · ${auth.username}`;
}

function scrapeDescription(service: MonitoredService): string {
  switch (service.scrape?.type) {
    case "http":
      return `HTTP ${service.scrape.method ?? "GET"} · ${service.scrape.url}`;
    case "prometheus":
      return `Prometheus scrape · ${service.scrape.url}`;
    case "promql":
      return `PromQL query · ${service.scrape.url}`;
    case "elasticsearch":
      return `Elasticsearch scrape · ${service.scrape.index}`;
    default:
      return `Monitored service · ${service.slug}`;
  }
}

const REFRESH_OPTIONS: Array<{ value: string; label: string }> = [
  { value: "off", label: "Off" },
  { value: "15", label: "15s" },
  { value: "30", label: "30s" },
  { value: "60", label: "1m" },
  { value: "300", label: "5m" },
];

// ─── Stat card ────────────────────────────────────────────────────────────────

function StatCard({
  label,
  value,
  sub,
  icon: Icon,
  trend,
  color,
}: {
  label: string;
  value: string;
  sub?: string;
  icon: React.ElementType;
  trend?: "up" | "down" | "neutral";
  color?: string;
}) {
  return (
    <Card>
      <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
        <CardTitle className="text-sm font-medium text-muted-foreground">{label}</CardTitle>
        <Icon className={cn("h-4 w-4 text-muted-foreground", color)} />
      </CardHeader>
      <CardContent>
        <div className={cn("text-2xl font-bold tabular-nums", color)}>{value}</div>
        {sub && (
          <p className="text-xs text-muted-foreground mt-1 flex items-center gap-1">
            {trend === "up" && <TrendingUp className="h-3 w-3 text-emerald-500" />}
            {trend === "down" && <TrendingDown className="h-3 w-3 text-destructive" />}
            {sub}
          </p>
        )}
      </CardContent>
    </Card>
  );
}

// ─── Metrics sheet (edit the service's mapping) ───────────────────────────────

function MetricsSheet({
  open,
  onOpenChange,
  service,
  onSaved,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  service: MonitoredService;
  /** lets an in-progress layout edit drop series whose metric just went away */
  onSaved: (keys: string[]) => void;
}) {
  const [entries, setEntries] = useState<MetricEntry[]>(() => mappingToEntries(service.scrape.mapping));
  const update = useUpdateService();

  useEffect(() => {
    if (open) setEntries(mappingToEntries(service.scrape.mapping));
  }, [open, service.scrape.mapping]);

  const errors = validateEntries(entries);
  const mapping = entriesToMapping(entries);
  // an HTTP check refills its own defaults, so clearing every metric is allowed
  const metricsRequired = service.scrape.type !== "http";
  const canSave =
    Object.keys(errors).length === 0 &&
    (Object.keys(mapping).length > 0 || !metricsRequired) &&
    !update.isPending;

  async function save() {
    try {
      const cleared = Object.keys(mapping).length === 0;
      // clearing an HTTP mapping restores the defaults server-side; the panels
      // those defaults drive are seeded again from the same template
      const effectiveKeys = cleared
        ? new Set(["requests", "errors", "latency", "up", "status_code", "page_bytes"])
        : new Set(Object.keys(mapping));
      // panels referencing a metric that is being removed would be rejected by the
      // API, so drop those series here rather than failing the whole save
      const keys = effectiveKeys;
      const panels = service.dashboard.panels
        .map((p) => ({ ...p, series: p.series.filter((s) => keys.has(s.key)) }))
        .filter((p) => p.series.length > 0);

      // omitting the mapping on an HTTP check is what restores the defaults;
      // every other driver always carries one
      let scrape: ScrapeConfigInput;
      if (cleared && service.scrape.type === "http") {
        const { mapping: _cleared, ...withoutMapping } = service.scrape;
        scrape = withoutMapping;
      } else if (service.scrape.type === "telemetry") {
        // the metrics editor does not know about signals — put them back, or every
        // metric silently moves onto the default one
        scrape = { ...service.scrape, mapping: withTelemetrySources(service.scrape.mapping, mapping) };
      } else {
        scrape = { ...service.scrape, mapping };
      }

      await update.mutateAsync({
        id: service.id,
        body: {
          scrape,
          dashboard: { ...service.dashboard, panels: reflowPanels(panels) },
        },
      });
      toast.success("Metrics updated");
      onSaved([...keys]);
      onOpenChange(false);
    } catch (err) {
      toast.error(isApiError(err) ? err.message : "Failed to update metrics");
    }
  }

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent
        side="right"
        className="w-full gap-0 p-0 sm:max-w-2xl data-[side=right]:sm:max-w-2xl"
      >
        <SheetHeader className="border-b border-border/60 px-6 py-4 pr-12">
          <SheetTitle>Metrics</SheetTitle>
          <SheetDescription>
            What this service collects on every scrape. Removing a metric also removes it from any
            panel plotting it
            {metricsRequired ? "." : "; clearing them all restores the default probe metrics."}
          </SheetDescription>
        </SheetHeader>
        <div className="flex-1 overflow-y-auto px-6 py-4">
          <MetricsEditor
            driver={service.scrape.type}
            entries={entries}
            onChange={setEntries}
            optional={!metricsRequired}
          />
        </div>
        <SheetFooter className="flex-row justify-end gap-2 border-t border-border/60 px-6 py-4">
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button onClick={save} disabled={!canSave}>
            {update.isPending ? "Saving…" : "Save metrics"}
          </Button>
        </SheetFooter>
      </SheetContent>
    </Sheet>
  );
}

// ─── Apply-template dialog ────────────────────────────────────────────────────

function ApplyTemplateDialog({
  open,
  onOpenChange,
  service,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  service: MonitoredService;
}) {
  const [selected, setSelected] = useState<string | null>(null);
  const preview = useObserveTemplate(selected);
  const apply = useApplyTemplate();

  async function run() {
    if (!selected) return;
    try {
      await apply.mutateAsync({ id: service.id, templateId: selected });
      toast.success("Template applied");
      onOpenChange(false);
    } catch (err) {
      toast.error(isApiError(err) ? err.message : "Failed to apply template");
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>Apply a dashboard template</DialogTitle>
          <DialogDescription>
            Replaces this service&apos;s metrics and panels with the template&apos;s. The scrape
            target, auth and SLO are kept.
          </DialogDescription>
        </DialogHeader>

        <div className="max-h-[55vh] overflow-y-auto pr-1">
          <TemplatePicker
            value={selected}
            onSelect={setSelected}
            driver={service.scrape.type}
            allowNone={false}
          />
          {preview.data && (
            <p className="text-[11px] text-muted-foreground mt-3">
              Seeds {Object.keys(preview.data.mapping).length} metrics and{" "}
              {preview.data.panels.length} panels. Requires {preview.data.requires}.
            </p>
          )}
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button onClick={run} disabled={!selected || apply.isPending}>
            {apply.isPending ? "Applying…" : "Apply template"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// ─── Delete dialog ────────────────────────────────────────────────────────────

/** Deleting drops the service and everything it scraped, so the name has to be
 * typed back before the button arms. */
function DeleteServiceDialog({
  open,
  onOpenChange,
  service,
  onDeleted,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  service: MonitoredService;
  onDeleted: () => void;
}) {
  const [confirmText, setConfirmText] = useState("");
  const remove = useDeleteService();

  useEffect(() => {
    if (open) setConfirmText("");
  }, [open]);

  async function run() {
    try {
      await remove.mutateAsync(service.id);
      toast.success(`Deleted "${service.name}"`);
      onOpenChange(false);
      onDeleted();
    } catch (err) {
      toast.error(isApiError(err) ? err.message : "Failed to delete service");
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Delete this service?</DialogTitle>
          <DialogDescription>
            <span className="font-medium text-foreground">{service.name}</span> stops being scraped
            and its dashboard, panels and collected metrics are removed. This cannot be undone.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-1.5">
          <Label className="text-xs font-semibold text-muted-foreground">
            Type <span className="font-mono text-foreground">{service.name}</span> to confirm
          </Label>
          <Input
            value={confirmText}
            onChange={(e) => setConfirmText(e.target.value)}
            placeholder={service.name}
            autoComplete="off"
          />
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button
            variant="destructive"
            onClick={run}
            disabled={confirmText.trim() !== service.name || remove.isPending}
          >
            {remove.isPending ? "Deleting…" : "Delete service"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// ─── Page ─────────────────────────────────────────────────────────────────────

/** The Domain tab exists only when this service probes a hostname a connected
 *  Cloudflare zone actually serves — see the resolution below. */
type ServiceTab = "dashboard" | "alerts" | "domain";

export default function ServiceDashboardPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const router = useRouter();

  const [range, setRange] = useState<ObserveRange | null>(null);
  const [refreshSeconds, setRefreshSeconds] = useState<number | null>(null);
  const [mounted, setMounted] = useState(false);
  const [tabState, setTab] = useState<ServiceTab>("dashboard");

  // dashboard editing
  const [draft, setDraft] = useState<DashboardConfig | null>(null);
  const [editingPanel, setEditingPanel] = useState<PanelConfig | null>(null);
  const [panelEditorOpen, setPanelEditorOpen] = useState(false);
  const [metricsOpen, setMetricsOpen] = useState(false);
  const [templateOpen, setTemplateOpen] = useState(false);
  // service itself (target, auth, SLO, retention) rather than its dashboard
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);

  useEffect(() => setMounted(true), []);

  const serviceQuery = useService(id);
  const service = serviceQuery.data;
  const update = useUpdateService();

  // only for the tab badge — the Alerts tab does its own reads
  const alertRulesQuery = useServiceAlertRules(id, { limit: 100 });
  const firingRules = (alertRulesQuery.data?.items ?? []).filter(
    (r) => r.state?.status === "firing",
  ).length;
  const ruleCount = alertRulesQuery.data?.items.length ?? 0;

  // ── Cloudflare seam ──
  // A URL-scraped service — a frontend, an API — is a hostname. When a connected
  // Cloudflare zone serves that hostname, the edge view of it belongs beside the
  // origin view rather than on a second screen the operator has to go find.
  // Nothing is stored to make this work: the probe URL *is* the binding, so a
  // service retargeted at another host follows the new zone with no re-linking.
  const scrape = service?.scrape;
  const probeHost = hostFromUrl(isUrlScrape(scrape) ? scrape.url : null);
  const edge = useCloudflareZoneForHost(probeHost);
  const edgeZone = edge.zone;
  const edgeAccountId = edge.accountId;
  const hasEdge = !!edgeZone && !!edgeAccountId;

  // The zone can go away — the credential is deleted, the target is edited to a
  // host nobody serves — while the tab is open. Derived rather than corrected in
  // an effect, so there is never a render showing a tab that has no content.
  const tab: ServiceTab =
    tabState === "domain" && !hasEdge && !edge.isLoading ? "dashboard" : tabState;

  const saved = service?.dashboard ?? EMPTY_DASHBOARD;
  const mapping = useMemo(() => service?.scrape?.mapping ?? {}, [service]);

  // a service with metrics but no saved panels still gets a usable dashboard
  const effective = useMemo<DashboardConfig>(() => {
    if (draft) return draft;
    if (saved.panels.length > 0) return saved;
    return autoDashboard(mapping);
  }, [draft, saved, mapping]);

  // range/refresh follow the dashboard's defaults until the user overrides them
  const activeRange = range ?? saved.defaultRange ?? "1h";
  const activeRefresh = refreshSeconds ?? saved.refreshSeconds;

  const keys = useMemo(() => dashboardMetricKeys(effective), [effective]);
  const metricsQuery = useServiceMetricsBatch(id, keys, {
    range: activeRange,
    refetchInterval: activeRefresh ? activeRefresh * 1000 : false,
  });

  const summaryQuery = useQuery({
    queryKey: ["service-summary", id, activeRange],
    queryFn: () => api.observe.services.summary(id, { range: activeRange }),
    enabled: !!id,
  });
  const eventsQuery = useQuery({
    queryKey: ["service-events", id, activeRange],
    queryFn: () => api.observe.services.events(id, { range: activeRange }),
    enabled: !!id,
  });

  const summary = summaryQuery.data;
  const eventItems = eventsQuery.data?.items ?? [];
  // O7 — the same timeline, drawn on the panels: a deploy or an alert at the moment a line moved
  const eventMarkers = useMemo(
    () =>
      eventItems.flatMap((ev, i) => {
        const o = (ev ?? {}) as Record<string, unknown>;
        const at = typeof o.time === "string" ? o.time : null;
        if (!at) return [];
        const label = typeof o.message === "string" ? o.message : typeof o.kind === "string" ? o.kind : "event";
        return [{ id: `${at}-${i}`, at, label: label.length > 24 ? `${label.slice(0, 23)}…` : label }];
      }),
    [eventItems],
  );

  const refetchAll = () => {
    serviceQuery.refetch();
    summaryQuery.refetch();
    eventsQuery.refetch();
    metricsQuery.refetch();
    alertRulesQuery.refetch();
  };

  const editing = draft !== null;

  const startEditing = () => {
    setTab("dashboard");
    setDraft(effective);
  };
  const cancelEditing = () => setDraft(null);

  async function saveDashboard() {
    if (!draft || !service) return;
    try {
      await update.mutateAsync({ id: service.id, body: { dashboard: draft } });
      toast.success("Dashboard saved");
      setDraft(null);
    } catch (err) {
      toast.error(isApiError(err) ? err.message : "Failed to save dashboard");
    }
  }

  function upsertPanel(panel: PanelConfig) {
    setDraft((d) => {
      const base = d ?? effective;
      const exists = base.panels.some((p) => p.id === panel.id);
      const panels = exists
        ? base.panels.map((p) => (p.id === panel.id ? panel : p))
        : [...base.panels, panel];
      return { ...base, panels: reflowPanels(sortPanels(panels)) };
    });
  }

  function removePanel(panelId: string) {
    setDraft((d) => {
      const base = d ?? effective;
      return { ...base, panels: reflowPanels(base.panels.filter((p) => p.id !== panelId)) };
    });
  }

  if (!mounted) return null;

  return (
    <div className="flex-1 flex flex-col h-full overflow-y-auto">
      <QueryState
        isLoading={serviceQuery.isLoading}
        isError={serviceQuery.isError}
        error={serviceQuery.error}
        isEmpty={!serviceQuery.isLoading && !serviceQuery.isError && !service}
        onRetry={() => serviceQuery.refetch()}
        emptyIcon={Activity}
        emptyTitle="Service not found"
        emptyText={`No monitored service matches "${id}".`}
        className="flex-1"
      >
        {service &&
          (() => {
            const status = normalizeStatus(service.status);
            const statusCfg = STATUS_CONFIG[status];
            const StatusIcon = statusCfg.icon;
            const uptime = pickNum(summary, ["uptime", "uptimePct", "uptime30d"]) ?? service.slo.uptimePct;
            const errorRate = pickNum(summary, ["errorRate", "errorRatePct"]) ?? 0;
            const p95 = pickNum(summary, ["p95Latency", "p95", "latencyP95"]) ?? service.slo.p95LatencyMs;
            const requestRate =
              pickStr(summary, ["requestRate"]) ?? formatRate(pickNum(summary, ["requestRate", "rps"]));
            const panels = sortPanels(effective.panels);

            return (
              <>
                {/* ── Topbar ── */}
                <div className="sticky top-0 z-10 border-b border-border bg-transparent backdrop-blur px-6 py-4 shrink-0">
                  <div className="flex items-center justify-between gap-4">
                    <div className="flex items-center gap-3 min-w-0">
                      <Link href="/observe">
                        <Button variant="ghost" size="icon" className="h-8 w-8 shrink-0">
                          <ArrowLeft className="h-4 w-4" />
                        </Button>
                      </Link>
                      <div className={cn("h-2.5 w-2.5 rounded-full shrink-0", statusCfg.dot)} />
                      <div className="min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <h1 className="text-lg font-bold tracking-tight truncate">{service.name}</h1>
                          <Badge variant="outline" className={cn("text-[10px] h-5", statusCfg.badge)}>
                            <StatusIcon className="h-2.5 w-2.5 mr-1" />
                            {statusCfg.label}
                          </Badge>
                          <Badge
                            variant="outline"
                            className={cn(
                              "text-[10px] h-5",
                              service.env === "production"
                                ? "border-primary/40 text-primary"
                                : "border-muted-foreground/40 text-muted-foreground",
                            )}
                          >
                            {service.env}
                          </Badge>
                          {saved.templateId && !editing && (
                            <Badge
                              variant="outline"
                              className="text-[10px] h-5 border-border/60 text-muted-foreground"
                            >
                              <LayoutTemplate className="h-2.5 w-2.5 mr-1" />
                              {saved.templateId}
                            </Badge>
                          )}
                        </div>
                        <p className="text-xs text-muted-foreground truncate">
                          {scrapeDescription(service)}
                        </p>
                      </div>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      {editing ? (
                        <>
                          <Button
                            variant="outline"
                            size="sm"
                            className="h-8 text-xs"
                            onClick={() => {
                              setEditingPanel(
                                emptyPanel(effective.panels, Object.keys(mapping)[0] ?? ""),
                              );
                              setPanelEditorOpen(true);
                            }}
                            disabled={Object.keys(mapping).length === 0}
                          >
                            <Plus className="h-3.5 w-3.5 mr-1" />
                            Add panel
                          </Button>
                          <Button
                            variant="outline"
                            size="sm"
                            className="h-8 text-xs"
                            onClick={() => setMetricsOpen(true)}
                          >
                            <SlidersHorizontal className="h-3.5 w-3.5 mr-1" />
                            Metrics
                          </Button>
                          <Button
                            variant="outline"
                            size="sm"
                            className="h-8 text-xs"
                            onClick={() => setTemplateOpen(true)}
                          >
                            <LayoutTemplate className="h-3.5 w-3.5 mr-1" />
                            Template
                          </Button>
                          <Button size="sm" className="h-8 text-xs" onClick={saveDashboard} disabled={update.isPending}>
                            {update.isPending ? "Saving…" : "Save dashboard"}
                          </Button>
                          <Button variant="ghost" size="icon" className="h-8 w-8" onClick={cancelEditing}>
                            <X className="h-4 w-4" />
                          </Button>
                        </>
                      ) : (
                        <>
                          <div
                            className={cn(
                              "flex items-center gap-1 bg-muted/50 rounded-md p-1",
                              tab !== "dashboard" && "hidden",
                            )}
                          >
                            {OBSERVE_RANGES.map((r) => (
                              <button
                                key={r}
                                onClick={() => setRange(r)}
                                className={cn(
                                  "px-2.5 py-1 text-xs rounded font-medium transition-all",
                                  activeRange === r
                                    ? "bg-background text-foreground shadow-sm"
                                    : "text-muted-foreground hover:text-foreground",
                                )}
                              >
                                {r}
                              </button>
                            ))}
                          </div>
                          {tab === "dashboard" && (
                            <Select
                              value={activeRefresh ? String(activeRefresh) : "off"}
                              onValueChange={(v) => setRefreshSeconds(!v || v === "off" ? null : Number(v))}
                            >
                              <SelectTrigger className="h-8 w-24 text-xs">
                                <SelectValue placeholder="Refresh" />
                              </SelectTrigger>
                              <SelectContent>
                                {REFRESH_OPTIONS.map((o) => (
                                  <SelectItem key={o.value} value={o.value}>
                                    {o.label}
                                  </SelectItem>
                                ))}
                              </SelectContent>
                            </Select>
                          )}
                          {/* PLAN_9 N7 — scoped to this service: SLO summary read up
                              front, logs and traces available to explain it */}
                          <ExplainWithAssistant
                            scope={{ kind: "service", id: service.id, label: service.name }}
                            seed="Is this service healthy?"
                            className="h-8 text-xs"
                          />
                          <Button variant="outline" size="icon" className="h-8 w-8" onClick={refetchAll}>
                            <RefreshCw
                              className={cn("h-3.5 w-3.5", metricsQuery.isFetching && "animate-spin")}
                            />
                          </Button>
                          {tab === "dashboard" && (
                            <Button variant="outline" size="sm" className="h-8 text-xs" onClick={startEditing}>
                              <Pencil className="h-3.5 w-3.5 mr-1" />
                              Edit dashboard
                            </Button>
                          )}
                          <DropdownMenu>
                            <DropdownMenuTrigger
                              render={<Button variant="outline" size="icon" className="h-8 w-8" />}
                            >
                              <MoreVertical className="h-3.5 w-3.5" />
                            </DropdownMenuTrigger>
                            <DropdownMenuContent align="end" className="w-52">
                              <DropdownMenuItem onClick={() => setSettingsOpen(true)}>
                                <Settings2 className="h-3.5 w-3.5 mr-2" />
                                Service settings
                              </DropdownMenuItem>
                              <DropdownMenuItem onClick={() => setMetricsOpen(true)}>
                                <SlidersHorizontal className="h-3.5 w-3.5 mr-2" />
                                Edit metrics
                              </DropdownMenuItem>
                              <DropdownMenuItem onClick={() => setTemplateOpen(true)}>
                                <LayoutTemplate className="h-3.5 w-3.5 mr-2" />
                                Apply template
                              </DropdownMenuItem>
                              <DropdownMenuSeparator />
                              <DropdownMenuItem
                                onClick={() => setDeleteOpen(true)}
                                className="text-destructive data-highlighted:text-destructive"
                              >
                                <Trash2 className="h-3.5 w-3.5 mr-2" />
                                Delete service
                              </DropdownMenuItem>
                            </DropdownMenuContent>
                          </DropdownMenu>
                        </>
                      )}
                    </div>
                  </div>

                  {!editing && (
                    <Tabs
                      value={tab}
                      onValueChange={(v) => setTab((v as ServiceTab) ?? "dashboard")}
                      className="mt-3"
                    >
                      <TabsList variant="line" className="h-8">
                        <TabsTrigger value="dashboard" className="text-xs px-3">
                          Dashboard
                        </TabsTrigger>
                        <TabsTrigger value="alerts" className="text-xs px-3">
                          <Bell className="h-3 w-3 mr-1" />
                          Alerts
                          {ruleCount > 0 && (
                            <Badge
                              variant="outline"
                              className={cn(
                                "ml-1.5 h-4 px-1 text-[10px]",
                                firingRules > 0
                                  ? "border-destructive text-destructive"
                                  : "border-border/60 text-muted-foreground",
                              )}
                            >
                              {firingRules > 0 ? `${firingRules} firing` : ruleCount}
                            </Badge>
                          )}
                        </TabsTrigger>
                        {hasEdge && edgeZone && (
                          <TabsTrigger value="domain" className="text-xs px-3">
                            <CloudflareMark className="h-3 w-3 mr-1" />
                            Domain
                            <Badge
                              variant="outline"
                              className="ml-1.5 h-4 px-1 text-[10px] border-border/60 text-muted-foreground"
                            >
                              {edgeZone.name}
                            </Badge>
                          </TabsTrigger>
                        )}
                      </TabsList>
                    </Tabs>
                  )}
                </div>

                {tab === "alerts" && !editing ? (
                  <div className="p-6">
                    <ServiceAlerts service={service} />
                  </div>
                ) : tab === "domain" && !editing && edgeAccountId && edgeZone && probeHost ? (
                  <div className="p-6">
                    <HostEdgePanel
                      accountId={edgeAccountId}
                      zoneId={edgeZone.id}
                      zoneName={edgeZone.name}
                      plan={edgeZone.plan}
                      host={probeHost}
                    />
                  </div>
                ) : (
                <div className="p-6 space-y-6">
                  {/* ── SLO summary ── */}
                  <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
                    <StatCard
                      label="Uptime (30d)"
                      value={`${uptime}%`}
                      sub={uptime >= service.slo.uptimePct ? "SLO met" : "SLO at risk"}
                      icon={Activity}
                      color={
                        uptime >= service.slo.uptimePct
                          ? "text-emerald-500"
                          : uptime >= 99
                            ? "text-amber-500"
                            : "text-destructive"
                      }
                    />
                    <StatCard label="Request Rate" value={requestRate} sub="over the window" icon={Zap} />
                    <StatCard
                      label="Error Rate"
                      value={`${errorRate}%`}
                      sub={errorRate > 0 ? "errors detected" : "no errors"}
                      icon={AlertTriangle}
                      color={
                        errorRate > service.slo.errorRatePct
                          ? "text-destructive"
                          : errorRate > 0
                            ? "text-amber-500"
                            : "text-emerald-500"
                      }
                    />
                    <StatCard
                      label="P95 Latency"
                      value={`${p95} ms`}
                      sub={p95 <= service.slo.p95LatencyMs ? "within SLO" : "exceeding SLO"}
                      icon={Gauge}
                      color={p95 > service.slo.p95LatencyMs ? "text-destructive" : ""}
                    />
                  </div>

                  {editing && (
                    <div className="flex items-center gap-2 rounded-lg border border-primary/30 bg-primary/5 px-3 py-2">
                      <Pencil className="h-3.5 w-3.5 text-primary shrink-0" />
                      <p className="text-xs text-muted-foreground">
                        Editing layout — reorder with the arrows, resize from a panel&apos;s editor.
                        Nothing is stored until you save.
                      </p>
                    </div>
                  )}

                  {/* ── Panel grid ── */}
                  {panels.length === 0 ? (
                    <Card>
                      <CardContent className="flex flex-col items-center justify-center py-16 text-center gap-3">
                        <LayoutTemplate className="h-10 w-10 text-muted-foreground/30" />
                        <div>
                          <p className="font-medium">No panels yet</p>
                          <p className="text-sm text-muted-foreground/70 mt-1">
                            {Object.keys(mapping).length === 0
                              ? "Map a metric first, then build panels from it."
                              : "Apply a template or add a panel to start building this dashboard."}
                          </p>
                        </div>
                        <div className="flex items-center gap-2">
                          <Button variant="outline" size="sm" onClick={() => setTemplateOpen(true)}>
                            <LayoutTemplate className="h-3.5 w-3.5 mr-1" />
                            Use a template
                          </Button>
                          <Button size="sm" onClick={() => setMetricsOpen(true)}>
                            <SlidersHorizontal className="h-3.5 w-3.5 mr-1" />
                            Edit metrics
                          </Button>
                        </div>
                      </CardContent>
                    </Card>
                  ) : (
                    <div className="grid grid-cols-12 gap-4">
                      {panels.map((panel) => (
                        <div
                          key={panel.id}
                          className="col-span-12"
                          style={{ gridColumn: `span ${panel.layout.w} / span ${panel.layout.w}` }}
                        >
                          <MetricPanel
                            panel={panel}
                            mapping={mapping}
                            series={metricsQuery.data?.series}
                            isLoading={metricsQuery.isLoading}
                            markers={eventMarkers}
                            editing={editing}
                            onEdit={() => {
                              setEditingPanel(panel);
                              setPanelEditorOpen(true);
                            }}
                            onRemove={() => removePanel(panel.id)}
                            onMove={(dir) =>
                              setDraft((d) => {
                                const base = d ?? effective;
                                return { ...base, panels: movePanel(base.panels, panel.id, dir) };
                              })
                            }
                          />
                        </div>
                      ))}
                    </div>
                  )}

                  {metricsQuery.isError && (
                    <p className="text-xs text-destructive">
                      {(metricsQuery.error as Error)?.message ?? "Failed to load metrics."}
                    </p>
                  )}

                  {/* ── Recent events ── */}
                  <Card>
                    <CardHeader>
                      <CardTitle className="text-sm font-semibold">Recent Events</CardTitle>
                      <CardDescription>Deployments and alerts touching {service.name}</CardDescription>
                    </CardHeader>
                    <CardContent>
                      <QueryState
                        isLoading={eventsQuery.isLoading}
                        isError={eventsQuery.isError}
                        error={eventsQuery.error}
                        isEmpty={eventItems.length === 0}
                        emptyIcon={Activity}
                        emptyTitle="No recent events"
                        onRetry={() => eventsQuery.refetch()}
                      >
                        <div className="space-y-2">
                          {eventItems.map((ev, i) => {
                            const o = (ev ?? {}) as Record<string, unknown>;
                            const when = formatDateTime(
                              o.timestamp ?? o.time ?? o.at ?? o.createdAt ?? o.ts,
                            );
                            const message =
                              pickStr(o, ["message", "title", "description", "event", "kind"]) ?? "event";
                            const level = (pickStr(o, ["level", "severity", "status"]) ?? "").toLowerCase();
                            const key =
                              (typeof o.id === "string" || typeof o.id === "number"
                                ? String(o.id)
                                : null) ?? `evt-${i}`;
                            return (
                              <div
                                key={key}
                                className="flex items-center gap-3 p-3 rounded-lg border border-border/60 bg-muted/20"
                              >
                                {level && (
                                  <Badge
                                    variant="outline"
                                    className={cn("text-[10px] h-5 shrink-0", eventTone(level))}
                                  >
                                    {level}
                                  </Badge>
                                )}
                                <span className="text-sm font-medium truncate flex-1">{message}</span>
                                <span className="text-xs text-muted-foreground tabular-nums shrink-0">
                                  {when}
                                </span>
                              </div>
                            );
                          })}
                        </div>
                      </QueryState>
                    </CardContent>
                  </Card>

                  {/* ── Service info + mapping ── */}
                  <Card>
                    <CardHeader className="flex flex-row items-start justify-between space-y-0">
                      <div>
                        <CardTitle className="text-sm font-semibold">Service Information</CardTitle>
                        <CardDescription>Scrape configuration for {service.name}</CardDescription>
                      </div>
                      <div className="flex items-center gap-2">
                        <Button variant="outline" size="sm" className="h-7 text-xs" onClick={() => setMetricsOpen(true)}>
                          <SlidersHorizontal className="h-3 w-3 mr-1" />
                          Edit metrics
                        </Button>
                        <Button variant="outline" size="sm" className="h-7 text-xs" onClick={() => setSettingsOpen(true)}>
                          <Settings2 className="h-3 w-3 mr-1" />
                          Edit service
                        </Button>
                      </div>
                    </CardHeader>
                    <CardContent>
                      <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
                        {[
                          { label: "Team", value: service.team ?? "—" },
                          { label: "Environment", value: service.env },
                          { label: "Source Type", value: DRIVER_LABEL[service.scrape?.type] ?? "—" },
                          { label: "Auth", value: scrapeAuthLabel(service.scrape) },
                          { label: "Scrape Interval", value: `${service.scrape?.intervalSeconds ?? 60}s` },
                          { label: "Retention", value: `${service.retentionDays} days` },
                          { label: "Last Scraped", value: formatDateTime(service.lastScrapeAt) },
                          { label: "Metrics Mapped", value: String(Object.keys(mapping).length) },
                          // probe-only settings, shown when they apply
                          ...(service.scrape?.type === "http"
                            ? [
                                { label: "Expected Status", value: service.scrape.expectStatus ?? "2xx" },
                                {
                                  label: "Body Must Contain",
                                  value: service.scrape.contentMatch ?? "—",
                                },
                              ]
                            : []),
                        ].map((item) => (
                          <div key={item.label} className="p-3 rounded-lg border border-border/60 bg-muted/20">
                            <div className="text-[10px] font-semibold text-muted-foreground uppercase tracking-wider mb-1">
                              {item.label}
                            </div>
                            <div className="text-sm font-medium">{item.value}</div>
                          </div>
                        ))}
                      </div>

                      {service.lastScrapeError && (
                        <p className="mt-4 text-xs text-destructive break-all">
                          Last scrape error: {service.lastScrapeError}
                        </p>
                      )}

                      <div className="mt-4 pt-4 border-t border-border/60">
                        <div className="text-[10px] font-semibold text-muted-foreground uppercase tracking-wider mb-2">
                          Metric Mapping
                        </div>
                        {Object.keys(mapping).length === 0 ? (
                          <p className="text-xs text-amber-500">
                            No metrics mapped — this service records nothing on each scrape.
                          </p>
                        ) : (
                          <div className="space-y-1">
                            {Object.entries(mapping).map(([key, def]) => (
                              <div key={key} className="grid grid-cols-[8rem_1fr_5rem_3rem] items-start gap-2">
                                <span className="text-[11px] uppercase tracking-wider font-semibold text-muted-foreground">
                                  {key}
                                </span>
                                <code className="text-xs font-mono break-all text-foreground/90">
                                  {def.expr}
                                </code>
                                <span className="text-[11px] text-muted-foreground">{def.unit}</span>
                                <span className="text-[11px] text-muted-foreground">{def.agg}</span>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    </CardContent>
                  </Card>
                </div>
                )}

                <PanelEditorSheet
                  open={panelEditorOpen}
                  onOpenChange={(v) => {
                    setPanelEditorOpen(v);
                    if (!v) setEditingPanel(null);
                  }}
                  panel={editingPanel}
                  isNew={!!editingPanel && !effective.panels.some((p) => p.id === editingPanel.id)}
                  mapping={mapping}
                  onSave={upsertPanel}
                />
                <MetricsSheet
                  open={metricsOpen}
                  onOpenChange={setMetricsOpen}
                  service={service}
                  onSaved={(liveKeys) =>
                    setDraft((d) =>
                      d
                        ? {
                            ...d,
                            panels: reflowPanels(
                              d.panels
                                .map((p) => ({
                                  ...p,
                                  series: p.series.filter((s) => liveKeys.includes(s.key)),
                                }))
                                .filter((p) => p.series.length > 0),
                            ),
                          }
                        : d,
                    )
                  }
                />
                <ApplyTemplateDialog
                  open={templateOpen}
                  onOpenChange={setTemplateOpen}
                  service={service}
                />
                <ServiceFormSheet
                  open={settingsOpen}
                  onOpenChange={setSettingsOpen}
                  service={service}
                  // a saved edit can drop metrics an in-progress layout draft still plots
                  onSaved={(saved) => {
                    const liveKeys = Object.keys(saved.scrape?.mapping ?? {});
                    setDraft((d) =>
                      d
                        ? {
                            ...d,
                            panels: reflowPanels(
                              d.panels
                                .map((p) => ({
                                  ...p,
                                  series: p.series.filter((s) => liveKeys.includes(s.key)),
                                }))
                                .filter((p) => p.series.length > 0),
                            ),
                          }
                        : d,
                    );
                  }}
                />
                <DeleteServiceDialog
                  open={deleteOpen}
                  onOpenChange={setDeleteOpen}
                  service={service}
                  onDeleted={() => router.push("/observe")}
                />
              </>
            );
          })()}
      </QueryState>
    </div>
  );
}
