# PLAN 9 — Local LLM Operations Assistant

## 1. Product Vision

Build a local-first AI assistant inside Ibrahim that helps users understand and operate their software systems from one place.

The assistant must answer questions about:

* Metrics
* Logs
* Traces
* Data sources
* Dashboards
* Alerts
* Workflows
* Model registry
* Model health
* Infrastructure health
* Incidents
* Remediation plans

The assistant is not a generic chatbot. It is an operations copilot for Ibrahim.

It must use Ibrahim's real platform data through controlled tools and APIs. It must not invent infrastructure state, bypass tenant isolation, or directly connect to user databases.

The user experience should feel like:

```text
Open Ibrahim
      ↓
Ask: "Why did checkout-api latency spike?"
      ↓
Assistant queries metrics, logs, traces, deployments and alerts
      ↓
Assistant explains likely cause with citations
      ↓
Assistant proposes next actions
      ↓
User approves any mutating action
```

---

## 2. Core Principle

Treat the local LLM as a reasoning layer, not the source of truth.

Source of truth:

* Telemetry APIs
* Query proxy
* Data source registry
* Model registry
* Alerts
* Workflows
* Deployments
* Audit logs

The assistant reads from these systems, summarizes what it sees, and proposes or drafts actions. It should only execute mutating actions after explicit user approval.

---

## 3. Target Architecture

```text
                              Ibrahim UI
                                  │
                                  │ /api/v1/assistant/*
                                  ▼
                         Assistant API Service
                                  │
             ┌────────────────────┼────────────────────┐
             │                    │                    │
             ▼                    ▼                    ▼
       LLM Runtime           Tool Executor        Context Engine
             │                    │                    │
             │                    │                    ├── Project docs
             │                    │                    ├── API specs
             │                    │                    ├── Runbooks
             │                    │                    ├── Incident history
             │                    │                    └── Schema metadata
             │                    │
             │                    ├── Metrics tools
             │                    ├── Logs tools
             │                    ├── Traces tools
             │                    ├── Data source tools
             │                    ├── Model registry tools
             │                    ├── Alert tools
             │                    ├── Dashboard tools
             │                    └── Workflow tools
             │
             ▼
  Ollama / llama.cpp / vLLM / LM Studio
  OpenAI-compatible local model server
```

Supported local model runtimes:

* Ollama
* llama.cpp server
* vLLM
* LM Studio
* Any OpenAI-compatible local endpoint

Cloud providers can still be supported through the existing model registry, but PLAN 9 prioritizes local models for privacy, offline use and self-hosted deployments.

---

## 4. Existing Project Fit

The repository already has several building blocks:

| Area | Existing file |
|---|---|
| Model registry client/types | `lib/api/endpoints/models.ts` |
| Data source registry | `lib/api/endpoints/data-sources.ts` |
| Query proxy | `lib/api/endpoints/query.ts` |
| Telemetry and collectors | `lib/api/endpoints/telemetry.ts` |
| Observability services/metrics | `lib/api/endpoints/observe.ts` |
| Dashboards | `lib/api/endpoints/dashboards.ts` |
| Alerts | `lib/api/endpoints/alerts.ts` |
| Workflows | `lib/api/endpoints/workflows.ts` |
| Remediation | `lib/api/endpoints/remediation.ts` |

The model registry already supports:

```ts
type ModelProvider =
  | "ollama"
  | "openai_compatible"
  | "openai"
  | "anthropic"
  | "gemini"
  | "...";
```

PLAN 9 should build on this instead of creating a separate LLM configuration system.

### 4.1 Interconnection With Existing Plans

PLAN 9 is the home for the unified assistant that was previously parked in `MULTI_TENANT.md` §5 and referenced by the application and Kubernetes plans.

It should combine those assistant ideas into one module:

