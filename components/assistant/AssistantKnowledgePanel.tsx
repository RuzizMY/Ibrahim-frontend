"use client";

import { useState } from "react";
import {
  AlertTriangle,
  BookOpen,
  FileText,
  Loader2,
  RefreshCw,
  Search,
  Globe,
  Trash2,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import {
  useAddAssistantDocument,
  useAssistantContextDocuments,
  useAssistantContextSearch,
  useAssistantContextStatus,
  useReindexAssistantContext,
  useRemoveAssistantDocument,
  useSetAssistantDocumentVisibility,
} from "@/hooks/api/useAssistant";
import { isApiError } from "@/lib/api";
import type { AssistantContextDocument } from "@/lib/api/endpoints/assistant";
import { cn } from "@/lib/utils";

/**
 * PLAN_9 N4 — what the assistant has read.
 *
 * Retrieval is the part of an assistant that fails invisibly: an answer built on
 * nothing looks exactly like an answer built on the right passage. So this panel
 * leads with how retrieval will run (semantic / keyword / off), and gives a search
 * box that runs the *same* retrieval a turn would — the honest way to answer
 * "does it actually know this?".
 */
export function AssistantKnowledgePanel() {
  const status = useAssistantContextStatus();
  const documents = useAssistantContextDocuments({ limit: 200 });
  const reindex = useReindexAssistantContext();
  const addDocument = useAddAssistantDocument();
  const removeDocument = useRemoveAssistantDocument();
  const setVisibility = useSetAssistantDocumentVisibility();
  const search = useAssistantContextSearch();

  const [query, setQuery] = useState("");
  const [noteOpen, setNoteOpen] = useState(false);
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");

  const data = status.data;
  const running = data?.lastRun?.status === "running";
  const error =
    (reindex.error && isApiError(reindex.error) && reindex.error.message) ||
    (addDocument.error && isApiError(addDocument.error) && addDocument.error.message) ||
    null;

  // one row per document, not per chunk: the chunk count is the interesting number
  const byDocument = new Map<string, { doc: AssistantContextDocument; chunks: number; embedded: number }>();
  for (const item of documents.data?.items ?? []) {
    const key = item.path ?? item.id;
    const entry = byDocument.get(key) ?? { doc: item, chunks: 0, embedded: 0 };
    entry.chunks += 1;
    if (item.embedded) entry.embedded += 1;
    // keep the first chunk as the representative — it carries the document title
    if (item.chunkIndex < entry.doc.chunkIndex) entry.doc = item;
    byDocument.set(key, entry);
  }

  const submitNote = async () => {
    if (!title.trim() || !body.trim()) return;
    await addDocument.mutateAsync({ title: title.trim(), content: body, source: "runbook" });
    setTitle("");
    setBody("");
    setNoteOpen(false);
  };

  return (
    <div className="space-y-5 p-4 text-sm">
      <section className="space-y-2">
        <header className="flex items-center justify-between">
          <h4 className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Retrieval</h4>
          {status.isLoading && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
        </header>

        <div className="space-y-2 rounded-md border border-border/60 p-2">
          <div className="flex items-center justify-between gap-2">
            <RetrievalBadge mode={data?.retrieval ?? "off"} />
            <Button size="sm" variant="outline" disabled={running || reindex.isPending} onClick={() => reindex.mutate()}>
              {running || reindex.isPending ? (
                <Loader2 className="mr-1 h-3 w-3 animate-spin" />
              ) : (
                <RefreshCw className="mr-1 h-3 w-3" />
              )}
              {running ? "Indexing…" : "Re-index"}
            </Button>
          </div>
          <p className="text-[11px] text-muted-foreground">
            {data?.totalChunks ?? 0} passages indexed, {data?.embeddedChunks ?? 0} with vectors
            {data?.lastIndexedAt ? ` · updated ${new Date(data.lastIndexedAt).toLocaleString()}` : ""}
          </p>
          {data?.docRoots.length === 0 && (
            <p className="text-[11px] text-muted-foreground">
              This deployment indexes no files from disk — only notes added here. Set{" "}
              <code className="rounded bg-muted px-1">ASSISTANT_DOCS_DIR</code> on the API to index project docs.
            </p>
          )}
          {data?.lastRun?.error && (
            <p className="flex items-start gap-2 text-[11px] text-amber-500">
              <AlertTriangle className="mt-0.5 h-3 w-3 shrink-0" />
              {data.lastRun.error}
            </p>
          )}
          {data?.lastRun?.status === "succeeded" && data.lastRun.report && (
            <p className="text-[11px] text-muted-foreground">
              Last run: {data.lastRun.report.documents} documents · {data.lastRun.report.embedded} embedded ·{" "}
              {data.lastRun.report.unchanged} unchanged · {data.lastRun.report.removed} removed
            </p>
          )}
        </div>
      </section>

      <section className="space-y-2">
        <h4 className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Try a question</h4>
        <div className="flex gap-2">
          <Input
            value={query}
            placeholder="how does dual control work?"
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && query.trim()) search.mutate({ query: query.trim(), limit: 5 });
            }}
          />
          <Button
            variant="outline"
            size="icon"
            disabled={!query.trim() || search.isPending}
            onClick={() => search.mutate({ query: query.trim(), limit: 5 })}
          >
            {search.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Search className="h-4 w-4" />}
          </Button>
        </div>
        {search.data && (
          <div className="space-y-1.5">
            {search.data.degraded && (
              <p className="text-[11px] text-amber-500">Degraded: {search.data.reason ?? "keyword matching only"}</p>
            )}
            {search.data.chunks.length === 0 && (
              <p className="text-[11px] text-muted-foreground">
                Nothing matched — the assistant would answer this without documentation.
              </p>
            )}
            {search.data.chunks.map((chunk) => (
              <div key={chunk.id} className="rounded-md border border-border/60 p-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="truncate text-xs font-medium">{chunk.title}</span>
                  <span className="shrink-0 text-[11px] text-muted-foreground">{chunk.score.toFixed(3)}</span>
                </div>
                <p className="mt-1 line-clamp-3 text-[11px] text-muted-foreground">{chunk.content}</p>
              </div>
            ))}
          </div>
        )}
      </section>

      <section className="space-y-2">
        <header className="flex items-center justify-between">
          <h4 className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
            Documents ({byDocument.size})
          </h4>
          <Button size="sm" variant="outline" onClick={() => setNoteOpen((open) => !open)}>
            {noteOpen ? "Cancel" : "Add note"}
          </Button>
        </header>

        {noteOpen && (
          <div className="space-y-2 rounded-md border border-border/60 p-2">
            <Input value={title} placeholder="Runbook title" onChange={(e) => setTitle(e.target.value)} />
            <Textarea
              value={body}
              rows={6}
              placeholder="Markdown. Headings are used as chunk boundaries, so a heading per procedure retrieves best."
              onChange={(e) => setBody(e.target.value)}
            />
            <Button
              size="sm"
              disabled={!title.trim() || !body.trim() || addDocument.isPending}
              onClick={() => void submitNote()}
            >
              {addDocument.isPending && <Loader2 className="mr-1 h-3 w-3 animate-spin" />}
              Save and index
            </Button>
          </div>
        )}

        <div className="space-y-1">
          {[...byDocument.values()].map(({ doc, chunks, embedded }) => (
            <div key={doc.path ?? doc.id} className="group flex items-start gap-2 rounded-md border border-border/60 p-2">
              <FileText className="mt-0.5 h-3.5 w-3.5 shrink-0 text-muted-foreground" />
              <div className="min-w-0 flex-1">
                <p className="truncate text-xs font-medium">{doc.title}</p>
                <p className="truncate text-[11px] text-muted-foreground">
                  {doc.source} · {chunks} passage{chunks === 1 ? "" : "s"}
                  {embedded < chunks ? ` · ${chunks - embedded} without vectors` : ""}
                  {doc.path && !doc.path.startsWith("note:") ? ` · ${doc.path}` : ""}
                </p>
              </div>
              {(() => {
                // portal visibility lives in the chunk metadata; anything without
                // the marker is internal, which is what every pre-Phase-7 row is
                const isPortal =
                  (doc.metadata as { visibility?: string } | undefined)?.visibility === "portal";
                return (
                  <Button
                    variant="ghost"
                    size="sm"
                    className={`h-6 shrink-0 px-2 text-[11px] ${
                      isPortal ? "text-emerald-500" : "text-muted-foreground opacity-0 group-hover:opacity-100"
                    }`}
                    title={
                      isPortal
                        ? "Visible to customers on the support portal — click to make it internal"
                        : "Internal only — click to publish to the customer portal"
                    }
                    disabled={setVisibility.isPending}
                    onClick={() =>
                      setVisibility.mutate({
                        id: doc.id,
                        visibility: isPortal ? "internal" : "portal",
                      })
                    }
                  >
                    <Globe className="mr-1 h-3 w-3" />
                    {isPortal ? "portal" : "internal"}
                  </Button>
                );
              })()}
              <Button
                variant="ghost"
                size="icon"
                className="h-6 w-6 opacity-0 group-hover:opacity-100"
                title="Remove from the index"
                disabled={removeDocument.isPending}
                onClick={() => removeDocument.mutate(doc.id)}
              >
                <Trash2 className="h-3.5 w-3.5" />
              </Button>
            </div>
          ))}
          {byDocument.size === 0 && !documents.isLoading && (
            <div className="flex flex-col items-center gap-2 rounded-md border border-dashed border-border/60 p-6 text-center">
              <BookOpen className="h-6 w-6 text-muted-foreground" />
              <p className="text-xs font-medium">Nothing indexed yet</p>
              <p className="text-[11px] text-muted-foreground">
                Re-index to pull in project documentation, or add a runbook by hand.
              </p>
            </div>
          )}
        </div>
      </section>

      {error && (
        <p className="flex items-start gap-2 rounded-md border border-destructive/60 bg-destructive/10 p-2 text-xs text-destructive">
          <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          {error}
        </p>
      )}
    </div>
  );
}

/** Semantic / keyword / off — the single fact that explains most retrieval surprises. */
function RetrievalBadge({ mode }: { mode: "vector" | "lexical" | "off" }) {
  const label = mode === "vector" ? "semantic search" : mode === "lexical" ? "keyword only" : "retrieval off";
  return (
    <Badge
      variant="outline"
      className={cn(
        mode === "vector" && "border-emerald-500 text-emerald-500",
        mode === "lexical" && "border-amber-500 text-amber-500",
        mode === "off" && "border-border/60 text-muted-foreground",
      )}
    >
      {label}
    </Badge>
  );
}
