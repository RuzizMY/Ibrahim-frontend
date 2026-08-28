// ML model registry: CRUD, uploads, versions, enable/disable API, stats, predict.
import { get, post, patch, del } from "../client";
import type { ListQuery, Page } from "../types";

export type ModelProvider =
  | "openai"
  | "anthropic"
  | "hf"
  | "replicate"
  | "bedrock"
  | "vertex"
  | "ollama"
  | "openai_compatible"
  | "gemini"
  | "groq"
  | "together"
  | "openrouter"
  | "deepseek"
  | "mistral"
  | "xai"
  | "cohere"
  | "azure_openai";
export type ModelStage = "development" | "validation" | "staging" | "production" | "archived";
export type ModelFramework =
  | "onnx"
  | "pytorch"
  | "tensorflow"
  | "sklearn"
  | "xgboost"
  | "lightgbm"
  | "custom_python"
  | "hosted_provider";
export type ModelRiskLevel = "low" | "medium" | "high";

export type ModelSource =
  | {
      kind: "provider";
      provider: ModelProvider;
      modelId: string;
      /** endpoint override — self-hosted Ollama / vLLM / gateway / Azure resource */
      baseUrl?: string;
      /** read-only: endpoint the backend will actually call (override or platform default) */
      resolvedBaseUrl?: string;
      /** write: the raw secret · read: `{ set: true }` once vaulted */
      apiKey?: string | { set: true };
    }
  | { kind: "upload"; uploadRef: string }
  | { kind: "path"; path: string };

export type ProviderAuthRequirement = "required" | "optional" | "none";

/** Backend-served provider catalog — the source picker renders from this, not a local list. */
export interface ModelProviderMeta {
  kind: ModelProvider;
  label: string;
  api: string;
  auth: ProviderAuthRequirement;
  defaultBaseUrl: string;
  baseUrlRequired: boolean;
  baseUrlEditable: boolean;
  selfHosted: boolean;
  canListModels: boolean;
  /** PLAN_9 N0 — the endpoint has a multi-turn chat API (gates the assistant model picker) */
  supportsChat: boolean;
  supportsTools: boolean;
  supportsStreaming: boolean;
  supportsEmbeddings: boolean;
  modelIdPlaceholder: string;
  docsUrl: string;
  note?: string;
}

export interface ProviderProbeResult {
  provider: ModelProvider;
  baseUrl: string;
  status: "ok" | "error" | "unsupported";
  latencyMs: number;
  models: string[];
  modelIdFound?: boolean;
  error?: { code: string; message: string };
}

export interface ProviderTestInput {
  provider: ModelProvider;
  baseUrl?: string;
  apiKey?: string;
  modelId?: string;
}

export type FieldType = "string" | "number" | "boolean" | "json" | "image" | "audio" | "video" | "file";

export interface ModelField {
  name: string;
  type?: FieldType;
  required?: boolean;
  description?: string;
}

export interface Model {
  id: string;
  workspaceId: string;
  slug: string;
  name: string;
  description: string | null;
  task: string | null;
  version: string;
  source: ModelSource;
  inputs: ModelField[];
  outputs: ModelField[];
  rateLimitRps: number;
  apiEnabled: boolean;
  status: string;
  registry?: ModelRegistryMetadata | null;
  createdAt: string;
  updatedAt: string;
}

export interface ModelRegistryMetadata {
  stage?: ModelStage;
  framework?: ModelFramework;
  runtime?: string;
  containerImage?: string;
  dependencies?: string[];
  git?: {
    connectionId?: string;
    repo?: string;
    ref?: string;
    commitSha?: string;
    path?: string;
  };
  lineage?: {
    datasetVersionId?: string;
    featureSetId?: string;
    experimentRunId?: string;
    trainingJobId?: string;
    workflowRunId?: string;
  };
  metrics?: Record<string, number | string>;
  governance?: {
    owner?: string;
    approvalRequired?: boolean;
    riskLevel?: ModelRiskLevel;
    securityStatus?: "not_scanned" | "passed" | "warning" | "failed";
    deploymentPolicy?: "manual_approval" | "allow_staging" | "allow_production";
  };
}