| Existing area | How PLAN 9 connects |
|---|---|
| `MULTI_TENANT.md` §5 | Use one assistant, one context assembler, one session model and one authorization path. Do not create separate app, Kubernetes or observability copilots. |
| `PLAN_2.md` / `PLAN_2_IMPLT.md` | AI-assisted diagnostics can draft remediation, but automated host actions must still go through the shipped remediation guard chain: kill-switch, maintenance windows, cooldown, blast-radius caps, dry-run and audit. |
| `WORKFLOW_DAG.md` | AI-authored workflows belong here. Generated workflows must be created paused/draft first, and any executor task must reuse workflow dual-control approval. |
| `PLAN_3.md` | Page/wiki AI features should call the same assistant API with a `page` or `document` context, not a separate writing assistant. |
| `PLAN_5.md` | Kubernetes analysis is a scope/recipe over the same assistant: pod events, cluster health, node metrics, policy violations and k8s operations. K8s actions must reuse K2 RBAC checks. |
| `PLAN_6.md` | App/deployment failure explanations are a scope/recipe over the same assistant: commits, build logs, deployment timeline, app metrics, runtime logs and failure catalog. |
| `PLAN_7.md` | Logs, traces, service discovery and telemetry metrics are primary assistant tools. PLAN 9 must read through telemetry APIs instead of directly querying raw storage. |
| `PLAN_8.md` | Model registry, model monitoring, drift and experiment analysis can be exposed as assistant tools, but model lifecycle state changes need approval. |
| `CLOUDFLARE.md` | Cloudflare analytics, firewall events and app-domain diagnostics can become read tools. Firewall writes must reuse Cloudflare's existing diff, drift and lockout guards. |

### 4.2 Conflict Check

No hard conflict exists with the current project direction. PLAN 9 is compatible if these constraints are followed:

* Do not build a second model registry for assistant models.
* Do not build separate copilots per module.
* Do not let the assistant bypass manual UI authorization checks.
* Do not let the assistant execute infrastructure, Kubernetes, deployment, workflow or remediation actions directly.
* Do not send raw secrets into prompts, tool results, embeddings or logs.
* Do not use free-form SQL, shell or kubectl as assistant actions.
* Do not make RAG the only source of operational truth; live platform tools must win over retrieved text.

Potential overlaps and their resolution:

| Overlap | Resolution |
|---|---|
| Assistant action approvals vs existing deployment/workflow/remediation approvals | Assistant action requests are an intent layer only. Final execution must call the existing endpoint and pass through that endpoint's approval/RBAC/guard logic. |
| Assistant RAG vs telemetry/query APIs | RAG explains project docs and runbooks. Runtime facts must come from telemetry, observe, query, alert, workflow, deployment and model APIs. |
| AI-authored workflows vs workflow DAG builder | Assistant creates a workflow draft using existing workflow types. The visual/code editors remain the source of workflow editing truth. |
| AI remediation vs Auto-Fix | Assistant may draft a remediation policy or explain an execution. Auto-Fix remains the only automation engine for host actions. |
| App assistant vs global assistant | App-specific assistant is just a pre-filled session scope with app context. It uses the same tables, API and tools. |
| Page/wiki AI vs operations assistant | Page AI uses the same assistant API with document/page context and a restricted writing/analysis tool set. |

### 4.3 Shared Assistant Scope

Assistant sessions should support a scope discriminator rather than separate tables:

```ts
export type AssistantScope =
  | { kind: "global" }
  | { kind: "application"; appId: string }
  | { kind: "service"; serviceId: string }
  | { kind: "cluster"; clusterId: string }
  | { kind: "node"; nodeId: string }
  | { kind: "alert"; alertId: string }
  | { kind: "workflow"; workflowId: string }
  | { kind: "model"; modelId: string }
  | { kind: "dashboard"; dashboardId: string }
  | { kind: "page"; pageId: string }
  | { kind: "datasource"; sourceId: string };
```

The scope changes retrieval recipes and default tools. It must not change tenant isolation or authorization.

