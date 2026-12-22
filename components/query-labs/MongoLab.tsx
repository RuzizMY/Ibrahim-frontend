"use client";

import { useMemo, useRef, useState } from "react";
import Editor from "@monaco-editor/react";
import { Play, Loader2 } from "lucide-react";
import { JsonViewer } from "@/components/ui/json-viewer";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { api, isApiError } from "@/lib/api";
import { useMongoCollections } from "@/hooks/api/useDataSources";
import { toast } from "@/components/api/toast";
import { IBRAHIM_MONACO_THEME, defineIbrahimTheme } from "@/lib/monaco-theme";
import { StatusPill } from "@/components/ops";
import { SplitHandle, useVerticalSplit } from "@/components/query/VerticalSplit";

type MongoMode = "find" | "aggregate";

const SAMPLE: Record<MongoMode, string> = {
  find: `{
  "filter": {},
  "sort": {},
  "limit": 50
}`,
  aggregate: `[
  { "$match": {} },
  { "$limit": 50 }
]`,
};

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

function collectionNames(items: unknown[]): string[] {
  return items
    .map((it) => {
      if (typeof it === "string") return it;
      if (isRecord(it)) return String(it.name ?? it.collection ?? "");
      return String(it);
    })
    .filter(Boolean);
}

/** Read-only Mongo pane: a find or an aggregation against one collection. */
export function MongoLab({ sourceId, className }: { sourceId: string; className?: string }) {
  const { data, isLoading } = useMongoCollections(sourceId, true);
  const collections = useMemo(() => collectionNames(data?.items ?? []), [data]);

  const [picked, setPicked] = useState("");
  // Fall back to the first collection until one is picked, and whenever the
  // pick belongs to a connection that is no longer the open one.
  const collection = collections.includes(picked) ? picked : (collections[0] ?? "");
  const [mode, setMode] = useState<MongoMode>("find");
  const [bodies, setBodies] = useState(SAMPLE);
  const [response, setResponse] = useState<unknown>(null);
  const [error, setError] = useState<string | null>(null);
  const [isRunning, setIsRunning] = useState(false);
  const paneRef = useRef<HTMLDivElement>(null);
  // editor over response; drag the bar between them, the height is remembered
  const split = useVerticalSplit({
    container: paneRef,
    defaultSize: 260,
    minTop: 96,
    storageKey: "ibrahim.query-labs-mongo.editor-height",
  });

  const handleRun = async () => {
    if (isRunning) return;
    if (!collection) {
      toast.error("Pick a collection first");
      return;
    }
    let parsed: unknown;
    try {
      parsed = JSON.parse(bodies[mode].trim() || (mode === "find" ? "{}" : "[]"));
    } catch {
      toast.error("Invalid JSON");
      return;
    }

    setIsRunning(true);
    setError(null);
    try {
      if (mode === "find") {
        if (!isRecord(parsed)) throw new Error("A find takes an object: { filter, projection, sort, limit, skip }");
        const { filter, projection, sort, limit, skip } = parsed;
        setResponse(
          await api.query.mongo.find(sourceId, {
            collection,
            ...(isRecord(filter) ? { filter } : {}),
            ...(isRecord(projection) ? { projection } : {}),
            ...(isRecord(sort) && Object.keys(sort).length > 0 ? { sort } : {}),
            ...(typeof limit === "number" ? { limit } : {}),
            ...(typeof skip === "number" ? { skip } : {}),
          }),
        );
      } else {
        if (!Array.isArray(parsed) || !parsed.every(isRecord)) {
          throw new Error("An aggregation takes an array of stages: [{ $match: … }, …]");
        }
        setResponse(await api.query.mongo.aggregate(sourceId, { collection, pipeline: parsed }));
      }
    } catch (err) {
      const message = isApiError(err) || err instanceof Error ? err.message : "Request failed";
      toast.error(message);
      setResponse(null);
      setError(message);
    } finally {
      setIsRunning(false);
    }
  };

  const meta = isRecord(response) ? response : null;

  return (
    <div className={`flex h-full min-h-0 flex-col ${className ?? ""}`}>
      <div className="flex shrink-0 items-center gap-2 border-b border-border px-3 py-2 sm:px-4">
        <Select value={mode} onValueChange={(v) => setMode((v as MongoMode) ?? "find")}>
          <SelectTrigger className="h-7 w-[110px] text-[11px]">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="find">find</SelectItem>
            <SelectItem value="aggregate">aggregate</SelectItem>
          </SelectContent>
        </Select>
        <Select value={collection} onValueChange={(v) => setPicked(v ?? "")}>
          <SelectTrigger className="h-7 min-w-0 flex-1 text-[11px] sm:max-w-72">
            <SelectValue placeholder={isLoading ? "Loading collections…" : "Choose a collection…"} />
          </SelectTrigger>
          <SelectContent>
            {collections.length === 0 ? (
              <div className="px-2 py-3 text-xs text-muted-foreground">
                {isLoading ? "Loading…" : "No collections found"}
              </div>
            ) : (
              collections.map((c) => (
                <SelectItem key={c} value={c} className="text-xs">
                  {c}
                </SelectItem>
              ))
            )}
          </SelectContent>
        </Select>
        <button
          type="button"
          onClick={() => void handleRun()}
          disabled={isRunning}
          className="ml-auto inline-flex h-7 shrink-0 items-center gap-1.5 rounded-md bg-foreground px-2.5 text-[11px] font-medium text-background transition-colors hover:bg-foreground/90 disabled:opacity-50"
        >
          {isRunning ? <Loader2 className="size-3 animate-spin" /> : <Play className="size-3" />}
          Run
        </button>
      </div>

      <div ref={paneRef} className="flex min-h-0 flex-1 flex-col overflow-hidden">
        <div
          className="flex shrink-0 flex-col"
          style={{ height: split.size }}
          onKeyDown={(e) => {
            if ((e.metaKey || e.ctrlKey) && e.key === "Enter") {
              e.preventDefault();
              void handleRun();
            }
          }}
        >
          <div className="relative min-h-0 flex-1">
            <Editor
              height="100%"
              defaultLanguage="json"
              theme={IBRAHIM_MONACO_THEME}
              beforeMount={defineIbrahimTheme}
              // One model per mode, so switching keeps each draft and its undo stack.
              path={`query-labs-mongo-${mode}.json`}
              value={bodies[mode]}
              onChange={(val) => setBodies((b) => ({ ...b, [mode]: val || "" }))}
              options={{
                minimap: { enabled: false },
                fontSize: 13,
                fontFamily: "var(--font-mono)",
                scrollBeyondLastLine: false,
                padding: { top: 16, bottom: 16 },
                renderLineHighlight: "all",
                automaticLayout: true,
              }}
            />
          </div>
        </div>

        <SplitHandle {...split.handleProps} />

        <div className="flex min-h-0 flex-1 flex-col bg-elev-2">
          <div className="flex h-9 shrink-0 items-center justify-between border-b border-border px-3 text-xs sm:px-4">
            <span className="font-medium text-foreground">Response</span>
            {meta && !error && (
              <span className="flex items-center gap-2">
                <StatusPill status={meta.truncated ? "warn" : "ok"}>
                  {String(meta.count ?? 0)} docs{meta.truncated ? " · truncated" : ""}
                </StatusPill>
                {typeof meta.elapsedMs === "number" && (
                  <span className="tabular-nums text-[11px] text-fg-subtle">{meta.elapsedMs}ms</span>
                )}
              </span>
            )}
            {error && <StatusPill status="error">error</StatusPill>}
          </div>
          <div className="flex-1 overflow-auto p-4">
            {error ? (
              <div className="text-xs text-error">{error}</div>
            ) : response !== null ? (
              <JsonViewer data={meta && "items" in meta ? meta.items : response} />
            ) : (
              <div className="flex h-full items-center justify-center text-[13px] text-fg-subtle">
                Run a query to see the response
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
