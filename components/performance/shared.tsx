"use client";

// K6_TESTING L0 — what every performance screen shares: status tones, number
// formatting, the load presets and the runner picker. One copy, so a run reads
// the same in the list, on the test page and on its own page.
import type {
  LoadProfile,
  LoadTestDefinition,
  LoadTestRunBrief,
  LoadTestRunStatus,
  LoadTestRunner,
  LoadTestStep,
} from "@/lib/api/endpoints/loadtests";
import { StatusPill, type Status } from "@/components/ops";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { cn } from "@/lib/utils";

/**
 * A chosen option has to read as chosen in both themes: a chip inverts to the
 * neutral primary (white on dark, near-black on light); a card gets a solid
 * outline and a ring. A border tint alone was invisible.
 */
export const CHIP_SELECTED =
  "border-primary bg-primary text-primary-foreground hover:bg-primary/90 hover:text-primary-foreground dark:hover:bg-primary/90";
export const CARD_SELECTED = "border-foreground bg-elev-3 ring-2 ring-foreground/20";

const RUN_TONE: Record<LoadTestRunStatus, Status> = {
  queued: "neutral",
  validating: "info",
  starting: "info",
  running: "deploy",
  stopping: "warn",
  completed: "ok",
  threshold_failed: "error",
  failed: "error",
  cancelled: "neutral",
  timeout: "warn",
};

// the outcome in a reader's words: "passed" and "threshold" were the engine's
const RUN_WORD: Record<LoadTestRunStatus, string> = {
  queued: "waiting",
  validating: "preparing",
  starting: "starting",
  running: "running",
  stopping: "stopping",
  completed: "ready",
  threshold_failed: "needs attention",
  failed: "incomplete",
  cancelled: "stopped",
  timeout: "ran too long",
};

export function RunStatusPill({ status, className }: { status: LoadTestRunStatus; className?: string }) {
  return (
    <StatusPill status={RUN_TONE[status] ?? "neutral"} className={cn("w-[112px] justify-center", className)}>
      {RUN_WORD[status] ?? status}
    </StatusPill>
  );
}

export const fmtMs = (value: number | null | undefined): string => {
  if (value == null) return "—";
  if (value >= 1000) return `${(value / 1000).toFixed(2)}s`;
  return `${value >= 100 ? Math.round(value) : value.toFixed(1)}ms`;
};

export const fmtCount = (value: number | null | undefined): string => {
  if (value == null) return "—";
  if (value >= 1_000_000) return `${(value / 1_000_000).toFixed(2)}M`;
  if (value >= 10_000) return `${(value / 1000).toFixed(1)}k`;
  return Math.round(value).toLocaleString();
};

/** A 0..1 share as a percentage; small non-zero values keep their digits instead of rounding to 0. */
export const fmtRate = (value: number | null | undefined): string => {
  if (value == null) return "—";
  const pct = value * 100;
  if (pct === 0) return "0%";
  return `${pct < 1 ? pct.toFixed(2) : pct.toFixed(1)}%`;
};

export const fmtDuration = (seconds: number): string => {
  if (seconds < 60) return `${Math.round(seconds)}s`;
  const m = Math.floor(seconds / 60);
  const s = Math.round(seconds % 60);
  if (m < 60) return s ? `${m}m ${s}s` : `${m}m`;
  return `${Math.floor(m / 60)}h ${m % 60}m`;
};

