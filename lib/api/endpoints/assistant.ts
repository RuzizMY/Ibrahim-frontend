// PLAN_9 — local LLM operations assistant: sessions, messages, workspace settings.
//
// The assistant's model is an ordinary model-registry row (`source.kind === "provider"`);
// there is no assistant-side endpoint or credential field, by design.
import { get, post, patch, put, del, requestStream } from "../client";

export type AssistantRole = "user" | "assistant" | "tool" | "system";

export type AssistantToolRisk = "read" | "draft" | "write" | "dangerous";

export type AssistantMode =
  | "ops"
  | "logs"
  | "metrics"
  | "traces"
  | "datasource"
  | "model_registry"
  | "incident"
  | "analysis"
  | "workflow_builder"
  | "dashboard_builder";

export type AssistantScopeKind =
  | "global"
  | "application"
  | "cluster"
  | "alert"
  | "service"
  | "page"
  | "model"
  | "datasource"
  | "trace"
  | "log"
  | "workflow"
  // Wave 1 (docs/AI_ASSISTANT_TOOLS.md §10.1) — one Fleet Agent host, from /infrastructure
  | "node"
  // Wave 5 — one Cloudflare zone, from /cloudflare/[zoneId]
  | "cloudflare_zone"
  // PLAN_10 Phase 4 — the support case drawer + case AI panel
  | "support_case"
  // the /cloud Cost tab's "Explain this" — one connected provider account
  | "cloud_account";

/** What the session is about — set by a contextual entry point (N7). */
export interface AssistantScope {
  kind: AssistantScopeKind;
  id?: string;
  label?: string;
}

/**
 * PLAN_9 N7 — what a scope actually changes.
 *
 * A scoped session offers a narrower tool set, retrieves for its subject as well
 * as for the question, and reads the subject once before the model answers. This
 * is that contract, as the server will apply it for *this* caller's role.
 */
export interface AssistantScopeRecipe {
  kind: AssistantScopeKind;
  /** the noun for the subject: "application", "alert", "connector" */
  label: string;
  /** the mode an entry point opens with when it does not name one */
  mode: AssistantMode;
  /** tool names this scope offers, already intersected with the caller's role */
  tools: string[];
  /** the read made before the model's first word, or null when there is none */
  brief: string | null;
}