---

## 5. Assistant Modes

The assistant should support explicit modes so prompts, tool access and UI affordances can be scoped.

```ts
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
```

Mode behavior:

| Mode | Purpose |
|---|---|
| `ops` | General operational investigation across systems |
| `logs` | Search, summarize and explain logs |
| `metrics` | Analyze time series, SLOs and anomalies |
| `traces` | Explain distributed traces and bottlenecks |
| `datasource` | Help configure, test and debug connectors |
| `model_registry` | Inspect model metadata, stages, performance and risks |
| `incident` | Summarize alerts and build response plans |
| `analysis` | Cross-source investigation and correlation |
| `workflow_builder` | Draft workflows and automations |
| `dashboard_builder` | Draft dashboards and panels |

---

## 6. Local Model Configuration

Use the existing model registry.

Example Ollama model:

```ts
{
  kind: "provider",
  provider: "ollama",
  modelId: "llama3.1:8b",
  baseUrl: "http://localhost:11434"
}
```

Example OpenAI-compatible local model:

```ts
{
  kind: "provider",
  provider: "openai_compatible",
  modelId: "qwen2.5-coder:14b",
  baseUrl: "http://localhost:1234/v1"
}
```

Recommended local models:

| Use case | Model family |
|---|---|
| General operations assistant | Llama 3.1 / Llama 3.2 |
| Code and workflow generation | Qwen Coder |
| Long technical analysis | DeepSeek Coder / Qwen |
| Small local machines | Phi / Gemma small models |

The backend must expose provider probing through the existing model registry provider test flow.

---

## 7. Assistant API

Add a new frontend endpoint client:

```text
lib/api/endpoints/assistant.ts
```

Add React hooks:

```text
hooks/api/useAssistant.ts
```

Add UI routes:

```text
app/assistant/page.tsx
components/assistant/*
```

Backend route shape:

```http
GET    /api/v1/assistant/sessions
POST   /api/v1/assistant/sessions
GET    /api/v1/assistant/sessions/:id
DELETE /api/v1/assistant/sessions/:id

GET    /api/v1/assistant/sessions/:id/messages
POST   /api/v1/assistant/sessions/:id/messages

GET    /api/v1/assistant/tools
GET    /api/v1/assistant/insights

POST   /api/v1/assistant/action-requests/:id/approve
POST   /api/v1/assistant/action-requests/:id/reject
```

Streaming should be supported:

```http
POST /api/v1/assistant/sessions/:id/messages?stream=true
```

The response can use Server-Sent Events first. WebSocket can be added later if needed.

---

## 8. Frontend Types

Create these types in `lib/api/endpoints/assistant.ts`.

```ts
export type AssistantRole = "user" | "assistant" | "tool" | "system";

export type AssistantToolRisk = "read" | "draft" | "write" | "dangerous";

export interface AssistantSession {
  id: string;
  workspaceId: string;
  title: string;
  mode: AssistantMode;
  modelId: string;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
}

export interface AssistantMessage {
  id: string;
  sessionId: string;
  role: AssistantRole;
  content: string;
  citations: AssistantCitation[];
  toolCalls: AssistantToolCall[];
  createdAt: string;
}

export interface AssistantCitation {
  kind:
    | "log"
    | "trace"
    | "metric"
    | "alert"
    | "dashboard"
    | "datasource"
    | "model"
    | "document";
  label: string;
  href?: string;
  resourceId?: string;
  excerpt?: string;
}

export interface AssistantToolCall {
  id: string;
  name: string;
  input: Record<string, unknown>;
  output?: unknown;
  status: "pending" | "running" | "succeeded" | "failed" | "requires_approval";
  risk: AssistantToolRisk;
  error?: string;
}

export interface AssistantActionRequest {
  id: string;
  sessionId: string;
  toolCallId: string;
  title: string;
  description: string;
  risk: AssistantToolRisk;
  proposedInput: Record<string, unknown>;
  status: "pending" | "approved" | "rejected" | "executed" | "failed";
  createdAt: string;
  decidedAt?: string | null;
}
```

