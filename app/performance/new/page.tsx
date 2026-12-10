"use client";

// K6_TESTING — "Test an app": a five-step wizard that asks what a person knows
// (what to test, what kind of day, how many visitors, what "fine" means, where
// it is safe) and writes the engine's definition for them. Requests can still be
// imported from a collection, a mock server or the API catalog; scripts, request
// detail, sign-in, test data, browsers and the test machine are all on the saved
// test, under Advanced setup.
import { Suspense, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import {
  ArrowLeft,
  ArrowRight,
  Check,
  Code2,
  FolderInput,
  Globe,
  Library,
  Loader2,
  Play,
  Plus,
  Server,
  Trash2,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Frame, Notice, PageHeader, Panel, confirmAction } from "@/components/ops";
import { AdvancedSection } from "@/components/apps/AdvancedSection";
import { toast } from "@/components/api/toast";
import { cn } from "@/lib/utils";
import { isApiError } from "@/lib/api/errors";
import { useWorkspaceSlug } from "@/lib/auth-store";
import { useCreateLoadTest, useLoadTestLimits, useLoadTestRunners, useRunLoadTest } from "@/hooks/api/useLoadTests";
import { GeneratorsEditor, generatorsProblem } from "@/components/performance/GeneratorsEditor";
import { useApiCollection, useApiCollections, useMockServer, useMockServers } from "@/hooks/api/useApiBuilder";
import { useCatalogApis, useCatalogEndpoints } from "@/hooks/api/useApiCatalog";
import { catalogEndpointsToSteps, collectionToSteps, mockServerToSteps, type CollectionImport } from "@/lib/loadtest-import";
import type { LoadTestEnvironment, LoadTestGeneratorChoice, LoadTestMethod, LoadTestStep, LoadTestThreshold } from "@/lib/api/endpoints/loadtests";
import {
  CARD_SELECTED,
  CHIP_SELECTED,
  LOAD_PRESETS,
  blankDefinition,
  blankStep,
  estimateRequests,
  fmtCount,
  fmtDuration,
  fmtMs,
  profilePeak,
  profileSeconds,
  type LoadPresetId,
} from "@/components/performance/shared";
import { TargetApproval } from "@/components/performance/TargetsPanel";
import { K6_EXAMPLES, ScriptEditor } from "@/components/performance/ScriptEditor";

type Source = "pages" | "collection" | "mock" | "catalog" | "script";

const SOURCES: Array<{ id: Exclude<Source, "script">; label: string; hint: string; icon: typeof FolderInput }> = [
  { id: "pages", label: "Pages of a website or API", hint: "Type the address, then the paths to open", icon: Globe },
  { id: "collection", label: "A saved collection", hint: "Requests you saved under API", icon: FolderInput },
  { id: "mock", label: "A mock server", hint: "Its routes become visits", icon: Server },
  { id: "catalog", label: "The API catalog", hint: "Pick operations off a spec", icon: Library },
];

/** Common pages and API calls — shortcuts that add a row; every row stays editable. */
const SUGGESTED_PAGES: Array<{ label: string; method: LoadTestMethod; path: string }> = [
  { label: "Home page", method: "GET", path: "/" },
  { label: "Sign-in page", method: "GET", path: "/login" },
  { label: "Search", method: "GET", path: "/search?q=test" },
  { label: "Product page", method: "GET", path: "/products/1" },
  { label: "Checkout page", method: "GET", path: "/checkout" },
  { label: "API health", method: "GET", path: "/api/health" },
  { label: "API list", method: "GET", path: "/api/items" },
  { label: "API create", method: "POST", path: "/api/items" },
];

const VISIT_METHODS: LoadTestMethod[] = ["GET", "POST", "PUT", "PATCH", "DELETE"];
const sendsBody = (m: LoadTestMethod) => m === "POST" || m === "PUT" || m === "PATCH";

interface Visit {
  id: string;
  method: LoadTestMethod;
  path: string;
  /** JSON sent by POST / PUT / PATCH */
  body: string;
}

let visitSeq = 0;
const newVisit = (method: LoadTestMethod = "GET", path = "/"): Visit => ({
  id: `v${visitSeq++}`,
  method,
  path,
  body: sendsBody(method) ? '{\n  "name": "load test"\n}' : "",
});

/** "/api/items" → "GET /api/items" — a step name the result can show. */
const visitName = (v: Visit) => `${v.method} ${v.path || "/"}`;

/** The kinds of day a person plans for, each a starting shape over the presets. */
const TRAFFIC_KINDS: Array<{ id: LoadPresetId; label: string; hint: string }> = [
  { id: "constant", label: "A normal day", hint: "The usual number of visitors, steady" },
  { id: "ramp", label: "A launch", hint: "Visitors build up, stay a while, then leave" },
  { id: "spike", label: "A campaign spike", hint: "A quiet app suddenly gets a rush of visitors" },
  { id: "stress", label: "Peak capacity", hint: "Keep adding visitors to find the breaking point" },
  { id: "soak", label: "Long-term stability", hint: "Steady visitors for half an hour, to catch slow leaks" },
];

const INTENT_KIND: Record<string, LoadPresetId> = { launch: "ramp", spike: "spike", limit: "stress", stability: "soak", normal: "constant" };

const VISITOR_PRESETS = [25, 100, 500];

const PLACES: Array<{ id: LoadTestEnvironment; label: string; hint: string; recommended?: boolean }> = [
  { id: "staging", label: "Staging", hint: "A copy of the app for testing — the safest place", recommended: true },
  { id: "development", label: "Development", hint: "A developer's or preview environment" },
  { id: "production", label: "Production", hint: "The live app real customers use" },
  { id: "custom", label: "Somewhere else", hint: "Any other environment you run" },
];

const STEPS = ["What to test", "Kind of traffic", "How many visitors", "What success means", "Review"];


/** A compact single-select list used by every source picker. */
function PickList<T>({
  items,
  picked,
  onPick,
  label,
  empty,
  loading,
}: {
  items: T[];
  picked: string;
  onPick: (id: string) => void;
  label: (t: T) => { id: string; name: string; meta?: string };
  empty: string;
  loading: boolean;
}) {
  return (
    <div className="max-h-56 overflow-y-auto rounded-md border border-border">
      {loading ? (
        <p className="p-3 text-xs text-fg-subtle">Loading…</p>
      ) : items.length === 0 ? (
        <p className="p-3 text-xs text-fg-subtle">{empty}</p>
      ) : (
        items.map((t) => {
          const l = label(t);
          return (
            <button
              key={l.id}
              type="button"
              aria-pressed={picked === l.id}
              onClick={() => onPick(l.id)}
              className={cn(
                "flex h-9 w-full items-center justify-between gap-2 px-3 text-left text-xs transition-colors duration-200 hover:bg-elev-3",
                picked === l.id ? "bg-elev-3 text-foreground" : "text-muted-foreground",
              )}
            >
              <span className="truncate">{l.name}</span>
              {l.meta && <span className="shrink-0 tabular-nums text-fg-subtle">{l.meta}</span>}
            </button>
          );
        })
      )}
    </div>
  );
}

function ImportPreview({ result }: { result: CollectionImport | null }) {
  if (!result) return null;
  return (
    <div className="mt-3 space-y-2">
      <p className="text-xs text-muted-foreground">
        {result.steps.length === 0
          ? "Nothing to import — none of these calls can become a visit."
          : `Each visitor will make ${result.steps.length} request${result.steps.length === 1 ? "" : "s"}${result.baseUrl ? `, at ${result.baseUrl}` : ""}.`}
      </p>
      {result.steps.length > 0 && (
        <ul className="max-h-40 space-y-0.5 overflow-y-auto rounded-md border border-border bg-elev-2 p-2">
          {result.steps.map((s) => (
            <li key={s.id} className="flex items-center gap-2 text-xs">
              <span className="w-12 shrink-0 font-mono text-fg-subtle">{s.method}</span>
              <span className="truncate text-muted-foreground" title={s.url}>
                {s.url}
              </span>
            </li>
          ))}
        </ul>
      )}
      {result.secretNames.length > 0 && (
        <Notice tone="info">
          Secret variables {result.secretNames.join(", ")} were named but not copied — set them under Advanced setup → Authentication once the
          test is saved.
        </Notice>
      )}
      {result.skipped.length > 0 && (
        <details className="text-xs">
          <summary className="cursor-pointer text-fg-subtle hover:text-foreground">{result.skipped.length} skipped</summary>
          <ul className="mt-1 space-y-0.5 pl-1">
            {result.skipped.map((s, i) => (
              <li key={i} className="text-fg-subtle">
                <span className="text-muted-foreground">{s.name}</span> — {s.reason}
              </li>
            ))}
          </ul>
        </details>
      )}
    </div>
  );
}

function Stepper({ step, onJump, reached }: { step: number; onJump: (i: number) => void; reached: number }) {
  return (
    <ol className="flex flex-wrap items-center gap-1.5 text-xs">
      {STEPS.map((label, i) => {
        const done = i < step;
        const on = i === step;
        return (
          <li key={label} className="flex items-center gap-1.5">
            <button
              type="button"
              disabled={i > reached}
              onClick={() => onJump(i)}
              className={cn(
                "inline-flex items-center gap-1.5 rounded-md px-2 py-1 transition-colors duration-200",
                on ? "bg-elev-3 text-foreground" : done ? "text-muted-foreground hover:text-foreground" : "text-fg-subtle",
                i > reached && "cursor-not-allowed opacity-60",
              )}
            >
              <span
                className={cn(
                  "flex size-4 items-center justify-center rounded-full border text-[10px] tabular-nums",
                  done ? "border-primary bg-primary text-primary-foreground" : on ? "border-foreground" : "border-border-strong",
                )}
              >
                {done ? <Check className="size-2.5" /> : i + 1}
              </span>
              {label}
            </button>
            {i < STEPS.length - 1 && <span className="text-fg-subtle">·</span>}
          </li>
        );
      })}
    </ol>
  );
}

function ChoiceCard({
  on,
  onClick,
  title,
  hint,
  badge,
  icon,
}: {
  on: boolean;
  onClick: () => void;
  title: string;
  hint: string;
  badge?: string;
  icon?: React.ReactNode;
}) {
  return (
    <button
      type="button"
      aria-pressed={on}
      onClick={onClick}
      className={cn(
        "flex flex-col gap-1 rounded-lg border p-3 text-left transition-colors duration-200",
        on ? CARD_SELECTED : "border-border bg-elev-2 hover:border-border-strong",
      )}
    >
      <span className="flex items-center gap-2">
        {icon}
        <span className={cn("text-[13px] font-medium", on ? "text-foreground" : "text-muted-foreground")}>{title}</span>
        {on && (
          <span className="flex size-4 items-center justify-center rounded-full bg-primary text-primary-foreground">
            <Check className="size-2.5" />
          </span>
        )}
        {badge && <span className="ml-auto rounded-md border border-ok/15 bg-ok/10 px-1.5 text-[11px] text-ok">{badge}</span>}
      </span>
      <span className="text-xs text-fg-subtle">{hint}</span>
    </button>
  );
}

function GoalRow({
  on,
  onToggle,
  children,
}: {
  on: boolean;
  onToggle: () => void;
  children: React.ReactNode;
}) {
  return (
    <div className={cn("flex flex-wrap items-center gap-2 rounded-lg border p-3 text-[13px]", on ? "border-border-strong bg-elev-2" : "border-border")}>
      <button
        type="button"
        aria-pressed={on}
        onClick={onToggle}
        className={cn(
          "flex size-4 shrink-0 items-center justify-center rounded border",
          on ? "border-primary bg-primary text-primary-foreground" : "border-border-strong",
        )}
      >
        {on && <Check className="size-3" />}
      </button>
      <span className={cn("flex flex-wrap items-center gap-1.5", on ? "text-foreground" : "text-fg-subtle")}>{children}</span>
    </div>
  );
}

function TestAnAppWizard() {
  const slug = useWorkspaceSlug();
  const router = useRouter();
  const params = useSearchParams();
  const create = useCreateLoadTest();
  const run = useRunLoadTest();
  const { data: limits } = useLoadTestLimits();
  const { data: runnerList } = useLoadTestRunners();

  const [step, setStep] = useState(0);
  const [reached, setReached] = useState(0);

  // 1 — what to test
  const [name, setName] = useState("");
  const [baseUrl, setBaseUrl] = useState("");
  const [source, setSource] = useState<Source>("pages");
  const [visits, setVisits] = useState<Visit[]>(() => [newVisit("GET", "/")]);
  const [collectionId, setCollectionId] = useState("");
  const [mockId, setMockId] = useState("");
  const [catalogRef, setCatalogRef] = useState("");
  const [catalogOps, setCatalogOps] = useState<Set<string>>(new Set());
  const [script, setScript] = useState(K6_EXAMPLES[0].code);

  // 2 · 3 — traffic
  const [kind, setKind] = useState<LoadPresetId>(INTENT_KIND[params.get("intent") ?? ""] ?? "constant");
  const [visitors, setVisitors] = useState(100);
  const [custom, setCustom] = useState(false);

  // 4 — goals
  const [speedOn, setSpeedOn] = useState(true);
  const [speedSeconds, setSpeedSeconds] = useState(2);
  const [errorsOn, setErrorsOn] = useState(true);
  const [errorPct, setErrorPct] = useState(1);
  const [checksOn, setChecksOn] = useState(false);
  const [checksPct, setChecksPct] = useState(99);

  // 5 — where
  const [environment, setEnvironment] = useState<LoadTestEnvironment>("staging");
  // where the visitors are simulated from: one machine (null = workspace default), or several by weight
  const [runnerId, setRunnerId] = useState<string | null>(null);
  const [generators, setGenerators] = useState<LoadTestGeneratorChoice[]>([]);

  const collections = useApiCollections({ limit: 100 });
  const collection = useApiCollection(source === "collection" ? collectionId : "");
  const mocks = useMockServers({ limit: 100 });
  const mock = useMockServer(source === "mock" ? mockId : "");
  const catalogApis = useCatalogApis({ limit: 100 });
  const catalogEndpoints = useCatalogEndpoints(source === "catalog" ? catalogRef : "");
  const endpoints = catalogEndpoints.data?.items ?? [];

  useEffect(() => {
    setCatalogOps(new Set(endpoints.map((e) => e.id)));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [catalogRef, catalogEndpoints.data]);

  const preview = useMemo<CollectionImport | null>(() => {
    if (source === "collection" && collection.data) return collectionToSteps(collection.data, baseUrl);
    if (source === "mock" && mock.data) return mockServerToSteps(mock.data, baseUrl);
    if (source === "catalog" && catalogEndpoints.data) {
      const chosen = endpoints.filter((e) => catalogOps.has(e.id));
      const server = chosen.find((e) => e.servers?.length)?.servers[0] ?? endpoints.find((e) => e.servers?.length)?.servers[0] ?? "";
      return catalogEndpointsToSteps(chosen, server, baseUrl);
    }
    return null;
  }, [source, collection.data, mock.data, catalogEndpoints.data, endpoints, catalogOps, baseUrl]);

  const steps = useMemo<LoadTestStep[]>(() => {
    if (source === "pages") {
      return visits
        .filter((v) => v.path.trim())
        .map((v) => {
          const step = { ...blankStep(visitName(v)), method: v.method, url: v.path.trim() };
          if (sendsBody(v.method) && v.body.trim()) {
            step.body = { mode: "json", content: v.body, form: [] };
            step.headers = [{ key: "Content-Type", value: "application/json", enabled: true }];
          }
          return step;
        });
    }
    return preview?.steps ?? [];
  }, [source, visits, preview]);

  const target = (baseUrl.trim() || preview?.baseUrl || "").replace(/\/+$/, "");
  const host = (() => {
    try {
      return new URL(target).host;
    } catch {
      return "";
    }
  })();
  const load = useMemo(() => LOAD_PRESETS.find((p) => p.id === kind)!.build(Math.max(1, visitors)), [kind, visitors]);
  const production = environment === "production";
  const cap = production ? limits?.production : limits?.default;
  const overCap = !!cap && (profilePeak(load) > cap.maxVus || profileSeconds(load) > cap.maxDurationSeconds);
  const readOnly = steps.every((s) => s.method === "GET" || s.method === "HEAD" || s.method === "OPTIONS");

  const thresholds: LoadTestThreshold[] = [
    ...(speedOn ? [{ metric: "p95" as const, op: "<" as const, value: Math.round(speedSeconds * 1000) }] : []),
    ...(errorsOn ? [{ metric: "error_rate" as const, op: "<" as const, value: errorPct }] : []),
    ...(checksOn ? [{ metric: "checks_rate" as const, op: ">" as const, value: checksPct }] : []),
  ];

  const stepProblem = (i: number): string | null => {
    if (i === 0) {
      if (!name.trim()) return "Give the test a name.";
      if (source === "script") return !host ? "Enter the address to test." : script.trim() ? null : "Write a script, or pick an example.";
      if (source === "pages") {
        if (!host) return "Enter the address of the app, like https://staging.example.com.";
        if (steps.length === 0) return "Add at least one page or API path for visitors to open.";
        const bad = visits.find((v) => v.path.trim() && !v.path.trim().startsWith("/") && !/^https?:\/\//.test(v.path.trim()));
        if (bad) return `"${bad.path}" should start with / (a path on the app), like /api/items.`;
        const badJson = visits.find((v) => {
          if (!sendsBody(v.method) || !v.body.trim()) return false;
          try {
            JSON.parse(v.body);
            return false;
          } catch {
            return true;
          }
        });
        if (badJson) return `The data sent by ${visitName(badJson)} is not valid JSON.`;
        return null;
      }
      if ((source === "collection" && !collectionId) || (source === "mock" && !mockId) || (source === "catalog" && !catalogRef))
        return "Pick what to import.";
      if (preview && preview.steps.length === 0) return "Nothing here can be turned into a visit.";
      if (!host) return "Enter the address of the app.";
      return null;
    }
    if (i === 2 && (!Number.isFinite(visitors) || visitors < 1)) return "Enter how many visitors to simulate.";
    if (i === 2 && overCap && cap) return `This is more than ${production ? "production" : "this workspace"} allows: at most ${cap.maxVus} visitors for ${fmtDuration(cap.maxDurationSeconds)}.`;
    return null;
  };
  const maxGenerators = limits?.maxGenerators ?? 5;
  // a browser's measurements cannot be merged across machines, so it runs on one
  const drivesBrowser = source === "script" && /['"]k6\/(experimental\/)?browser['"]/.test(script);
  const generatorProblem =
    generatorsProblem(generators, maxGenerators) ??
    (drivesBrowser && generators.length > 1 ? "A script that drives a browser runs on one machine. Switch to one." : null);
  const problem = stepProblem(step) ?? (step === 4 ? generatorProblem : null);

  const go = (i: number) => {
    setStep(i);
    setReached((r) => Math.max(r, i));
  };

  const save = async (start: boolean) => {
    if (
      start &&
      !production &&
      !(await confirmAction({
        title: `Create ${name.trim() || "this test"} and run it now?`,
        description: `Simulated visitors start sending traffic to ${host || "the app"} (${environment}) as soon as it is saved.`,
        confirmLabel: "Create & run",
      }))
    )
      return;
    const mode = source === "script" ? "script" : "builder";
    const def = blankDefinition(target);
    def.environment = environment;
    def.load = load;
    def.thresholds = thresholds;
    if (mode === "builder") {
      def.steps = steps;
      if (preview && source !== "pages") def.variables = preview.variables;
    }
    let testId: string;
    try {
      const test = await create.mutateAsync({
        name: name.trim(),
        mode,
        definition: def,
        script: mode === "script" ? script : "",
        runnerId,
        generators,
      });
      testId = test.id;
    } catch (err) {
      toast.error(isApiError(err) ? err.message : "Could not save the test");
      return;
    }
    // production asks for the host typed back; that confirmation lives on the test page
    if (!start || production) {
      router.push(`/performance/tests/${testId}`);
      return;
    }
    try {
      const started = await run.mutateAsync({ id: testId });
      router.push(`/performance/runs/${started.id}`);
    } catch (err) {
      toast.error(`Saved, but the test could not start: ${isApiError(err) ? err.message : "unknown error"}`);
      router.push(`/performance/tests/${testId}`);
    }
  };

  const busy = create.isPending || run.isPending;
  const kindLabel = TRAFFIC_KINDS.find((k) => k.id === kind)?.label ?? "";

  return (
    <div className="@container w-full space-y-5 p-3 sm:p-4">
      <PageHeader
        eyebrow={
          <Link href="/performance" className="inline-flex items-center gap-1 hover:text-foreground">
            <ArrowLeft className="size-3" />
            load testing
          </Link>
        }
        title="Test an app"
        description="Five quick questions. We set up the simulated visitors for you — every detail stays editable afterwards."
      />

      <Stepper step={step} reached={reached} onJump={go} />

      <Frame crumbs={[slug, "load testing", STEPS[step].toLowerCase()]}>
        {step === 0 && (
          <>
            <Panel title="Choose what to test">
              <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label>Name</Label>
                  <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="Checkout before Black Friday" autoFocus />
                </div>
                <div className="space-y-1.5">
                  <Label>The app&apos;s address</Label>
                  <Input
                    className="font-mono text-xs"
                    value={baseUrl}
                    onChange={(e) => setBaseUrl(e.target.value)}
                    placeholder="https://staging.example.com"
                  />
                  <p className="text-xs text-fg-subtle">Where the simulated visitors go. An import can fill this in for you.</p>
                </div>
              </div>
              <div className="mt-4 grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-4">
                {SOURCES.map((s) => {
                  const Icon = s.icon;
                  return (
                    <ChoiceCard
                      key={s.id}
                      on={source === s.id}
                      onClick={() => setSource(s.id)}
                      title={s.label}
                      hint={s.hint}
                      icon={<Icon className={cn("size-4", source === s.id ? "text-foreground" : "text-fg-subtle")} />}
                    />
                  );
                })}
              </div>
            </Panel>

            {source === "pages" && (
              <Panel title="Which pages or API paths should each visitor open?" meta="in this order, again and again">
                <ol className="space-y-2">
                  {visits.map((v, i) => {
                    const set = (patch: Partial<Visit>) => setVisits((all) => all.map((x) => (x.id === v.id ? { ...x, ...patch } : x)));
                    return (
                      <li key={v.id} className="rounded-lg border border-border bg-elev-2 p-2">
                        <div className="flex items-center gap-2">
                          <span className="w-5 shrink-0 text-center text-xs tabular-nums text-fg-subtle">{i + 1}</span>
                          <Select
                            value={v.method}
                            onValueChange={(m) => {
                              const method = (m ?? "GET") as LoadTestMethod;
                              set({ method, body: sendsBody(method) ? v.body || newVisit(method).body : "" });
                            }}
                          >
                            <SelectTrigger className="h-8 w-24 font-mono text-xs">
                              <SelectValue />
                            </SelectTrigger>
                            <SelectContent>
                              {VISIT_METHODS.map((m) => (
                                <SelectItem key={m} value={m} className="font-mono text-xs">
                                  {m}
                                </SelectItem>
                              ))}
                            </SelectContent>
                          </Select>
                          <Input
                            className="h-8 min-w-0 flex-1 font-mono text-xs"
                            value={v.path}
                            placeholder="/api/orders?page=1"
                            onChange={(e) => set({ path: e.target.value })}
                          />
                          <Button
                            variant="ghost"
                            size="icon"
                            className="size-8"
                            title="Remove"
                            disabled={visits.length === 1}
                            onClick={() => setVisits((all) => all.filter((x) => x.id !== v.id))}
                          >
                            <Trash2 className="size-3.5" />
                          </Button>
                        </div>
                        {sendsBody(v.method) && (
                          <div className="mt-2 pl-7">
                            <p className="mb-1 text-[11px] text-fg-subtle">
                              Data to send (JSON). Use <code className="font-mono">{"{{$uuid}}"}</code> or{" "}
                              <code className="font-mono">{"{{$email}}"}</code> to make each request unique.
                            </p>
                            <textarea
                              className="min-h-20 w-full rounded-md border border-border bg-background p-2 font-mono text-xs text-foreground outline-none focus-visible:border-border-strong"
                              value={v.body}
                              spellCheck={false}
                              onChange={(e) => set({ body: e.target.value })}
                            />
                          </div>
                        )}
                      </li>
                    );
                  })}
                </ol>
                <div className="mt-2 flex flex-wrap items-center gap-1.5">
                  <Button
                    variant="outline"
                    size="sm"
                    className="h-8 text-xs"
                    disabled={visits.length >= 50}
                    onClick={() => setVisits((all) => [...all, newVisit("GET", "")])}
                  >
                    <Plus className="mr-1 size-3.5" />
                    Add a path
                  </Button>
                  <span className="ml-1 text-xs text-fg-subtle">or add a common one:</span>
                  {SUGGESTED_PAGES.map((p) => {
                    const on = visits.some((v) => v.method === p.method && v.path === p.path);
                    return (
                      <Button
                        key={`${p.method} ${p.path}`}
                        variant="outline"
                        size="sm"
                        aria-pressed={on}
                        className={cn("h-7 text-xs", on && CHIP_SELECTED)}
                        disabled={!on && visits.length >= 50}
                        onClick={() =>
                          setVisits((all) =>
                            on
                              ? all.length > 1
                                ? all.filter((v) => !(v.method === p.method && v.path === p.path))
                                : all
                              : // an empty starter row is replaced rather than kept beside the shortcut
                                [...all.filter((v) => v.path.trim() !== ""), newVisit(p.method, p.path)],
                          )
                        }
                      >
                        {on && <Check className="mr-1 size-3" />}
                        {p.label}
                      </Button>
                    );
                  })}
                </div>
                <p className="mt-2 text-xs text-fg-subtle">
                  A path is added to the app&apos;s address: <span className="font-mono">{(target || "https://your-app") + (visits[0]?.path || "/")}</span>.
                  Headers, sign-in and checks on the response are on the saved test, under Advanced setup.
                </p>
              </Panel>
            )}

            {source === "collection" && (
              <Panel title="Pick a collection">
                <PickList
                  items={collections.data?.items ?? []}
                  picked={collectionId}
                  onPick={setCollectionId}
                  label={(c) => ({ id: c.id, name: c.name })}
                  empty="No saved collections yet. Build one under API → Runner."
                  loading={collections.isLoading}
                />
                {collectionId && collection.isLoading ? (
                  <p className="mt-2 text-xs text-fg-subtle">Reading the collection…</p>
                ) : (
                  <ImportPreview result={preview} />
                )}
              </Panel>
            )}

            {source === "mock" && (
              <Panel title="Pick a mock server">
                <PickList
                  items={mocks.data?.items ?? []}
                  picked={mockId}
                  onPick={setMockId}
                  label={(m) => ({ id: m.id, name: m.name, meta: `${m.routes?.length ?? 0} routes` })}
                  empty="No mock servers yet. Create one under API → Mock."
                  loading={mocks.isLoading}
                />
                {mockId && mock.isLoading ? <p className="mt-2 text-xs text-fg-subtle">Reading the mock server…</p> : <ImportPreview result={preview} />}
              </Panel>
            )}

            {source === "catalog" && (
              <Panel title="Pick an API">
                <div className="space-y-3">
                  <PickList
                    items={catalogApis.data?.items ?? []}
                    picked={catalogRef}
                    onPick={setCatalogRef}
                    label={(a) => ({ id: a.slug, name: a.name })}
                    empty="Nothing in the catalog yet. Import a spec under API Catalog."
                    loading={catalogApis.isLoading}
                  />
                  {catalogRef && catalogEndpoints.isLoading ? (
                    <p className="text-xs text-fg-subtle">Reading the operations…</p>
                  ) : catalogRef && endpoints.length > 0 ? (
                    <>
                      <div className="flex items-center justify-between">
                        <span className="text-xs text-fg-subtle">
                          {catalogOps.size} of {endpoints.length} operations selected
                        </span>
                        <div className="flex gap-1.5">
                          <Button variant="ghost" size="sm" className="h-7 text-xs" onClick={() => setCatalogOps(new Set(endpoints.map((e) => e.id)))}>
                            Select all
                          </Button>
                          <Button variant="ghost" size="sm" className="h-7 text-xs" onClick={() => setCatalogOps(new Set())}>
                            Clear
                          </Button>
                        </div>
                      </div>
                      <ul className="max-h-56 divide-y divide-border overflow-y-auto rounded-md border border-border">
                        {endpoints.map((e) => {
                          const on = catalogOps.has(e.id);
                          return (
                            <li key={e.id}>
                              <button
                                type="button"
                                aria-pressed={on}
                                onClick={() =>
                                  setCatalogOps((prev) => {
                                    const next = new Set(prev);
                                    if (next.has(e.id)) next.delete(e.id);
                                    else next.add(e.id);
                                    return next;
                                  })
                                }
                                className={cn(
                                  "flex w-full items-center gap-2.5 px-3 py-2 text-left text-xs transition-colors duration-200 hover:bg-elev-3",
                                  on ? "text-foreground" : "text-muted-foreground",
                                )}
                              >
                                <span
                                  className={cn(
                                    "flex size-4 shrink-0 items-center justify-center rounded border",
                                    on ? "border-primary bg-primary text-primary-foreground" : "border-border-strong",
                                  )}
                                >
                                  {on && <Check className="size-3" />}
                                </span>
                                <span className="w-12 shrink-0 font-mono text-fg-subtle">{e.method}</span>
                                <span className="truncate" title={e.summary ?? e.path}>
                                  {e.summary || e.path}
                                </span>
                              </button>
                            </li>
                          );
                        })}
                      </ul>
                      <ImportPreview result={preview} />
                    </>
                  ) : (
                    catalogRef && <p className="text-xs text-fg-subtle">This spec has no operations.</p>
                  )}
                </div>
              </Panel>
            )}

            {source === "script" && (
              <Panel title="Your script" meta="k6 JavaScript">
                <ScriptEditor value={script} onChange={setScript} height={420} />
              </Panel>
            )}

            <AdvancedSection
              title="Advanced setup"
              description="Write the visitor journey as a k6 script instead of picking pages."
              defaultOpen={source === "script"}
            >
              <div className="flex flex-wrap items-center gap-3">
                <Button
                  variant="outline"
                  size="sm"
                  aria-pressed={source === "script"}
                  className={cn(source === "script" && CHIP_SELECTED)}
                  onClick={() => setSource(source === "script" ? "pages" : "script")}
                >
                  <Code2 className="mr-1.5 size-3.5" />
                  {source === "script" ? "Writing a script — switch back" : "Write a script"}
                </Button>
                <span className="text-xs text-fg-subtle">
                  Write the journey in k6 JavaScript, starting from an example. A script sets its own traffic and goals, so the next
                  three steps are skipped.
                </span>
              </div>
            </AdvancedSection>
          </>
        )}

        {step === 1 && (
          <Panel title="What kind of traffic do you want to simulate?">
            <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
              {TRAFFIC_KINDS.map((k) => {
                const shape = LOAD_PRESETS.find((p) => p.id === k.id)!.build(Math.max(1, visitors));
                return (
                  <ChoiceCard
                    key={k.id}
                    on={kind === k.id}
                    onClick={() => setKind(k.id)}
                    title={k.label}
                    hint={`${k.hint} · about ${fmtDuration(profileSeconds(shape))}`}
                  />
                );
              })}
            </div>
          </Panel>
        )}

        {step === 2 && (
          <Panel title="How many visitors do you expect at the busiest moment?">
            <p className="mb-3 text-xs text-muted-foreground">
              A <span className="text-foreground">simulated visitor</span> is a pretend person who opens your pages one after another,
              pausing about a second between them, again and again for the whole test. 100 simulated visitors behave roughly like
              100 people using the app at the same moment.
            </p>
            <div className="flex flex-wrap items-center gap-1.5">
              {VISITOR_PRESETS.map((n) => (
                <Button
                  key={n}
                  variant="outline"
                  size="sm"
                  aria-pressed={!custom && visitors === n}
                  className={cn("h-8 min-w-16 text-xs tabular-nums", !custom && visitors === n && CHIP_SELECTED)}
                  onClick={() => {
                    setCustom(false);
                    setVisitors(n);
                  }}
                >
                  {n}
                </Button>
              ))}
              <Button
                variant="outline"
                size="sm"
                aria-pressed={custom}
                className={cn("h-8 text-xs", custom && CHIP_SELECTED)}
                onClick={() => setCustom(true)}
              >
                Custom
              </Button>
              {custom && (
                <Input
                  className="h-8 w-28 text-xs tabular-nums"
                  inputMode="numeric"
                  value={visitors}
                  autoFocus
                  onChange={(e) => setVisitors(Math.max(0, Math.round(Number(e.target.value) || 0)))}
                />
              )}
            </div>
            {cap && (
              <p className="mt-2 text-xs text-fg-subtle">
                {production ? "Production" : "This workspace"} allows up to {cap.maxVus} visitors for {fmtDuration(cap.maxDurationSeconds)}.
              </p>
            )}
          </Panel>
        )}

        {step === 3 && (
          <Panel title="What does success look like?" meta={thresholds.length ? `${thresholds.length} goal${thresholds.length === 1 ? "" : "s"}` : "no goals — nothing will be judged"}>
            <div className="space-y-2">
              <GoalRow on={speedOn} onToggle={() => setSpeedOn(!speedOn)}>
                Pages respond within
                <Input
                  className="h-7 w-16 text-xs tabular-nums"
                  inputMode="decimal"
                  value={speedSeconds}
                  disabled={!speedOn}
                  onChange={(e) => setSpeedSeconds(Math.max(0.05, Number(e.target.value) || 0))}
                />
                seconds for 95 out of every 100 requests
              </GoalRow>
              <GoalRow on={errorsOn} onToggle={() => setErrorsOn(!errorsOn)}>
                Less than
                <Input
                  className="h-7 w-16 text-xs tabular-nums"
                  inputMode="decimal"
                  value={errorPct}
                  disabled={!errorsOn}
                  onChange={(e) => setErrorPct(Math.max(0, Number(e.target.value) || 0))}
                />
                % of requests fail
              </GoalRow>
              <GoalRow on={checksOn} onToggle={() => setChecksOn(!checksOn)}>
                Visitors get the page they asked for at least
                <Input
                  className="h-7 w-16 text-xs tabular-nums"
                  inputMode="decimal"
                  value={checksPct}
                  disabled={!checksOn}
                  onChange={(e) => setChecksPct(Math.min(100, Math.max(0, Number(e.target.value) || 0)))}
                />
                % of the time
              </GoalRow>
            </div>
            <p className="mt-2 text-xs text-fg-subtle">
              A result is &ldquo;Ready&rdquo; when every goal is met. More goals — response times for single pages, page-paint timings
              in a real browser — are on the saved test.
            </p>
          </Panel>
        )}

        {step === 4 && (
          <>
            <Panel title="Where is it safe to send this traffic?">
              <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
                {PLACES.map((p) => (
                  <ChoiceCard
                    key={p.id}
                    on={environment === p.id}
                    onClick={() => setEnvironment(p.id)}
                    title={p.label}
                    hint={p.hint}
                    badge={p.recommended ? "recommended" : undefined}
                  />
                ))}
              </div>
              {target && <TargetApproval baseUrl={target} />}
            </Panel>

            <Panel
              title="Where the traffic comes from"
              meta={generators.length > 0 ? `${generators.length} traffic sources, sharing the visitors` : "one machine"}
            >
              <GeneratorsEditor
                runnerId={runnerId}
                onRunner={setRunnerId}
                generators={generators}
                onGenerators={setGenerators}
                runners={runnerList?.items ?? []}
                platformLabel={runnerList?.platform.label ?? "Platform Docker host"}
                max={maxGenerators}
              />
              <p className="mt-2 text-xs text-fg-subtle">
                One machine is enough for most tests. Use several when one cannot send enough traffic on its own, or to send it from
                different places — each takes a share of the visitors by its weight. Add machines under{" "}
                <Link href="/performance/sources" className="underline underline-offset-2">
                  Advanced → Where traffic comes from
                </Link>
                .
              </p>
            </Panel>

            <Panel title="Before you start">
              <ul className="space-y-2 text-[13px]">
                <li className="flex gap-2">
                  <Check className="mt-0.5 size-4 shrink-0 text-fg-subtle" />
                  <span>
                    This test sends traffic to <span className="font-mono text-foreground">{host || "—"}</span> ({environment}).
                  </span>
                </li>
                {source === "script" ? (
                  <li className="flex gap-2">
                    <Check className="mt-0.5 size-4 shrink-0 text-fg-subtle" />
                    <span>
                      The script decides how many visitors, for how long, and its goals
                      {(() => {
                        const vus = /\bvus:\s*(\d+)/.exec(script)?.[1];
                        const duration = /\bduration:\s*'([^']+)'/.exec(script)?.[1];
                        return vus || duration ? ` (${[vus && `${vus} visitors`, duration && `for ${duration}`].filter(Boolean).join(" ")})` : "";
                      })()}
                      . Before any request is sent it is checked against the workspace limits.
                    </span>
                  </li>
                ) : (
                  <>
                    <li className="flex gap-2">
                      <Check className="mt-0.5 size-4 shrink-0 text-fg-subtle" />
                      <span>
                        {kindLabel}: up to <span className="text-foreground tabular-nums">{fmtCount(profilePeak(load))}</span> simulated
                        visitors for <span className="text-foreground">{fmtDuration(profileSeconds(load))}</span>, each opening{" "}
                        {steps.length} page{steps.length === 1 ? "" : "s"} or API path{steps.length === 1 ? "" : "s"} — roughly up to{" "}
                        {fmtCount(estimateRequests(load, steps))} requests in total.
                      </span>
                    </li>
                    <li className="flex gap-2">
                      <Check className="mt-0.5 size-4 shrink-0 text-fg-subtle" />
                      <span>
                        {thresholds.length === 0
                          ? "No goals are set, so the result will not say whether it coped."
                          : `It is ready if ${[
                              speedOn ? `95 of 100 requests answer within ${fmtMs(speedSeconds * 1000)}` : null,
                              errorsOn ? `fewer than ${errorPct}% fail` : null,
                              checksOn ? `at least ${checksPct}% get the right page` : null,
                            ]
                              .filter(Boolean)
                              .join(", and ")}.`}
                      </span>
                    </li>
                    <li className="flex gap-2">
                      <Check className="mt-0.5 size-4 shrink-0 text-fg-subtle" />
                      <span>
                        {readOnly
                          ? "Visitors only read pages — no data will be changed."
                          : "Some visits send data (forms or API writes), so test records may be created — use a destination where that is fine."}
                      </span>
                    </li>
                  </>
                )}
              </ul>
              {production && (
                <Notice tone="warn" className="mt-3">
                  This may affect real users: they share the app&apos;s capacity while the test runs.
                  {limits ? ` Production tests are held to ${limits.production.maxVus} visitors, ${fmtDuration(limits.production.maxDurationSeconds)} and ${limits.production.maxRps} requests a second.` : ""}{" "}
                  You will be asked to type the address to confirm before it starts.
                </Notice>
              )}
              {overCap && cap && (
                <Notice tone="error" className="mt-3">
                  Too much for {production ? "production" : "this workspace"}: at most {cap.maxVus} visitors for {fmtDuration(cap.maxDurationSeconds)}. Go back and lower the visitors.
                </Notice>
              )}
            </Panel>
          </>
        )}
      </Frame>

      <div className="flex flex-wrap items-center gap-2">
        {step > 0 && (
          <Button variant="outline" onClick={() => go(source === "script" && step === 4 ? 0 : step - 1)} disabled={busy}>
            <ArrowLeft className="mr-1.5 size-4" />
            Back
          </Button>
        )}
        {problem && <span className="text-xs text-warn">{problem}</span>}
        <div className="ml-auto flex items-center gap-2">
          {step < 4 ? (
            <Button onClick={() => go(source === "script" && step === 0 ? 4 : step + 1)} disabled={!!problem}>
              Next
              <ArrowRight className="ml-1.5 size-4" />
            </Button>
          ) : (
            <>
              <Button variant="outline" onClick={() => void save(false)} disabled={busy || overCap || !!generatorProblem}>
                Save without starting
              </Button>
              <Button onClick={() => void save(true)} disabled={busy || overCap || !host || !!generatorProblem} className="cta">
                {busy ? <Loader2 className="mr-1.5 size-4 animate-spin" /> : <Play className="mr-1.5 size-4" />}
                {production ? "Save and confirm" : "Start test"}
              </Button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}

export default function TestAnAppPage() {
  return (
    <Suspense fallback={<p className="p-6 text-xs text-fg-subtle">Loading…</p>}>
      <TestAnAppWizard />
    </Suspense>
  );
}
