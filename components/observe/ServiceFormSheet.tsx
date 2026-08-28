"use client";

// One form for both creating a service and editing an existing one. The two
// differ only in where the initial values come from, whether a template may
// seed them, and how secrets are treated: the API never echoes a stored
// token/password back, so on edit a blank secret means "keep what is vaulted".

import { useEffect, useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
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
import { cn } from "@/lib/utils";
import { isApiError } from "@/lib/api";
import {
  useCreateService,
  useObserveTemplate,
  useUpdateService,
} from "@/hooks/api/useObserve";
import { useDataSources } from "@/hooks/api/useDataSources";
import { toast } from "@/components/api/toast";
import { TemplatePicker } from "@/components/observe/TemplatePicker";
import {
  MetricsEditor,
  entriesToMapping,
  mappingToEntries,
  validateEntries,
  type MetricEntry,
} from "@/components/observe/MetricsEditor";
import { reflowPanels } from "@/components/observe/panel-utils";
import {
  EMPTY_DASHBOARD,
  HTTP_METHODS,
  OBSERVE_ENVIRONMENTS,
  isUrlScrape,
} from "@/lib/api/endpoints/observe";
import type {
  MonitoredService,
  CreateMonitoredServiceInput,
  DashboardConfig,
  EditableScrapeDriver,
  ObserveEnvironment,
  ProbeMethod,
  ScrapeAuth,
  ScrapeConfigInput,
} from "@/lib/api/endpoints/observe";

const DRIVERS: Array<{ value: EditableScrapeDriver; label: string; hint: string }> = [
  {
    value: "http",
    label: "HTTP check (website, frontend, API)",
    hint: "The platform requests the URL on every interval and records availability, status code, response time and page size. The target needs no exporter — this is what a plain website uses. For a JSON endpoint, a metric can also read a value straight out of the response body.",
  },
  {
    value: "prometheus",
    label: "Prometheus / OpenMetrics scrape",
    hint: "Pulls a /metrics endpoint. Works for any exporter: app metrics, node exporter, cAdvisor, kube-state-metrics, blackbox, OTel collector.",
  },
  {
    value: "promql",
    label: "PromQL query API",
    hint: "Queries a Prometheus-compatible server (Prometheus, Thanos, Mimir, Cortex, VictoriaMetrics) so rate() and histogram_quantile() are evaluated server-side.",
  },
  {
    value: "elasticsearch",
    label: "Elasticsearch aggregation",
    hint: "Averages a numeric field on an existing Elasticsearch data source over each interval.",
  },
];

type FormState = {
  name: string;
  env: ObserveEnvironment;
  team: string;
  /** telemetry services are created by promoting a detection, never typed in here */
  driver: EditableScrapeDriver;
  scrapeUrl: string;
  intervalSeconds: string;
  method: ProbeMethod;
  expectStatus: string;
  contentMatch: string;
  timeoutMs: string;
  authType: ScrapeAuth["type"];
  authUsername: string;
  authSecret: string;
  sourceId: string;
  index: string;
  timeField: string;
  p95LatencyMs: string;
  errorRatePct: string;
  uptimePct: string;
  retentionDays: string;
};

const EMPTY_FORM: FormState = {
  name: "",
  env: "production",
  team: "",
  // an HTTP check works against anything with a URL, so it is the safe default
  driver: "http",
  scrapeUrl: "",
  intervalSeconds: "60",
  method: "GET",
  expectStatus: "2xx",
  contentMatch: "",
  timeoutMs: "10000",
  authType: "none",
  authUsername: "",
  authSecret: "",
  sourceId: "",
  index: "",
  timeField: "@timestamp",
  p95LatencyMs: "200",
  errorRatePct: "1",
  uptimePct: "99.9",
  retentionDays: "30",
};

function formFromService(s: MonitoredService): FormState {
  const scrape = s.scrape;
  const auth = isUrlScrape(scrape) ? scrape.auth : undefined;
  return {
    ...EMPTY_FORM,
    name: s.name,
    env: s.env,
    team: s.team ?? "",
    // a telemetry or model service has no URL and no driver picker entry — the form
    // still edits its name, SLO and metrics, so it falls back to the closest editable shape
    driver:
      scrape && scrape.type !== "telemetry" && scrape.type !== "model" ? scrape.type : "http",
    scrapeUrl: isUrlScrape(scrape) ? scrape.url : "",
    intervalSeconds: String(scrape?.intervalSeconds ?? 60),
    method: scrape?.type === "http" ? (scrape.method ?? "GET") : "GET",
    expectStatus: scrape?.type === "http" ? (scrape.expectStatus ?? "2xx") : "2xx",
    contentMatch: scrape?.type === "http" ? (scrape.contentMatch ?? "") : "",
    timeoutMs: String(scrape?.type === "http" ? (scrape.timeoutMs ?? 10000) : 10000),
    authType: auth?.type ?? "none",
    authUsername: auth?.type === "basic" ? auth.username : "",
    // never prefilled — the API vaults secrets and returns only the scheme
    authSecret: "",
    sourceId: scrape?.type === "elasticsearch" ? scrape.sourceId : "",
    index: scrape?.type === "elasticsearch" ? scrape.index : "",
    timeField:
      scrape?.type === "elasticsearch" ? (scrape.timeField ?? "@timestamp") : "@timestamp",
    p95LatencyMs: String(s.slo.p95LatencyMs),
    errorRatePct: String(s.slo.errorRatePct),
    uptimePct: String(s.slo.uptimePct),
    retentionDays: String(s.retentionDays),
  };
}

export function ServiceFormSheet({
  open,
  onOpenChange,
  /** omit to create a new service; pass one to edit it in place */
  service,
  onSaved,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  service?: MonitoredService;
  onSaved?: (s: MonitoredService) => void;
}) {
  const isEdit = !!service;

  const [form, setForm] = useState<FormState>(EMPTY_FORM);
  const [entries, setEntries] = useState<MetricEntry[]>([]);
  const [templateId, setTemplateId] = useState<string | null>(null);
  const [dashboard, setDashboard] = useState<DashboardConfig>(EMPTY_DASHBOARD);

  const create = useCreateService();
  const update = useUpdateService();
  const pending = isEdit ? update.isPending : create.isPending;
  const mutationError = isEdit ? update.error : create.error;
  const isError = isEdit ? update.isError : create.isError;

  // only ES sources can back the elasticsearch driver
  const sources = useDataSources({ type: "elasticsearch" });
  const template = useObserveTemplate(templateId);

  const set = <K extends keyof FormState>(k: K, v: FormState[K]) =>
    setForm((f) => ({ ...f, [k]: v }));

  // Load initial values every time the sheet opens, so a cancelled edit does
  // not leak into the next one.
  useEffect(() => {
    if (!open) return;
    if (service) {
      setForm(formFromService(service));
      setEntries(mappingToEntries(service.scrape?.mapping ?? {}));
      setDashboard(service.dashboard ?? EMPTY_DASHBOARD);
    } else {
      setForm(EMPTY_FORM);
      setEntries([]);
      setDashboard(EMPTY_DASHBOARD);
    }
    setTemplateId(null);
  }, [open, service]);

  // applying a template seeds metrics, panels, interval and SLO in one step
  const loaded = template.data;
  useEffect(() => {
    if (!loaded || loaded.id !== templateId) return;
    setEntries(mappingToEntries(loaded.mapping));
    setDashboard(loaded.dashboard);
    setForm((f) => ({
      ...f,
      driver: loaded.driver,
      intervalSeconds: String(loaded.intervalSeconds),
      p95LatencyMs: String(loaded.slo.p95LatencyMs),
      errorRatePct: String(loaded.slo.errorRatePct),
      uptimePct: String(loaded.slo.uptimePct),
    }));
  }, [loaded, templateId]);

  // every driver except the ES aggregation targets a URL
  const isUrlTarget = form.driver !== "elasticsearch";
  const isProbe = form.driver === "http";
  const driver = DRIVERS.find((d) => d.value === form.driver)!;

  const mapping = useMemo(() => entriesToMapping(entries), [entries]);
  const metricErrors = validateEntries(entries);
  const mappedCount = Object.keys(mapping).length;

  // On edit the stored secret stays valid as long as the scheme is unchanged,
  // so a blank field is only an error when the auth scheme itself is new.
  const originalAuthType = isUrlScrape(service?.scrape) ? (service!.scrape.auth?.type ?? "none") : "none";
  const secretKept = isEdit && form.authType === originalAuthType;
  const authValid =
    form.authType === "none" ||
    (form.authType === "bearer" && (secretKept || form.authSecret.trim().length > 0)) ||
    (form.authType === "basic" &&
      form.authUsername.trim().length > 0 &&
      (secretKept || form.authSecret.length > 0));

  const targetValid = isUrlTarget
    ? form.scrapeUrl.trim().length > 0 && authValid
    : form.sourceId.length > 0 && form.index.trim().length > 0;
  // an HTTP check knows what it measured — the API fills a default mapping, so a
  // URL alone is enough. Every other driver has to be told what to collect.
  const metricsRequired = !isProbe;
  const canSubmit =
    form.name.trim().length > 0 &&
    targetValid &&
    (mappedCount > 0 || !metricsRequired) &&
    Object.keys(metricErrors).length === 0 &&
    !pending;

  function buildAuth(): ScrapeAuth | undefined {
    if (form.authType === "none") return undefined;
    if (form.authType === "bearer") {
      // omitting the token keeps the vaulted one
      return form.authSecret ? { type: "bearer", token: form.authSecret } : { type: "bearer" };
    }
    return {
      type: "basic",
      username: form.authUsername.trim(),
      ...(form.authSecret ? { password: form.authSecret } : {}),
    };
  }

  function buildScrape(): ScrapeConfigInput {
    const intervalSeconds = Number(form.intervalSeconds) || 60;
    if (form.driver === "elasticsearch") {
      return {
        type: "elasticsearch",
        sourceId: form.sourceId,
        index: form.index.trim(),
        timeField: form.timeField.trim() || "@timestamp",
        intervalSeconds,
        mapping,
      };
    }
    if (form.driver === "http") {
      return {
        type: "http",
        url: form.scrapeUrl.trim(),
        method: form.method,
        expectStatus: form.expectStatus.trim() || "2xx",
        ...(form.contentMatch.trim() ? { contentMatch: form.contentMatch.trim() } : {}),
        timeoutMs: Number(form.timeoutMs) || 10000,
        intervalSeconds,
        auth: buildAuth(),
        // omitted entirely when empty, so the API applies the default probe metrics
        ...(mappedCount > 0 ? { mapping } : {}),
      };
    }
    return {
      type: form.driver,
      url: form.scrapeUrl.trim(),
      intervalSeconds,
      auth: buildAuth(),
      mapping,
    };
  }

  /** Panels whose metric was renamed or removed would be rejected by the API. */
  function buildDashboard(): DashboardConfig {
    // clearing a probe's mapping restores the server-side defaults, which the
    // existing panels are already drawn from — leave those alone
    const keys = new Set(Object.keys(mapping));
    const panels =
      isProbe && mappedCount === 0
        ? dashboard.panels
        : dashboard.panels
            .map((p) => ({ ...p, series: p.series.filter((s) => keys.has(s.key)) }))
            .filter((p) => p.series.length > 0);
    return {
      ...dashboard,
      panels: reflowPanels(panels),
      templateId: templateId ?? dashboard.templateId ?? null,
    };
  }

  async function handleSubmit() {
    if (!canSubmit) return;
    const body: CreateMonitoredServiceInput = {
      name: form.name.trim(),
      env: form.env,
      team: form.team.trim() || null,
      scrape: buildScrape(),
      slo: {
        p95LatencyMs: Number(form.p95LatencyMs) || 200,
        errorRatePct: Number(form.errorRatePct) || 0,
        uptimePct: Number(form.uptimePct) || 99,
      },
      dashboard: buildDashboard(),
      retentionDays: Number(form.retentionDays) || 30,
      ...(isEdit ? {} : { enabled: true }),
    };
    try {
      const saved = isEdit
        ? await update.mutateAsync({ id: service!.id, body })
        : await create.mutateAsync(body);
      toast.success(isEdit ? "Service updated" : "Service created");
      onSaved?.(saved);
      onOpenChange(false);
    } catch (err) {
      toast.error(
        isApiError(err) ? err.message : `Failed to ${isEdit ? "update" : "create"} service`,
      );
    }
  }

  const field = "space-y-1.5";
  const lbl = "text-xs font-semibold text-muted-foreground";

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      {/* wider than the default sheet — the mapping editor needs the room */}
      <SheetContent
        side="right"
        className="w-full gap-0 p-0 sm:max-w-2xl data-[side=right]:sm:max-w-2xl"
      >
        <SheetHeader className="border-b border-border/60 px-6 py-4 pr-12">
          <SheetTitle>{isEdit ? "Edit service" : "Add service"}</SheetTitle>
          <SheetDescription>
            {isEdit
              ? "Change the scrape target, metrics and SLO. Stored credentials stay in place unless you type a new one."
              : "Start from a template or define your own metrics, then point them at a scrape target."}
          </SheetDescription>
        </SheetHeader>

        <div className="flex-1 overflow-y-auto px-6 py-4 grid gap-4 content-start">
          {/* ── Template (create only — editing has its own apply-template flow) ── */}
          {!isEdit && (
            <div className="space-y-2 rounded-lg border border-border/60 p-3">
              <div>
                <Label className="text-xs font-semibold text-muted-foreground">Template</Label>
                <p className="text-[11px] text-muted-foreground/70">
                  Seeds metrics, panels and SLO for a known exporter. Everything stays editable
                  afterwards.
                </p>
              </div>
              <TemplatePicker value={templateId} onSelect={setTemplateId} />
              {template.isFetching && (
                <p className="text-[11px] text-muted-foreground">Loading template…</p>
              )}
              {loaded && (
                <p className="text-[11px] text-muted-foreground">
                  Requires {loaded.requires}. {dashboard.panels.length} panels will be created.
                </p>
              )}
            </div>
          )}

          <div className="grid grid-cols-2 gap-4">
            <div className={field}>
              <Label className={lbl}>Name</Label>
              <Input
                placeholder="checkout-api"
                value={form.name}
                onChange={(e) => set("name", e.target.value)}
              />
            </div>
            <div className={field}>
              <Label className={lbl}>Environment</Label>
              <Select
                value={form.env}
                onValueChange={(v) => set("env", (v as ObserveEnvironment) ?? "production")}
              >
                <SelectTrigger>
                  <SelectValue placeholder="Environment" />
                </SelectTrigger>
                <SelectContent>
                  {OBSERVE_ENVIRONMENTS.map((env) => (
                    <SelectItem key={env} value={env}>
                      {env}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>

          <div className={field}>
            <Label className={lbl}>Team (optional)</Label>
            <Input
              placeholder="payments"
              value={form.team}
              onChange={(e) => set("team", e.target.value)}
            />
          </div>

          {/* ── Driver ── */}
          <div className={field}>
            <Label className={lbl}>Source type</Label>
            <Select
              value={form.driver}
              onValueChange={(v) => {
                const next = (v as EditableScrapeDriver) ?? "prometheus";
                if (next === form.driver) return;
                set("driver", next);
                // expressions are driver-specific — a series name is not a PromQL
                // expression — so a driver switch clears the template and metrics
                setTemplateId(null);
                setEntries([]);
                setDashboard(EMPTY_DASHBOARD);
              }}
            >
              <SelectTrigger>
                <SelectValue placeholder="Source type" />
              </SelectTrigger>
              <SelectContent>
                {DRIVERS.map((d) => (
                  <SelectItem key={d.value} value={d.value}>
                    {d.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <p className="text-[11px] text-muted-foreground/70 leading-relaxed">{driver.hint}</p>
            {isEdit && service?.scrape?.type !== form.driver && (
              <p className="text-[11px] text-amber-500">
                Changing the source type clears this service&apos;s metrics and panels — they are
                written against the old driver&apos;s expressions.
              </p>
            )}
          </div>

          {/* ── Target ── */}
          {isUrlTarget ? (
            <>
              <div className="grid grid-cols-3 gap-4">
                <div className={cn(field, "col-span-2")}>
                  <Label className={lbl}>
                    {form.driver === "promql"
                      ? "Query API base URL"
                      : form.driver === "http"
                        ? "URL to check"
                        : "Metrics URL"}
                  </Label>
                  <Input
                    placeholder={
                      form.driver === "promql"
                        ? "https://prometheus.internal"
                        : form.driver === "http"
                          ? "https://example.com"
                          : "http://svc:9090/metrics"
                    }
                    value={form.scrapeUrl}
                    onChange={(e) => set("scrapeUrl", e.target.value)}
                  />
                  {form.driver === "promql" && (
                    <p className="text-[11px] text-muted-foreground/70">
                      <code>/api/v1/query</code> is appended per metric.
                    </p>
                  )}
                </div>
                <div className={field}>
                  <Label className={lbl}>Interval (s)</Label>
                  <Input
                    type="number"
                    min={5}
                    max={3600}
                    value={form.intervalSeconds}
                    onChange={(e) => set("intervalSeconds", e.target.value)}
                  />
                </div>
              </div>

              {/* ── Probe options ── */}
              {isProbe && (
                <>
                  <div className="grid grid-cols-4 gap-4">
                    <div className={field}>
                      <Label className={lbl}>Method</Label>
                      <Select
                        value={form.method}
                        onValueChange={(v) => set("method", (v as ProbeMethod) ?? "GET")}
                      >
                        <SelectTrigger>
                          <SelectValue placeholder="Method" />
                        </SelectTrigger>
                        <SelectContent>
                          {HTTP_METHODS.map((mth) => (
                            <SelectItem key={mth} value={mth}>
                              {mth}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                    <div className={field}>
                      <Label className={lbl}>Expected status</Label>
                      <Input
                        placeholder="2xx"
                        value={form.expectStatus}
                        onChange={(e) => set("expectStatus", e.target.value)}
                      />
                    </div>
                    <div className={cn(field, "col-span-2")}>
                      <Label className={lbl}>Body must contain (optional)</Label>
                      <Input
                        placeholder="Sign in"
                        value={form.contentMatch}
                        onChange={(e) => set("contentMatch", e.target.value)}
                      />
                    </div>
                  </div>
                  <div className="grid grid-cols-4 gap-4 -mt-2">
                    <div className={field}>
                      <Label className={lbl}>Timeout (ms)</Label>
                      <Input
                        type="number"
                        min={500}
                        max={60000}
                        value={form.timeoutMs}
                        onChange={(e) => set("timeoutMs", e.target.value)}
                      />
                    </div>
                    <p className="col-span-3 text-[11px] text-muted-foreground/70 self-center">
                      A failing check is recorded as <code>probe.down</code>, not as a broken scrape
                      — an outage shows up on the chart. <code>2xx</code>, <code>200</code>,{" "}
                      <code>200-299</code> and comma lists are all valid expected statuses.
                    </p>
                  </div>
                </>
              )}
            </>
          ) : (
            <>
              <div className="grid grid-cols-3 gap-4">
                <div className={cn(field, "col-span-2")}>
                  <Label className={lbl}>Elasticsearch data source</Label>
                  <Select value={form.sourceId} onValueChange={(v) => set("sourceId", v ?? "")}>
                    <SelectTrigger>
                      <SelectValue placeholder="Select a source" />
                    </SelectTrigger>
                    <SelectContent>
                      {(sources.data?.items ?? []).map((s) => (
                        <SelectItem key={s.id} value={s.id}>
                          {s.name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  {!sources.isLoading && (sources.data?.items ?? []).length === 0 && (
                    <p className="text-[11px] text-amber-500">
                      No Elasticsearch data sources yet — add one under Data Sources first.
                    </p>
                  )}
                </div>
                <div className={field}>
                  <Label className={lbl}>Interval (s)</Label>
                  <Input
                    type="number"
                    min={5}
                    max={3600}
                    value={form.intervalSeconds}
                    onChange={(e) => set("intervalSeconds", e.target.value)}
                  />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-4">
                <div className={field}>
                  <Label className={lbl}>Index / pattern</Label>
                  <Input
                    placeholder="metrics-checkout-*"
                    value={form.index}
                    onChange={(e) => set("index", e.target.value)}
                  />
                </div>
                <div className={field}>
                  <Label className={lbl}>Time field</Label>
                  <Input
                    placeholder="@timestamp"
                    value={form.timeField}
                    onChange={(e) => set("timeField", e.target.value)}
                  />
                </div>
              </div>
            </>
          )}

          {/* ── Auth (HTTP drivers only) ── */}
          {isUrlTarget && (
            <div className="grid grid-cols-3 gap-4">
              <div className={field}>
                <Label className={lbl}>Auth</Label>
                <Select
                  value={form.authType}
                  onValueChange={(v) => {
                    set("authType", (v as ScrapeAuth["type"]) ?? "none");
                    set("authSecret", "");
                  }}
                >
                  <SelectTrigger>
                    <SelectValue placeholder="Auth" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="none">none</SelectItem>
                    <SelectItem value="bearer">bearer token</SelectItem>
                    <SelectItem value="basic">basic</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              {form.authType === "bearer" && (
                <div className={cn(field, "col-span-2")}>
                  <Label className={lbl}>Token</Label>
                  <Input
                    type="password"
                    placeholder={
                      secretKept ? "leave blank to keep the stored token" : "stored encrypted, never returned"
                    }
                    value={form.authSecret}
                    onChange={(e) => set("authSecret", e.target.value)}
                  />
                </div>
              )}
              {form.authType === "basic" && (
                <>
                  <div className={field}>
                    <Label className={lbl}>Username</Label>
                    <Input
                      value={form.authUsername}
                      onChange={(e) => set("authUsername", e.target.value)}
                    />
                  </div>
                  <div className={field}>
                    <Label className={lbl}>Password</Label>
                    <Input
                      type="password"
                      placeholder={secretKept ? "leave blank to keep" : undefined}
                      value={form.authSecret}
                      onChange={(e) => set("authSecret", e.target.value)}
                    />
                  </div>
                </>
              )}
            </div>
          )}

          {/* ── Metrics ── */}
          <MetricsEditor
            driver={form.driver}
            entries={entries}
            onChange={setEntries}
            optional={!metricsRequired}
          />
          {mappedCount === 0 && metricsRequired && (
            <p className="text-[11px] text-amber-500 -mt-2">
              Map at least one metric — an unmapped service records nothing.
            </p>
          )}

          <div className="grid grid-cols-4 gap-4">
            <div className={field}>
              <Label className={lbl}>P95 (ms)</Label>
              <Input
                type="number"
                value={form.p95LatencyMs}
                onChange={(e) => set("p95LatencyMs", e.target.value)}
              />
            </div>
            <div className={field}>
              <Label className={lbl}>Error %</Label>
              <Input
                type="number"
                value={form.errorRatePct}
                onChange={(e) => set("errorRatePct", e.target.value)}
              />
            </div>
            <div className={field}>
              <Label className={lbl}>Uptime %</Label>
              <Input
                type="number"
                value={form.uptimePct}
                onChange={(e) => set("uptimePct", e.target.value)}
              />
            </div>
            <div className={field}>
              <Label className={lbl}>Retention (d)</Label>
              <Input
                type="number"
                min={1}
                max={3650}
                value={form.retentionDays}
                onChange={(e) => set("retentionDays", e.target.value)}
              />
            </div>
          </div>

          {isError && (
            <p className="text-xs text-destructive">
              {(mutationError as Error)?.message ??
                `Failed to ${isEdit ? "update" : "create"} service.`}
            </p>
          )}
        </div>

        <SheetFooter className="flex-row justify-end gap-2 border-t border-border/60 px-6 py-4">
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button onClick={handleSubmit} disabled={!canSubmit}>
            {pending
              ? isEdit
                ? "Saving…"
                : "Creating…"
              : isEdit
                ? "Save changes"
                : "Create service"}
          </Button>
        </SheetFooter>
      </SheetContent>
    </Sheet>
  );
}