Client API:

```ts
export const assistant = {
  sessions: {
    list: () => get<{ items: AssistantSession[] }>("/assistant/sessions"),
    create: (body: CreateAssistantSessionInput) =>
      post<AssistantSession>("/assistant/sessions", { body }),
    get: (id: string) => get<AssistantSession>(`/assistant/sessions/${id}`),
    remove: (id: string) => del<void>(`/assistant/sessions/${id}`),
  },
  messages: {
    list: (sessionId: string) =>
      get<{ items: AssistantMessage[] }>(`/assistant/sessions/${sessionId}/messages`),
    create: (sessionId: string, body: CreateAssistantMessageInput) =>
      post<AssistantMessage>(`/assistant/sessions/${sessionId}/messages`, { body }),
  },
  tools: () => get<{ items: AssistantToolDefinition[] }>("/assistant/tools"),
  approveAction: (id: string) =>
    post<AssistantActionRequest>(`/assistant/action-requests/${id}/approve`),
  rejectAction: (id: string) =>
    post<AssistantActionRequest>(`/assistant/action-requests/${id}/reject`),
};
```

---

## 9. Tool System

The assistant must call platform tools, not external systems directly.

Tool categories:

```text
Read tools    → execute immediately
Draft tools   → create a draft object only
Write tools   → require approval
Danger tools  → require approval plus stronger RBAC
```

### 9.1 Read Tools

These can run without approval:

```ts
listDataSources()
getDataSourceStatus(sourceId)
listModels()
getModelStats(modelId)
listAlerts()
getAlert(alertId)
searchLogs(input)
searchTraces(input)
getTrace(traceId)
getServiceMetrics(input)
listDashboards()
getDashboard(dashboardId)
listWorkflows()
getWorkflow(workflowId)
```

### 9.2 Draft Tools

These create drafts but do not activate behavior:

```ts
draftDashboard(input)
draftAlertRule(input)
draftWorkflow(input)
draftRemediationPlan(input)
draftModelEvaluation(input)
```

### 9.3 Write Tools

These require explicit approval:

```ts
createDashboard(input)
createAlertRule(input)
createWorkflow(input)
runWorkflow(input)
updateModelStage(input)
enableModelApi(input)
disableModelApi(input)
```

### 9.4 Dangerous Tools

These require explicit approval and elevated permissions:

```ts
rollbackDeployment(input)
restartService(input)
scaleDeployment(input)
deleteResource(input)
rotateSecret(input)
```

Dangerous tools can be defined in the contract now, but should not be implemented in V1.

---

## 10. Tool Input Guardrails

Every tool must enforce:

* Workspace scoping on the backend
* RBAC checks
* Parameter validation
* Query timeout
* Row/result limits
* No raw secret exposure
* No cross-tenant reads
* Audit logging

Examples:

```ts
interface SearchLogsToolInput {
  q?: string;
  filters?: TelemetryFilter[];
  from?: string;
  to?: string;
  limit?: number;
}
```

The backend must clamp `limit` to a safe maximum.

```ts
const MAX_ASSISTANT_LOG_RESULTS = 100;
```

For SQL, do not allow arbitrary mutation through assistant tools in V1. SQL should be read-only unless the user explicitly approves a future write workflow.

---

## 11. Context And RAG

The assistant needs project and platform knowledge.

Index these local documents:

```text
README.md
SYSTEM_REQUIREMENTS.md
Backend.md
API_IBRAHIM.md
LOGS_TRACES_SERVER_ONBOARDING.md
WORKFLOW_DAG.md
MULTI_TENANT.md
PLAN_*.md
lib/api/endpoints/*.ts
```

Suggested context store options:

