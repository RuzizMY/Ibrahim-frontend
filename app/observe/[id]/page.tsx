"use client";

// Per-service dashboard. Panels are user-defined and stored on the service, so
// this page renders whatever the operator built rather than a fixed set of six
// charts. A service with metrics but no saved panels falls back to an
// auto-generated layout (one chart per mapped metric) until one is saved.

import { useEffect, useMemo, useState, use, type CSSProperties } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useQuery } from "@tanstack/react-query";
import { AvailabilityStrip, readUptimeBuckets } from "@/components/observe/AvailabilityStrip";
import {
  EmptyState,
  Frame,
  KpiRow,
  KpiTile,
  Meta,
  Pill,
  StatusDot,
  StatusPill,
  type Status,
} from "@/components/ops";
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
  LayoutTemplate,
  MoreVertical,
  Pencil,
  Plus,
  RefreshCw,
  Settings2,
  SlidersHorizontal,
  Trash2,
  X,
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
import { suggestPanel } from "@/components/observe/panel-suggest";
import { ServiceFormSheet } from "@/components/observe/ServiceFormSheet";
import { TemplatePicker } from "@/components/observe/TemplatePicker";
import {
  MetricsEditor,
  entriesToMapping,
  mappingToEntries,
  validateEntries,
  type MetricEntry,
} from "@/components/observe/MetricsEditor";
import { MetricBrowser, useExprEvaluator } from "@/components/observe/MetricBrowser";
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

function eventTone(level: string): Status {
  if (["critical", "error", "down", "failed", "fail"].some((k) => level.includes(k))) return "error";
  if (["warn", "degrad"].some((k) => level.includes(k))) return "warn";
  return "ok";
}

