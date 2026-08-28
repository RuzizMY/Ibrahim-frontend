// Model registry — API-aligned types (re-exported from the API layer) plus the
// helpers the models UI uses to render endpoints, samples, and cURL snippets.
// Seed/mock data is gone: the pages read live data from `useModels()`.

import type {
  FieldType,
  Model,
  ModelField,
  ModelFramework,
  ModelProvider,
  ModelRegistryMetadata,
  ModelRiskLevel,
  ModelSource,
  ModelStage,
} from "@/lib/api/endpoints/models";

export type {
  FieldType,
  Model,
  ModelField,
  ModelFramework,
  ModelProvider,
  ModelRegistryMetadata,
  ModelRiskLevel,
  ModelSource,
  ModelStage,
};

// ─── Registry metadata labels (PLAN_8 P5) ───────────────────────────────────

export const STAGE_LABEL: Record<ModelStage, string> = {
  development: "Development",
  validation: "Validation",
  staging: "Staging",
  production: "Production",
  archived: "Archived",
};

/** Production is the one stage that should read as "live" at a glance. */
export const stageClass = (stage: ModelStage): string =>
  stage === "production"
    ? "border-emerald-500 text-emerald-500"
    : stage === "staging"
      ? "border-amber-500 text-amber-500"
      : stage === "archived"
        ? "text-muted-foreground"
        : "";

export const FRAMEWORK_LABEL: Record<ModelFramework, string> = {
  onnx: "ONNX",
  pytorch: "PyTorch",
  tensorflow: "TensorFlow",
  sklearn: "scikit-learn",
  xgboost: "XGBoost",
  lightgbm: "LightGBM",
  custom_python: "Custom Python",
  hosted_provider: "Hosted provider",
};

export const RISK_LABEL: Record<ModelRiskLevel, string> = {
  low: "Low",
  medium: "Medium",
  high: "High",
};

export const SECURITY_LABEL: Record<
  NonNullable<NonNullable<ModelRegistryMetadata["governance"]>["securityStatus"]>,
  string
> = {
  not_scanned: "Not scanned",
  passed: "Passed",
  warning: "Warning",
  failed: "Failed",
};

export const DEPLOY_POLICY_LABEL: Record<
  NonNullable<NonNullable<ModelRegistryMetadata["governance"]>["deploymentPolicy"]>,
  string
> = {
  manual_approval: "Manual approval",
  allow_staging: "Auto to staging",
  allow_production: "Auto to production",
};

/** Fallback labels — the live catalog from `GET /models/providers` wins where available. */
export const PROVIDER_LABEL: Record<ModelProvider, string> = {
  openai: "OpenAI",
  anthropic: "Anthropic",
  hf: "Hugging Face",
  replicate: "Replicate",
  bedrock: "AWS Bedrock",
  vertex: "Google Vertex AI",
  ollama: "Ollama (self-hosted)",
  openai_compatible: "OpenAI-compatible endpoint",
  gemini: "Google Gemini (AI Studio)",
  groq: "Groq",
  together: "Together AI",
  openrouter: "OpenRouter",
  deepseek: "DeepSeek",
  mistral: "Mistral AI",
  xai: "xAI (Grok)",
  cohere: "Cohere",
  azure_openai: "Azure OpenAI",
};

export const providerLabel = (provider: string): string =>
  PROVIDER_LABEL[provider as ModelProvider] ?? provider;

export const FIELD_TYPE_LABEL: Record<FieldType, string> = {
  string: "Text",
  number: "Number",
  boolean: "Boolean",
  json: "JSON object",
  image: "Image",
  audio: "Audio",
  video: "Video",
  file: "File (any)",
};

/** Suggested task presets — the API stores `task` as a free-form string. */
export const TASK_OPTIONS = [
  "classification",
  "regression",
  "generation",
  "embedding",
  "detection",
  "transcription",
  "other",
] as const;

const TASK_LABEL: Record<string, string> = {
  classification: "Classification",
  regression: "Regression",
  generation: "Text / content generation",
  embedding: "Embedding",
  detection: "Object detection",
  transcription: "Transcription",
  other: "Other",
};

export function taskLabel(task: string | null | undefined): string {
  if (!task) return "—";
  return TASK_LABEL[task] ?? task;
}

/** Types delivered as base64 / multipart rather than plain JSON values. */
export const BINARY_FIELD_TYPES: FieldType[] = ["image", "audio", "video", "file"];

/** Builder-local editable field (adds a stable id for React keys). */
export interface SchemaField {
  id: string;
  name: string;
  type: FieldType;
  required: boolean;
  description: string;
}

// ─── Helpers ────────────────────────────────────────────────────────────────