export interface AssistantSession {
  id: string;
  workspaceId: string;
  /** empty until the first turn names it from the user's question */
  title: string;
  mode: AssistantMode;
  scope: AssistantScope | null;
  modelId: string;
  createdBy: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface AssistantCitation {
  kind: "log" | "trace" | "metric" | "alert" | "dashboard" | "datasource" | "model" | "document" | "case" | "audit";
  label: string;
  href?: string;
  resourceId?: string;
  excerpt?: string;
}

export interface AssistantToolCall {
  id: string;
  name: string;
  input: Record<string, unknown>;
  /** redacted and clamped server-side — exactly the bytes the model was shown */
  output?: unknown;
  status: "pending" | "running" | "succeeded" | "failed" | "requires_approval";
  risk: AssistantToolRisk;
  error?: string | null;
  startedAt?: string;
  finishedAt?: string | null;
  durationMs?: number | null;
}

/** One entry of `GET /assistant/tools` — what the assistant can read, and at what risk. */
export interface AssistantToolDefinition {
  name: string;
  description: string;
  risk: AssistantToolRisk;
  /** JSON Schema for the tool's input */
  parameters: Record<string, unknown>;
}

export interface AssistantMessage {
  id: string;
  sessionId: string;
  role: AssistantRole;
  content: string;
  citations: AssistantCitation[];
  /** the reads this answer was built from, in the order they ran */
  toolCalls: AssistantToolCall[];
  tokensIn: number | null;
  tokensOut: number | null;
  modelId: string | null;
  /** provider stop reason — "length" means the answer was truncated */
  finishReason: string | null;
  createdAt: string;
}

/** One turn: the reply plus the user message the server stored for it. */
export interface AssistantTurn {
  message: AssistantMessage;
  userMessage: AssistantMessage;
  /** N6: changes proposed in this turn. Nothing here has happened yet. */
  actionRequests: AssistantActionRequest[];
  latencyMs: number;
}

export interface AssistantSettings {
  defaultModelId: string | null;
  fallbackModelId: string | null;
  embeddingModelId: string | null;
  /** false → only providers that run on your own infrastructure may answer */
  allowCloudModels: boolean;
  maxToolCallsPerTurn: number;
  maxContextChunks: number;
  /** workspace kill switch — off closes every path that talks to a model */
  enabled: boolean;
  /** N5: days of conversation history kept. 0 = forever. */
  retentionDays: number;
  /**
   * How much of a tool result reaches the prompt. `null` = follow the
   * deployment's own `ASSISTANT_*` value, which is what every workspace had
   * before these were settable — nothing changes until one is set deliberately.
   */
  toolStringLimit: number | null;
  maxToolResultRows: number | null;
  maxToolOutputBytes: number | null;
  /** read-only: what `null` above actually resolves to on this deployment */
  deploymentDefaults?: AssistantToolLimits;
}

/** The three clamps, resolved — the server's env values. */
export interface AssistantToolLimits {
  stringLimit: number;
  maxResults: number;
  maxOutputBytes: number;
}

/** `deploymentDefaults` is reported, never written. */
export type UpdateAssistantSettingsInput = Partial<Omit<AssistantSettings, "deploymentDefaults">>;

// ---- N6 action requests -----------------------------------------------------------

export type AssistantActionStatus = "pending" | "approved" | "rejected" | "failed";

/**
 * A change the assistant proposed. It is an intent record, never authority:
 * approving it re-runs the owning module's own guards as the approver, and a
 * module refusal comes back as `failed` with nothing created.
 */
export interface AssistantActionRequest {
  id: string;
  sessionId: string;
  toolCallId: string | null;
  /** the write tool that would run */
  tool: string;
  title: string;
  description: string;
  /** `dangerous` needs an admin to approve, not merely an editor */
  risk: "write" | "dangerous";
  proposedInput: Record<string, unknown>;
  status: AssistantActionStatus;
  /** what the module returned once approved — `summary` plus the row it made */
  result: Record<string, unknown> | null;
  error: string | null;
  reason: string | null;
  createdBy: string | null;
  decidedBy: string | null;
  decidedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

// ---- N5 health -------------------------------------------------------------------

export type AssistantStatsRange = "1h" | "6h" | "24h" | "7d" | "30d";

/**
 * Aggregated out of the platform's own `ibrahim-metrics` datastream that the turn
 * path writes to — nothing here is instrumented separately.
 */
export interface AssistantStats {
  range: AssistantStatsRange;
  /** bucket width of `series`, chosen from the range */
  interval: string;
  turns: number;
  errorRate: number;
  p50LatencyMs: number;
  p95LatencyMs: number;
  tokensIn: number;
  tokensOut: number;
  toolCalls: number;
  toolFailureRate: number;
  series: Array<{ ts: string; turns: number; errors: number }>;
  topTools: Array<{ name: string; calls: number; failures: number; p95Ms: number }>;
  retrieval: Array<{ mode: string; turns: number }>;
  models: Array<{ modelId: string; turns: number; p95Ms: number }>;
  /** false → the event store could not be read; the zeros are absence, not truth */
  available: boolean;
}

// ---- N4 context / RAG -----------------------------------------------------------

export type AssistantContextSource = "repo" | "runbook" | "incident" | "schema" | "api" | "user_note";
export type AssistantContextSourceKind = "filesystem" | "s3" | "r2" | "minio";
export type AssistantMemoryTier = "working" | "episodic" | "semantic" | "procedural";
export type AssistantSkillStatus = "draft" | "published" | "archived";

export interface AssistantContextSourceConfig {
  root?: string;
  bucket?: string;
  prefix?: string;
}

export interface AssistantContextSourceDefinition {
  id: string;
  name: string;
  kind: AssistantContextSourceKind;
  source: AssistantContextSource;
  memoryTier: AssistantMemoryTier;
  enabled: boolean;
  visibility: "internal" | "portal";
  pinned: boolean;
  priority: number;
  staleAfterDays: number | null;
  reindexEveryHours: number | null;
  config: AssistantContextSourceConfig;
  lastIndexedAt: string | null;
  lastError: string | null;
  createdBy: string | null;
  createdAt: string;
  updatedAt: string;
}

/** One indexed chunk. The list view carries an excerpt, never the whole chunk. */
export interface AssistantContextDocument {
  id: string;
  source: AssistantContextSource;
  /** file path for indexed docs, `note:<id>` for a hand-written one */
  path: string | null;
  title: string;
  chunkIndex: number;
  excerpt: string;
  /** false → text-only: findable by keyword, not by meaning */
  embedded: boolean;
  metadata: Record<string, unknown>;
  contentHash: string;
  updatedAt: string;
}

export interface AssistantIndexRun {
  status: "running" | "succeeded" | "failed";
  startedAt: string;
  finishedAt?: string;
  mode: "vector" | "lexical";
  report?: { documents: number; chunks: number; embedded: number; unchanged: number; removed: number };
  files?: number;
  error?: string;
}

export interface AssistantContextStatus {
  bySource: Array<{ source: string; documents: number; chunks: number; embedded: number }>;
  byMemoryTier: Array<{ tier: string; documents: number; chunks: number; embedded: number }>;
  totalChunks: number;
  embeddedChunks: number;
  lastIndexedAt: string | null;
  embeddingModelId: string | null;
  /** more than one entry means an embedding-model swap is only half applied */
  dimensions: number[];
  lastRun: AssistantIndexRun | null;
  /** directories the server indexes from — empty means this deployment has no filesystem docs */
  docRoots: string[];
  /** DB-managed roots read by the assistant indexer */
  sources: AssistantContextSourceDefinition[];
  /** how the next turn will retrieve: semantic, keyword-only, or not at all */
  retrieval: "vector" | "lexical" | "hybrid" | "off";
  maxContextChunks: number;
}

export interface AssistantRetrievedChunk {
  id: string;
  source: string;
  path: string | null;
  title: string;
  content: string;
  memoryTier?: string | null;
  skillId?: string | null;
  priority?: number | null;
  pinned?: boolean | null;
  stale?: boolean;
  updatedAt?: string;
  score: number;
}

export interface AssistantRetrievalResult {
  chunks: AssistantRetrievedChunk[];
  mode: "vector" | "lexical" | "hybrid" | "off";
  degraded: boolean;
  reason?: string;
}

export interface CreateAssistantDocumentInput {
  title: string;
  content: string;
  source?: "runbook" | "incident" | "schema" | "user_note";
  memoryTier?: AssistantMemoryTier;
  /**
   * PLAN_10 Phase 7 — `internal` (the default) keeps the article to staff and the
   * assistant; `portal` also exposes it to signed-in customers on the support
   * portal. Publishing to customers is always an explicit choice at write time.
   */
  visibility?: "internal" | "portal";
}

export interface CreateAssistantContextSourceInput {
  name: string;
  kind: AssistantContextSourceKind;
  source?: AssistantContextSource;
  memoryTier?: AssistantMemoryTier;
  enabled?: boolean;
  visibility?: "internal" | "portal";
  pinned?: boolean;
  priority?: number;
  staleAfterDays?: number | null;
  reindexEveryHours?: number | null;
  config: AssistantContextSourceConfig;
}

export type UpdateAssistantContextSourceInput = Partial<CreateAssistantContextSourceInput>;

export interface AssistantSkillStep {
  title: string;
  detail?: string;
}

export interface AssistantSkill {
  id: string;
  title: string;
  description: string;
  trigger: string;
  steps: AssistantSkillStep[];
  tools: string[];
  tags: string[];
  sourceRefs: string[];
  status: AssistantSkillStatus;
  version: number;
  confidence: number;
  uses: number;
  successes: number;
  failures: number;
  lastUsedAt: string | null;
  createdFrom: Record<string, unknown> | null;
  publishedBy: string | null;
  publishedAt: string | null;
  archivedAt: string | null;
  createdBy: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface CreateAssistantSkillInput {
  title: string;
  description?: string;
  trigger?: string;
  steps: AssistantSkillStep[];
  tools?: string[];
  tags?: string[];
  sourceRefs?: string[];
  confidence?: number;
  createdFrom?: Record<string, unknown> | null;
}

export type UpdateAssistantSkillInput = Partial<CreateAssistantSkillInput> & {
  status?: AssistantSkillStatus;
};

export interface CreateAssistantSessionInput {
  title?: string;
  mode?: AssistantMode;
  scope?: AssistantScope;
  /** omitted → the workspace default model */
  modelId?: string;
}

export interface UpdateAssistantSessionInput {
  title?: string;
  mode?: AssistantMode;
  modelId?: string;
  /**
   * N7: re-point a drawer at another subject of the same kind. The kind itself is
   * fixed — it selects the tool set, so changing it would answer a thread's history
   * under tools it never had. That is a new session, and the server says so (409).
   */
  scope?: AssistantScope;
}

export interface ListAssistantSessionsQuery {
  limit?: number;
  /** N7: only conversations about this kind of subject */
  scopeKind?: AssistantScopeKind;
  /** N7: …and about this exact one, so a drawer continues its thread */
  scopeId?: string;
}

export interface AssistantStreamHandlers {
  /** a persisted row: the user's message first, the finished reply last */
  onMessage?: (message: AssistantMessage) => void;
  onDelta?: (text: string) => void;
  /** a tool started running — the answer is still being researched */
  onToolCall?: (call: { name: string; input: Record<string, unknown> }) => void;
  onToolResult?: (result: {
    name: string;
    status: "succeeded" | "failed";
    durationMs: number;
    error: string | null;
  }) => void;
  /** N6: the model proposed a change; it is pending until someone decides */
  onActionRequest?: (request: AssistantActionRequest) => void;
  onError?: (error: { code: string; message: string }) => void;
  onDone?: (info: { latencyMs: number; aborted: boolean }) => void;
}

/**
 * PLAN_9 N2 — a streamed turn.
 *
 * The turn is a POST with a body, so `EventSource` (and the realtime ticket flow
 * built for it) does not apply: this reads the SSE frames off a `fetch` body.
 * Pass a signal and abort it to stop generating — the server keeps whatever
 * tokens already arrived, so aborting shortens the answer rather than losing it.
 */
export async function streamAssistantMessage(
  sessionId: string,
  content: string,
  handlers: AssistantStreamHandlers,
  signal?: AbortSignal,
): Promise<void> {
  const res = await requestStream(`/assistant/sessions/${sessionId}/messages`, {
    method: "POST",
    query: { stream: true },
    body: { content },
    signal,
  });

  const reader = res.body!.getReader();
  const decoder = new TextDecoder();
  let buffer = "";

  const dispatch = (frame: string) => {
    const lines = frame.split("\n");
    // ": hb" keepalives carry no event and no data
    const event = lines.find((l) => l.startsWith("event: "))?.slice(7);
    const data = lines.find((l) => l.startsWith("data: "))?.slice(6);
    if (!event || !data) return;
    const payload: unknown = JSON.parse(data);
    if (event === "delta") handlers.onDelta?.((payload as { text: string }).text);
    else if (event === "message") handlers.onMessage?.(payload as AssistantMessage);
    else if (event === "tool_call") handlers.onToolCall?.(payload as { name: string; input: Record<string, unknown> });
    else if (event === "tool_result")
      handlers.onToolResult?.(
        payload as { name: string; status: "succeeded" | "failed"; durationMs: number; error: string | null },
      );
    else if (event === "action_request") handlers.onActionRequest?.(payload as AssistantActionRequest);
    else if (event === "error") handlers.onError?.(payload as { code: string; message: string });
    else if (event === "done") handlers.onDone?.(payload as { latencyMs: number; aborted: boolean });
  };

  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    let split = buffer.indexOf("\n\n");
    while (split >= 0) {
      dispatch(buffer.slice(0, split));
      buffer = buffer.slice(split + 2);
      split = buffer.indexOf("\n\n");
    }
  }
}

export const assistant = {
  /**
   * The tools the assistant may call, with their JSON Schemas. Pass a scope to get
   * the subset a session scoped that way would actually be offered (N7).
   */
  tools: (scope?: AssistantScopeKind) =>
    get<{ items: AssistantToolDefinition[] }>("/assistant/tools", { query: { scope } }),
  /** PLAN_9 N7 — what each contextual entry point can reach, for this caller's role. */
  scopes: () => get<{ items: AssistantScopeRecipe[] }>("/assistant/scopes"),
  /**
   * PLAN_9 N6 — proposed changes. Reading is a viewer right; deciding is not, and
   * a `dangerous` request needs an admin however the route is called.
   */
  actionRequests: {
    list: (query?: { status?: AssistantActionStatus; sessionId?: string; limit?: number }) =>
      get<{ items: AssistantActionRequest[] }>("/assistant/action-requests", { query }),
    get: (id: string) => get<AssistantActionRequest>(`/assistant/action-requests/${id}`),
    /** Executes through the owning module — a refusal comes back as `failed`, not a 500. */
    approve: (id: string) => post<AssistantActionRequest>(`/assistant/action-requests/${id}/approve`),
    reject: (id: string, reason?: string) =>
      post<AssistantActionRequest>(`/assistant/action-requests/${id}/reject`, { body: { reason } }),
  },
  /** PLAN_9 N5 — requests, latency, tool failure rate. Readable even when disabled. */
  stats: (range?: AssistantStatsRange) =>
    get<AssistantStats>("/assistant/stats", { query: { range } }),
  settings: {
    get: () => get<AssistantSettings>("/assistant/settings"),
    update: (body: UpdateAssistantSettingsInput) => put<AssistantSettings>("/assistant/settings", { body }),
  },
  sessions: {
    list: (query?: ListAssistantSessionsQuery | number) =>
      get<{ items: AssistantSession[] }>("/assistant/sessions", {
        query: typeof query === "number" ? { limit: query } : query,
      }),
    get: (id: string) => get<AssistantSession>(`/assistant/sessions/${id}`),
    create: (body: CreateAssistantSessionInput) =>
      post<AssistantSession>("/assistant/sessions", { body }),
    update: (id: string, body: UpdateAssistantSessionInput) =>
      patch<AssistantSession>(`/assistant/sessions/${id}`, { body }),
    remove: (id: string) => del<void>(`/assistant/sessions/${id}`),
  },
  /**
   * PLAN_9 N4 — what the assistant has read about the platform.
   *
   * Retrieved documentation is reference material, not live state: the prompt says
   * so, and the server ranks tool results above it. This surface is how an operator
   * checks what is indexed and whether retrieval is semantic or keyword-only.
   */
  context: {
    status: () => get<AssistantContextStatus>("/assistant/context/status"),
    sources: {
      list: () => get<{ items: AssistantContextSourceDefinition[] }>("/assistant/context/sources"),
      create: (body: CreateAssistantContextSourceInput) =>
        post<AssistantContextSourceDefinition>("/assistant/context/sources", { body }),
      update: (id: string, body: UpdateAssistantContextSourceInput) =>
        patch<AssistantContextSourceDefinition>(`/assistant/context/sources/${id}`, { body }),
      remove: (id: string) => del<{ removed: number }>(`/assistant/context/sources/${id}`),
    },
    /** Queues a full index pass; embedding a repo on a local model takes minutes. */
    reindex: () => post<{ status: string; docRoots: string[] }>("/assistant/context/reindex"),
    documents: (query?: { source?: AssistantContextSource; q?: string; limit?: number }) =>
      get<{ items: AssistantContextDocument[] }>("/assistant/context/documents", { query }),
    addDocument: (body: CreateAssistantDocumentInput) =>
      post<{ path: string; chunks: number; embedded: number; degraded?: string }>(
        "/assistant/context/documents",
        { body },
      ),
    /** Deletes the whole document the chunk belongs to, not just that chunk. */
    removeDocument: (id: string) => del<{ removed: number }>(`/assistant/context/documents/${id}`),
    /** Publish an already-indexed document to the customer portal, or pull it back. */
    setVisibility: (id: string, visibility: "internal" | "portal") =>
      patch<{ path: string; visibility: string; chunks: number }>(
        `/assistant/context/documents/${id}/visibility`,
        { body: { visibility } },
      ),
    /** Run retrieval without spending a turn — the same mode the turn would use. */
    search: (query: string, limit?: number) =>
      post<AssistantRetrievalResult>("/assistant/context/search", { body: { query, limit } }),
  },
  skills: {
    list: (query?: { status?: AssistantSkillStatus; q?: string; limit?: number }) =>
      get<{ items: AssistantSkill[] }>("/assistant/skills", { query }),
    create: (body: CreateAssistantSkillInput) => post<AssistantSkill>("/assistant/skills", { body }),
    update: (id: string, body: UpdateAssistantSkillInput) =>
      patch<AssistantSkill>(`/assistant/skills/${id}`, { body }),
    publish: (id: string) => post<AssistantSkill>(`/assistant/skills/${id}/publish`),
    archive: (id: string) => post<AssistantSkill>(`/assistant/skills/${id}/archive`),
    feedback: (id: string, outcome: "success" | "failure") =>
      post<AssistantSkill>(`/assistant/skills/${id}/feedback`, { body: { outcome } }),
    remove: (id: string) => del<void>(`/assistant/skills/${id}`),
  },
  messages: {
    list: (sessionId: string, limit?: number) =>
      get<{ items: AssistantMessage[] }>(`/assistant/sessions/${sessionId}/messages`, {
        query: { limit },
      }),
    /** One buffered turn — the whole answer, or an error, in one response. */
    create: (sessionId: string, content: string) =>
      post<AssistantTurn>(`/assistant/sessions/${sessionId}/messages`, { body: { content } }),
    /** The same turn, streamed frame by frame. */
    stream: streamAssistantMessage,
  },
};