const STATUS_CONFIG: Record<ServiceStatus, { label: string; tone: Status }> = {
  healthy: { label: "healthy", tone: "ok" },
  degraded: { label: "degraded", tone: "warn" },
  critical: { label: "critical", tone: "error" },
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
  // the stored scrape is the target — an edit here never changes where it points
  const evaluator = useExprEvaluator(
    () => service.scrape as ScrapeConfigInput,
    service.id,
    service.scrape.type,
  );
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
        <SheetHeader className="border-b border-border py-4 pl-4 pr-12 sm:pl-6">
          <SheetTitle>Metrics</SheetTitle>
          <SheetDescription>
            What this service collects on every scrape. Removing a metric also removes it from any
            panel plotting it
            {metricsRequired ? "." : "; clearing them all restores the default probe metrics."}
          </SheetDescription>
        </SheetHeader>
        <div className="flex-1 space-y-4 overflow-y-auto px-4 py-4 sm:px-6">
          <MetricBrowser
            driver={service.scrape.type}
            buildScrape={() => service.scrape as ScrapeConfigInput}
            serviceId={service.id}
            entries={entries}
            onAdd={(entry) =>
              setEntries((prev) => [
                ...prev.filter((e) => e.key.trim() || e.def.expr.trim()),
                entry,
              ])
            }
          />
          <MetricsEditor
            driver={service.scrape.type}
            entries={entries}
            onChange={setEntries}
            optional={!metricsRequired}
            evaluator={evaluator}
          />
        </div>
        <SheetFooter className="flex-row justify-end gap-2 border-t border-border px-4 py-4 sm:px-6">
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
            <p className="mt-3 text-[11px] tabular-nums text-fg-subtle">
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

/** The card shows this many; the rest open in the drawer. */
const RECENT_EVENT_LIMIT = 10;

function EventList({ items }: { items: unknown[] }) {
  return (
    <ul className="-mx-1">
      {items.map((ev, i) => {
        const o = (ev ?? {}) as Record<string, unknown>;
        const when = formatDateTime(o.timestamp ?? o.time ?? o.at ?? o.createdAt ?? o.ts);
        const message =
          pickStr(o, ["message", "title", "description", "event", "kind"]) ?? "event";
        const level = (pickStr(o, ["level", "severity", "status"]) ?? "").toLowerCase();
        const key =
          (typeof o.id === "string" || typeof o.id === "number" ? String(o.id) : null) ?? `evt-${i}`;
        return (
          <li
            key={key}
            className="flex h-9 items-center gap-3 border-b border-border px-1 text-xs last:border-b-0"
          >
            {level && (
              <StatusPill status={eventTone(level)} className="w-[74px] justify-center">
                {level}
              </StatusPill>
            )}
            <span className="flex-1 truncate text-foreground" title={message}>
              {message}
            </span>
            <span className="shrink-0 tabular-nums text-[11px] text-fg-subtle">{when}</span>
          </li>
        );
      })}
    </ul>
  );
}

function EventsSheet({
  open,
  onOpenChange,
  serviceName,
  range,
  items,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  serviceName: string;
  range: string;
  items: unknown[];
}) {
  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent
        side="right"
        className="w-full gap-0 p-0 sm:max-w-2xl data-[side=right]:sm:max-w-2xl"
      >
        <SheetHeader className="border-b border-border py-4 pl-4 pr-12 sm:pl-6">
          <SheetTitle>Events</SheetTitle>
          <SheetDescription>
            {items.length} deployments and alerts touching {serviceName} in {range}, newest first
          </SheetDescription>
        </SheetHeader>
        <div className="min-h-0 flex-1 overflow-y-auto px-4 py-2 sm:px-6">
          <EventList items={items} />
        </div>
      </SheetContent>
    </Sheet>
  );
}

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
          <Label className="text-xs font-medium text-muted-foreground">
            Type <span className="text-foreground">{service.name}</span> to confirm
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
  const [eventsOpen, setEventsOpen] = useState(false);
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
    <div className="flex h-full flex-1 flex-col overflow-y-auto">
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
            const uptime = pickNum(summary, ["uptime", "uptimePct", "uptime30d"]) ?? service.slo.uptimePct;
            const errorRate = pickNum(summary, ["errorRate", "errorRatePct"]) ?? 0;
            const p95 = pickNum(summary, ["p95Latency", "p95", "latencyP95"]) ?? service.slo.p95LatencyMs;
            const requestRate =
              pickStr(summary, ["requestRate"]) ?? formatRate(pickNum(summary, ["requestRate", "rps"]));
            const panels = sortPanels(effective.panels);

            const uptimeTone: Status =
              uptime >= service.slo.uptimePct ? "ok" : uptime >= 99 ? "warn" : "error";
            const errorTone: Status =
              errorRate > service.slo.errorRatePct ? "error" : errorRate > 0 ? "warn" : "ok";
            const p95Tone: Status = p95 > service.slo.p95LatencyMs ? "error" : "ok";

            return (
              <>
                {/* ── Topbar ── */}
                <div className="sticky top-0 z-10 shrink-0 border-b border-border bg-background/80 px-4 pb-3 pt-4 sm:px-6 backdrop-blur">
                  {/* breadcrumb — services / service, in the frame's voice */}
                  <nav className="flex items-center text-xs text-fg-subtle" aria-label="Breadcrumb">
                    <Link
                      href="/observe"
                      className="inline-flex items-center gap-1.5 transition-colors hover:text-foreground"
                    >
                      <ArrowLeft className="size-3.5" />
                      services
                    </Link>
                    <span className="px-1.5 text-fg-subtle/60">/</span>
                    <span className="truncate text-muted-foreground">{service.name}</span>
                  </nav>

                  <div className="mt-2 flex flex-wrap items-start justify-between gap-4">
                    <div className="min-w-0 space-y-1.5">
                      <div className="flex flex-wrap items-center gap-2.5">
                        <StatusDot status={statusCfg.tone} pulse={status !== "healthy"} className="size-2" />
                        <h1 className="truncate text-2xl font-semibold tracking-tight">{service.name}</h1>
                        <StatusPill status={statusCfg.tone}>{statusCfg.label}</StatusPill>
                        <Pill className="px-2 py-0 text-[11px]">{service.env}</Pill>
                        {saved.templateId && !editing && (
                          <Pill className="gap-1 px-2 py-0 text-[11px]">
                            <LayoutTemplate className="size-3 text-fg-subtle" />
                            {saved.templateId}
                          </Pill>
                        )}
                      </div>
                      <Meta className="block truncate pl-[18px]" parts={[scrapeDescription(service)]} />
                    </div>

                    <div className="flex shrink-0 flex-wrap items-center gap-2">
                      {editing ? (
                        <>
                          <Button
                            variant="outline"
                            size="sm"
                            onClick={() => {
                              // seeded from the first mapped metric the same way the
                              // editor would suggest it, so a new panel opens drawn
                              // rather than as a bare line chart titled with a key
                              const firstKey = Object.keys(mapping)[0] ?? "";
                              setEditingPanel(
                                suggestPanel([firstKey], mapping, {
                                  existing: effective.panels,
                                  service,
                                })?.panel ?? emptyPanel(effective.panels, firstKey),
                              );
                              setPanelEditorOpen(true);
                            }}
                            disabled={Object.keys(mapping).length === 0}
                          >
                            <Plus className="size-3.5" />
                            Add panel
                          </Button>
                          <Button variant="outline" size="sm" onClick={() => setMetricsOpen(true)}>
                            <SlidersHorizontal className="size-3.5" />
                            Metrics
                          </Button>
                          <Button variant="outline" size="sm" onClick={() => setTemplateOpen(true)}>
                            <LayoutTemplate className="size-3.5" />
                            Template
                          </Button>
                          {/* The one brand CTA while editing — teal via `cta`. */}
                          <Button size="sm" className="cta" onClick={saveDashboard} disabled={update.isPending}>
                            {update.isPending ? "Saving…" : "Save dashboard"}
                          </Button>
                          <Button variant="ghost" size="icon-sm" onClick={cancelEditing} aria-label="Cancel editing">
                            <X className="size-4" />
                          </Button>
                        </>
                      ) : (
                        <>
                          <div
                            className={cn(
                              "flex items-center gap-0.5 rounded-md border border-border bg-elev-2 p-0.5",
                              tab !== "dashboard" && "hidden",
                            )}
                          >
                            {OBSERVE_RANGES.map((r) => (
                              <button
                                key={r}
                                type="button"
                                aria-pressed={activeRange === r}
                                onClick={() => setRange(r)}
                                className={cn(
                                  "rounded-[5px] px-2 py-1 text-xs tabular-nums transition-colors duration-200",
                                  activeRange === r
                                    ? "bg-elev-3 text-foreground"
                                    : "text-fg-subtle hover:text-foreground",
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
                              <SelectTrigger size="sm" className="h-8 w-24 text-xs">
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
                          <Button variant="outline" size="icon-sm" onClick={refetchAll} aria-label="Refresh">
                            <RefreshCw className={cn("size-3.5", metricsQuery.isFetching && "animate-spin")} />
                          </Button>
                          {tab === "dashboard" && (
                            <Button variant="outline" size="sm" onClick={startEditing}>
                              <Pencil className="size-3.5" />
                              Edit dashboard
                            </Button>
                          )}
                          <DropdownMenu>
                            <DropdownMenuTrigger
                              render={<Button variant="outline" size="icon-sm" aria-label="More actions" />}
                            >
                              <MoreVertical className="size-3.5" />
                            </DropdownMenuTrigger>
                            <DropdownMenuContent align="end" className="w-52">
                              <DropdownMenuItem onClick={() => setSettingsOpen(true)}>
                                <Settings2 className="mr-2 size-3.5" />
                                Service settings
                              </DropdownMenuItem>
                              <DropdownMenuItem onClick={() => setMetricsOpen(true)}>
                                <SlidersHorizontal className="mr-2 size-3.5" />
                                Edit metrics
                              </DropdownMenuItem>
                              <DropdownMenuItem onClick={() => setTemplateOpen(true)}>
                                <LayoutTemplate className="mr-2 size-3.5" />
                                Apply template
                              </DropdownMenuItem>
                              <DropdownMenuSeparator />
                              <DropdownMenuItem
                                onClick={() => setDeleteOpen(true)}
                                className="text-error data-highlighted:text-error"
                              >
                                <Trash2 className="mr-2 size-3.5" />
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
                      <TabsList>
                        <TabsTrigger value="dashboard">Dashboard</TabsTrigger>
                        <TabsTrigger value="alerts">
                          <Bell className="size-3.5" />
                          Alerts
                          {ruleCount > 0 &&
                            (firingRules > 0 ? (
                              <StatusPill status="error" className="ml-1">
                                {firingRules} firing
                              </StatusPill>
                            ) : (
                              <span className="ml-1 text-[11px] tabular-nums text-fg-subtle">{ruleCount}</span>
                            ))}
                        </TabsTrigger>
                        {hasEdge && edgeZone && (
                          <TabsTrigger value="domain">
                            <CloudflareMark className="size-3.5" />
                            Domain
                            <span className="ml-1 text-[11px] text-fg-subtle">{edgeZone.name}</span>
                          </TabsTrigger>
                        )}
                      </TabsList>
                    </Tabs>
                  )}
                </div>

                {tab === "alerts" && !editing ? (
                  <div className="p-4 sm:p-6">
                    <ServiceAlerts service={service} />
                  </div>
                ) : tab === "domain" && !editing && edgeAccountId && edgeZone && probeHost ? (
                  <div className="p-4 sm:p-6">
                    <HostEdgePanel
                      accountId={edgeAccountId}
                      zoneId={edgeZone.id}
                      zoneName={edgeZone.name}
                      plan={edgeZone.plan}
                      host={probeHost}
                    />
                  </div>
                ) : (
                <div className="space-y-3 p-4 sm:p-6">
                  {/* ── SLO summary ── */}
                  <KpiRow>
                    <KpiTile
                      label={`Uptime (${activeRange})`}
                      status={uptimeTone}
                      value={uptime}
                      unit="%"
                      hint={uptime >= service.slo.uptimePct ? "SLO met" : "SLO at risk"}
                    />
                    <KpiTile label="Request rate" status="neutral" value={requestRate} hint="over the window" />
                    <KpiTile
                      label="Error rate"
                      status={errorTone}
                      value={errorRate}
                      unit="%"
                      hint={errorRate > 0 ? "errors detected" : "no errors"}
                    />
                    <KpiTile
                      label="P95 latency"
                      status={p95Tone}
                      value={p95}
                      unit="ms"
                      hint={p95 <= service.slo.p95LatencyMs ? "within SLO" : "exceeding SLO"}
                    />
                  </KpiRow>

                  <AvailabilityStrip buckets={readUptimeBuckets(summary)} range={activeRange} />

                  {editing && (
                    <div className="flex items-center gap-2 rounded-md border border-border bg-elev-2 px-2.5 py-2">
                      <Pencil className="size-3.5 shrink-0 text-primary" />
                      <p className="text-xs text-muted-foreground">
                        Editing layout — reorder with the arrows, resize from a panel&apos;s editor.
                        Nothing is stored until you save.
                      </p>
                    </div>
                  )}

                  {/* ── Panel grid ── */}
                  {panels.length === 0 ? (
                    <Frame crumbs={[service.name, "dashboard"]}>
                      <EmptyState
                        icon={<LayoutTemplate />}
                        title="No panels yet"
                        description={
                          Object.keys(mapping).length === 0
                            ? "Map a metric first, then build panels from it."
                            : "Apply a template or add a panel to start building this dashboard."
                        }
                        action={
                          <div className="flex items-center gap-2">
                            <Button variant="outline" size="sm" onClick={() => setTemplateOpen(true)}>
                              <LayoutTemplate className="size-3.5" />
                              Use a template
                            </Button>
                            <Button size="sm" onClick={() => setMetricsOpen(true)}>
                              <SlidersHorizontal className="size-3.5" />
                              Edit metrics
                            </Button>
                          </div>
                        }
                      />
                    </Frame>
                  ) : (
                    <div className="grid grid-cols-12 gap-3">
                      {panels.map((panel) => (
                        <div
                          key={panel.id}
                          // full width on phones; the stored span applies from md up
                          className="col-span-12 md:col-span-(--panel-span)"
                          style={{ "--panel-span": panel.layout.w } as CSSProperties}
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
                    <p className="flex items-center gap-2 rounded-md bg-error/12 px-2.5 py-2 text-xs text-error">
                      <AlertTriangle className="size-3.5 shrink-0" />
                      {(metricsQuery.error as Error)?.message ?? "Failed to load metrics."}
                    </p>
                  )}

                  {/* ── Recent events ── */}
                  <Frame
                    crumbs={[service.name, "recent events"]}
                    right={<Meta parts={[`${eventItems.length} in ${activeRange}`]} />}
                  >
                    <p className="text-[13px] text-muted-foreground">
                      Deployments and alerts touching {service.name}
                    </p>
                    <QueryState
                      isLoading={eventsQuery.isLoading}
                      isError={eventsQuery.isError}
                      error={eventsQuery.error}
                      isEmpty={eventItems.length === 0}
                      emptyIcon={Activity}
                      emptyTitle="No recent events"
                      onRetry={() => eventsQuery.refetch()}
                    >
                      <EventList items={eventItems.slice(0, RECENT_EVENT_LIMIT)} />
                      {eventItems.length > RECENT_EVENT_LIMIT && (
                        <div className="mt-2 flex justify-end">
                          <Button variant="outline" size="xs" onClick={() => setEventsOpen(true)}>
                            View all {eventItems.length}
                          </Button>
                        </div>
                      )}
                    </QueryState>
                  </Frame>

                  {/* ── Service info + mapping ── */}
                  <Frame
                    crumbs={[service.name, "scrape configuration"]}
                    right={
                      <>
                        <Button variant="outline" size="xs" onClick={() => setMetricsOpen(true)}>
                          <SlidersHorizontal className="size-3" />
                          Edit metrics
                        </Button>
                        <Button variant="outline" size="xs" onClick={() => setSettingsOpen(true)}>
                          <Settings2 className="size-3" />
                          Edit service
                        </Button>
                      </>
                    }
                  >
                    <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
                      {[
                        { label: "Team", value: service.team ?? "—" },
                        { label: "Environment", value: service.env },
                        { label: "Source type", value: DRIVER_LABEL[service.scrape?.type] ?? "—" },
                        { label: "Auth", value: scrapeAuthLabel(service.scrape) },
                        { label: "Scrape interval", value: `${service.scrape?.intervalSeconds ?? 60}s` },
                        { label: "Retention", value: `${service.retentionDays} days` },
                        { label: "Last scraped", value: formatDateTime(service.lastScrapeAt) },
                        { label: "Metrics mapped", value: String(Object.keys(mapping).length) },
                        // probe-only settings, shown when they apply
                        ...(service.scrape?.type === "http"
                          ? [
                              { label: "Expected status", value: service.scrape.expectStatus ?? "2xx" },
                              {
                                label: "Body must contain",
                                value: service.scrape.contentMatch ?? "—",
                              },
                            ]
                          : []),
                      ].map((item) => (
                        <div key={item.label} className="min-w-0 rounded-lg border border-border bg-elev-2 p-3">
                          <div className="text-[11px] text-fg-subtle">{item.label}</div>
                          <div className="mt-1 truncate text-xs tabular-nums text-foreground">{item.value}</div>
                        </div>
                      ))}
                    </div>

                    {service.lastScrapeError && (
                      <p className="flex items-start gap-2 break-all rounded-md bg-error/12 px-2.5 py-2 text-xs text-error">
                        <AlertTriangle className="mt-0.5 size-3.5 shrink-0" />
                        Last scrape error: {service.lastScrapeError}
                      </p>
                    )}

                    <div className="border-t border-border pt-3">
                      <div className="mb-2 text-xs font-medium text-foreground">Metric mapping</div>
                      {Object.keys(mapping).length === 0 ? (
                        <p className="flex items-center gap-2 rounded-md bg-warn/12 px-2.5 py-2 text-xs text-warn">
                          <AlertTriangle className="size-3.5 shrink-0" />
                          No metrics mapped — this service records nothing on each scrape.
                        </p>
                      ) : (
                        <div className="-mx-1 overflow-x-auto">
                        <div className="min-w-[28rem] divide-y divide-border">
                          <div className="grid grid-cols-[8rem_1fr_5rem_3rem] gap-2 px-1 pb-1.5 text-[11px] text-fg-subtle">
                            <span>key</span>
                            <span>expression</span>
                            <span>unit</span>
                            <span>agg</span>
                          </div>
                          {Object.entries(mapping).map(([key, def]) => (
                            <div
                              key={key}
                              className="grid grid-cols-[8rem_1fr_5rem_3rem] items-start gap-2 px-1 py-1.5"
                            >
                              <span className="truncate text-xs text-foreground">{key}</span>
                              <code className="break-all font-mono text-xs text-muted-foreground">{def.expr}</code>
                              <span className="text-[11px] text-fg-subtle">{def.unit}</span>
                              <span className="text-[11px] text-fg-subtle">{def.agg}</span>
                            </div>
                          ))}
                        </div>
                        </div>
                      )}
                    </div>
                  </Frame>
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
                  service={service}
                  onSave={upsertPanel}
                />
                <EventsSheet
                  open={eventsOpen}
                  onOpenChange={setEventsOpen}
                  serviceName={service.name}
                  range={activeRange}
                  items={eventItems}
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