| Option | Use when |
|---|---|
| PostgreSQL + pgvector | Real backend already uses PostgreSQL |
| SQLite + sqlite-vec | Local-first/simple development |
| Qdrant | Strong standalone vector database |
| LanceDB | Embedded vector store |

Recommended V1:

```text
SQLite + sqlite-vec for local development
PostgreSQL + pgvector for production backend
```

Context records:

```ts
interface AssistantContextDocument {
  id: string;
  workspaceId: string;
  source: "repo" | "runbook" | "incident" | "schema" | "api" | "user_note";
  path?: string;
  title: string;
  content: string;
  embedding: number[];
  metadata: Record<string, unknown>;
  updatedAt: string;
}
```

The assistant should cite retrieved documents in answers.

---

## 12. Prompt Contract

The system prompt must enforce these rules:

```text
You are Ibrahim's local operations assistant.

Use platform tools to inspect real data before making operational claims.
Never claim that a service, model, alert or data source has a state unless it came from a tool result.
When evidence is incomplete, say what is missing.
Prefer concise operational summaries.
Show likely cause, evidence and recommended next steps.
Never reveal secrets.
Never execute mutating actions without user approval.
When proposing a change, create an action request or draft.
Respect workspace boundaries and RBAC.
```

Answer format for investigations:

```text
Summary
Evidence
Likely Cause
Recommended Next Steps
Actions Available
```

For simple questions, the assistant can answer naturally without forcing the full structure.

---

## 13. Assistant UI

Add a primary assistant page:

```text
app/assistant/page.tsx
```

Layout:

```text
┌────────────────────────────────────────────────────────────┐
│ Sessions       │ Conversation                              │
│                │                                           │
│ - Incident A   │  user message                             │
│ - Logs search  │  assistant answer                         │
│ - Model check  │  tool call timeline                       │
│                │  citations                                │
│                │  action approval cards                    │
└────────────────────────────────────────────────────────────┘
```

Reusable components:

```text
components/assistant/AssistantShell.tsx
components/assistant/AssistantThread.tsx
components/assistant/AssistantComposer.tsx
components/assistant/AssistantToolTimeline.tsx
components/assistant/AssistantCitationList.tsx
components/assistant/AssistantActionCard.tsx
components/assistant/AssistantModeSelect.tsx
```

Also add contextual entry points:

| Page | Assistant action |
|---|---|
| Logs | Explain selected log line |
| Traces | Analyze trace |
| Observe service detail | Investigate service health |
| Alerts | Explain alert |
| Dashboards | Explain panel |
| Data sources | Debug connection |
| Models | Analyze model health |
| Workflows | Generate workflow from prompt |

---

## 14. Model Registry Integration

Add a setting to choose the default assistant model per workspace:

```ts
interface WorkspaceAssistantSettings {
  defaultModelId: string;
  fallbackModelId?: string | null;
  allowCloudModels: boolean;
  maxToolCallsPerTurn: number;
  maxContextChunks: number;
}
```

The selected model must be a model registry entry with:

```ts
source.kind === "provider"
```

For local-first mode, prefer:

```ts
source.provider === "ollama" || source.provider === "openai_compatible"
```

---

## 15. Observability For The Assistant

The assistant must be observable by default.

Record:

* Prompt duration
* Model latency
* Tool call latency
* Tool errors
* Token/input size if available
* Action approval/rejection
* User feedback

These events should flow into Ibrahim's own logs/metrics:

```text
service.name = "ibrahim-assistant"
event.kind = "assistant.tool_call"
event.kind = "assistant.message"
event.kind = "assistant.action_request"
```

This enables dashboards such as:

* Assistant requests per hour
* Tool failure rate
* Average model latency
* Most used tools
* Action approval rate

---

## 16. Persistence Model

Suggested database tables:

```sql
assistant_sessions (
  id uuid primary key,
  workspace_id uuid not null,
  title text not null,
  mode text not null,
  model_id uuid not null,
  created_by uuid not null,
  created_at timestamptz not null,
  updated_at timestamptz not null
);

assistant_messages (
  id uuid primary key,
  workspace_id uuid not null,
  session_id uuid not null,
  role text not null,
  content text not null,
  citations jsonb not null default '[]',
  created_at timestamptz not null
);

assistant_tool_calls (
  id uuid primary key,
  workspace_id uuid not null,
  session_id uuid not null,
  message_id uuid,
  name text not null,
  input jsonb not null,
  output jsonb,
  status text not null,
  risk text not null,
  error text,
  started_at timestamptz,
  finished_at timestamptz
);

assistant_action_requests (
  id uuid primary key,
  workspace_id uuid not null,
  session_id uuid not null,
  tool_call_id uuid not null,
  title text not null,
  description text not null,
  risk text not null,
  proposed_input jsonb not null,
  status text not null,
  created_by uuid not null,
  decided_by uuid,
  created_at timestamptz not null,
  decided_at timestamptz
);

assistant_context_documents (
  id uuid primary key,
  workspace_id uuid not null,
  source text not null,
  path text,
  title text not null,
  content text not null,
  embedding vector,
  metadata jsonb not null default '{}',
  updated_at timestamptz not null
);
```

---

## 17. Security Requirements

Security is mandatory from V1.

Rules:

* The assistant must inherit the current user's workspace and RBAC.
* The assistant must not reveal secrets.
* Tool results must be filtered by backend permissions, not frontend filtering.
* Mutating actions require explicit approval.
* Dangerous actions require elevated roles.
* Every tool call and approval decision must be audit logged.
* Prompt and response logs must support retention controls.
* Admins must be able to disable the assistant per workspace.

Data privacy:

* Local model mode must keep prompts and retrieved context on local/self-hosted infrastructure.
* If cloud model usage is enabled, the UI must clearly show which model/provider will receive context.
* Sensitive fields should be redacted before entering prompts.

---

## 18. V1 Scope

V1 should be useful and safe.

Implement:

* Assistant page
* Sessions and messages
* Local model selection from model registry
* Ollama/OpenAI-compatible chat completion adapter
* Read-only tools:
  * list data sources
  * get data source status
  * search logs
  * search traces
  * get service metrics
  * list alerts
  * list models
  * get model stats
* RAG over project docs
* Citations
* Tool call timeline
* Audit logging

Do not implement in V1:

* Automatic remediation
* Deployment rollback
* Service restart
* Secret mutation
* Unapproved workflow execution
* Arbitrary SQL mutation

---

## 19. V2 Scope

V2 adds controlled creation workflows.

Implement:

* Draft dashboards
* Draft alert rules
* Draft workflows
* Draft remediation plans
* Action approval cards
* User feedback on answers
* Assistant usage dashboard
* Contextual assistant drawers across major pages

---

## 20. V3 Scope

V3 adds deeper autonomy with strict approvals.

Implement:

* Approved workflow execution
* Approved model stage updates
* Approved dashboard creation
* Approved alert rule creation
* Incident timeline generation
* Cross-source correlation engine
* Long-running investigation jobs
* Scheduled assistant analyses

Dangerous infrastructure actions should remain disabled until deployment and infrastructure modules are production-grade.

---

## 21. Example User Flows

### 21.1 Investigate Service Latency

User:

```text
Why did checkout-api p95 latency spike in the last hour?
```

Assistant flow:

```text
1. Find service by name.
2. Query metrics for p95 latency.
3. Query traces with high duration.
4. Search logs for errors/warnings in same window.
5. Check recent deployments or alerts.
6. Summarize likely cause with evidence.
```

Expected answer:

