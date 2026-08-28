"use client";

// Endpoint runner — pick ONE saved request and fire it N times, each iteration
// carrying its own params / body / headers / data variables. Iterations can run
// sequentially or with a concurrency pool (load-style), with optional delay and
// stop-on-failure.

import { useEffect, useMemo, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { useApiCollections, useSendApiRequest } from "@/hooks/api/useApiBuilder";
import { apiCollectionsToUi, toItemAuth } from "@/lib/api-collections-map";
import type { ApiCollection, ApiRequest, KeyValue } from "@/lib/api-collections";
import { METHOD_BG } from "@/lib/api-collections";
import {
  useVarStore,
  buildVarMap,
  resolveVars,
  applyExtractions,
  type VarScope,
} from "@/lib/api-variables";
import { isApiError } from "@/lib/api";
import { cn } from "@/lib/utils";
import {
  Check,
  ChevronRight,
  Copy,
  Download,
  Loader2,
  Play,
  Plus,
  Square,
  Table2,
  Trash2,
  Variable as VariableIcon,
  X,
} from "lucide-react";

// ─── Types ──────────────────────────────────────────────────────────────────

interface Iteration {
  id: string;
  /** Per-iteration data values, usable as {{key}} in url / params / headers / body. */
  vars: KeyValue[];
  params: KeyValue[];
  headers: KeyValue[];
  bodyMode: "none" | "custom";
  body: string;
}

interface IterResult {
  status: "pending" | "running" | "pass" | "fail";
  code?: number;
  ms?: number;
  error?: string;
  body?: string;
  extracted?: { varName: string; scope: VarScope; value: string }[];
}

// ─── Helpers ────────────────────────────────────────────────────────────────

const uid = () => `it-${crypto.randomUUID().slice(0, 8)}`;
const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

function flattenRequests(col: ApiCollection): { req: ApiRequest; folder?: string }[] {
  const out: { req: ApiRequest; folder?: string }[] = [];
  for (const item of col.items) {
    if (item.type === "folder") out.push(...item.requests.map((r) => ({ req: r, folder: item.name })));
    else out.push({ req: item });
  }
  return out;
}

function toResult(res: Record<string, unknown>): { status: number; body: string; ms: number } {
  const hasHttp = typeof res.status === "number";
  const status = hasHttp ? (res.status as number) : 200;
  const rawBody = res.body ?? (hasHttp ? "" : res);
  const body = typeof rawBody === "string" ? rawBody : JSON.stringify(rawBody, null, 2);
  const ms =
    typeof res.elapsedMs === "number"
      ? (res.elapsedMs as number)
      : typeof res.durationMs === "number"
        ? (res.durationMs as number)
        : 0;
  return { status, body, ms };
}

function seedIteration(req: ApiRequest | undefined): Iteration {
  return {
    id: uid(),
    vars: [],
    params: (req?.params ?? []).map((p) => ({ ...p })),
    headers: (req?.headers ?? []).map((h) => ({ ...h })),
    bodyMode: req && req.body.mode !== "none" ? "custom" : "none",
    body: req?.body.content ?? "",
  };
}

function cloneIteration(it: Iteration): Iteration {
  return {
    ...it,
    id: uid(),
    vars: it.vars.map((v) => ({ ...v })),
    params: it.params.map((v) => ({ ...v })),
    headers: it.headers.map((v) => ({ ...v })),
  };
}

/** Parse pasted data: JSON array of objects, or CSV with a header row. */
function parseDataset(raw: string): Record<string, string>[] | null {
  const text = raw.trim();
  if (!text) return null;
  if (text.startsWith("[")) {
    try {
      const json: unknown = JSON.parse(text);
      if (!Array.isArray(json)) return null;
      return json.map((row) => {
        const out: Record<string, string> = {};
        if (row && typeof row === "object") {
          for (const [k, v] of Object.entries(row as Record<string, unknown>)) {
            out[k] = typeof v === "string" ? v : JSON.stringify(v);
          }
        }
        return out;
      });
    } catch {
      return null;
    }
  }
  // CSV
  const lines = text.split(/\r?\n/).filter((l) => l.trim());
  if (lines.length < 2) return null;
  const split = (l: string) => l.split(",").map((c) => c.trim().replace(/^"|"$/g, ""));
  const header = split(lines[0]);
  return lines.slice(1).map((line) => {
    const cells = split(line);
    const out: Record<string, string> = {};
    header.forEach((h, i) => { if (h) out[h] = cells[i] ?? ""; });
    return out;
  });
}

function percentile(values: number[], p: number): number {
  if (!values.length) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const idx = Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1);
  return sorted[Math.max(0, idx)];
}

