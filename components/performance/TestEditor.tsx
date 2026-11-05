"use client";

// K6_TESTING L0 + L1 — the test editor. One document, two ways to write the
// scenario: a list of requests (compiled for you) or a script. Target, variables
// and where it runs are the same either way, so they are not duplicated per mode.
//
// L1: a step's header, parameter and form rows are the `/api/request` table
// (`KVTable`) and the test's authentication is its `AuthEditor` — one request
// editor in the product, not a second one that drifts.
import { useMemo, useRef, useState } from "react";
import dynamic from "next/dynamic";
import { ArrowDown, ArrowUp, ChevronDown, ChevronRight, FileUp, Import, Loader2, Plus, Trash2, X } from "lucide-react";
import { Area, AreaChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { FilterChips, Notice, Panel } from "@/components/ops";
import { AuthEditor, KVTable } from "@/components/api/request-parts";
import { toast } from "@/components/api/toast";
import { useApplications } from "@/hooks/api/useApplications";
import { useUploadDatasetFile } from "@/hooks/api/useDatasets";
import { useInfraNodes } from "@/hooks/api/useInfra";
import { useServices } from "@/hooks/api/useObserve";
import { useTraceOperations } from "@/hooks/api/useTelemetry";
import { isApiError } from "@/lib/api/errors";
import { areaStops, chartAxis, chartGrid, chartTooltip } from "@/lib/chart-theme";
import { IBRAHIM_MONACO_THEME, defineIbrahimTheme } from "@/lib/monaco-theme";
import type {
  LoadProfile,
  LoadTestAssertOp,
  LoadTestAssertSource,
  LoadTestAssertion,
  LoadTestBrowserAction,
  LoadTestBrowserJourney,
  LoadTestBrowserStep,
  LoadTestData,
  LoadTestDefinition,
  LoadTestExtract,
  LoadTestExtractSource,
  LoadTestEnvironment,
  LoadTestLimitsInfo,
  LoadTestMethod,
  LoadTestMode,
  LoadTestPair,
  LoadTestStep,
  LoadTestThreshold,
  LoadTestThresholdMetric,
  LoadTestWatch,
} from "@/lib/api/endpoints/loadtests";
import { ImportCollectionDialog } from "./ImportCollectionDialog";
import { TargetApproval } from "./TargetsPanel";
import { AdvancedSection } from "@/components/apps/AdvancedSection";
import { cn } from "@/lib/utils";
import { GENERATED_VALUES, LOAD_PRESETS, blankStep, fmtDuration, newStepId, profilePeak, profileSeconds } from "./shared";

const Editor = dynamic(() => import("@monaco-editor/react"), { ssr: false });

export interface TestDraft {
  mode: LoadTestMode;
  definition: LoadTestDefinition;
  script: string;
}

const METHODS: LoadTestMethod[] = ["GET", "POST", "PUT", "PATCH", "DELETE", "HEAD", "OPTIONS"];
const ENVIRONMENTS: LoadTestEnvironment[] = ["development", "staging", "production", "custom"];

const THRESHOLD_LABEL: Record<LoadTestThresholdMetric, { label: string; unit: string }> = {
  p50: { label: "Half of requests (p50)", unit: "ms" },
  p90: { label: "90 of 100 requests (p90)", unit: "ms" },
  p95: { label: "95 of 100 requests (p95)", unit: "ms" },
  p99: { label: "99 of 100 requests (p99)", unit: "ms" },
  avg: { label: "Average response time", unit: "ms" },
  max: { label: "Slowest request", unit: "ms" },
  error_rate: { label: "Failed requests", unit: "%" },
  checks_rate: { label: "Expected responses", unit: "%" },
  rps: { label: "Requests a second", unit: "/s" },
  lcp: { label: "Main content shown (LCP)", unit: "ms" },
  fcp: { label: "Page starts to appear (FCP)", unit: "ms" },
  ttfb: { label: "Server starts answering (TTFB)", unit: "ms" },
  inp: { label: "Reacts to a click (INP)", unit: "ms" },
  cls: { label: "Layout shift (CLS)", unit: "" },
};

const VITAL_METRICS: LoadTestThresholdMetric[] = ["lcp", "fcp", "ttfb", "inp", "cls"];

const BROWSER_ACTION: Record<LoadTestBrowserAction, { label: string; selector: boolean; value: string | null }> = {
  goto: { label: "Open page", selector: false, value: "/checkout" },
  click: { label: "Click", selector: true, value: null },
  fill: { label: "Type into", selector: true, value: "text to type, or {{NAME}}" },
  select: { label: "Choose option", selector: true, value: "option value" },
  press: { label: "Press key", selector: true, value: "Enter" },
  wait_for: { label: "Expect element", selector: true, value: null },
  assert_text: { label: "Expect text", selector: true, value: "text it must contain" },
  assert_url: { label: "Expect address", selector: false, value: "/order/confirmed" },
  wait: { label: "Pause", selector: false, value: "seconds" },
};

const num = (text: string, fallback = 0): number => {
  const n = Number(text);
  return Number.isFinite(n) ? n : fallback;
};

/** The shared key/value table, adapted from "replace the list" to its row callbacks. */
function PairTable({ rows, onChange, placeholder }: { rows: LoadTestPair[]; onChange: (rows: LoadTestPair[]) => void; placeholder: string }) {
  return (
    <div className="overflow-hidden rounded-md border border-border">
      <KVTable
        rows={rows}
        placeholder={placeholder}
        onChange={(i, field, value) => onChange(rows.map((r, j) => (j === i ? { ...r, [field]: value } : r)))}
        onDelete={(i) => onChange(rows.filter((_, j) => j !== i))}
        onAdd={() => onChange([...rows, { key: "", value: "", enabled: true }])}
      />
    </div>
  );
}

const ASSERT_SOURCE: Record<LoadTestAssertSource, string> = {
  body: "Body",
  header: "Header",
  status: "Status",
  duration: "Response time",
};

const ASSERT_OP: Record<LoadTestAssertOp, string> = {
  equals: "is",
  not_equals: "is not",
  contains: "contains",
  not_contains: "does not contain",
  exists: "exists",
  not_exists: "is absent",
  lt: "is below",
  gt: "is above",
};

/** A response time is a number: the comparisons that read as text are not offered for it. */
const opsFor = (from: LoadTestAssertSource): LoadTestAssertOp[] =>
  from === "duration" ? ["lt", "gt"] : (Object.keys(ASSERT_OP) as LoadTestAssertOp[]);

const pathPlaceholder = (from: string): string =>
  from === "body" ? "data.items[0].id — blank for the whole body" : from === "header" ? "Header name" : "";

function AssertionRows({ rows, onChange }: { rows: LoadTestAssertion[]; onChange: (rows: LoadTestAssertion[]) => void }) {
  const set = (i: number, patch: Partial<LoadTestAssertion>) => onChange(rows.map((r, j) => (j === i ? { ...r, ...patch } : r)));
  return (
    <div className="space-y-1.5">
      {rows.map((row, i) => {
        const pathed = row.from === "body" || row.from === "header";
        const valued = row.op !== "exists" && row.op !== "not_exists";
        return (
          <div key={i} className="flex flex-wrap items-center gap-1.5">
            <Select
              value={row.from}
              onValueChange={(v) => {
                const from = (v ?? "body") as LoadTestAssertSource;
                set(i, { from, op: opsFor(from).includes(row.op) ? row.op : "lt", path: from === "body" || from === "header" ? row.path : "" });
              }}
            >
              <SelectTrigger className="h-8 w-36 text-xs">
                <SelectValue>{(v: LoadTestAssertSource) => ASSERT_SOURCE[v] ?? v}</SelectValue>
              </SelectTrigger>
              <SelectContent>
                {(Object.keys(ASSERT_SOURCE) as LoadTestAssertSource[]).map((k) => (
                  <SelectItem key={k} value={k} className="text-xs">
                    {ASSERT_SOURCE[k]}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            {pathed && (
              <Input className="h-8 min-w-40 flex-1 font-mono text-xs" value={row.path} placeholder={pathPlaceholder(row.from)} onChange={(e) => set(i, { path: e.target.value })} />
            )}
            <Select value={row.op} onValueChange={(v) => set(i, { op: (v ?? "equals") as LoadTestAssertOp })}>
              <SelectTrigger className="h-8 w-40 text-xs">
                <SelectValue>{(v: LoadTestAssertOp) => ASSERT_OP[v] ?? v}</SelectValue>
              </SelectTrigger>
              <SelectContent>
                {opsFor(row.from).map((k) => (
                  <SelectItem key={k} value={k} className="text-xs">
                    {ASSERT_OP[k]}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            {valued && (
              <Input
                className="h-8 min-w-32 flex-1 text-xs"
                value={row.value}
                placeholder={row.from === "duration" ? "milliseconds" : "value or {{variable}}"}
                onChange={(e) => set(i, { value: e.target.value })}
              />
            )}
            <Button variant="ghost" size="icon" className="size-8" onClick={() => onChange(rows.filter((_, j) => j !== i))}>
              <Trash2 className="size-3.5" />
            </Button>
          </div>
        );
      })}
      <Button
        variant="ghost"
        size="sm"
        className="h-7 text-xs"
        disabled={rows.length >= 20}
        onClick={() => onChange([...rows, { from: "body", path: "", op: "contains", value: "" }])}
      >
        <Plus className="mr-1 size-3" />
        Add check
      </Button>
    </div>
  );
}

const EXTRACT_SOURCE: Record<LoadTestExtractSource, string> = { body: "Body", header: "Header", status: "Status" };

function ExtractRows({ rows, onChange }: { rows: LoadTestExtract[]; onChange: (rows: LoadTestExtract[]) => void }) {
  const set = (i: number, patch: Partial<LoadTestExtract>) => onChange(rows.map((r, j) => (j === i ? { ...r, ...patch } : r)));
  return (
    <div className="space-y-1.5">
      {rows.map((row, i) => (
        <div key={i} className="flex flex-wrap items-center gap-1.5 text-xs">
          <span className="text-fg-subtle">Save</span>
          <Select value={row.from} onValueChange={(v) => set(i, { from: (v ?? "body") as LoadTestExtractSource, path: v === "status" ? "" : row.path })}>
            <SelectTrigger className="h-8 w-28 text-xs">
              <SelectValue>{(v: LoadTestExtractSource) => EXTRACT_SOURCE[v] ?? v}</SelectValue>
            </SelectTrigger>
            <SelectContent>
              {(Object.keys(EXTRACT_SOURCE) as LoadTestExtractSource[]).map((k) => (
                <SelectItem key={k} value={k} className="text-xs">
                  {EXTRACT_SOURCE[k]}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          {row.from !== "status" && (
            <Input className="h-8 min-w-40 flex-1 font-mono text-xs" value={row.path} placeholder={pathPlaceholder(row.from)} onChange={(e) => set(i, { path: e.target.value })} />
          )}
          <span className="text-fg-subtle">as</span>
          <Input className="h-8 w-40 font-mono text-xs" value={row.var} placeholder="token" onChange={(e) => set(i, { var: e.target.value.trim() })} />
          <Button variant="ghost" size="icon" className="size-8" onClick={() => onChange(rows.filter((_, j) => j !== i))}>
            <Trash2 className="size-3.5" />
          </Button>
        </div>
      ))}
      <Button
        variant="ghost"
        size="sm"
        className="h-7 text-xs"
        disabled={rows.length >= 20}
        onClick={() => onChange([...rows, { var: "", from: "body", path: "" }])}
      >
        <Plus className="mr-1 size-3" />
        Save a value
      </Button>
      <p className="text-xs text-fg-subtle">
        Later steps read it as <code className="font-mono">{"{{name}}"}</code>. Each user keeps its own, and a value that was not in the
        response fails a check rather than going out empty.
      </p>
    </div>
  );
}

type StepTab = "params" | "headers" | "body" | "checks" | "extract";

function StepCard({
  step,
  index,
  count,
  authed,
  onChange,
  onMove,
  onRemove,
}: {
  step: LoadTestStep;
  index: number;
  count: number;
  /** the test has authentication a step could opt out of */
  authed: boolean;
  onChange: (step: LoadTestStep) => void;
  onMove: (delta: number) => void;
  onRemove: () => void;
}) {
  const [open, setOpen] = useState(count === 1);
  const [tab, setTab] = useState<StepTab>("params");
  const set = (patch: Partial<LoadTestStep>) => onChange({ ...step, ...patch });
  const on = (rows: LoadTestPair[]): number => rows.filter((r) => r.enabled && r.key.trim()).length;
  return (
    <div className="rounded-md border border-border bg-card">
      <div className="flex items-center gap-2 px-2.5 py-2">
        <button type="button" className="text-fg-subtle" onClick={() => setOpen(!open)} aria-label={open ? "Collapse" : "Expand"}>
          {open ? <ChevronDown className="size-4" /> : <ChevronRight className="size-4" />}
        </button>
        <span className="w-5 text-xs tabular-nums text-fg-subtle">{index + 1}</span>
        <Select value={step.method} onValueChange={(v) => set({ method: (v ?? "GET") as LoadTestMethod })}>
          <SelectTrigger className="h-8 w-[104px] text-xs">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {METHODS.map((m) => (
              <SelectItem key={m} value={m} className="text-xs">
                {m}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Input className="h-8 flex-1 font-mono text-xs" value={step.url} placeholder="/api/products" onChange={(e) => set({ url: e.target.value })} />
        <Input className="hidden h-8 w-40 text-xs md:block" value={step.name} placeholder="Step name" onChange={(e) => set({ name: e.target.value })} />
        <Button variant="ghost" size="icon" className="size-8" disabled={index === 0} onClick={() => onMove(-1)}>
          <ArrowUp className="size-3.5" />
        </Button>
        <Button variant="ghost" size="icon" className="size-8" disabled={index === count - 1} onClick={() => onMove(1)}>
          <ArrowDown className="size-3.5" />
        </Button>
        <Button variant="ghost" size="icon" className="size-8" disabled={count === 1} onClick={onRemove}>
          <Trash2 className="size-3.5" />
        </Button>
      </div>
      {open && (
        <div className="border-t border-border">
          <FilterChips
            value={tab}
            onChange={setTab}
            options={[
              { value: "params", label: "Params", count: on(step.query) || undefined },
              { value: "headers", label: "Headers", count: on(step.headers) || undefined },
              { value: "body", label: "Body", count: step.body.mode === "none" ? undefined : 1 },
              { value: "checks", label: "Checks", count: step.assertions.length + 1 },
              { value: "extract", label: "Save values", count: step.extract.length || undefined },
            ]}
          />
          <div className="space-y-3 p-3">
            <div className="space-y-1.5 md:hidden">
              <Label className="text-xs">Step name</Label>
              <Input className="h-8 text-xs" value={step.name} onChange={(e) => set({ name: e.target.value })} />
            </div>
            {tab === "params" && <PairTable rows={step.query} onChange={(query) => set({ query })} placeholder="No query parameters" />}
            {tab === "headers" && (
              <>
                <PairTable rows={step.headers} onChange={(headers) => set({ headers })} placeholder="No headers" />
                {authed && (
                  <label className="flex items-center gap-2 text-xs text-muted-foreground">
                    <input
                      type="checkbox"
                      className="size-3.5 cursor-pointer rounded accent-primary"
                      checked={step.auth === "inherit"}
                      onChange={(e) => set({ auth: e.target.checked ? "inherit" : "none" })}
                    />
                    Send the test&apos;s authentication with this step
                  </label>
                )}
              </>
            )}
            {tab === "body" && (
              <div className="space-y-2">
                <FilterChips
                  className="border-b-0 px-0 py-0 sm:px-0"
                  value={step.body.mode}
                  onChange={(mode) => set({ body: { ...step.body, mode } })}
                  options={[
                    { value: "none", label: "None" },
                    { value: "json", label: "JSON" },
                    { value: "form", label: "Form" },
                    { value: "raw", label: "Raw" },
                  ]}
                />
                {(step.body.mode === "json" || step.body.mode === "raw") && (
                  <Textarea
                    rows={6}
                    className="font-mono text-xs"
                    value={step.body.content}
                    placeholder={step.body.mode === "json" ? '{ "email": "{{email}}", "ref": "{{$uuid}}" }' : ""}
                    onChange={(e) => set({ body: { ...step.body, content: e.target.value } })}
                  />
                )}
                {step.body.mode === "form" && (
                  <PairTable rows={step.body.form} onChange={(form) => set({ body: { ...step.body, form } })} placeholder="No form fields" />
                )}
              </div>
            )}
            {tab === "checks" && (
              <div className="space-y-3">
                <div className="grid gap-3 md:grid-cols-3">
                  <div className="space-y-1.5">
                    <Label className="text-xs">Passes when the status is</Label>
                    <Input
                      className="h-8 text-xs"
                      value={step.expectStatus ?? ""}
                      placeholder="anything below 400"
                      inputMode="numeric"
                      onChange={(e) => {
                        const digits = e.target.value.replace(/\D/g, "");
                        set({ expectStatus: digits ? Number(digits) : null });
                      }}
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label className="text-xs">Then wait (seconds)</Label>
                    <Input
                      className="h-8 text-xs"
                      value={step.thinkSeconds}
                      inputMode="decimal"
                      onChange={(e) => set({ thinkSeconds: Math.min(60, Math.max(0, num(e.target.value))) })}
                    />
                  </div>
                </div>
                <div className="space-y-1.5">
                  <Label className="text-xs">And the response</Label>
                  <AssertionRows rows={step.assertions} onChange={(assertions) => set({ assertions })} />
                </div>
              </div>
            )}
            {tab === "extract" && <ExtractRows rows={step.extract} onChange={(extract) => set({ extract })} />}
          </div>
        </div>
      )}
    </div>
  );
}

const message = (err: unknown, fallback: string): string => (isApiError(err) ? err.message : fallback);

/** Authentication for every step — the `/api/request` auth editor, over the same shape. */
function AuthPanel({ definition, onChange }: { definition: LoadTestDefinition; onChange: (definition: LoadTestDefinition) => void }) {
  const auth = definition.auth;
  const fetched = auth.type === "oauth2" && !(auth.accessToken ?? "").trim();
  return (
    <Panel title="Authentication" meta={auth.type === "none" ? "none" : "sent with every step that does not opt out"}>
      <div className="-m-1 flex">
        <AuthEditor
          auth={auth}
          onChange={(next) => onChange({ ...definition, auth: next })}
          note={
            <>
              Values may be <code className="font-mono">{"{{references}}"}</code> — a secret, a data column, or a token an earlier
              step saved. Keep real credentials in a secret, not here.
            </>
          }
        />
      </div>
      {fetched && (
        <Notice tone="info" className="mt-2">
          With no access token, one is fetched from the token URL (client credentials, sent in the form body) once before the load
          starts and shared by every user; a user fetches its own only when that one is about to expire. The token URL is fixed
          text and is held to the same address rules as the target.
        </Notice>
      )}
    </Panel>
  );
}

/** Test data: an uploaded file, one row per user or handed out across all of them. */
function DataPanel({ data, onChange }: { data: LoadTestData | null; onChange: (data: LoadTestData | null) => void }) {
  const upload = useUploadDatasetFile();
  const input = useRef<HTMLInputElement>(null);
  const [rowCount, setRowCount] = useState<number | null>(null);

  const onFile = async (file: File | undefined) => {
    if (!file) return;
    try {
      const result = await upload.mutateAsync(file);
      setRowCount((result as { rowCount?: number }).rowCount ?? null);
      onChange({
        uploadRef: result.uploadRef,
        filename: result.filename,
        assign: data?.assign ?? "per_user",
        columns: (result.fields ?? []).map((f) => f.key),
      });
    } catch (err) {
      toast.error(message(err, "Could not read the file"));
    } finally {
      if (input.current) input.current.value = "";
    }
  };

  return (
    <Panel title="Test data" meta={data ? data.filename : "optional"}>
      <input ref={input} type="file" accept=".csv,.tsv,.txt,.xlsx,.parquet" className="hidden" onChange={(e) => void onFile(e.target.files?.[0])} />
      <div className="flex flex-wrap items-center gap-2">
        <Button variant="outline" size="sm" className="h-8 text-xs" disabled={upload.isPending} onClick={() => input.current?.click()}>
          {upload.isPending ? <Loader2 className="mr-1.5 size-3.5 animate-spin" /> : <FileUp className="mr-1.5 size-3.5" />}
          {data ? "Replace file" : "Upload CSV or Excel"}
        </Button>
        {data && (
          <>
            <FilterChips
              className="border-b-0 px-0 py-0 sm:px-0"
              value={data.assign}
              onChange={(assign) => onChange({ ...data, assign })}
              options={[
                { value: "per_user", label: "One row per user" },
                { value: "shared", label: "Next row each pass" },
              ]}
            />
            <Button variant="ghost" size="sm" className="h-8 text-xs" onClick={() => onChange(null)}>
              Remove
            </Button>
          </>
        )}
      </div>
      {data ? (
        <div className="mt-3 space-y-2 text-xs">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-fg-subtle">{rowCount != null ? `${rowCount.toLocaleString()} rows · ` : ""}use as</span>
            {data.columns.map((column) => (
              <code key={column} className="rounded bg-elev-3 px-1.5 py-0.5 font-mono text-[11px] text-foreground">{`{{${column}}}`}</code>
            ))}
          </div>
          <p className="text-fg-subtle">
            {data.assign === "per_user"
              ? "Each user keeps one row for the whole test. With more users than rows, rows are reused."
              : "Every pass through the scenario takes the next row, across all users, and starts over at the end of the file."}{" "}
            A column wins over a variable of the same name. The rows are not masked in the run output the way a secret is.
          </p>
        </div>
      ) : (
        <p className="mt-2 text-xs text-fg-subtle">
          A file of accounts, product ids or search terms. The first row names the columns; each becomes a{" "}
          <code className="font-mono">{"{{column}}"}</code> the requests can use.
        </p>
      )}
    </Panel>
  );
}

const NOTHING = "__none__";

function WatchSelect({
  label,
  value,
  onChange,
  options,
  empty,
}: {
  label: string;
  value: string | null;
  onChange: (id: string | null) => void;
  options: Array<{ id: string; name: string }>;
  /** what to say when the workspace has none to pick */
  empty: string;
}) {
  // a stored id that is no longer in the list is shown as what it is, not as "none"
  const name = (id: string): string => (id === NOTHING ? "Not watched" : (options.find((o) => o.id === id)?.name ?? "No longer exists"));
  return (
    <div className="space-y-1.5">
      <Label className="text-xs">{label}</Label>
      <Select value={value ?? NOTHING} onValueChange={(v) => onChange(!v || v === NOTHING ? null : v)}>
        <SelectTrigger className="h-8 text-xs">
          <SelectValue>{(v: string) => name(v)}</SelectValue>
        </SelectTrigger>
        <SelectContent>
          <SelectItem value={NOTHING} className="text-xs">
            Not watched
          </SelectItem>
          {options.map((o) => (
            <SelectItem key={o.id} value={o.id} className="text-xs">
              {o.name}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      {options.length === 0 && <p className="text-[11px] text-fg-subtle">{empty}</p>}
    </div>
  );
}

/**
 * L2 — what the test puts load on. Nothing here changes a request: it says where
 * a run's page looks while the numbers move, and whose charts get a marker.
 */
function WatchPanel({ watch, onChange }: { watch: LoadTestWatch; onChange: (watch: LoadTestWatch) => void }) {
  const traced = useTraceOperations();
  const apps = useApplications({ limit: 100 });
  const nodes = useInfraNodes({ limit: 100 });
  const services = useServices({ limit: 100 });
  const tracedNames = traced.data?.services ?? [];
  const watching = [watch.service.trim(), watch.appId, watch.nodeId, watch.serviceId].filter(Boolean).length;
  return (
    <Panel title="What to watch" meta={watching ? `${watching} thing${watching === 1 ? "" : "s"}` : "optional — read beside the run's numbers"}>
      <div className="grid gap-3 md:grid-cols-2">
        <div className="space-y-1.5">
          <Label className="text-xs">Service, as its traces and logs name it</Label>
          <Input
            className="h-8 font-mono text-xs"
            value={watch.service}
            placeholder="checkout-api"
            list="loadtest-traced-services"
            onChange={(e) => onChange({ ...watch, service: e.target.value })}
          />
          <datalist id="loadtest-traced-services">
            {tracedNames.map((name) => (
              <option key={name} value={name} />
            ))}
          </datalist>
          <p className="text-[11px] text-fg-subtle">
            {tracedNames.length > 0 ? "A run shows this service's slow and failed traces and its error logs." : "No service has sent traces yet; a name typed here is used once one does."}
          </p>
        </div>
        <WatchSelect
          label="Application"
          value={watch.appId}
          onChange={(appId) => onChange({ ...watch, appId })}
          options={(apps.data?.items ?? []).map((a) => ({ id: a.id, name: a.name }))}
          empty="No applications in this workspace."
        />
        <WatchSelect
          label="Host"
          value={watch.nodeId}
          onChange={(nodeId) => onChange({ ...watch, nodeId })}
          options={(nodes.data?.items ?? []).map((n) => ({ id: n.id, name: n.name }))}
          empty="No Fleet Agent hosts enrolled."
        />
        <WatchSelect
          label="Monitored service"
          value={watch.serviceId}
          onChange={(serviceId) => onChange({ ...watch, serviceId })}
          options={(services.data?.items ?? []).map((s) => ({ id: s.id, name: s.name }))}
          empty="No monitored services on Observe."
        />
      </div>
      <p className="mt-3 text-xs text-fg-subtle">
        A run is marked on the charts of what it watches, so a spike there reads as &ldquo;we were testing&rdquo;. Watching changes
        nothing about the requests sent.
      </p>
    </Panel>
  );
}

/** The profile as the shape it will have: virtual users over time, drawn as a
 *  filled block so the ramp reads at a glance — the peak badged top-left the way
 *  a load tool shows "N VUs", the duration along the foot. */
function ProfileChart({ load }: { load: LoadProfile }) {
  const data = useMemo(() => {
    const points = [{ t: 0, vus: load.startVus }];
    let t = 0;
    for (const stage of load.stages) {
      t += stage.seconds;
      points.push({ t, vus: stage.target });
    }
    return points;
  }, [load]);
  const peak = profilePeak(load);
  const seconds = profileSeconds(load);
  return (
    <div className="relative rounded-lg border border-border bg-elev-2 p-2">
      <span className="pointer-events-none absolute left-3 top-2 z-10 text-xs font-medium tabular-nums text-fg-subtle">
        {peak} VUs
      </span>
      <div className="h-44">
        <ResponsiveContainer width="100%" height="100%">
          <AreaChart data={data} margin={{ top: 20, right: 8, bottom: 0, left: -18 }}>
            <defs>
              <linearGradient id="loadProfileFill" x1="0" y1="0" x2="0" y2="1">
                {areaStops("var(--primary)").map((s) => (
                  <stop key={s.offset} offset={s.offset} stopColor={s.color} stopOpacity={s.opacity} />
                ))}
              </linearGradient>
            </defs>
            <CartesianGrid {...chartGrid} />
            <XAxis {...chartAxis} dataKey="t" type="number" domain={[0, "dataMax"]} tickFormatter={(v: number) => fmtDuration(v)} />
            <YAxis {...chartAxis} allowDecimals={false} />
            <Tooltip {...chartTooltip} labelFormatter={(v) => fmtDuration(Number(v))} formatter={(v) => [`${v} users`, ""]} />
            <Area type="linear" dataKey="vus" stroke="var(--primary)" strokeWidth={2} fill="url(#loadProfileFill)" isAnimationActive={false} />
          </AreaChart>
        </ResponsiveContainer>
      </div>
      <p className="mt-1 text-center text-xs text-fg-subtle">
        {load.stages.length === 1 && load.startVus === peak
          ? `${peak} virtual users for ${fmtDuration(seconds)}`
          : `ramps to ${peak} users over ${fmtDuration(seconds)}, each running every step in order`}
      </p>
    </div>
  );
}

function LoadEditor({ load, onChange, maxVus, maxSeconds }: { load: LoadProfile; onChange: (load: LoadProfile) => void; maxVus: number; maxSeconds: number }) {
  const peak = profilePeak(load);
  const seconds = profileSeconds(load);
  const setStage = (i: number, patch: Partial<LoadProfile["stages"][number]>) =>
    onChange({ ...load, stages: load.stages.map((s, j) => (j === i ? { ...s, ...patch } : s)) });
  const over = peak > maxVus || seconds > maxSeconds;
  // which preset this profile currently matches (if any) — so its chip lights up
  const activePreset = LOAD_PRESETS.find((p) => JSON.stringify(p.build(Math.max(1, peak))) === JSON.stringify(load))?.id;
  return (
    <Panel title="Simulated traffic" meta={`${peak} visitors at the busiest moment · ${fmtDuration(seconds)}`}>
      <div className="flex flex-wrap gap-1.5">
        {LOAD_PRESETS.map((preset) => {
          const on = preset.id === activePreset;
          return (
            <Button
              key={preset.id}
              variant="outline"
              size="sm"
              className={on ? "h-7 border-primary bg-elev-3 text-xs text-foreground" : "h-7 text-xs"}
              title={preset.hint}
              onClick={() => onChange(preset.build(Math.max(1, peak)))}
            >
              {preset.label}
            </Button>
          );
        })}
      </div>
      <div className="mt-3 grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)]">
        <div className="space-y-1.5">
          <div className="flex items-center gap-2 text-xs">
            <span className="w-28 text-fg-subtle">Start with</span>
            <Input
              className="h-8 w-24 text-xs tabular-nums"
              value={load.startVus}
              inputMode="numeric"
              onChange={(e) => onChange({ ...load, startVus: Math.max(0, Math.round(num(e.target.value))) })}
            />
            <span className="text-fg-subtle">visitors</span>
          </div>
          {load.stages.map((stage, i) => (
            <div key={i} className="flex items-center gap-2 text-xs">
              <span className="w-28 text-fg-subtle">then over</span>
              <Input
                className="h-8 w-20 text-xs tabular-nums"
                value={stage.seconds}
                inputMode="numeric"
                onChange={(e) => setStage(i, { seconds: Math.max(1, Math.round(num(e.target.value, 1))) })}
              />
              <span className="text-fg-subtle">s go to</span>
              <Input
                className="h-8 w-20 text-xs tabular-nums"
                value={stage.target}
                inputMode="numeric"
                onChange={(e) => setStage(i, { target: Math.max(0, Math.round(num(e.target.value))) })}
              />
              <span className="text-fg-subtle">visitors</span>
              <Button
                variant="ghost"
                size="icon"
                className="size-7"
                disabled={load.stages.length === 1}
                onClick={() => onChange({ ...load, stages: load.stages.filter((_, j) => j !== i) })}
              >
                <Trash2 className="size-3.5" />
              </Button>
            </div>
          ))}
          <Button
            variant="ghost"
            size="sm"
            className="h-7 text-xs"
            disabled={load.stages.length >= 20}
            onClick={() => onChange({ ...load, stages: [...load.stages, { seconds: 60, target: load.stages.at(-1)?.target ?? peak }] })}
          >
            <Plus className="mr-1 size-3" />
            Add stage
          </Button>
        </div>
        <ProfileChart load={load} />
      </div>
      {over && (
        <Notice tone="error" className="mt-3">
          Past the limit for this environment: at most {maxVus} visitors for {fmtDuration(maxSeconds)}.
        </Notice>
      )}
    </Panel>
  );
}

/**
 * L5 — what a person does in the page, step by step. A few real browsers repeat
 * it beside the requests, so the run says what somebody saw while the load was there.
 */
function BrowserJourneyPanel({
  journey,
  onChange,
  maxVus,
  hasRequests,
}: {
  journey: LoadTestBrowserJourney;
  onChange: (journey: LoadTestBrowserJourney) => void;
  maxVus: number | undefined;
  hasRequests: boolean;
}) {
  const steps = journey.steps;
  const set = (i: number, patch: Partial<LoadTestBrowserStep>) => onChange({ ...journey, steps: steps.map((s, j) => (j === i ? { ...s, ...patch } : s)) });
  const move = (i: number, delta: number) => {
    const next = [...steps];
    const [step] = next.splice(i, 1);
    if (!step) return;
    next.splice(i + delta, 0, step);
    onChange({ ...journey, steps: next });
  };
  const add = () =>
    onChange({
      ...journey,
      steps: [
        ...steps,
        steps.length === 0
          ? { id: newStepId(), name: "Open home", action: "goto", selector: "", value: "/" }
          : { id: newStepId(), name: `Step ${steps.length + 1}`, action: "click", selector: "", value: "" },
      ],
    });
  const over = maxVus !== undefined && steps.length > 0 && journey.vus > maxVus;

  return (
    <Panel
      title="Browser journey"
      meta={steps.length ? `${steps.length} step${steps.length === 1 ? "" : "s"} · ${journey.vus} browser${journey.vus === 1 ? "" : "s"}` : "optional — measures what a person sees"}
    >
      <div className="space-y-1.5">
        {steps.map((step, i) => {
          const spec = BROWSER_ACTION[step.action];
          return (
            <div key={step.id} className="flex flex-wrap items-center gap-2 text-xs">
              <span className="w-5 text-right tabular-nums text-fg-subtle">{i + 1}</span>
              <Input className="h-8 w-36 text-xs" value={step.name} placeholder="Step name" onChange={(e) => set(i, { name: e.target.value })} />
              <Select value={step.action} onValueChange={(v) => set(i, { action: (v ?? "goto") as LoadTestBrowserAction })}>
                <SelectTrigger className="h-8 w-36 text-xs">
                  <SelectValue>{(v: LoadTestBrowserAction) => BROWSER_ACTION[v]?.label ?? v}</SelectValue>
                </SelectTrigger>
                <SelectContent>
                  {(Object.keys(BROWSER_ACTION) as LoadTestBrowserAction[]).map((a) => (
                    <SelectItem key={a} value={a} className="text-xs">
                      {BROWSER_ACTION[a].label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              {spec.selector && (
                <Input
                  className="h-8 w-52 font-mono text-xs"
                  value={step.selector}
                  placeholder="CSS selector, e.g. #email"
                  onChange={(e) => set(i, { selector: e.target.value })}
                />
              )}
              {spec.value !== null && (
                <Input
                  className={cn("h-8 text-xs", step.action === "wait" ? "w-24 tabular-nums" : "min-w-40 flex-1")}
                  value={step.value}
                  placeholder={spec.value}
                  onChange={(e) => set(i, { value: e.target.value })}
                />
              )}
              <div className="ml-auto flex items-center">
                <Button variant="ghost" size="icon" className="size-7" disabled={i === 0} onClick={() => move(i, -1)}>
                  <ArrowUp className="size-3.5" />
                </Button>
                <Button variant="ghost" size="icon" className="size-7" disabled={i === steps.length - 1} onClick={() => move(i, 1)}>
                  <ArrowDown className="size-3.5" />
                </Button>
                <Button variant="ghost" size="icon" className="size-7" onClick={() => onChange({ ...journey, steps: steps.filter((_, j) => j !== i) })}>
                  <Trash2 className="size-3.5" />
                </Button>
              </div>
            </div>
          );
        })}
        <div className="flex flex-wrap items-center gap-3">
          <Button variant="ghost" size="sm" className="h-7 text-xs" onClick={add} disabled={steps.length >= 50}>
            <Plus className="mr-1 size-3" />
            Add browser step
          </Button>
          {steps.length > 0 && (
            <label className="flex items-center gap-2 text-xs text-muted-foreground">
              Browsers
              <Input
                className="h-7 w-16 text-xs tabular-nums"
                inputMode="numeric"
                value={String(journey.vus)}
                onChange={(e) => onChange({ ...journey, vus: Math.min(100, Math.max(1, Math.round(num(e.target.value, 1)))) })}
              />
            </label>
          )}
        </div>
      </div>
      {over && (
        <Notice tone="error" className="mt-3">
          At most {maxVus} browsers for this environment. One browser user is a whole browser.
        </Notice>
      )}
      <p className="mt-2 text-xs text-fg-subtle">
        {steps.length === 0
          ? "Add steps to open the target in a real browser while the test runs. The run then reports how long pages took to show (LCP), to respond to input (INP) and how much the layout moved (CLS)."
          : `Each browser repeats these steps for as long as the load lasts${hasRequests ? ", beside the requests above" : " — with no requests, the browsers are the whole test"}. A step that fails ends that pass and is named under Failed checks. The browser can reach the target's host and the hosts listed under Target, and nothing else: a script, font or tracker from any other host does not load. Runs on one load generator.`}
      </p>
    </Panel>
  );
}

function ThresholdEditor({
  rows,
  onChange,
  browser,
}: {
  rows: LoadTestThreshold[];
  onChange: (rows: LoadTestThreshold[]) => void;
  /** a web-vital rule can only be offered when a browser measures it */
  browser: boolean;
}) {
  const offered = (current: LoadTestThresholdMetric): LoadTestThresholdMetric[] =>
    (Object.keys(THRESHOLD_LABEL) as LoadTestThresholdMetric[]).filter((m) => browser || m === current || !VITAL_METRICS.includes(m));
  const set = (i: number, patch: Partial<LoadTestThreshold>) => onChange(rows.map((r, j) => (j === i ? { ...r, ...patch } : r)));
  return (
    <Panel title="Performance goals" meta={rows.length ? `${rows.length} goal${rows.length === 1 ? "" : "s"} — ready when every one is met` : "no goals — nothing is judged"}>
      <div className="space-y-1.5">
        {rows.map((row, i) => (
          <div key={i} className="flex items-center gap-2 text-xs">
            <Select value={row.metric} onValueChange={(v) => set(i, { metric: (v ?? "p95") as LoadTestThresholdMetric })}>
              <SelectTrigger className="h-8 w-48 text-xs">
                <SelectValue>{(v: LoadTestThresholdMetric) => THRESHOLD_LABEL[v]?.label ?? v}</SelectValue>
              </SelectTrigger>
              <SelectContent>
                {offered(row.metric).map((m) => (
                  <SelectItem key={m} value={m} className="text-xs">
                    {THRESHOLD_LABEL[m].label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Select value={row.op} onValueChange={(v) => set(i, { op: (v ?? "<") as LoadTestThreshold["op"] })}>
              <SelectTrigger className="h-8 w-28 text-xs">
                <SelectValue>{(v: string) => (v.startsWith("<") ? "stays below" : "stays above")}</SelectValue>
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="<" className="text-xs">
                  stays below
                </SelectItem>
                <SelectItem value=">" className="text-xs">
                  stays above
                </SelectItem>
              </SelectContent>
            </Select>
            <Input className="h-8 w-24 text-xs tabular-nums" value={row.value} inputMode="decimal" onChange={(e) => set(i, { value: Math.max(0, num(e.target.value)) })} />
            <span className="w-6 text-fg-subtle">{THRESHOLD_LABEL[row.metric].unit}</span>
            <Button variant="ghost" size="icon" className="size-7" onClick={() => onChange(rows.filter((_, j) => j !== i))}>
              <Trash2 className="size-3.5" />
            </Button>
          </div>
        ))}
        <Button variant="ghost" size="sm" className="h-7 text-xs" onClick={() => onChange([...rows, { metric: "p95", op: "<", value: 500 }])}>
          <Plus className="mr-1 size-3" />
          Add goal
        </Button>
      </div>
    </Panel>
  );
}

function VariableEditor({
  definition,
  onChange,
  secretKeys,
  secrets,
  onSecrets,
  mode,
}: {
  definition: LoadTestDefinition;
  onChange: (definition: LoadTestDefinition) => void;
  secretKeys: string[];
  /** pending writes: a string stores it, null removes it */
  secrets: Record<string, string | null>;
  onSecrets: (secrets: Record<string, string | null>) => void;
  mode: LoadTestMode;
}) {
  const [newSecret, setNewSecret] = useState({ key: "", value: "" });
  const rows = definition.variables;
  const set = (i: number, patch: Partial<{ key: string; value: string }>) =>
    onChange({ ...definition, variables: rows.map((r, j) => (j === i ? { ...r, ...patch } : r)) });
  const stored = secretKeys.filter((k) => secrets[k] !== null);
  const pending = Object.entries(secrets).filter(([k, v]) => v !== null && !secretKeys.includes(k));
  return (
    <Panel title="Variables" meta={mode === "builder" ? "use as {{NAME}}" : "read as __ENV.NAME"}>
      <div className="grid gap-4 md:grid-cols-2">
        <div className="space-y-1.5">
          <Label className="text-xs">Plain</Label>
          {rows.map((row, i) => (
            <div key={i} className="flex items-center gap-1.5">
              <Input className="h-8 flex-1 font-mono text-xs" value={row.key} placeholder="NAME" onChange={(e) => set(i, { key: e.target.value })} />
              <Input className="h-8 flex-[2] text-xs" value={row.value} placeholder="value" onChange={(e) => set(i, { value: e.target.value })} />
              <Button variant="ghost" size="icon" className="size-8" onClick={() => onChange({ ...definition, variables: rows.filter((_, j) => j !== i) })}>
                <Trash2 className="size-3.5" />
              </Button>
            </div>
          ))}
          <Button variant="ghost" size="sm" className="h-7 text-xs" onClick={() => onChange({ ...definition, variables: [...rows, { key: "", value: "" }] })}>
            <Plus className="mr-1 size-3" />
            Add variable
          </Button>
        </div>
        <div className="space-y-1.5">
          <Label className="text-xs">Secret — stored in the vault, masked in the run output, never shown again</Label>
          {[...stored, ...pending.map(([k]) => k)].map((key) => (
            <div key={key} className="flex items-center gap-1.5 text-xs">
              <span className="flex-1 truncate font-mono">{key}</span>
              <span className="text-fg-subtle">{secretKeys.includes(key) && secrets[key] === undefined ? "stored" : "will be saved"}</span>
              <Button variant="ghost" size="icon" className="size-8" onClick={() => onSecrets({ ...secrets, [key]: null })}>
                <Trash2 className="size-3.5" />
              </Button>
            </div>
          ))}
          <div className="flex items-center gap-1.5">
            <Input className="h-8 flex-1 font-mono text-xs" value={newSecret.key} placeholder="API_KEY" onChange={(e) => setNewSecret({ ...newSecret, key: e.target.value })} />
            <Input className="h-8 flex-[2] text-xs" type="password" value={newSecret.value} placeholder="value" onChange={(e) => setNewSecret({ ...newSecret, value: e.target.value })} />
            <Button
              variant="outline"
              size="sm"
              className="h-8 text-xs"
              disabled={!/^[A-Za-z_][A-Za-z0-9_]*$/.test(newSecret.key) || !newSecret.value}
              onClick={() => {
                onSecrets({ ...secrets, [newSecret.key]: newSecret.value });
                setNewSecret({ key: "", value: "" });
              }}
            >
              Set
            </Button>
          </div>
        </div>
      </div>
    </Panel>
  );
}

const HOST_NAME = /^[a-z0-9]([a-z0-9.-]*[a-z0-9])?$/;

/**
 * L4, script mode — the other hosts the script calls. A script names any URL it
 * likes, so the load generator is told to refuse every address but the ones
 * behind the base URL and this list.
 */
function ScriptHosts({
  hosts,
  enforced,
  browser,
  onChange,
}: {
  hosts: string[];
  enforced: boolean;
  /** the test drives a browser, which is held to the list whatever the deployment's setting */
  browser: boolean;
  onChange: (hosts: string[]) => void;
}) {
  const [typed, setTyped] = useState("");
  // a pasted URL is what people have in hand; keep its host
  const candidate = (() => {
    const text = typed.trim().toLowerCase();
    if (!text) return "";
    try {
      return /^[a-z][a-z0-9+.-]*:\/\//.test(text) ? new URL(text).hostname : text;
    } catch {
      return text;
    }
  })();
  const valid = HOST_NAME.test(candidate) && !hosts.includes(candidate) && hosts.length < 10;
  const add = () => {
    if (!valid) return;
    onChange([...hosts, candidate]);
    setTyped("");
  };
  return (
    <div className="mt-3 space-y-1.5">
      <Label className="text-xs">Other hosts this test calls</Label>
      <div className="flex flex-wrap items-center gap-1.5">
        {hosts.map((host) => (
          <span key={host} className="inline-flex items-center gap-1 rounded-md bg-elev-3 px-2 py-1 font-mono text-xs text-foreground">
            {host}
            <button type="button" title={`Remove ${host}`} onClick={() => onChange(hosts.filter((h) => h !== host))} className="text-fg-subtle hover:text-foreground">
              <X className="size-3" />
            </button>
          </span>
        ))}
        <Input
          className="h-7 w-56 font-mono text-xs"
          value={typed}
          placeholder="auth.example.com"
          onChange={(e) => setTyped(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              add();
            }
          }}
        />
        <Button variant="outline" size="sm" className="h-7 text-xs" onClick={add} disabled={!valid}>
          Add host
        </Button>
      </div>
      {hosts.map((host) => (
        <TargetApproval key={host} baseUrl={`https://${host}`} />
      ))}
      <p className="text-xs text-fg-subtle">
        {enforced || browser
          ? "The load generator can reach the base URL's host and these, and nothing else — a request or a redirect to any other host fails. Each must be an approved target. The rule is by address: another site served from the same address is reachable too."
          : "This deployment does not restrict which hosts a script calls; the list is not enforced."}
      </p>
    </div>
  );
}

export function TestEditor({
  draft,
  onChange,
  limits,
  secretKeys,
  secrets,
  onSecrets,
}: {
  draft: TestDraft;
  onChange: (draft: TestDraft) => void;
  limits: LoadTestLimitsInfo | undefined;
  secretKeys: string[];
  secrets: Record<string, string | null>;
  onSecrets: (secrets: Record<string, string | null>) => void;
}) {
  const { definition, mode } = draft;
  const setDef = (patch: Partial<LoadTestDefinition>) => onChange({ ...draft, definition: { ...definition, ...patch } });
  const production = definition.environment === "production";
  const cap = production ? limits?.production : limits?.default;

  const [importing, setImporting] = useState(false);
  const journey: LoadTestBrowserJourney = definition.browser ?? { vus: 1, steps: [] };
  const authed = definition.auth.type !== "none";
  // open the disclosure when something in it is already in use, so nothing set is hidden
  const advancedInUse =
    mode === "script" || authed || !!definition.data || journey.steps.length > 0 || definition.variables.length > 0 || secretKeys.length > 0;

  const moveStep = (i: number, delta: number) => {
    const steps = [...definition.steps];
    const [step] = steps.splice(i, 1);
    if (!step) return;
    steps.splice(i + delta, 0, step);
    setDef({ steps });
  };

  return (
    <div className="space-y-3">
      <Panel title="Destination">
        <div className="grid gap-3 md:grid-cols-[minmax(0,1fr)_200px]">
          <div className="space-y-1.5">
            <Label className="text-xs">The app&apos;s address</Label>
            <Input
              className="font-mono text-xs"
              value={definition.target.baseUrl}
              placeholder="https://staging.example.com"
              onChange={(e) => setDef({ target: { ...definition.target, baseUrl: e.target.value.trim() } })}
            />
          </div>
          <div className="space-y-1.5">
            <Label className="text-xs">Environment</Label>
            <Select value={definition.environment} onValueChange={(v) => setDef({ environment: (v ?? "staging") as LoadTestEnvironment })}>
              <SelectTrigger className="text-xs capitalize">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {ENVIRONMENTS.map((env) => (
                  <SelectItem key={env} value={env} className="text-xs capitalize">
                    {env}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        </div>
        {production && cap && (
          <Notice tone="warn" className="mt-3">
            Production tests send real traffic and may affect real users. They are held to {cap.maxVus} visitors, {fmtDuration(cap.maxDurationSeconds)} and{" "}
            {cap.maxRps} requests/s, and each run asks for confirmation.
          </Notice>
        )}
        <TargetApproval baseUrl={definition.target.baseUrl} />
        {(mode === "script" || journey.steps.length > 0) && (
          <ScriptHosts
            hosts={definition.target.extraHosts ?? []}
            browser={mode === "builder" || /['"]k6\/(experimental\/)?browser['"]/.test(draft.script)}
            enforced={limits?.scriptHostAllowlist !== false}
            onChange={(extraHosts) => setDef({ target: { ...definition.target, extraHosts } })}
          />
        )}
        <p className="mt-2 text-xs text-fg-subtle">
          The test machine can reach public addresses. A private one (10.x, 192.168.x, an internal hostname) must first be
          allowed in Settings → Server Egress, and must be reachable from the test machine.
        </p>
      </Panel>

      {mode === "builder" ? (
        <>
          <Panel title="What each visitor does" meta={`${definition.steps.length} step${definition.steps.length === 1 ? "" : "s"}, in order, again and again`}>
            <div className="space-y-2">
              {definition.steps.map((step, i) => (
                <StepCard
                  key={step.id}
                  step={step}
                  index={i}
                  count={definition.steps.length}
                  authed={authed}
                  onChange={(next) => setDef({ steps: definition.steps.map((s, j) => (j === i ? next : s)) })}
                  onMove={(delta) => moveStep(i, delta)}
                  onRemove={() => setDef({ steps: definition.steps.filter((_, j) => j !== i) })}
                />
              ))}
              <Button
                variant="outline"
                size="sm"
                className="h-8 text-xs"
                disabled={definition.steps.length >= 50}
                onClick={() => setDef({ steps: [...definition.steps, blankStep(`Request ${definition.steps.length + 1}`)] })}
              >
                <Plus className="mr-1 size-3.5" />
                Add request
              </Button>
              <Button variant="ghost" size="sm" className="ml-2 h-8 text-xs" disabled={definition.steps.length >= 50} onClick={() => setImporting(true)}>
                <Import className="mr-1 size-3.5" />
                Import a collection
              </Button>
              <p className="pt-1 text-xs text-fg-subtle">
                Generated per use:{" "}
                {GENERATED_VALUES.map((g, i) => (
                  <span key={g.name}>
                    {i > 0 && " · "}
                    <code className="font-mono text-muted-foreground" title={g.hint}>{`{{${g.name}}}`}</code>
                  </span>
                ))}
              </p>
            </div>
          </Panel>
          <LoadEditor
            load={definition.load}
            onChange={(load) => setDef({ load })}
            maxVus={cap?.maxVus ?? Infinity}
            maxSeconds={cap?.maxDurationSeconds ?? Infinity}
          />
          <ThresholdEditor rows={definition.thresholds} onChange={(thresholds) => setDef({ thresholds })} browser={journey.steps.length > 0} />
        </>
      ) : (
        <Panel title="Script" meta="k6 JavaScript">
          <div className="h-[460px] overflow-hidden rounded-md border border-border">
            <Editor
              height="100%"
              defaultLanguage="javascript"
              theme={IBRAHIM_MONACO_THEME}
              beforeMount={defineIbrahimTheme}
              value={draft.script}
              onChange={(next) => onChange({ ...draft, script: next ?? "" })}
              options={{
                minimap: { enabled: false },
                fontSize: 13,
                fontFamily: "var(--font-mono)",
                scrollBeyondLastLine: false,
                padding: { top: 12, bottom: 12 },
                tabSize: 2,
              }}
            />
          </div>
          <p className="mt-2 text-xs text-fg-subtle">
            Runs in an isolated container, never on the API server. The target is <code className="font-mono">__ENV.BASE_URL</code>.
            {cap
              ? ` Before any request is sent the script is inspected: more than ${cap.maxVus} users or ${fmtDuration(cap.maxDurationSeconds)} is refused, and requests are capped at ${cap.maxRps}/s.`
              : ""}
            {cap?.maxBrowserVus
              ? ` A script that imports k6/browser runs in the image that has one, with at most ${cap.maxBrowserVus} browsers, on one load generator.`
              : ""}
          </p>
        </Panel>
      )}

      <AdvancedSection
        title="Advanced setup"
        description="Sign-in, test data, a real browser journey, variables, what to watch — or write the whole test as a script."
        defaultOpen={advancedInUse}
      >
        <div className="space-y-3">
          <div className="flex items-center gap-3">
            <FilterChips
              className="border-b-0 px-0 py-0 sm:px-0"
              value={mode}
              onChange={(next) => onChange({ ...draft, mode: next })}
              options={[
                { value: "builder", label: "Pick requests" },
                { value: "script", label: "Write a script" },
              ]}
            />
            <span className="text-xs text-fg-subtle">
              {mode === "builder" ? "List the requests one visitor makes, in order." : "Write the journey yourself — the script sets its own traffic and goals."}
            </span>
          </div>

          {mode === "builder" && (
            <>
              <AuthPanel definition={definition} onChange={(next) => onChange({ ...draft, definition: next })} />
              <DataPanel data={definition.data} onChange={(data) => setDef({ data })} />
              <BrowserJourneyPanel
                journey={journey}
                onChange={(browser) => setDef({ browser })}
                maxVus={cap?.maxBrowserVus}
                hasRequests={definition.steps.length > 0}
              />
            </>
          )}
          <VariableEditor definition={definition} onChange={(next) => onChange({ ...draft, definition: next })} secretKeys={secretKeys} secrets={secrets} onSecrets={onSecrets} mode={mode} />
          <WatchPanel watch={definition.watch} onChange={(watch) => setDef({ watch })} />
        </div>
      </AdvancedSection>

      {importing && (
        <ImportCollectionDialog
          baseUrl={definition.target.baseUrl}
          room={50 - definition.steps.length}
          onClose={() => setImporting(false)}
          onImport={(result, replace) => {
            const taken = new Set(definition.variables.map((v) => v.key));
            setDef({
              steps: replace ? result.steps : [...definition.steps, ...result.steps],
              ...(result.baseUrl ? { target: { ...definition.target, baseUrl: result.baseUrl } } : {}),
              variables: [...definition.variables, ...result.variables.filter((v) => !taken.has(v.key))],
            });
            setImporting(false);
          }}
        />
      )}
    </div>
  );
}
