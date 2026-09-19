"use client";

import { useState } from "react";
import Editor from "@monaco-editor/react";
import { Button } from "@/components/ui/button";
import { Play, Loader2, Database } from "lucide-react";
import { JsonViewer } from "@/components/ui/json-viewer";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Input } from "@/components/ui/input";
import { api, isApiError } from "@/lib/api";
import { toast } from "@/components/api/toast";
import { IBRAHIM_MONACO_THEME, defineIbrahimTheme } from "@/lib/monaco-theme";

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
      <div className="flex h-full items-center justify-center bg-background">
        <div className="flex flex-col items-center gap-3 text-center px-6">
          <div className="flex h-12 w-12 items-center justify-center rounded-full bg-muted">
            <Database className="h-6 w-6 text-muted-foreground" />
          </div>
          <p className="text-sm text-muted-foreground">
            Select an Elasticsearch source from the sidebar
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className={`flex flex-col h-full min-h-0 ${className ?? ""}`}>
      {/* Request toolbar */}
      <div className="p-2 border-b border-border bg-muted/30 flex items-center gap-2 shrink-0">
        <Select value={method} onValueChange={(val) => setMethod((val as EsMethod) ?? "GET")}>
          <SelectTrigger className="w-[100px] h-8 font-mono text-xs">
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
          className="h-8 font-mono text-xs"
          placeholder="/index/_search"
        />
        <Button
          onClick={() => void handleRun()}
          disabled={isRunning}
          className="h-8 shrink-0 bg-emerald-600 hover:bg-emerald-700 text-white"
        >
          {isRunning ? (
            <Loader2 className="mr-2 h-4 w-4 animate-spin" />
          ) : (
            <Play className="mr-2 h-4 w-4" />
          )}
          Run
        </Button>
      </div>

      <div className="flex-1 flex flex-col lg:flex-row overflow-hidden min-h-0">
        {/* Editor Pane */}
        <div
          className="flex-1 flex flex-col border-r border-border border-b lg:border-b-0 min-h-0"
          onKeyDown={handleEditorKeyDown}
        >
          <div className="flex-1 relative">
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
              }}
            />
          </div>
        </div>

        {/* Response Pane */}
        <div className="flex-1 flex flex-col bg-zinc-950 min-h-0">
          <div className="p-2 border-b border-zinc-800 bg-zinc-900 flex items-center justify-between shrink-0">
            <div className="text-xs font-medium text-zinc-400">Response</div>
            {response !== null && hasTook(response) && (
              <div className="flex items-center gap-4 text-xs">
                <span className="text-ok">200 OK</span>
                <span className="text-zinc-400">{response.took}ms</span>
              </div>
            )}
          </div>
          <div className="flex-1 overflow-auto p-4">
            {errorResult ? (
              <div className="text-sm text-destructive font-mono">
                {errorResult.status != null && (
                  <span className="font-semibold">{errorResult.status} </span>
                )}
                {errorResult.message}
              </div>
            ) : response !== null ? (
              <JsonViewer data={response} />
            ) : (
              <div className="h-full flex items-center justify-center text-zinc-600 text-sm">
                Run a query to see the response
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