export interface CreateModelInput {
  slug?: string;
  name: string;
  description?: string;
  task?: string;
  version?: string;
  source: ModelSource;
  inputs?: ModelField[];
  outputs?: ModelField[];
  rateLimitRps?: number;
  registry?: ModelRegistryMetadata;
}

export interface UpdateModelInput {
  name?: string;
  description?: string | null;
  task?: string | null;
  source?: ModelSource;
  inputs?: ModelField[];
  outputs?: ModelField[];
  rateLimitRps?: number;
  registry?: ModelRegistryMetadata | null;
}

export interface ModelVersion {
  id: string;
  version: string;
  source: ModelSource;
  /** metadata as of this version — inherits the model's when the version omitted it */
  registry: ModelRegistryMetadata | null;
  createdAt: string;
}

export const models = {
  list: (query?: ListQuery) => get<Page<Model>>("/models", { query }),
  /** Provider catalog: auth requirement, default endpoint, model-listing support. */
  providers: () => get<{ items: ModelProviderMeta[] }>("/models/providers"),
  /** Probe an endpoint with credentials not yet saved — lists models, runs no inference. */
  testProvider: (body: ProviderTestInput) =>
    post<ProviderProbeResult>("/models/providers/test", { body }),
  /** Same probe for a saved model, using its stored endpoint + vaulted key. */
  test: (id: string) => post<ProviderProbeResult>(`/models/${id}/test`),
  get: (id: string) => get<Model>(`/models/${id}`),
  create: (body: CreateModelInput) => post<Model>("/models", { body }),
  update: (id: string, body: UpdateModelInput) => patch<Model>(`/models/${id}`, { body }),
  remove: (id: string) => del<void>(`/models/${id}`),
  upload: (file: FormData) =>
    post<{ uploadRef: string; filename: string; sizeBytes: number }>("/models/uploads", { body: file }),
  versions: {
    list: (id: string) => get<{ items: ModelVersion[] }>(`/models/${id}/versions`),
    /** `registry` omitted → the new version inherits the model's current metadata. */
    create: (
      id: string,
      body: { version: string; source: ModelSource; registry?: ModelRegistryMetadata },
    ) => post<Model>(`/models/${id}/versions`, { body }),
  },
  enableApi: (id: string) => post<Model>(`/models/${id}/enable-api`),
  disableApi: (id: string) => post<Model>(`/models/${id}/disable-api`),
  /**
   * 24h usage. `predictions24h` is every call, however it arrived; the two split
   * fields say whether that was the predict API or the assistant answering with it.
   */
  stats: (id: string) =>
    get<{
      predictions24h: number;
      p95LatencyMs: number;
      errorRate: number;
      predictRequests24h: number;
      assistantTurns24h: number;
      /** calls made by a workflow `model` task */
      workflowCalls24h: number;
    }>(`/models/${id}/stats`),
  /**
   * The Observe seam. `stats` is a 24h summary and nothing more — status, uptime,
   * error budget, charts and alert rules are what a monitored service gives you, so
   * monitoring a model creates one on the `model` scrape driver over the call
   * traffic it already writes. Creating is idempotent: a second call returns the
   * service the first one made.
   */
  monitorStatus: (id: string) =>
    get<{ monitored: boolean; serviceId: string | null }>(`/models/${id}/monitor`),
  monitor: (id: string, body?: { name?: string; team?: string | null; intervalSeconds?: number }) =>
    post<{ serviceId: string; created: boolean }>(`/models/${id}/monitor`, { body: body ?? {} }),
  /** Inputs as JSON matching the model's schema, or FormData for binary fields. */
  predict: (id: string, body: Record<string, unknown> | FormData) =>
    post<{ outputs: unknown; model: string; latency_ms: number }>(`/models/${id}/predict`, { body }),
};