// ─── Page ───────────────────────────────────────────────────────────────────

export default function ApiRunnerPage() {
  const { data: collectionsPage } = useApiCollections();
  const collections = useMemo(() => apiCollectionsToUi(collectionsPage?.items ?? []), [collectionsPage]);
  const sendM = useSendApiRequest();

  const environments = useVarStore((s) => s.environments);
  const activeEnvId = useVarStore((s) => s.activeEnvId);
  const setActiveEnv = useVarStore((s) => s.setActiveEnv);

  const [colId, setColId] = useState("");
  const activeColId = colId || collections[0]?.id || "";
  const collection = collections.find((c) => c.id === activeColId);
  const entries = useMemo(() => (collection ? flattenRequests(collection) : []), [collection]);

  const [reqId, setReqId] = useState("");
  const activeReqId = reqId || entries[0]?.req.id || "";
  const request = entries.find((e) => e.req.id === activeReqId)?.req;

  const [iterations, setIterations] = useState<Iteration[]>([]);
  const [results, setResults] = useState<Record<string, IterResult>>({});
  const [expanded, setExpanded] = useState<string | null>(null);
  const [running, setRunning] = useState(false);
  const stopRef = useRef(false);

  // Run controls
  const [addCount, setAddCount] = useState(5);
  const [concurrency, setConcurrency] = useState(1);
  const [delayMs, setDelayMs] = useState(0);
  const [stopOnFail, setStopOnFail] = useState(false);
  const [dataOpen, setDataOpen] = useState(false);
  const [dataRaw, setDataRaw] = useState("");
  const [dataError, setDataError] = useState<string | null>(null);

  function selectRequest(id: string) {
    setReqId(id);
    setResults({});
    const req = entries.find((e) => e.req.id === id)?.req;
    setIterations([seedIteration(req)]);
  }

  function selectCollection(id: string) {
    setColId(id);
    setReqId("");
    setResults({});
    setIterations([]);
  }

  // Seed one iteration from the request template as soon as a request resolves.
  useEffect(() => {
    if (!request) return;
    setIterations((prev) => (prev.length ? prev : [seedIteration(request)]));
  }, [request]);

  function patchIteration(id: string, patch: Partial<Iteration>) {
    setIterations((prev) => prev.map((it) => (it.id === id ? { ...it, ...patch } : it)));
  }

  function addIterations(n: number) {
    setIterations((prev) => {
      const base = prev[prev.length - 1] ?? seedIteration(request);
      const next = [...prev];
      for (let i = 0; i < Math.max(1, n); i++) next.push(cloneIteration(base));
      return next;
    });
  }

  function applyDataset() {
    const parsed = parseDataset(dataRaw);
    if (!parsed || !parsed.length) {
      setDataError("Expected a JSON array of objects, or CSV with a header row.");
      return;
    }
    setDataError(null);
    const base = iterations[0] ?? seedIteration(request);
    setIterations(
      parsed.map((row) => ({
        ...cloneIteration(base),
        vars: Object.entries(row).map(([key, value]) => ({ key, value, enabled: true })),
      })),
    );
    setResults({});
    setDataOpen(false);
  }

  // ── Execution ────────────────────────────────────────────────────────────

  async function runIteration(it: Iteration, index: number): Promise<IterResult> {
    if (!request) return { status: "fail", error: "No request selected" };
    const map: Record<string, string> = {
      ...buildVarMap(activeColId),
      $index: String(index),
      $iteration: String(index + 1),
    };
    for (const v of it.vars) if (v.enabled && v.key) map[v.key] = v.value;

    const paramOverrides: Record<string, string> = {};
    const query = it.params
      .filter((p) => p.enabled && p.key)
      .map((p) => {
        const value = resolveVars(p.value, map);
        paramOverrides[p.key] = value;
        return { name: p.key, value, enabled: true };
      });
    const headers = it.headers
      .filter((h) => h.enabled && h.key)
      .map((h) => ({ name: h.key, value: resolveVars(h.value, map), enabled: true }));

    const started = performance.now();
    try {
      const res = (await sendM.mutateAsync({
        id: request.id,
        params: paramOverrides,
        variables: map,
        environmentId: activeEnvId ?? undefined,
        overrides: {
          url: resolveVars(request.url, map),
          headers,
          query,
          body: it.bodyMode === "none" ? undefined : resolveVars(it.body, map),
          auth: toItemAuth(request.auth),
        },
      })) as Record<string, unknown>;
      const out = toResult(res);
      const ms = out.ms || Math.round(performance.now() - started);
      // Extraction writes shared variables — only meaningful when runs are ordered.
      const extracted =
        concurrency === 1 ? applyExtractions(request.postResponse, out.body, activeColId) : [];
      return {
        status: out.status < 400 ? "pass" : "fail",
        code: out.status,
        ms,
        body: out.body,
        extracted,
      };
    } catch (err) {
      return {
        status: "fail",
        ms: Math.round(performance.now() - started),
        error: isApiError(err) ? err.message : "Request failed",
      };
    }
  }

  async function runAll() {
    if (!request || !iterations.length) return;
    stopRef.current = false;
    setRunning(true);
    setResults(Object.fromEntries(iterations.map((it) => [it.id, { status: "pending" as const }])));

    const list = iterations;
    let cursor = 0;
    let failed = false;

    const worker = async () => {
      while (!stopRef.current && !(stopOnFail && failed)) {
        const i = cursor++;
        if (i >= list.length) return;
        const it = list[i];
        setResults((prev) => ({ ...prev, [it.id]: { status: "running" } }));
        const res = await runIteration(it, i);
        if (res.status === "fail") failed = true;
        setResults((prev) => ({ ...prev, [it.id]: res }));
        if (delayMs > 0) await sleep(delayMs);
      }
    };

    const pool = Math.max(1, Math.min(concurrency, list.length));
    await Promise.all(Array.from({ length: pool }, worker));
    setRunning(false);
  }

  function stop() {
    stopRef.current = true;
  }

  function exportResults() {
    const payload = iterations.map((it, i) => ({
      iteration: i + 1,
      vars: Object.fromEntries(it.vars.filter((v) => v.key).map((v) => [v.key, v.value])),
      result: results[it.id] ?? null,
    }));
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${request?.name ?? "run"}-results.json`;
    a.click();
    URL.revokeObjectURL(url);
  }

  // ── Stats ────────────────────────────────────────────────────────────────

  const done = Object.values(results).filter((r) => r.status === "pass" || r.status === "fail");
  const passCount = done.filter((r) => r.status === "pass").length;
  const failCount = done.filter((r) => r.status === "fail").length;
  const times = done.map((r) => r.ms ?? 0).filter((n) => n > 0);
  const avgMs = times.length ? Math.round(times.reduce((a, b) => a + b, 0) / times.length) : 0;

  return (
    <div className="h-full overflow-y-auto bg-background">
      <div className="p-6 space-y-6 max-w-5xl">

        {/* Header */}
        <div className="flex items-start justify-between gap-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2 text-xs text-muted-foreground">
              <Play className="h-3.5 w-3.5 text-primary" />
              <span>Endpoint Runner</span>
            </div>
            <h1 className="text-lg font-semibold">Run one endpoint, many times</h1>
            <p className="text-xs text-muted-foreground">
              Each iteration carries its own params, body, headers and data values. Use{" "}
              <code className="font-mono bg-muted px-1 rounded text-[11px]">{"{{key}}"}</code> anywhere;{" "}
              <code className="font-mono bg-muted px-1 rounded text-[11px]">{"{{$iteration}}"}</code> is the 1-based run number.
            </p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <VariableIcon className="h-3.5 w-3.5 text-primary/60" />
            <Select value={activeEnvId ?? "none"} onValueChange={(v) => setActiveEnv(v === "none" || !v ? null : v)}>
              <SelectTrigger className="h-8 text-xs w-40"><SelectValue placeholder="No environment" /></SelectTrigger>
              <SelectContent>
                <SelectItem value="none" className="text-xs">No environment</SelectItem>
                {environments.map((e) => (
                  <SelectItem key={e.id} value={e.id} className="text-xs">{e.name}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        </div>

        {/* Target endpoint */}
        <Card>
          <CardHeader>
            <div className="flex items-center justify-between gap-3">
              <div className="space-y-1">
                <CardTitle className="text-sm">Endpoint</CardTitle>
                <CardDescription className="text-xs">Pick the request to hammer.</CardDescription>
              </div>
              <div className="flex items-center gap-2">
                <Select value={activeColId} onValueChange={(v) => selectCollection(v ?? "")}>
                  <SelectTrigger className="h-8 text-xs w-48"><SelectValue placeholder="Collection" /></SelectTrigger>
                  <SelectContent>
                    {collections.map((c) => (
                      <SelectItem key={c.id} value={c.id} className="text-xs">{c.name}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <Select value={activeReqId} onValueChange={(v) => selectRequest(v ?? "")}>
                  <SelectTrigger className="h-8 text-xs w-56"><SelectValue placeholder="Request" /></SelectTrigger>
                  <SelectContent>
                    {entries.map(({ req, folder }) => (
                      <SelectItem key={req.id} value={req.id} className="text-xs">
                        {folder ? `${folder} / ${req.name}` : req.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>
          </CardHeader>
          {request && (
            <CardContent>
              <div className="flex items-center gap-2 rounded-md border border-border bg-muted/20 px-3 py-2">
                <Badge variant="outline" className={cn("h-5 text-[10px] font-mono font-bold", METHOD_BG[request.method])}>
                  {request.method}
                </Badge>
                <span className="font-mono text-xs truncate text-muted-foreground">{request.url}</span>
              </div>
            </CardContent>
          )}
        </Card>

        {!request ? (
          <p className="text-xs text-muted-foreground/50 py-10 text-center">Select a request to configure a run.</p>
        ) : (
          <>
            {/* Run config */}
            <Card>
              <CardHeader>
                <CardTitle className="text-sm">Run settings</CardTitle>
              </CardHeader>
              <CardContent className="space-y-4">
                <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
                  <Field label="Add iterations">
                    <div className="flex gap-1.5">
                      <Input
                        type="number"
                        min={1}
                        value={addCount}
                        onChange={(e) => setAddCount(Number(e.target.value) || 1)}
                        className="h-8 text-xs"
                      />
                      <Button size="sm" variant="outline" className="h-8 text-xs gap-1 shrink-0" disabled={running} onClick={() => addIterations(addCount)}>
                        <Plus className="h-3 w-3" /> Add
                      </Button>
                    </div>
                  </Field>
                  <Field label="Concurrency">
                    <Input
                      type="number"
                      min={1}
                      max={50}
                      value={concurrency}
                      onChange={(e) => setConcurrency(Math.max(1, Math.min(50, Number(e.target.value) || 1)))}
                      className="h-8 text-xs"
                    />
                  </Field>
                  <Field label="Delay between (ms)">
                    <Input
                      type="number"
                      min={0}
                      value={delayMs}
                      onChange={(e) => setDelayMs(Math.max(0, Number(e.target.value) || 0))}
                      className="h-8 text-xs"
                    />
                  </Field>
                  <Field label="On failure">
                    <Select value={stopOnFail ? "stop" : "continue"} onValueChange={(v) => setStopOnFail(v === "stop")}>
                      <SelectTrigger className="h-8 text-xs"><SelectValue /></SelectTrigger>
                      <SelectContent>
                        <SelectItem value="continue" className="text-xs">Keep going</SelectItem>
                        <SelectItem value="stop" className="text-xs">Stop run</SelectItem>
                      </SelectContent>
                    </Select>
                  </Field>
                </div>

                {concurrency > 1 && request.postResponse && request.postResponse.length > 0 && (
                  <p className="text-[11px] text-amber-400">
                    Post-response variable extraction is skipped when concurrency &gt; 1 (writes would race).
                  </p>
                )}

                <div className="flex items-center gap-2">
                  <Button size="sm" variant="outline" className="h-8 text-xs gap-1.5" onClick={() => setDataOpen((o) => !o)}>
                    <Table2 className="h-3.5 w-3.5" /> Bulk data
                  </Button>
                  <Button size="sm" variant="outline" className="h-8 text-xs gap-1.5" disabled={running} onClick={() => { setIterations([seedIteration(request)]); setResults({}); }}>
                    Reset iterations
                  </Button>
                  <div className="ml-auto flex items-center gap-2">
                    {done.length > 0 && !running && (
                      <Button size="sm" variant="outline" className="h-8 text-xs gap-1.5" onClick={exportResults}>
                        <Download className="h-3.5 w-3.5" /> Export
                      </Button>
                    )}
                    {running ? (
                      <Button size="sm" variant="outline" className="h-8 text-xs gap-1.5 min-w-[104px]" onClick={stop}>
                        <Square className="h-3.5 w-3.5" /> Stop
                      </Button>
                    ) : (
                      <Button size="sm" className="h-8 text-xs gap-1.5 min-w-[104px]" disabled={!iterations.length} onClick={runAll}>
                        <Play className="h-3.5 w-3.5" /> Run {iterations.length}
                      </Button>
                    )}
                  </div>
                </div>

                {dataOpen && (
                  <div className="rounded-md border border-border/60 bg-muted/10 p-3 space-y-2">
                    <p className="text-[11px] text-muted-foreground">
                      Paste a JSON array of objects or CSV with a header row — one iteration per row, keys become{" "}
                      <code className="font-mono">{"{{key}}"}</code> values.
                    </p>
                    <Textarea
                      value={dataRaw}
                      onChange={(e) => setDataRaw(e.target.value)}
                      placeholder={'[{"userId": "1", "name": "Alice"}, {"userId": "2", "name": "Bob"}]'}
                      className="font-mono text-xs min-h-28"
                    />
                    {dataError && <p className="text-[11px] text-rose-400">{dataError}</p>}
                    <div className="flex justify-end">
                      <Button size="sm" className="h-7 text-xs" onClick={applyDataset}>Generate iterations</Button>
                    </div>
                  </div>
                )}
              </CardContent>
            </Card>

            {/* Iterations */}
            <Card>
              <CardHeader>
                <div className="flex items-center justify-between gap-3">
                  <div className="space-y-1">
                    <CardTitle className="text-sm">Iterations</CardTitle>
                    <CardDescription className="text-xs">Click a row to edit its params, body, headers and data.</CardDescription>
                  </div>
                  {done.length > 0 && (
                    <div className="flex items-center gap-3 text-xs">
                      <span className="flex items-center gap-1.5 text-emerald-400"><Check className="h-3.5 w-3.5" />{passCount}</span>
                      {failCount > 0 && <span className="flex items-center gap-1.5 text-rose-400"><X className="h-3.5 w-3.5" />{failCount}</span>}
                      <span className="text-muted-foreground tabular-nums">avg {avgMs}ms</span>
                      <span className="text-muted-foreground tabular-nums">p95 {percentile(times, 95)}ms</span>
                    </div>
                  )}
                </div>
              </CardHeader>
              <CardContent className="space-y-2">
                {iterations.length === 0 ? (
                  <p className="text-xs text-muted-foreground/50 py-6 text-center">No iterations yet — add some above.</p>
                ) : (
                  <div className="rounded-md border border-border overflow-hidden divide-y divide-border/30">
                    {iterations.map((it, i) => (
                      <IterationRow
                        key={it.id}
                        index={i}
                        iteration={it}
                        result={results[it.id]}
                        expanded={expanded === it.id}
                        disabled={running}
                        onToggle={() => setExpanded((e) => (e === it.id ? null : it.id))}
                        onPatch={(p) => patchIteration(it.id, p)}
                        onDuplicate={() =>
                          setIterations((prev) => [
                            ...prev.slice(0, i + 1),
                            cloneIteration(it),
                            ...prev.slice(i + 1),
                          ])
                        }
                        onDelete={() => setIterations((prev) => prev.filter((x) => x.id !== it.id))}
                      />
                    ))}
                  </div>
                )}
              </CardContent>
            </Card>
          </>
        )}
      </div>
    </div>
  );
}

// ─── Sub-components ─────────────────────────────────────────────────────────

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="space-y-1">
      <p className="text-[10px] font-semibold text-muted-foreground uppercase tracking-wider">{label}</p>
      {children}
    </div>
  );
}

function IterationRow({
  index,
  iteration,
  result,
  expanded,
  disabled,
  onToggle,
  onPatch,
  onDuplicate,
  onDelete,
}: {
  index: number;
  iteration: Iteration;
  result?: IterResult;
  expanded: boolean;
  disabled: boolean;
  onToggle: () => void;
  onPatch: (patch: Partial<Iteration>) => void;
  onDuplicate: () => void;
  onDelete: () => void;
}) {
  const summary = iteration.vars
    .filter((v) => v.enabled && v.key)
    .map((v) => `${v.key}=${v.value}`)
    .join("  ");

  return (
    <div className={cn(result?.status === "running" && "bg-primary/5")}>
      <div className="flex items-center gap-3 px-3 py-2 text-xs">
        <button onClick={onToggle} className="flex items-center gap-2 flex-1 min-w-0 text-left cursor-pointer">
          <ChevronRight className={cn("h-3.5 w-3.5 text-muted-foreground/50 transition-transform shrink-0", expanded && "rotate-90")} />
          <span className="font-mono text-muted-foreground w-8 shrink-0">#{index + 1}</span>
          <span className="truncate font-mono text-muted-foreground/70">{summary || "default values"}</span>
        </button>
        <Button variant="ghost" size="icon" className="h-6 w-6 shrink-0" disabled={disabled} onClick={onDuplicate} title="Duplicate">
          <Copy className="h-3 w-3" />
        </Button>
        <Button variant="ghost" size="icon" className="h-6 w-6 shrink-0" disabled={disabled} onClick={onDelete} title="Delete">
          <Trash2 className="h-3 w-3" />
        </Button>
        <ResultCell result={result} />
      </div>

      {expanded && (
        <div className="px-3 pb-3 pt-1 space-y-3 bg-muted/10 border-t border-border/30">
          <KVEditor
            label="Data values"
            hint="Referenced as {{key}} in url, params, headers and body."
            rows={iteration.vars}
            onChange={(vars) => onPatch({ vars })}
            disabled={disabled}
          />
          <KVEditor
            label="Query params"
            rows={iteration.params}
            onChange={(params) => onPatch({ params })}
            disabled={disabled}
          />
          <KVEditor
            label="Headers"
            rows={iteration.headers}
            onChange={(headers) => onPatch({ headers })}
            disabled={disabled}
          />
          <div className="space-y-1.5">
            <div className="flex items-center gap-2">
              <p className="text-[10px] font-semibold text-muted-foreground uppercase tracking-wider">Body</p>
              <Select value={iteration.bodyMode} onValueChange={(v) => onPatch({ bodyMode: v === "custom" ? "custom" : "none" })}>
                <SelectTrigger className="h-6 text-[11px] w-28"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="none" className="text-xs">No body</SelectItem>
                  <SelectItem value="custom" className="text-xs">Custom</SelectItem>
                </SelectContent>
              </Select>
            </div>
            {iteration.bodyMode === "custom" && (
              <Textarea
                value={iteration.body}
                onChange={(e) => onPatch({ body: e.target.value })}
                disabled={disabled}
                className="font-mono text-xs min-h-24"
                placeholder='{"name": "{{name}}"}'
              />
            )}
          </div>

          {result && (result.body || result.error) && (
            <div className="space-y-1.5">
              <p className="text-[10px] font-semibold text-muted-foreground uppercase tracking-wider">Response</p>
              <pre className="rounded-md border border-border/60 bg-background p-2 text-[11px] font-mono overflow-x-auto max-h-56 overflow-y-auto whitespace-pre-wrap">
                {result.error ?? result.body}
              </pre>
              {result.extracted && result.extracted.length > 0 && (
                <div className="space-y-1">
                  {result.extracted.map((e) => (
                    <div key={e.varName} className="flex items-center gap-2 text-[11px] font-mono">
                      <span className="text-primary">{"{{"}{e.varName}{"}}"}</span>
                      <span className="text-muted-foreground truncate">
                        {e.value.length > 60 ? `${e.value.slice(0, 60)}…` : e.value}
                      </span>
                      <Badge variant="outline" className="h-4 text-[9px] ml-auto shrink-0">{e.scope}</Badge>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function ResultCell({ result }: { result?: IterResult }) {
  if (!result || result.status === "pending") {
    return <span className="w-20 text-right text-muted-foreground/30 shrink-0">—</span>;
  }
  if (result.status === "running") {
    return <Loader2 className="h-3.5 w-3.5 animate-spin text-primary shrink-0" />;
  }
  if (result.status === "fail") {
    return (
      <span className="flex items-center gap-1.5 shrink-0 text-rose-400 w-20 justify-end" title={result.error}>
        <X className="h-3.5 w-3.5" />
        <span className="tabular-nums">{result.code ?? "ERR"}</span>
      </span>
    );
  }
  return (
    <span className="flex items-center gap-2 shrink-0 text-emerald-400">
      <span className="tabular-nums">{result.code}</span>
      <span className="text-muted-foreground/60 tabular-nums w-12 text-right">{result.ms}ms</span>
    </span>
  );
}

function KVEditor({
  label,
  hint,
  rows,
  onChange,
  disabled,
}: {
  label: string;
  hint?: string;
  rows: KeyValue[];
  onChange: (rows: KeyValue[]) => void;
  disabled: boolean;
}) {
  const patch = (i: number, p: Partial<KeyValue>) => onChange(rows.map((r, idx) => (idx === i ? { ...r, ...p } : r)));
  return (
    <div className="space-y-1.5">
      <div className="flex items-center gap-2">
        <p className="text-[10px] font-semibold text-muted-foreground uppercase tracking-wider">{label}</p>
        {hint && <span className="text-[10px] text-muted-foreground/50 font-mono">{hint}</span>}
        <Button
          variant="ghost"
          size="icon"
          className="h-5 w-5 ml-auto"
          disabled={disabled}
          onClick={() => onChange([...rows, { key: "", value: "", enabled: true }])}
        >
          <Plus className="h-3 w-3" />
        </Button>
      </div>
      {rows.length === 0 ? (
        <p className="text-[11px] text-muted-foreground/40">None</p>
      ) : (
        <div className="space-y-1">
          {rows.map((row, i) => (
            <div key={i} className="flex items-center gap-1.5">
              <input
                type="checkbox"
                checked={row.enabled}
                onChange={(e) => patch(i, { enabled: e.target.checked })}
                disabled={disabled}
                className="h-3.5 w-3.5 rounded accent-primary cursor-pointer shrink-0"
              />
              <Input
                value={row.key}
                onChange={(e) => patch(i, { key: e.target.value })}
                disabled={disabled}
                placeholder="key"
                className="h-7 text-xs font-mono w-44"
              />
              <Input
                value={row.value}
                onChange={(e) => patch(i, { value: e.target.value })}
                disabled={disabled}
                placeholder="value"
                className="h-7 text-xs font-mono flex-1"
              />
              <Button
                variant="ghost"
                size="icon"
                className="h-6 w-6 shrink-0"
                disabled={disabled}
                onClick={() => onChange(rows.filter((_, idx) => idx !== i))}
              >
                <X className="h-3 w-3" />
              </Button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