export const fmtBytes = (bytes: number): string => {
  if (bytes >= 1024 ** 3) return `${(bytes / 1024 ** 3).toFixed(1)} GB`;
  if (bytes >= 1024 ** 2) return `${(bytes / 1024 ** 2).toFixed(1)} MB`;
  if (bytes >= 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${bytes} B`;
};

export const profilePeak = (load: LoadProfile): number => Math.max(load.startVus, ...load.stages.map((s) => s.target));
export const profileSeconds = (load: LoadProfile): number => load.stages.reduce((sum, s) => sum + s.seconds, 0);

/**
 * Roughly how many requests a profile sends: visitor-seconds (the area under
 * the profile) over the time one pass through the steps takes, which is at
 * least its pauses. An upper bound — a slow app answers fewer.
 */
export function estimateRequests(load: LoadProfile, steps: LoadTestStep[]): number {
  let area = 0;
  let prev = load.startVus;
  for (const stage of load.stages) {
    area += ((prev + stage.target) / 2) * stage.seconds;
    prev = stage.target;
  }
  const pass = steps.reduce((sum, s) => sum + Math.max(0.2, s.thinkSeconds), 0) || 1;
  return Math.round((area / pass) * Math.max(1, steps.length));
}

/** "100 visitors for 5m" — the one-line reading of a profile. */
export const describeLoad = (load: LoadProfile): string =>
  `${profilePeak(load)} visitor${profilePeak(load) === 1 ? "" : "s"} for ${fmtDuration(profileSeconds(load))}`;

export type LoadPresetId = "constant" | "ramp" | "spike" | "stress" | "soak";

/**
 * Presets are starting points over ONE shape (a list of stages), not five kinds
 * of test: picking one fills the stages, and the stages stay editable.
 */
export const LOAD_PRESETS: Array<{ id: LoadPresetId; label: string; hint: string; build: (users: number) => LoadProfile }> = [
  {
    id: "constant",
    label: "Normal traffic",
    hint: "A steady number of visitors, like a normal day",
    build: (n) => ({ startVus: n, stages: [{ seconds: 300, target: n }] }),
  },
  {
    id: "ramp",
    label: "Build-up",
    hint: "Visitors arrive gradually, stay, then leave",
    build: (n) => ({
      startVus: 0,
      stages: [
        { seconds: 120, target: n },
        { seconds: 300, target: n },
        { seconds: 60, target: 0 },
      ],
    }),
  },
  {
    id: "spike",
    label: "Sudden spike",
    hint: "A quiet app suddenly gets a rush of visitors",
    build: (n) => {
      const base = Math.max(1, Math.round(n / 10));
      return {
        startVus: base,
        stages: [
          { seconds: 60, target: base },
          { seconds: 10, target: n },
          { seconds: 60, target: n },
          { seconds: 10, target: base },
          { seconds: 60, target: base },
        ],
      };
    },
  },
  {
    id: "stress",
    label: "Find the limit",
    hint: "Add visitors step by step until the app struggles",
    build: (n) => ({
      startVus: 0,
      stages: [0.25, 0.5, 0.75, 1].flatMap((share) => [
        { seconds: 60, target: Math.max(1, Math.round(n * share)) },
        { seconds: 120, target: Math.max(1, Math.round(n * share)) },
      ]),
    }),
  },
  {
    id: "soak",
    label: "Long-term stability",
    hint: "Steady traffic for a long time, to catch slow leaks",
    build: (n) => ({
      startVus: 0,
      stages: [
        { seconds: 60, target: n },
        { seconds: 1500, target: n },
        { seconds: 60, target: 0 },
      ],
    }),
  },
];

let stepSeq = 0;
export const newStepId = (): string => `s${Date.now().toString(36)}${(stepSeq++).toString(36)}`;

export const blankStep = (name = "Request"): LoadTestStep => ({
  id: newStepId(),
  name,
  method: "GET",
  url: "/",
  headers: [],
  query: [],
  body: { mode: "none", content: "", form: [] },
  expectStatus: null,
  thinkSeconds: 1,
  auth: "inherit",
  extract: [],
  assertions: [],
});

/** Values made up per use — the list the server accepts, in the order it reports them. */
export const GENERATED_VALUES: Array<{ name: string; hint: string }> = [
  { name: "$uuid", hint: "a random UUID" },
  { name: "$email", hint: "a unique address @example.com" },
  { name: "$int", hint: "a number below 1,000,000" },
  { name: "$alpha", hint: "8 random letters" },
  { name: "$timestamp", hint: "now, in seconds" },
  { name: "$isoTimestamp", hint: "now, as ISO 8601" },
  { name: "$vu", hint: "this user's number" },
  { name: "$iteration", hint: "this pass's number, across all users" },
];

export const blankDefinition = (baseUrl = ""): LoadTestDefinition => ({
  environment: "staging",
  target: { baseUrl, extraHosts: [] },
  browser: { vus: 1, steps: [] },
  steps: [blankStep("Home")],
  load: { startVus: 10, stages: [{ seconds: 60, target: 10 }] },
  thresholds: [
    { metric: "p95", op: "<", value: 500 },
    { metric: "error_rate", op: "<", value: 1 },
  ],
  variables: [],
  auth: { type: "none" },
  data: null,
  watch: { service: "", appId: null, nodeId: null, serviceId: null },
});

export const STARTER_SCRIPT = `import http from 'k6/http'
import { check, sleep } from 'k6'

export const options = {
  stages: [
    { duration: '30s', target: 10 },
    { duration: '1m', target: 10 },
    { duration: '10s', target: 0 },
  ],
  thresholds: {
    http_req_duration: ['p(95)<500'],
    http_req_failed: ['rate<0.01'],
  },
}

// BASE_URL is the target above; variables and secrets arrive as __ENV.NAME
export default function () {
  const res = http.get(\`\${__ENV.BASE_URL}/\`)
  check(res, { 'status is 200': (r) => r.status === 200 })
  sleep(1)
}
`;

/** The headline of a finished run, or what it is doing now. */
export function runHeadline(run: LoadTestRunBrief): string {
  if (run.summary) {
    return `p95 ${fmtMs(run.summary.latency.p95)} · ${fmtRate(run.summary.failedRate)} errors · ${fmtCount(run.summary.requests)} requests`;
  }
  return run.error ?? "";
}

const PLATFORM = "__platform__";

/** Where a runner is, in one short phrase. */
export const runnerAddress = (r: LoadTestRunner): string =>
  r.kind === "k8s" ? `namespace ${r.namespace ?? ""}` : `${r.host}:${r.port}`;

/**
 * Where the load is generated. The first option is always the platform's own
 * Docker host — it needs no setup, so the picker is never empty.
 */
export function RunnerPicker({
  value,
  onChange,
  runners,
  platformLabel,
  followLabel,
  className,
  disabled,
}: {
  /** null = follow the default */
  value: string | null;
  onChange: (runnerId: string | null) => void;
  runners: LoadTestRunner[];
  platformLabel: string;
  /** what "no explicit choice" resolves to, in words */
  followLabel?: string;
  className?: string;
  disabled?: boolean;
}) {
  const fallback = runners.find((r) => r.isDefault);
  const defaultText = followLabel ?? (fallback ? `Workspace default (${fallback.name})` : platformLabel);
  const labelOf = (id: string): string => (id === PLATFORM ? defaultText : (runners.find((r) => r.id === id)?.name ?? "Removed runner"));
  return (
    <Select value={value ?? PLATFORM} onValueChange={(v) => onChange(!v || v === PLATFORM ? null : v)} disabled={disabled}>
      <SelectTrigger className={cn("h-8 text-xs", className)}>
        <SelectValue>{(v: string) => labelOf(v)}</SelectValue>
      </SelectTrigger>
      <SelectContent>
        <SelectItem value={PLATFORM} className="text-xs">
          {defaultText}
        </SelectItem>
        {runners.map((r) => (
          <SelectItem key={r.id} value={r.id} className="text-xs">
            {r.name}
            <span className="ml-2 text-fg-subtle">{runnerAddress(r)}</span>
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}
