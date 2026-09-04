"use client";

import { useState } from "react";
import {
  AlertTriangle,
  BookOpen,
  Database,
  FileText,
  Loader2,
  Plus,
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
  useAssistantContextSources,
  useAssistantContextDocuments,
  useAssistantContextSearch,
  useAssistantContextStatus,
  useCreateAssistantContextSource,
  useCreateAssistantSkill,
  useArchiveAssistantSkill,
  useAssistantSkills,
  usePublishAssistantSkill,
  useReindexAssistantContext,
  useRemoveAssistantContextSource,
  useRemoveAssistantDocument,
  useRemoveAssistantSkill,
  useSetAssistantDocumentVisibility,
} from "@/hooks/api/useAssistant";
import { isApiError } from "@/lib/api";
import type {
  AssistantContextDocument,
  AssistantContextSourceKind,
  AssistantMemoryTier,
} from "@/lib/api/endpoints/assistant";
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
  const sources = useAssistantContextSources();
  const documents = useAssistantContextDocuments({ limit: 200 });
  const skills = useAssistantSkills({ limit: 50 });
  const reindex = useReindexAssistantContext();
  const createSource = useCreateAssistantContextSource();
  const removeSource = useRemoveAssistantContextSource();
  const createSkill = useCreateAssistantSkill();
  const publishSkill = usePublishAssistantSkill();
  const archiveSkill = useArchiveAssistantSkill();
  const removeSkill = useRemoveAssistantSkill();
  const addDocument = useAddAssistantDocument();
  const removeDocument = useRemoveAssistantDocument();
  const setVisibility = useSetAssistantDocumentVisibility();
  const search = useAssistantContextSearch();

  const [query, setQuery] = useState("");
  const [noteOpen, setNoteOpen] = useState(false);
  const [sourceOpen, setSourceOpen] = useState(false);
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [sourceName, setSourceName] = useState("");
  const [sourceKind, setSourceKind] = useState<AssistantContextSourceKind>("filesystem");
  const [sourceTier, setSourceTier] = useState<AssistantMemoryTier>("semantic");
  const [sourceVisibility, setSourceVisibility] = useState<"internal" | "portal">("internal");
  const [sourcePinned, setSourcePinned] = useState(false);
  const [sourcePriority, setSourcePriority] = useState("0");
  const [sourceStaleDays, setSourceStaleDays] = useState("");
  const [sourceReindexHours, setSourceReindexHours] = useState("");
  const [sourceRoot, setSourceRoot] = useState("");
  const [sourceBucket, setSourceBucket] = useState("");
  const [sourcePrefix, setSourcePrefix] = useState("");
  const [skillOpen, setSkillOpen] = useState(false);
  const [skillTitle, setSkillTitle] = useState("");
  const [skillTrigger, setSkillTrigger] = useState("");
  const [skillSteps, setSkillSteps] = useState("");
  const [skillTools, setSkillTools] = useState("");

  const data = status.data;
  const running = data?.lastRun?.status === "running";
  const error =
    (reindex.error && isApiError(reindex.error) && reindex.error.message) ||
    (createSource.error && isApiError(createSource.error) && createSource.error.message) ||
    (removeSource.error && isApiError(removeSource.error) && removeSource.error.message) ||
    (createSkill.error && isApiError(createSkill.error) && createSkill.error.message) ||
    (publishSkill.error && isApiError(publishSkill.error) && publishSkill.error.message) ||
    (archiveSkill.error && isApiError(archiveSkill.error) && archiveSkill.error.message) ||
    (removeSkill.error && isApiError(removeSkill.error) && removeSkill.error.message) ||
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

  const submitSource = async () => {
    if (!sourceName.trim()) return;
    if (sourceKind === "filesystem" && !sourceRoot.trim()) return;
    if (sourceKind !== "filesystem" && !sourceBucket.trim()) return;
    await createSource.mutateAsync({
      name: sourceName.trim(),
      kind: sourceKind,
      source: sourceKind === "filesystem" ? "repo" : "runbook",
      memoryTier: sourceTier,
      visibility: sourceVisibility,
      pinned: sourcePinned,
      priority: Number(sourcePriority) || 0,
      staleAfterDays: sourceStaleDays.trim() ? Number(sourceStaleDays) : null,
      reindexEveryHours: sourceReindexHours.trim() ? Number(sourceReindexHours) : null,
      config:
        sourceKind === "filesystem"
          ? { root: sourceRoot.trim() }
          : { bucket: sourceBucket.trim(), prefix: sourcePrefix.trim() },
    });
    setSourceName("");
    setSourceRoot("");
    setSourceBucket("");
    setSourcePrefix("");
    setSourceVisibility("internal");
    setSourcePinned(false);
    setSourcePriority("0");
    setSourceStaleDays("");
    setSourceReindexHours("");
    setSourceOpen(false);
  };

  const submitSkill = async () => {
    const steps = skillSteps
      .split("\n")
      .map((line) => line.trim())
      .filter(Boolean)
      .map((line) => ({ title: line }));
    if (!skillTitle.trim() || steps.length === 0) return;
    await createSkill.mutateAsync({
      title: skillTitle.trim(),
      trigger: skillTrigger.trim(),
      steps,
      tools: skillTools
        .split(",")
        .map((tool) => tool.trim())
        .filter(Boolean),
      tags: ["assistant-skill"],
      confidence: 50,
    });
    setSkillTitle("");
    setSkillTrigger("");
    setSkillSteps("");
    setSkillTools("");
    setSkillOpen(false);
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
              This deployment has no legacy env roots. Add DB-managed sources below, or keep{" "}
              <code className="rounded bg-muted px-1">ASSISTANT_DOCS_DIR</code> only as a fallback.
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
        <header className="flex items-center justify-between">
          <h4 className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
            Sources ({sources.data?.items.length ?? data?.sources.length ?? 0})
          </h4>
          <Button size="sm" variant="outline" onClick={() => setSourceOpen((open) => !open)}>
            <Plus className="mr-1 h-3 w-3" />
            {sourceOpen ? "Cancel" : "Add source"}
          </Button>
        </header>

        {sourceOpen && (
          <div className="space-y-2 rounded-md border border-border/60 p-2">
            <Input value={sourceName} placeholder="Source name" onChange={(e) => setSourceName(e.target.value)} />
            <div className="grid grid-cols-2 gap-2">
              <select
                className="h-9 rounded-md border border-input bg-background px-2 text-xs"
                value={sourceKind}
                onChange={(e) => setSourceKind(e.target.value as AssistantContextSourceKind)}
              >
                <option value="filesystem">Filesystem</option>
                <option value="s3">S3</option>
                <option value="r2">R2</option>
                <option value="minio">MinIO</option>
              </select>
              <select
                className="h-9 rounded-md border border-input bg-background px-2 text-xs"
                value={sourceTier}
                onChange={(e) => setSourceTier(e.target.value as AssistantMemoryTier)}
              >
                <option value="semantic">Semantic</option>
                <option value="procedural">Procedural</option>
                <option value="episodic">Episodic</option>
                <option value="working">Working</option>
              </select>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <select
                className="h-9 rounded-md border border-input bg-background px-2 text-xs"
                value={sourceVisibility}
                onChange={(e) => setSourceVisibility(e.target.value as "internal" | "portal")}
              >
                <option value="internal">Internal</option>
                <option value="portal">Portal</option>
              </select>
              <Input value={sourcePriority} type="number" min={-100} max={100} placeholder="priority" onChange={(e) => setSourcePriority(e.target.value)} />
            </div>
            <div className="grid grid-cols-2 gap-2">
              <Input value={sourceStaleDays} type="number" min={1} placeholder="stale after days" onChange={(e) => setSourceStaleDays(e.target.value)} />
              <Input value={sourceReindexHours} type="number" min={1} placeholder="reindex hours" onChange={(e) => setSourceReindexHours(e.target.value)} />
            </div>
            <label className="flex items-center gap-2 text-[11px] text-muted-foreground">
              <input checked={sourcePinned} type="checkbox" onChange={(e) => setSourcePinned(e.target.checked)} />
              Pin this source in retrieval ranking
            </label>
            {sourceKind === "filesystem" ? (
              <Input value={sourceRoot} placeholder="/mounted/docs" onChange={(e) => setSourceRoot(e.target.value)} />
            ) : (
              <div className="grid grid-cols-2 gap-2">
                <Input value={sourceBucket} placeholder="bucket" onChange={(e) => setSourceBucket(e.target.value)} />
                <Input value={sourcePrefix} placeholder="prefix/" onChange={(e) => setSourcePrefix(e.target.value)} />
              </div>
            )}
            <Button
              size="sm"
              disabled={
                createSource.isPending ||
                !sourceName.trim() ||
                (sourceKind === "filesystem" ? !sourceRoot.trim() : !sourceBucket.trim())
              }
              onClick={() => void submitSource()}
            >
              {createSource.isPending && <Loader2 className="mr-1 h-3 w-3 animate-spin" />}
              Save source
            </Button>
          </div>
        )}

        <div className="space-y-1">
          {(sources.data?.items ?? data?.sources ?? []).map((source) => (
            <div key={source.id} className="group flex items-start gap-2 rounded-md border border-border/60 p-2">
              <Database className="mt-0.5 h-3.5 w-3.5 shrink-0 text-muted-foreground" />
              <div className="min-w-0 flex-1">
                <p className="truncate text-xs font-medium">{source.name}</p>
                <p className="truncate text-[11px] text-muted-foreground">
                  {source.kind} · {source.memoryTier} · {source.visibility} · priority {source.priority}
                  {source.pinned ? " · pinned" : ""}
                  {source.staleAfterDays ? ` · stale after ${source.staleAfterDays}d` : ""}
                  {source.reindexEveryHours ? ` · every ${source.reindexEveryHours}h` : ""}
                  {source.kind === "filesystem"
                    ? ` · ${source.config.root ?? ""}`
                    : ` · ${source.config.bucket ?? ""}/${source.config.prefix ?? ""}`}
                </p>
                {source.lastError && <p className="truncate text-[11px] text-amber-500">{source.lastError}</p>}
              </div>
              <Button
                variant="ghost"
                size="icon"
                className="h-6 w-6 opacity-0 group-hover:opacity-100"
                title="Remove source and its indexed documents"
                disabled={removeSource.isPending}
                onClick={() => removeSource.mutate(source.id)}
              >
                <Trash2 className="h-3.5 w-3.5" />
              </Button>
            </div>
          ))}
          {(sources.data?.items.length ?? data?.sources.length ?? 0) === 0 && (
            <div className="rounded-md border border-dashed border-border/60 p-3 text-[11px] text-muted-foreground">
              Add DB-managed sources for mounted docs, S3, R2, or MinIO. Legacy env roots still work as a fallback.
            </div>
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
                <p className="mt-0.5 truncate text-[11px] text-muted-foreground">
                  {chunk.memoryTier ?? "semantic"}
                  {chunk.skillId ? " · skill" : ""}
                  {chunk.pinned ? " · pinned" : ""}
                  {typeof chunk.priority === "number" ? ` · priority ${chunk.priority}` : ""}
                  {chunk.stale ? " · stale" : ""}
                </p>
                <p className="mt-1 line-clamp-3 text-[11px] text-muted-foreground">{chunk.content}</p>
              </div>
            ))}
          </div>
        )}
      </section>

      <section className="space-y-2">
        <header className="flex items-center justify-between">
          <h4 className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
            Skills ({skills.data?.items.length ?? 0})
          </h4>
          <Button size="sm" variant="outline" onClick={() => setSkillOpen((open) => !open)}>
            <Plus className="mr-1 h-3 w-3" />
            {skillOpen ? "Cancel" : "Add skill"}
          </Button>
        </header>

        {skillOpen && (
          <div className="space-y-2 rounded-md border border-border/60 p-2">
            <Input value={skillTitle} placeholder="Skill title" onChange={(e) => setSkillTitle(e.target.value)} />
            <Textarea
              value={skillTrigger}
              rows={2}
              placeholder="When should this playbook be considered?"
              onChange={(e) => setSkillTrigger(e.target.value)}
            />
            <Textarea
              value={skillSteps}
              rows={5}
              placeholder="One step per line"
              onChange={(e) => setSkillSteps(e.target.value)}
            />
            <Input value={skillTools} placeholder="Suggested tools, comma-separated" onChange={(e) => setSkillTools(e.target.value)} />
            <Button
              size="sm"
              disabled={!skillTitle.trim() || !skillSteps.trim() || createSkill.isPending}
              onClick={() => void submitSkill()}
            >
              {createSkill.isPending && <Loader2 className="mr-1 h-3 w-3 animate-spin" />}
              Save draft
            </Button>
          </div>
        )}

        <div className="space-y-1">
          {(skills.data?.items ?? []).map((skill) => (
            <div key={skill.id} className="group flex items-start gap-2 rounded-md border border-border/60 p-2">
              <BookOpen className="mt-0.5 h-3.5 w-3.5 shrink-0 text-muted-foreground" />
              <div className="min-w-0 flex-1">
                <p className="truncate text-xs font-medium">{skill.title}</p>
                <p className="truncate text-[11px] text-muted-foreground">
                  v{skill.version} · {skill.status} · {skill.steps.length} step{skill.steps.length === 1 ? "" : "s"} · {skill.confidence}% confidence · {skill.uses} use{skill.uses === 1 ? "" : "s"}
                </p>
                {skill.trigger && <p className="line-clamp-2 text-[11px] text-muted-foreground">{skill.trigger}</p>}
              </div>
              {skill.status === "draft" && (
                <Button
                  variant="ghost"
                  size="sm"
                  className="h-6 shrink-0 px-2 text-[11px]"
                  disabled={publishSkill.isPending}
                  onClick={() => publishSkill.mutate(skill.id)}
                >
                  publish
                </Button>
              )}
              {skill.status === "published" && (
                <Button
                  variant="ghost"
                  size="sm"
                  className="h-6 shrink-0 px-2 text-[11px]"
                  disabled={archiveSkill.isPending}
                  onClick={() => archiveSkill.mutate(skill.id)}
                >
                  archive
                </Button>
              )}
              <Button
                variant="ghost"
                size="icon"
                className="h-6 w-6 opacity-0 group-hover:opacity-100"
                title="Delete skill"
                disabled={removeSkill.isPending}
                onClick={() => removeSkill.mutate(skill.id)}
              >
                <Trash2 className="h-3.5 w-3.5" />
              </Button>
            </div>
          ))}
          {(skills.data?.items.length ?? 0) === 0 && !skills.isLoading && (
            <div className="rounded-md border border-dashed border-border/60 p-3 text-[11px] text-muted-foreground">
              Draft reusable playbooks here; publishing indexes them as procedural memory.
            </div>
          )}
        </div>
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
function RetrievalBadge({ mode }: { mode: "vector" | "lexical" | "hybrid" | "off" }) {
  const label =
    mode === "hybrid"
      ? "hybrid search"
      : mode === "vector"
        ? "semantic search"
        : mode === "lexical"
          ? "keyword only"
          : "retrieval off";
  return (
    <Badge
      variant="outline"
      className={cn(
        mode === "hybrid" && "border-emerald-500 text-emerald-500",
        mode === "vector" && "border-emerald-500 text-emerald-500",
        mode === "lexical" && "border-amber-500 text-amber-500",
        mode === "off" && "border-border/60 text-muted-foreground",
      )}
    >
      {label}
    </Badge>
  );
}
