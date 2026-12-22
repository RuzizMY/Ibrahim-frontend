"use client";

import { useRef, useState } from "react";
import Editor from "@monaco-editor/react";
import { Play, Loader2, Database } from "lucide-react";
import { JsonViewer } from "@/components/ui/json-viewer";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Input } from "@/components/ui/input";
import { api, isApiError } from "@/lib/api";
import { toast } from "@/components/api/toast";
import { IBRAHIM_MONACO_THEME, defineIbrahimTheme } from "@/lib/monaco-theme";
import { EmptyState, StatusPill } from "@/components/ops";
import { SplitHandle, useVerticalSplit } from "@/components/query/VerticalSplit";

export const defaultConsoleQuery = `{
  "query": { "match_all": {} }
}`;

type EsMethod = "GET" | "POST" | "PUT" | "DELETE";

interface ErrorResult {
  status?: number;
  message: string;
}

function hasTook(data: unknown): data is { took: number } {
  return (
    typeof data === "object" &&
    data !== null &&
    "took" in data &&
    typeof (data as Record<string, unknown>).took === "number"
  );
}

export function EsConsole({
  sourceId,
  defaultEndpoint = "/_search",
  initialQuery = defaultConsoleQuery,
  className,
}: {
  sourceId: string | null;
  defaultEndpoint?: string;
  initialQuery?: string;
  className?: string;
}) {
  const [query, setQuery] = useState(initialQuery);
  const [response, setResponse] = useState<unknown>(null);
  const [errorResult, setErrorResult] = useState<ErrorResult | null>(null);
  const [isRunning, setIsRunning] = useState(false);
  const [method, setMethod] = useState<EsMethod>("GET");
  const [endpoint, setEndpoint] = useState(defaultEndpoint);
  const paneRef = useRef<HTMLDivElement>(null);
  // editor over response; drag the bar between them, the height is remembered
  const split = useVerticalSplit({
    container: paneRef,
    defaultSize: 260,
    minTop: 96,
    storageKey: "ibrahim.es-console.editor-height",
  });

  const handleRun = async () => {
    if (!sourceId || isRunning) return;

    // Build request body from editor content.
    let body: Record<string, unknown> | undefined;
    const raw = query.trim();
    if (raw.length > 0) {
      try {
        body = JSON.parse(raw) as Record<string, unknown>;
      } catch {
        toast.error("Invalid JSON body");
        return;
      }
    }

    const path = endpoint.startsWith("/") ? endpoint : `/${endpoint}`;

    setIsRunning(true);
    setErrorResult(null);
    try {
      const result = await api.query.es.console(sourceId, { method, path, body });
      setResponse(result);
    } catch (err) {
      const message = isApiError(err) ? err.message : "Request failed";
      toast.error(message);
      setResponse(null);
      setErrorResult({ status: isApiError(err) ? err.status : undefined, message });
    } finally {
      setIsRunning(false);
    }
  };

  const handleEditorKeyDown = (e: React.KeyboardEvent) => {
    if ((e.metaKey || e.ctrlKey) && e.key === "Enter") {
      e.preventDefault();
      void handleRun();
    }
  };

  if (!sourceId) {
    return (
      <div className="flex h-full flex-1 items-center justify-center">
        <EmptyState
          icon={<Database />}
          title="No source selected"
          description="Select an Elasticsearch source from the sidebar"
        />
      </div>
    );
  }

  return (
    <div className={`flex flex-col h-full min-h-0 ${className ?? ""}`}>
      {/* Request toolbar */}
      <div className="flex shrink-0 items-center gap-2 border-b border-border px-3 py-2 sm:px-4">
        <Select value={method} onValueChange={(val) => setMethod((val as EsMethod) ?? "GET")}>
          <SelectTrigger className="h-7 w-[92px] text-[11px]">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="GET">GET</SelectItem>
            <SelectItem value="POST">POST</SelectItem>
            <SelectItem value="PUT">PUT</SelectItem>
            <SelectItem value="DELETE">DELETE</SelectItem>
          </SelectContent>
        </Select>
        <Input
          value={endpoint}
          onChange={(e) => setEndpoint(e.target.value)}
          className="h-7 text-[11px]"
          placeholder="/index/_search"
        />
        <button
          type="button"
          onClick={() => void handleRun()}
          disabled={isRunning}
          className="inline-flex h-7 shrink-0 items-center gap-1.5 rounded-md bg-foreground px-2.5 text-[11px] font-medium text-background transition-colors hover:bg-foreground/90 disabled:opacity-50"
        >
          {isRunning ? <Loader2 className="size-3 animate-spin" /> : <Play className="size-3" />}
          Run
        </button>
      </div>

      <div ref={paneRef} className="flex min-h-0 flex-1 flex-col overflow-hidden">
        {/* Editor Pane */}
        <div
          className="flex shrink-0 flex-col"
          style={{ height: split.size }}
          onKeyDown={handleEditorKeyDown}
        >
          <div className="relative min-h-0 flex-1">
            <Editor
              height="100%"
              defaultLanguage="json"
              theme={IBRAHIM_MONACO_THEME}
              beforeMount={defineIbrahimTheme}
              value={query}
              onChange={(val) => setQuery(val || "")}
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

        {/* Response Pane */}
        <div className="flex min-h-0 flex-1 flex-col bg-elev-2">
          <div className="flex h-9 shrink-0 items-center justify-between border-b border-border px-3 text-xs sm:px-4">
            <span className="font-medium text-foreground">Response</span>
            {response !== null && hasTook(response) && (
              <span className="flex items-center gap-2">
                <StatusPill status="ok">200 ok</StatusPill>
                <span className="tabular-nums text-[11px] text-fg-subtle">{response.took}ms</span>
              </span>
            )}
            {errorResult && (
              <StatusPill status="error">{errorResult.status ?? "error"}</StatusPill>
            )}
          </div>
          <div className="flex-1 overflow-auto p-4">
            {errorResult ? (
              <div className="text-xs text-error">
                {errorResult.status != null && (
                  <span className="font-semibold">{errorResult.status} </span>
                )}
                {errorResult.message}
              </div>
            ) : response !== null ? (
              <JsonViewer data={response} />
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