export function slugify(name: string): string {
  return name
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

export function newField(partial?: Partial<SchemaField>): SchemaField {
  return {
    id: `fld-${crypto.randomUUID().slice(0, 8)}`,
    name: "",
    type: "string",
    required: true,
    description: "",
    ...partial,
  };
}

/** Strip the builder-only `id` and empty descriptions before sending to the API. */
export function toModelFields(fields: SchemaField[]): ModelField[] {
  return fields.map((f) => ({
    name: f.name,
    type: f.type,
    required: f.required,
    ...(f.description ? { description: f.description } : {}),
  }));
}

/** Hydrate API fields into builder fields (adds ids, fills defaults). */
export function fromModelFields(fields: ModelField[] | undefined): SchemaField[] {
  return (fields ?? []).map((f) =>
    newField({
      name: f.name,
      type: f.type ?? "string",
      required: f.required ?? false,
      description: f.description ?? "",
    }),
  );
}

export function formatBytes(bytes: number): string {
  if (bytes >= 1e9) return `${(bytes / 1e9).toFixed(1)} GB`;
  if (bytes >= 1e6) return `${(bytes / 1e6).toFixed(1)} MB`;
  if (bytes >= 1e3) return `${(bytes / 1e3).toFixed(1)} KB`;
  return `${bytes} B`;
}

export function endpointPath(slug: string): string {
  return `/api/v1/models/${slug || "<model>"}/predict`;
}

const SAMPLE_VALUE: Record<FieldType, unknown> = {
  string: "example text",
  number: 42,
  boolean: true,
  json: { key: "value" },
  image: "<base64 or multipart part>",
  audio: "<base64 or multipart part>",
  video: "<base64 or multipart part>",
  file: "<base64 or multipart part>",
};

type FieldLike = { name?: string; type?: FieldType };

function fieldsToSample(fields: FieldLike[]): Record<string, unknown> {
  const body: Record<string, unknown> = {};
  fields.forEach((f, i) => {
    body[f.name || `field_${i + 1}`] = SAMPLE_VALUE[f.type ?? "string"];
  });
  return body;
}

export function sampleRequestJson(inputs: FieldLike[]): string {
  return JSON.stringify({ inputs: fieldsToSample(inputs) }, null, 2);
}

export function sampleResponseJson(outputs: FieldLike[]): string {
  return JSON.stringify(
    { outputs: fieldsToSample(outputs), model: "<slug>@<version>", latency_ms: 123 },
    null,
    2,
  );
}

export function hasBinaryInput(inputs: FieldLike[]): boolean {
  return inputs.some((f) => f.type != null && BINARY_FIELD_TYPES.includes(f.type));
}

export function curlSnippet(model: { slug: string; inputs: FieldLike[] }): string {
  const url = `https://ibrahim.internal${endpointPath(model.slug)}`;
  if (hasBinaryInput(model.inputs)) {
    const parts = model.inputs
      .map((f, i) => {
        const name = f.name || `field_${i + 1}`;
        return f.type != null && BINARY_FIELD_TYPES.includes(f.type)
          ? `  -F "${name}=@./${name}.${f.type === "image" ? "png" : "bin"}"`
          : `  -F "${name}=${String(SAMPLE_VALUE[f.type ?? "string"] ?? "value")}"`;
      })
      .join(" \\\n");
    return [
      `curl -X POST ${url} \\`,
      `  -H "Authorization: Bearer $IBRAHIM_API_KEY" \\`,
      parts || `  -F "input=@./input.bin"`,
    ].join("\n");
  }
  return [
    `curl -X POST ${url} \\`,
    `  -H "Authorization: Bearer $IBRAHIM_API_KEY" \\`,
    `  -H "Content-Type: application/json" \\`,
    `  -d '${JSON.stringify({ inputs: fieldsToSample(model.inputs) })}'`,
  ].join("\n");
}

/** Host (with port) of an endpoint URL, for compact source summaries. */
export function hostOf(url: string): string | null {
  try {
    return new URL(url).host;
  } catch {
    return null;
  }
}

export function sourceSummary(source: ModelSource): string {
  switch (source.kind) {
    case "upload":
      return `Uploaded artifact · ${source.uploadRef}`;
    case "path":
      return `Path · ${source.path}`;
    case "provider": {
      const endpoint = source.baseUrl ?? source.resolvedBaseUrl;
      const host = endpoint ? hostOf(endpoint) : null;
      return `${providerLabel(source.provider)} · ${source.modelId}${host ? ` · ${host}` : ""}`;
    }
  }
}

export const SOURCE_KIND_LABEL: Record<ModelSource["kind"], string> = {
  upload: "Uploaded file",
  path: "Path reference",
  provider: "External provider",
};