```text
Summary:
checkout-api latency increased around 14:05.

Evidence:
- p95 latency rose from 180ms to 1.4s.
- Slow traces are concentrated in POST /checkout.
- Logs show repeated payment-provider timeout warnings.

Likely cause:
The payment provider dependency is timing out.

Recommended next steps:
Check payment-provider status, increase retry backoff, and consider temporarily routing traffic to fallback payment flow.
```

### 21.2 Debug Data Source

User:

```text
Why is my Elasticsearch prod source failing?
```

Assistant flow:

```text
1. List data sources.
2. Locate Elasticsearch prod.
3. Read status and last error.
4. Run safe connection test if user has permission.
5. Explain the failure.
```

### 21.3 Analyze Model Registry

User:

```text
Which production model has the highest error rate?
```

Assistant flow:

```text
1. List models.
2. Filter production stage.
3. Fetch stats for each model.
4. Sort by error rate.
5. Explain result with links to model detail pages.
```

---

## 22. Implementation Checklist

### Phase 1 — API Contract

* [ ] Add `lib/api/endpoints/assistant.ts`
* [ ] Export assistant endpoint from `lib/api/index.ts`
* [ ] Add `hooks/api/useAssistant.ts`
* [ ] Define assistant session/message/tool/action types
* [ ] Add mock assistant responses if backend is not ready

### Phase 2 — UI

* [ ] Add `app/assistant/page.tsx`
* [ ] Build assistant shell
* [ ] Build session list
* [ ] Build conversation thread
* [ ] Build message composer
* [ ] Build tool timeline
* [ ] Build citations list
* [ ] Build action approval card component

### Phase 3 — Local LLM Adapter

* [ ] Add Ollama adapter
* [ ] Add OpenAI-compatible adapter
* [ ] Connect selected assistant model from model registry
* [ ] Support streaming responses
* [ ] Add timeout and retry handling

### Phase 4 — Tool Executor

* [ ] Register read-only tools
* [ ] Validate tool inputs
* [ ] Enforce workspace and RBAC
* [ ] Clamp result sizes
* [ ] Redact sensitive fields
* [ ] Record tool calls

### Phase 5 — Context Engine

* [ ] Index project docs
* [ ] Chunk documents
* [ ] Generate embeddings
* [ ] Store vectors
* [ ] Retrieve top context chunks per question
* [ ] Add citations to answers

### Phase 6 — Audit And Observability

* [ ] Audit every assistant message
* [ ] Audit every tool call
* [ ] Audit approvals/rejections
* [ ] Emit assistant metrics
* [ ] Add assistant health dashboard

### Phase 7 — Approved Actions

* [ ] Add action request persistence
* [ ] Require approval for write tools
* [ ] Add approval UI
* [ ] Add draft dashboard tool
* [ ] Add draft alert rule tool
* [ ] Add draft workflow tool

---

## 23. Acceptance Criteria

V1 is complete when:

* A user can open `/assistant`.
* A user can select a local model registered through the model registry.
* A user can ask about logs, metrics, traces, data sources, alerts and models.
* The assistant uses tool results before making operational claims.
* The assistant shows tool calls and citations.
* The assistant does not reveal secrets.
* All assistant calls are workspace-scoped.
* Mutating actions are not executed automatically.
* Tool failures are visible and understandable.

---

## 24. Non-Goals

Do not build these in PLAN 9 V1:

* A fully autonomous SRE agent
* Automatic production remediation
* Direct database access from the LLM
* Secret management by prompt
* Arbitrary shell execution
* Arbitrary SQL mutation
* Cross-workspace assistant memory
* Cloud-only assistant dependency

---

## 25. Recommended First Build Order

Build in this order:

```text
1. Assistant endpoint types
2. Assistant UI page with mock messages
3. Local LLM adapter
4. Read-only tool registry
5. Tool-calling conversation loop
6. Project-doc RAG
7. Citations and tool timeline
8. Audit logging
9. Action request model
10. Draft creation tools
```

This order gives a usable assistant early while keeping dangerous actions out of the first release.
