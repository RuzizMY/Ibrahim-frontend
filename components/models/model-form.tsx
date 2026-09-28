"use client";

import { useMemo, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Frame, Pill, StatusPill } from "@/components/ops";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { toast } from "@/components/api/toast";
import { useWorkspaceSlug } from "@/lib/auth-store";
import { api, isApiError } from "@/lib/api";
import { useDatasets } from "@/hooks/api/useDatasets";
import { useModelProviders, useTestModelProvider } from "@/hooks/api/useModels";
import { useGitConnections, useGitRepos } from "@/hooks/api/usePipelines";
import { useWorkflowDatasets } from "@/hooks/api/useWorkflows";
import type {
  CreateModelInput,
  Model,
  ModelFramework,
  ModelProviderMeta,
  ModelRiskLevel,
  ModelSource,
  ModelStage,
  ProviderProbeResult,
} from "@/lib/api/endpoints/models";
import {
  curlSnippet,
  endpointPath,
  formatBytes,
  fromModelFields,
  hasBinaryInput,
  sampleRequestJson,
  sampleResponseJson,
  newField,
  slugify,
  taskLabel,
  FIELD_TYPE_LABEL,
  FRAMEWORK_LABEL,
  PROVIDER_LABEL,
  RISK_LABEL,
  STAGE_LABEL,
  TASK_OPTIONS,
  type FieldType,
  type ModelProvider,
  type SchemaField,
} from "@/lib/models";
import {
  AlertTriangle,
  AudioLines,
  Box,
  Braces,
  CheckCircle2,
  Cloud,
  File as FileIcon,
  FolderSymlink,
  Gauge,
  GitBranch,
  Globe,
  Hash,
  Image as ImageIcon,
  KeyRound,
  Link2,
  Loader2,
  Plug,
  Plus,
  Server,
  ShieldCheck,
  ToggleLeft,
  Trash2,
  Type,
  UploadCloud,
  Video,
  Workflow,
} from "lucide-react";

/**
 * The model form, shared by `/models/new` and `/models/[id]/edit`.
 *
 * One state hook plus a set of section components: the create wizard and the
 * edit page render the same controls over the same state, so a field added for
 * one is present in the other. The mode only ever decides what the backend can
 * accept — `PATCH /models/:id` has no `version` or `slug`, so edit hides them
 * rather than showing a control that cannot be saved.
 */

export type ModelFormMode = "create" | "edit";

type SourceKind = ModelSource["kind"];

const FIELD_TYPE_ICON: Record<FieldType, React.ElementType> = {
  string: Type,
  number: Hash,
  boolean: ToggleLeft,
  json: Braces,
  image: ImageIcon,
  audio: AudioLines,
  video: Video,
  file: FileIcon,
};

const FIELD_TYPES = Object.keys(FIELD_TYPE_LABEL) as FieldType[];
/** Used only until `GET /models/providers` answers — the catalog is the source of truth. */
const FALLBACK_PROVIDERS = Object.keys(PROVIDER_LABEL) as ModelProvider[];
const NONE = "__none__";

type MetricRow = { id: string; key: string; value: string };
type TrainingDatasetOption = { id: string; label: string; detail: string };

type SecurityStatus = "not_scanned" | "passed" | "warning" | "failed";
type DeploymentPolicy = "manual_approval" | "allow_staging" | "allow_production";

/** Registry metrics → editable rows; the three presets stay when a model has none. */
function metricRows(model?: Model): MetricRow[] {
  const stored = Object.entries(model?.registry?.metrics ?? {});
  if (stored.length > 0) {
    return stored.map(([key, value]) => ({
      id: `metric-${key}`,
      key,
      value: String(value),
    }));
  }
  return [
    { id: "metric-accuracy", key: "accuracy", value: "" },
    { id: "metric-f1", key: "f1", value: "" },
    { id: "metric-auc", key: "auc", value: "" },
  ];
}

export function useModelFormState(model?: Model) {
  const source = model?.source;
  const registry = model?.registry ?? undefined;
  const governance = registry?.governance;

  // ── Details ──
  const [name, setName] = useState(model?.name ?? "");
  const [description, setDescription] = useState(model?.description ?? "");
  const [task, setTask] = useState<string>(model?.task ?? "classification");
  const [version, setVersion] = useState(model?.version ?? "1.0.0");
  const [rateLimitRps, setRateLimitRps] = useState(String(model?.rateLimitRps ?? 100));

  // ── Registry metadata ──
  const [stage, setStage] = useState<ModelStage>(registry?.stage ?? "development");
  const [framework, setFramework] = useState<ModelFramework>(registry?.framework ?? "onnx");
  const [runtime, setRuntime] = useState(registry?.runtime ?? "");
  const [containerImage, setContainerImage] = useState(registry?.containerImage ?? "");
  const [dependencies, setDependencies] = useState((registry?.dependencies ?? []).join("\n"));

  // ── Git source context ──
  const [gitConnectionId, setGitConnectionId] = useState(registry?.git?.connectionId ?? NONE);
  const [gitRepo, setGitRepo] = useState(registry?.git?.repo ?? NONE);
  const [gitRef, setGitRef] = useState(registry?.git?.ref ?? "");
  const [gitCommit, setGitCommit] = useState(registry?.git?.commitSha ?? "");
  const [gitPath, setGitPath] = useState(registry?.git?.path ?? "");

  // ── Lineage ──
  const [datasetVersionId, setDatasetVersionId] = useState(registry?.lineage?.datasetVersionId ?? "");
  const [featureSetId, setFeatureSetId] = useState(registry?.lineage?.featureSetId ?? "");
  const [experimentRunId, setExperimentRunId] = useState(registry?.lineage?.experimentRunId ?? "");
  const [trainingJobId, setTrainingJobId] = useState(registry?.lineage?.trainingJobId ?? "");
  const [workflowRunId, setWorkflowRunId] = useState(registry?.lineage?.workflowRunId ?? "");

  // ── Metrics + governance ──
  const [metrics, setMetrics] = useState<MetricRow[]>(() => metricRows(model));
  const [owner, setOwner] = useState(governance?.owner ?? "");
  const [approvalRequired, setApprovalRequired] = useState(governance?.approvalRequired ?? true);
  const [riskLevel, setRiskLevel] = useState<ModelRiskLevel>(governance?.riskLevel ?? "medium");
  const [securityStatus, setSecurityStatus] = useState<SecurityStatus>(
    governance?.securityStatus ?? "not_scanned",
  );
  const [deploymentPolicy, setDeploymentPolicy] = useState<DeploymentPolicy>(
    governance?.deploymentPolicy ?? "manual_approval",
  );

  // ── Source ──
  const [sourceKind, setSourceKind] = useState<SourceKind>(source?.kind ?? "upload");
  // upload — an existing upload source is already valid, so its ref seeds the state
  const [uploadFile, setUploadFile] = useState<File | null>(null);
  const [uploadRef, setUploadRef] = useState<string | null>(
    source?.kind === "upload" ? source.uploadRef : null,
  );
  const [uploading, setUploading] = useState(false);
  // path
  const [path, setPath] = useState(source?.kind === "path" ? source.path : "");
  // provider
  const [provider, setProvider] = useState<ModelProvider>(
    source?.kind === "provider" ? source.provider : "openai",
  );
  const [providerModelId, setProviderModelId] = useState(
    source?.kind === "provider" ? source.modelId : "",
  );
  const [apiKey, setApiKey] = useState("");
  const [providerBaseUrl, setProviderBaseUrl] = useState(
    source?.kind === "provider" ? (source.baseUrl ?? "") : "",
  );
  const [probe, setProbe] = useState<ProviderProbeResult | null>(null);

  /**
   * A saved provider key is serialized as `{ set: true }`, never as the secret.
   * Leaving the field blank keeps the vaulted one (the backend reuses `credRef`),
   * so the placeholder has to say that instead of looking like an empty value.
   */
  const hasStoredKey =
    source?.kind === "provider" && typeof source.apiKey === "object" && source.apiKey?.set === true;

  const providers = useModelProviders();
  const testProvider = useTestModelProvider();
  const providerList: ModelProviderMeta[] = providers.data?.items ?? [];
  const meta = providerList.find((p) => p.kind === provider) ?? null;

  const gitConnections = useGitConnections({ limit: 100 });
  const repos = useGitRepos(gitConnectionId === NONE ? "" : gitConnectionId);
  const datasetsQuery = useDatasets({ limit: 100 });
  const workflowDatasetsQuery = useWorkflowDatasets({ limit: 100 });

  const trainingDatasets = useMemo<TrainingDatasetOption[]>(() => {
    const registered = (datasetsQuery.data?.items ?? []).map((dataset) => ({
      id: dataset.id,
      label: `${dataset.label} · current`,
      detail: `${dataset.fields.length} fields · registered dataset`,
    }));
    const workflowOutputs = (workflowDatasetsQuery.data?.items ?? []).map((dataset) => ({
      id: dataset.id,
      label: `${dataset.id} · workflow output`,
      detail: `${dataset.format}${dataset.rows === null ? "" : ` · ${dataset.rows} rows`}`,
    }));
    return [...registered, ...workflowOutputs];
  }, [datasetsQuery.data, workflowDatasetsQuery.data]);

  const selectProvider = (next: ModelProvider) => {
    setProvider(next);
    setProbe(null);
    setProviderBaseUrl("");
  };

  const handleTestProvider = async () => {
    setProbe(null);
    try {
      const result = await testProvider.mutateAsync({
        provider,
        ...(providerBaseUrl.trim() ? { baseUrl: providerBaseUrl.trim() } : {}),
        ...(apiKey.trim() ? { apiKey: apiKey.trim() } : {}),
        ...(providerModelId.trim() ? { modelId: providerModelId.trim() } : {}),
      });
      setProbe(result);
      if (result.status === "ok") {
        toast.success(`Reachable — ${result.models.length} model(s) in ${result.latencyMs} ms.`);
      } else if (result.status === "error") {
        toast.error(result.error?.message ?? "Provider check failed.");
      }
    } catch (err) {
      toast.error(isApiError(err) ? err.message : "Provider check failed.");
    }
  };

  const handleFilePick = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    setUploadFile(file);
    setUploadRef(null);
    setUploading(true);
    try {
      const fd = new FormData();
      fd.append("file", file);
      const res = await api.models.upload(fd);
      setUploadRef(res.uploadRef);
      toast.success(`Uploaded ${res.filename} (${formatBytes(res.sizeBytes)}).`);
    } catch (err) {
      setUploadFile(null);
      toast.error(isApiError(err) ? err.message : "Upload failed.");
    } finally {
      setUploading(false);
    }
  };

  // ── Schemas ──
  const [inputs, setInputs] = useState<SchemaField[]>(() =>
    model ? fromModelFields(model.inputs) : [newField({ name: "input", type: "string" })],
  );
  const [outputs, setOutputs] = useState<SchemaField[]>(() =>
    model ? fromModelFields(model.outputs) : [newField({ name: "result", type: "string" })],
  );

  const slug = model?.slug ?? slugify(name);

  const sourceValid = useMemo(() => {
    if (sourceKind === "upload") return uploadRef !== null;
    if (sourceKind === "path") return path.trim().length > 0;
    if (providerModelId.trim().length === 0) return false;
    // openai_compatible / Azure have no platform default — the model carries the endpoint
    return !meta?.baseUrlRequired || providerBaseUrl.trim().length > 0;
  }, [sourceKind, uploadRef, path, providerModelId, meta, providerBaseUrl]);

  const schemasValid =
    inputs.length > 0 &&
    inputs.every((f) => f.name.trim()) &&
    outputs.length > 0 &&
    outputs.every((f) => f.name.trim());

  const valid = name.trim().length > 0 && sourceValid && schemasValid;

  const buildSource = (): ModelSource => {
    if (sourceKind === "upload") {
      return { kind: "upload", uploadRef: uploadRef ?? "" };
    }
    if (sourceKind === "path") {
      return { kind: "path", path: path.trim() };
    }
    return {
      kind: "provider",
      provider,
      modelId: providerModelId.trim(),
      ...(providerBaseUrl.trim() ? { baseUrl: providerBaseUrl.trim() } : {}),
      // blank on an edit = keep the vaulted key; the backend reuses `credRef`
      ...(apiKey.trim() ? { apiKey: apiKey.trim() } : {}),
    };
  };

  const buildRegistry = (): NonNullable<CreateModelInput["registry"]> => {
    const dependencyLines = dependencies
      .split("\n")
      .map((line) => line.trim())
      .filter(Boolean);
    const metricValues = Object.fromEntries(
      metrics
        .map((m) => {
          const key = m.key.trim();
          const raw = m.value.trim();
          if (!key || !raw) return null;
          const numeric = Number(raw);
          return [key, Number.isFinite(numeric) ? numeric : raw] as const;
        })
        .filter((m): m is readonly [string, string | number] => m !== null),
    );

    return {
      stage,
      framework,
      ...(runtime.trim() ? { runtime: runtime.trim() } : {}),
      ...(containerImage.trim() ? { containerImage: containerImage.trim() } : {}),
      ...(dependencyLines.length > 0 ? { dependencies: dependencyLines } : {}),
      ...(gitConnectionId !== NONE ||
      gitRepo !== NONE ||
      gitRef.trim() ||
      gitCommit.trim() ||
      gitPath.trim()
        ? {
            git: {
              ...(gitConnectionId !== NONE ? { connectionId: gitConnectionId } : {}),
              ...(gitRepo !== NONE ? { repo: gitRepo } : {}),
              ...(gitRef.trim() ? { ref: gitRef.trim() } : {}),
              ...(gitCommit.trim() ? { commitSha: gitCommit.trim() } : {}),
              ...(gitPath.trim() ? { path: gitPath.trim() } : {}),
            },
          }
        : {}),
      ...(datasetVersionId.trim() ||
      featureSetId.trim() ||
      experimentRunId.trim() ||
      trainingJobId.trim() ||
      workflowRunId.trim()
        ? {
            lineage: {
              ...(datasetVersionId.trim() ? { datasetVersionId: datasetVersionId.trim() } : {}),
              ...(featureSetId.trim() ? { featureSetId: featureSetId.trim() } : {}),
              ...(experimentRunId.trim() ? { experimentRunId: experimentRunId.trim() } : {}),
              ...(trainingJobId.trim() ? { trainingJobId: trainingJobId.trim() } : {}),
              ...(workflowRunId.trim() ? { workflowRunId: workflowRunId.trim() } : {}),
            },
          }
        : {}),
      ...(Object.keys(metricValues).length > 0 ? { metrics: metricValues } : {}),
      governance: {
        ...(owner.trim() ? { owner: owner.trim() } : {}),
        approvalRequired,
        riskLevel,
        securityStatus,
        deploymentPolicy,
      },
    };
  };

  return {
    // details
    name, setName,
    description, setDescription,
    task, setTask,
    version, setVersion,
    rateLimitRps, setRateLimitRps,
    slug,
    // registry
    stage, setStage,
    framework, setFramework,
    runtime, setRuntime,
    containerImage, setContainerImage,
    dependencies, setDependencies,
    // git
    gitConnectionId, setGitConnectionId,
    gitRepo, setGitRepo,
    gitRef, setGitRef,
    gitCommit, setGitCommit,
    gitPath, setGitPath,
    gitConnections, repos,
    // lineage
    datasetVersionId, setDatasetVersionId,
    featureSetId, setFeatureSetId,
    experimentRunId, setExperimentRunId,
    trainingJobId, setTrainingJobId,
    workflowRunId, setWorkflowRunId,
    trainingDatasets,
    // metrics + governance
    metrics, setMetrics,
    owner, setOwner,
    approvalRequired, setApprovalRequired,
    riskLevel, setRiskLevel,
    securityStatus, setSecurityStatus,
    deploymentPolicy, setDeploymentPolicy,
    // source
    sourceKind, setSourceKind,
    uploadFile, uploadRef, uploading, handleFilePick,
    path, setPath,
    provider, selectProvider,
    providerModelId, setProviderModelId,
    apiKey, setApiKey, hasStoredKey,
    providerBaseUrl, setProviderBaseUrl,
    probe, setProbe, handleTestProvider, testProvider,
    providerList, meta,
    // schemas
    inputs, setInputs,
    outputs, setOutputs,
    // derived
    sourceValid, schemasValid, valid,
    buildSource, buildRegistry,
  };
}

export type ModelFormState = ReturnType<typeof useModelFormState>;

// ─── Form section ────────────────────────────────────────────────────────────

/** One form section as a Frame: workspace / models / <mode> / section. */
export function FormSection({
  title,
  description,
  icon,
  mode,
  className,
  children,
}: {
  title: string;
  description?: React.ReactNode;
  icon?: React.ReactNode;
  mode: ModelFormMode;
  className?: string;
  children: React.ReactNode;
}) {
  const workspace = useWorkspaceSlug();
  return (
    <Frame crumbs={[workspace, "models", mode, title.toLowerCase()]}>
      <div>
        <p className="flex items-center gap-2 text-sm font-semibold text-foreground">
          {icon && <span className="text-fg-subtle [&_svg]:size-4">{icon}</span>}
          {title}
        </p>
        {description && <p className="mt-0.5 text-[13px] text-muted-foreground">{description}</p>}
      </div>
      <div className={className}>{children}</div>
    </Frame>
  );
}

// ─── Details ─────────────────────────────────────────────────────────────────

export function DetailsFields({ form, mode }: { form: ModelFormState; mode: ModelFormMode }) {
  return (
    <FormSection
      mode={mode}
      title="Details"
      description="Name and purpose of the model."
      className="grid gap-4 md:grid-cols-2"
    >
      <div className="space-y-1.5">
        <span className="text-xs text-muted-foreground">Name</span>
        <Input
          value={form.name}
          onChange={(e) => form.setName(e.target.value)}
          placeholder="e.g. Churn Predictor"
          className="h-8 text-xs"
        />
        {form.slug && <p className="text-[11px] text-fg-subtle">slug: {form.slug}</p>}
      </div>
      {mode === "create" ? (
        <div className="space-y-1.5">
          <span className="text-xs text-muted-foreground">Version</span>
          <Input
            value={form.version}
            onChange={(e) => form.setVersion(e.target.value)}
            placeholder="1.0.0"
            className="h-8 text-xs tabular-nums"
          />
        </div>
      ) : (
        <div className="space-y-1.5">
          <span className="text-xs text-muted-foreground">Rate limit (req/s)</span>
          <Input
            value={form.rateLimitRps}
            onChange={(e) => form.setRateLimitRps(e.target.value)}
            placeholder="100"
            className="h-8 text-xs tabular-nums"
          />
          <p className="text-[11px] text-fg-subtle">
            Version {form.version} and the slug are fixed — a new version is registered, never edited.
          </p>
        </div>
      )}
      <div className="space-y-1.5">
        <span className="text-xs text-muted-foreground">Task</span>
        <Select value={form.task} onValueChange={(v) => form.setTask(v ?? "other")}>
          <SelectTrigger className="h-8 text-xs w-full">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {TASK_OPTIONS.map((t) => (
              <SelectItem key={t} value={t}>
                {taskLabel(t)}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
      <div className="space-y-1.5 md:col-span-2">
        <span className="text-xs text-muted-foreground">Description</span>
        <Textarea
          value={form.description}
          onChange={(e) => form.setDescription(e.target.value)}
          placeholder="What does this model do?"
          className="text-xs min-h-16"
        />
      </div>
    </FormSection>
  );
}

// ─── Registry metadata ───────────────────────────────────────────────────────

export function RegistryFields({ form, mode }: { form: ModelFormState; mode: ModelFormMode }) {
  return (
    <FormSection
      mode={mode}
      title="Registry Metadata"
      icon={<Box />}
      description="Version metadata used by the Model Registry before approval, deployment, and monitoring."
      className="grid gap-4 md:grid-cols-2"
    >
      <div className="space-y-1.5">
        <span className="text-xs text-muted-foreground">Stage</span>
        <Select
          value={form.stage}
          onValueChange={(v) => form.setStage((v as ModelStage) ?? "development")}
        >
          <SelectTrigger className="h-8 text-xs w-full">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {(Object.keys(STAGE_LABEL) as ModelStage[]).map((s) => (
              <SelectItem key={s} value={s}>
                {STAGE_LABEL[s]}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
      <div className="space-y-1.5">
        <span className="text-xs text-muted-foreground">Framework</span>
        <Select
          value={form.framework}
          onValueChange={(v) => form.setFramework((v as ModelFramework) ?? "onnx")}
        >
          <SelectTrigger className="h-8 text-xs w-full">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {(Object.keys(FRAMEWORK_LABEL) as ModelFramework[]).map((f) => (
              <SelectItem key={f} value={f}>
                {FRAMEWORK_LABEL[f]}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
      <div className="space-y-1.5">
        <span className="text-xs text-muted-foreground">Runtime</span>
        <Input
          value={form.runtime}
          onChange={(e) => form.setRuntime(e.target.value)}
          placeholder="onnxruntime 1.19, torch 2.4, python 3.12..."
          className="h-8 text-xs"
        />
      </div>
      <div className="space-y-1.5">
        <span className="text-xs text-muted-foreground">Container image</span>
        <Input
          value={form.containerImage}
          onChange={(e) => form.setContainerImage(e.target.value)}
          placeholder="registry.example.com/ml/churn:v1.0.0"
          className="h-8 text-xs"
        />
      </div>
      <div className="space-y-1.5 md:col-span-2">
        <span className="text-xs text-muted-foreground">Dependencies</span>
        <Textarea
          value={form.dependencies}
          onChange={(e) => form.setDependencies(e.target.value)}
          placeholder={"numpy==2.1.0\nscikit-learn==1.5.1\nxgboost==2.1.0"}
          className="min-h-24 text-xs font-mono"
        />
        <p className="text-[11px] text-muted-foreground">
          One dependency per line. These become reproducibility metadata for the model version.
        </p>
      </div>
    </FormSection>
  );
}

// ─── Git source context ──────────────────────────────────────────────────────

export function GitFields({ form, mode }: { form: ModelFormState; mode: ModelFormMode }) {
  return (
    <FormSection
      mode={mode}
      title="Git Source"
      icon={<GitBranch />}
      description="Link this model version to the code that trained, packaged, or served it."
      className="grid gap-4 md:grid-cols-2"
    >
      <div className="space-y-1.5">
        <span className="text-xs text-muted-foreground">Git connection</span>
        <Select
          value={form.gitConnectionId}
          onValueChange={(v) => {
            form.setGitConnectionId(v || NONE);
            form.setGitRepo(NONE);
          }}
        >
          <SelectTrigger className="h-8 text-xs w-full">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={NONE}>No Git connection</SelectItem>
            {(form.gitConnections.data?.items ?? []).map((connection) => (
              <SelectItem key={connection.id} value={connection.id}>
                {connection.provider} · {connection.accountLogin}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
      <div className="space-y-1.5">
        <span className="text-xs text-muted-foreground">Repository</span>
        <Select
          value={form.gitRepo}
          onValueChange={(v) => form.setGitRepo(v || NONE)}
          disabled={form.gitConnectionId === NONE || form.repos.isLoading}
        >
          <SelectTrigger className="h-8 text-xs w-full">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={NONE}>
              {form.gitConnectionId === NONE ? "Choose a connection first" : "No repository"}
            </SelectItem>
            {(form.repos.data?.items ?? []).map((repo) => (
              <SelectItem key={repo.fullName} value={repo.fullName}>
                {repo.fullName}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
      <div className="space-y-1.5">
        <span className="text-xs text-muted-foreground">Ref / branch / tag</span>
        <Input
          value={form.gitRef}
          onChange={(e) => form.setGitRef(e.target.value)}
          placeholder="main, v1.0.0, release/churn"
          className="h-8 text-xs"
        />
      </div>
      <div className="space-y-1.5">
        <span className="text-xs text-muted-foreground">Commit SHA</span>
        <Input
          value={form.gitCommit}
          onChange={(e) => form.setGitCommit(e.target.value)}
          placeholder="abc123..."
          className="h-8 text-xs"
        />
      </div>
      <div className="space-y-1.5 md:col-span-2">
        <span className="text-xs text-muted-foreground">Model/code path</span>
        <Input
          value={form.gitPath}
          onChange={(e) => form.setGitPath(e.target.value)}
          placeholder="models/churn/train.py or serving/model.py"
          className="h-8 text-xs"
        />
      </div>
    </FormSection>
  );
}

// ─── Lineage ─────────────────────────────────────────────────────────────────

export function LineageFields({ form, mode }: { form: ModelFormState; mode: ModelFormMode }) {
  return (
    <FormSection
      mode={mode}
      title="Lineage"
      icon={<Link2 />}
      description="Connect this version to the exact dataset, feature set, experiment, and training workflow that produced it."
      className="grid gap-4 md:grid-cols-2"
    >
      <div className="space-y-1.5">
        <span className="text-xs text-muted-foreground">Training / evaluation dataset</span>
        <Select
          value={form.datasetVersionId || NONE}
          onValueChange={(v) => form.setDatasetVersionId(v === NONE || v === null ? "" : v)}
        >
          <SelectTrigger className="h-8 text-xs w-full">
            <SelectValue placeholder="Pick a dataset version" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={NONE}>No dataset lineage</SelectItem>
            {form.trainingDatasets.map((option) => (
              <SelectItem key={option.id} value={option.id}>
                {option.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <p className="text-[11px] text-muted-foreground">
          {form.trainingDatasets.find((option) => option.id === form.datasetVersionId)?.detail ??
            "Choose a registered dataset or a workflow output used for training/evaluation."}
        </p>
      </div>
      <div className="space-y-1.5">
        <span className="text-xs text-muted-foreground">Feature set ID</span>
        <Input
          value={form.featureSetId}
          onChange={(e) => form.setFeatureSetId(e.target.value)}
          placeholder="fs_..."
          className="h-8 text-xs"
        />
      </div>
      <div className="space-y-1.5">
        <span className="text-xs text-muted-foreground">Experiment run ID</span>
        <Input
          value={form.experimentRunId}
          onChange={(e) => form.setExperimentRunId(e.target.value)}
          placeholder="exprun_..."
          className="h-8 text-xs"
        />
      </div>
      <div className="space-y-1.5">
        <span className="text-xs text-muted-foreground">Training job ID</span>
        <Input
          value={form.trainingJobId}
          onChange={(e) => form.setTrainingJobId(e.target.value)}
          placeholder="train_..."
          className="h-8 text-xs"
        />
      </div>
      <div className="space-y-1.5 md:col-span-2">
        <span className="text-xs text-muted-foreground flex items-center gap-1">
          <Workflow className="size-3" />
          Workflow run ID
        </span>
        <Input
          value={form.workflowRunId}
          onChange={(e) => form.setWorkflowRunId(e.target.value)}
          placeholder="run_..."
          className="h-8 text-xs"
        />
      </div>
    </FormSection>
  );
}

// ─── Source ──────────────────────────────────────────────────────────────────

export function SourceFields({ form, mode }: { form: ModelFormState; mode: ModelFormMode }) {
  const { meta, probe } = form;
  const fileInputRef = useRef<HTMLInputElement>(null);
  return (
    <FormSection
      mode={mode}
      title="Model Source"
      description="Upload a file, reference weights on a storage path (for large models), or use a hosted provider."
    >
      <Tabs
        value={form.sourceKind}
        onValueChange={(v) => form.setSourceKind((v as SourceKind) ?? "upload")}
      >
        <TabsList className="w-full">
          <TabsTrigger value="upload" className="text-xs">
            <UploadCloud className="size-3.5" />
            Upload file
          </TabsTrigger>
          <TabsTrigger value="path" className="text-xs">
            <FolderSymlink className="size-3.5" />
            Storage path
          </TabsTrigger>
          <TabsTrigger value="provider" className="text-xs">
            <Cloud className="size-3.5" />
            External provider
          </TabsTrigger>
        </TabsList>

        {/* Upload */}
        <TabsContent value="upload" className="pt-4 space-y-4">
          <input
            ref={fileInputRef}
            type="file"
            className="hidden"
            accept=".onnx,.pt,.pth,.gguf,.safetensors,.pkl,.pb,.bin"
            onChange={form.handleFilePick}
          />
          <div
            className="rounded-lg border border-dashed border-border-strong p-8 flex flex-col items-center justify-center text-center cursor-pointer transition-colors duration-200 hover:border-border-strong hover:bg-elev-2"
            onClick={() => !form.uploading && fileInputRef.current?.click()}
          >
            {form.uploading ? (
              <>
                <Loader2 className="mb-2 size-8 animate-spin text-fg-subtle" />
                <p className="text-sm font-medium">Uploading…</p>
              </>
            ) : form.uploadFile ? (
              <>
                <UploadCloud className="mb-2 size-8 text-ok" />
                <p className="text-sm font-medium text-foreground">{form.uploadFile.name}</p>
                <p className="mt-1 tabular-nums text-xs text-muted-foreground">
                  {formatBytes(form.uploadFile.size)}
                  {form.uploadRef && <span className="text-ok"> · uploaded</span>}
                </p>
              </>
            ) : form.uploadRef ? (
              <>
                <UploadCloud className="mb-2 size-8 text-ok" />
                <p className="text-sm font-medium text-foreground">Current weights</p>
                <p className="mt-1 break-all text-xs text-muted-foreground">{form.uploadRef}</p>
                <p className="mt-1 text-xs text-fg-subtle">Click to replace with another file.</p>
              </>
            ) : (
              <>
                <UploadCloud className="mb-2 size-8 text-fg-subtle" />
                <p className="text-sm font-medium">Click to choose a model file</p>
                <p className="text-xs text-muted-foreground mt-1">
                  ONNX, TorchScript, GGUF, Safetensors, Pickle…
                </p>
              </>
            )}
          </div>
          <p className="text-xs text-muted-foreground">
            Very large weights? Use the <span className="font-medium text-foreground">Storage path</span>{" "}
            tab and point directly at the file instead of uploading.
          </p>
        </TabsContent>

        {/* Path */}
        <TabsContent value="path" className="pt-4 space-y-4">
          <div className="space-y-1.5">
            <span className="text-xs text-muted-foreground">Path / URI</span>
            <Input
              value={form.path}
              onChange={(e) => form.setPath(e.target.value)}
              placeholder="s3://ml-artifacts/my-model/weights.gguf or /mnt/models/weights.onnx"
              className="h-8 text-xs"
            />
          </div>
          <p className="text-xs text-muted-foreground">
            The serving runtime reads weights directly from this location — nothing is copied. Ideal for
            multi-gigabyte models.
          </p>
        </TabsContent>

        {/* Provider */}
        <TabsContent value="provider" className="pt-4 space-y-4">
          <div className="grid gap-4 md:grid-cols-2">
            <div className="space-y-1.5">
              <span className="text-xs text-muted-foreground">Provider</span>
              <Select
                value={form.provider}
                onValueChange={(v) => form.selectProvider((v as ModelProvider) ?? "openai")}
              >
                <SelectTrigger className="h-8 text-xs w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {form.providerList.length > 0
                    ? form.providerList.map((p) => (
                        <SelectItem key={p.kind} value={p.kind}>
                          {p.label}
                        </SelectItem>
                      ))
                    : FALLBACK_PROVIDERS.map((p) => (
                        <SelectItem key={p} value={p}>
                          {PROVIDER_LABEL[p]}
                        </SelectItem>
                      ))}
                </SelectContent>
              </Select>
              {meta && (
                <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                  {meta.selfHosted && (
                    <StatusPill status="ok" className="gap-1">
                      <Server className="size-2.5" />
                      self-hosted
                    </StatusPill>
                  )}
                  <Pill className="px-2 text-[11px]">
                    {meta.auth === "none"
                      ? "no API key"
                      : meta.auth === "optional"
                        ? "API key optional"
                        : "API key required"}
                  </Pill>
                  <a
                    href={meta.docsUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="text-[11px] text-muted-foreground hover:text-foreground underline"
                  >
                    docs
                  </a>
                </div>
              )}
            </div>
            <div className="space-y-1.5">
              <span className="text-xs text-muted-foreground">Model ID</span>
              <Input
                value={form.providerModelId}
                onChange={(e) => form.setProviderModelId(e.target.value)}
                placeholder={meta?.modelIdPlaceholder ?? "model identifier"}
                className="h-8 text-xs"
              />
              {probe && probe.models.length > 0 && (
                <Select
                  value={probe.models.includes(form.providerModelId) ? form.providerModelId : ""}
                  onValueChange={(v) => form.setProviderModelId(v ?? "")}
                >
                  <SelectTrigger className="h-8 text-xs w-full">
                    <SelectValue placeholder={`Pick from ${probe.models.length} discovered model(s)`} />
                  </SelectTrigger>
                  <SelectContent>
                    {probe.models.map((m) => (
                      <SelectItem key={m} value={m}>
                        {m}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              )}
            </div>

            {(meta?.baseUrlEditable ?? true) && (
              <div className="space-y-1.5 md:col-span-2">
                <span className="text-xs text-muted-foreground flex items-center gap-1">
                  <Globe className="size-3" />
                  Base URL
                  {meta?.baseUrlRequired ? (
                    <span className="text-error">*</span>
                  ) : (
                    <span className="text-[11px]">(optional)</span>
                  )}
                </span>
                <Input
                  value={form.providerBaseUrl}
                  onChange={(e) => {
                    form.setProviderBaseUrl(e.target.value);
                    form.setProbe(null);
                  }}
                  placeholder={meta?.defaultBaseUrl || "http://10.0.0.5:8000"}
                  className="h-8 text-xs"
                />
                <p className="text-[11px] text-muted-foreground">
                  {meta?.note ??
                    "Leave blank to use the platform default. The backend calls this URL, so it must be reachable from the server — not just from your browser."}
                </p>
              </div>
            )}

            {meta?.auth !== "none" && (
              <div className="space-y-1.5 md:col-span-2">
                <span className="text-xs text-muted-foreground flex items-center gap-1">
                  <KeyRound className="size-3" />
                  API key
                  {meta?.auth === "optional" && <span className="text-[11px]">(optional)</span>}
                </span>
                <Input
                  type="password"
                  value={form.apiKey}
                  onChange={(e) => {
                    form.setApiKey(e.target.value);
                    form.setProbe(null);
                  }}
                  placeholder={form.hasStoredKey ? "•••••••• stored in the vault" : "sk-…"}
                  className="h-8 text-xs"
                />
                <p className="text-[11px] text-muted-foreground">
                  {form.hasStoredKey
                    ? "A key is already stored. Leave this blank to keep it, or type a new one to replace it."
                    : "Stored encrypted in the vault; only referenced by the model after saving."}
                </p>
              </div>
            )}

            {/* Connectivity check — lists the endpoint's models, runs no inference */}
            <div className="md:col-span-2 space-y-2">
              <Button
                variant="outline"
                size="sm"
                className="h-8 text-xs"
                onClick={form.handleTestProvider}
                disabled={
                  form.testProvider.isPending || (meta?.baseUrlRequired && !form.providerBaseUrl.trim())
                }
              >
                {form.testProvider.isPending ? (
                  <Loader2 className="size-3.5 animate-spin" />
                ) : (
                  <Plug className="size-3.5" />
                )}
                Test connection
              </Button>
              {form.hasStoredKey && !form.apiKey.trim() && (
                <p className="text-[11px] text-fg-subtle">
                  This check runs without the stored key — it probes the endpoint as an anonymous caller.
                  Use Test connection on the model itself to check the vaulted credential.
                </p>
              )}
              {probe && (
                <div className="space-y-1 rounded-md border border-border bg-elev-2 p-3">
                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    {probe.status === "ok" ? (
                      <>
                        <CheckCircle2 className="size-3.5 text-ok" />
                        <span className="text-ok font-medium">Connected</span>
                        <span className="text-muted-foreground">
                          {probe.models.length} model(s) · {probe.latencyMs} ms
                        </span>
                      </>
                    ) : (
                      <>
                        <AlertTriangle
                          className={
                            probe.status === "error" ? "size-3.5 text-error" : "size-3.5 text-warn"
                          }
                        />
                        <span
                          className={
                            probe.status === "error"
                              ? "text-error font-medium"
                              : "text-warn font-medium"
                          }
                        >
                          {probe.status === "error" ? "Failed" : "Not verifiable"}
                        </span>
                        <span className="text-muted-foreground">{probe.error?.message}</span>
                      </>
                    )}
                  </div>
                  <p className="break-all text-[11px] text-fg-subtle">{probe.baseUrl}</p>
                  {probe.modelIdFound === false && (
                    <p className="text-[11px] text-warn">
                      `{form.providerModelId}` is not in the endpoint&apos;s model list — it may still work
                      if the endpoint pulls on demand (Ollama) or routes aliases.
                    </p>
                  )}
                </div>
              )}
            </div>
          </div>
        </TabsContent>
      </Tabs>
    </FormSection>
  );
}

// ─── Schema builder card ─────────────────────────────────────────────────────

export function SchemaCard({
  title,
  description,
  fields,
  setFields,
  addLabel,
  mode,
}: {
  title: string;
  description: string;
  fields: SchemaField[];
  setFields: React.Dispatch<React.SetStateAction<SchemaField[]>>;
  addLabel: string;
  mode: ModelFormMode;
}) {
  const updateField = (id: string, patch: Partial<SchemaField>) =>
    setFields((prev) => prev.map((f) => (f.id === id ? { ...f, ...patch } : f)));
  const removeField = (id: string) => setFields((prev) => prev.filter((f) => f.id !== id));

  return (
    <FormSection mode={mode} title={title} description={description} className="space-y-2">
      {fields.map((field) => {
        const TypeIcon = FIELD_TYPE_ICON[field.type];
        return (
          <div
            key={field.id}
            className="grid gap-2 md:grid-cols-[1fr_160px_1fr_auto_auto] items-center rounded-md border border-border bg-elev-2 p-2"
          >
            <Input
              value={field.name}
              onChange={(e) => updateField(field.id, { name: e.target.value })}
              placeholder="field_name"
              className="h-8 text-xs"
            />
            <Select
              value={field.type}
              onValueChange={(v) => updateField(field.id, { type: (v as FieldType) ?? "string" })}
            >
              <SelectTrigger className="h-8 text-xs w-full">
                <div className="flex items-center gap-1.5">
                  <TypeIcon className="size-3.5 text-muted-foreground" />
                  <SelectValue />
                </div>
              </SelectTrigger>
              <SelectContent>
                {FIELD_TYPES.map((t) => {
                  const Icon = FIELD_TYPE_ICON[t];
                  return (
                    <SelectItem key={t} value={t}>
                      <div className="flex items-center gap-1.5">
                        <Icon className="size-3.5" />
                        {FIELD_TYPE_LABEL[t]}
                      </div>
                    </SelectItem>
                  );
                })}
              </SelectContent>
            </Select>
            <Input
              value={field.description}
              onChange={(e) => updateField(field.id, { description: e.target.value })}
              placeholder="Description (optional)"
              className="h-8 text-xs"
            />
            <Button
              variant="outline"
              size="sm"
              className={
                field.required ? "h-8 bg-ok/12 text-[11px] text-ok" : "h-8 text-[11px] text-fg-subtle"
              }
              onClick={() => updateField(field.id, { required: !field.required })}
            >
              {field.required ? "required" : "optional"}
            </Button>
            <Button
              variant="ghost"
              size="icon"
              className="size-8 text-fg-subtle hover:text-error"
              disabled={fields.length === 1}
              onClick={() => removeField(field.id)}
            >
              <Trash2 className="size-3.5" />
            </Button>
          </div>
        );
      })}

      <Button
        variant="outline"
        size="sm"
        className="mt-2"
        onClick={() => setFields((prev) => [...prev, newField()])}
      >
        <Plus className="size-3.5" />
        {addLabel}
      </Button>
    </FormSection>
  );
}

// ─── Evaluation metrics ──────────────────────────────────────────────────────

export function MetricsFields({ form, mode }: { form: ModelFormState; mode: ModelFormMode }) {
  return (
    <FormSection
      mode={mode}
      title="Evaluation Metrics"
      icon={<Gauge />}
      description="Capture offline evaluation results so versions can be compared before promotion."
      className="space-y-2"
    >
      {form.metrics.map((metric) => (
        <div key={metric.id} className="grid gap-2 md:grid-cols-[1fr_1fr_auto]">
          <Input
            value={metric.key}
            onChange={(e) =>
              form.setMetrics((prev) =>
                prev.map((m) => (m.id === metric.id ? { ...m, key: e.target.value } : m)),
              )
            }
            placeholder="metric_name"
            className="h-8 text-xs"
          />
          <Input
            value={metric.value}
            onChange={(e) =>
              form.setMetrics((prev) =>
                prev.map((m) => (m.id === metric.id ? { ...m, value: e.target.value } : m)),
              )
            }
            placeholder="0.942"
            className="h-8 text-xs tabular-nums"
          />
          <Button
            variant="ghost"
            size="icon"
            className="size-8 text-fg-subtle hover:text-error"
            disabled={form.metrics.length === 1}
            onClick={() => form.setMetrics((prev) => prev.filter((m) => m.id !== metric.id))}
          >
            <Trash2 className="size-3.5" />
          </Button>
        </div>
      ))}
      <Button
        variant="outline"
        size="sm"
        onClick={() =>
          form.setMetrics((prev) => [
            ...prev,
            { id: `metric-${crypto.randomUUID().slice(0, 8)}`, key: "", value: "" },
          ])
        }
      >
        <Plus className="size-3.5" />
        Add metric
      </Button>
    </FormSection>
  );
}

// ─── Governance ──────────────────────────────────────────────────────────────

export function GovernanceFields({ form, mode }: { form: ModelFormState; mode: ModelFormMode }) {
  return (
    <FormSection
      mode={mode}
      title="Governance"
      icon={<ShieldCheck />}
      description="Policy metadata used for approvals, audit, security review, and production deployment."
      className="grid gap-4 md:grid-cols-2"
    >
      <div className="space-y-1.5">
        <span className="text-xs text-muted-foreground">Owner</span>
        <Input
          value={form.owner}
          onChange={(e) => form.setOwner(e.target.value)}
          placeholder="ml-team@company.com"
          className="h-8 text-xs"
        />
      </div>
      <div className="space-y-1.5">
        <span className="text-xs text-muted-foreground">Risk level</span>
        <Select
          value={form.riskLevel}
          onValueChange={(v) => form.setRiskLevel((v as ModelRiskLevel) ?? "medium")}
        >
          <SelectTrigger className="h-8 text-xs w-full">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {(Object.keys(RISK_LABEL) as ModelRiskLevel[]).map((risk) => (
              <SelectItem key={risk} value={risk}>
                {RISK_LABEL[risk]}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
      <div className="space-y-1.5">
        <span className="text-xs text-muted-foreground">Approval</span>
        <Button
          variant="outline"
          className={
            form.approvalRequired
              ? "h-8 w-full justify-start bg-warn/12 text-warn"
              : "h-8 w-full justify-start text-muted-foreground"
          }
          onClick={() => form.setApprovalRequired((v) => !v)}
        >
          {form.approvalRequired ? "Approval required" : "No approval required"}
        </Button>
      </div>
      <div className="space-y-1.5">
        <span className="text-xs text-muted-foreground">Security status</span>
        <Select
          value={form.securityStatus}
          onValueChange={(v) => form.setSecurityStatus((v as SecurityStatus) ?? "not_scanned")}
        >
          <SelectTrigger className="h-8 text-xs w-full">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="not_scanned">Not scanned</SelectItem>
            <SelectItem value="passed">Passed</SelectItem>
            <SelectItem value="warning">Warning</SelectItem>
            <SelectItem value="failed">Failed</SelectItem>
          </SelectContent>
        </Select>
      </div>
      <div className="space-y-1.5 md:col-span-2">
        <span className="text-xs text-muted-foreground">Deployment policy</span>
        <Select
          value={form.deploymentPolicy}
          onValueChange={(v) => form.setDeploymentPolicy((v as DeploymentPolicy) ?? "manual_approval")}
        >
          <SelectTrigger className="h-8 text-xs w-full">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="manual_approval">Manual approval before production</SelectItem>
            <SelectItem value="allow_staging">Allow staging deploys only</SelectItem>
            <SelectItem value="allow_production">Allow production deploys</SelectItem>
          </SelectContent>
        </Select>
      </div>
    </FormSection>
  );
}

// ─── Generated API ───────────────────────────────────────────────────────────

/** The prediction endpoint the schemas above generate — same contract on create and edit. */
export function PredictionContract({ form, mode }: { form: ModelFormState; mode: ModelFormMode }) {
  return (
    <FormSection
      mode={mode}
      title="Prediction Contract"
      icon={<Globe />}
      description={
        mode === "create"
          ? "A prediction endpoint generated from the schemas above. Enable it from the Model Registry after registering."
          : "The prediction endpoint these schemas generate. Changing a field changes what callers must send."
      }
      className="space-y-4"
    >
      <div className="flex flex-wrap items-center gap-2">
        <StatusPill status="ok">POST</StatusPill>
        <span className="min-w-0 break-all text-xs">{endpointPath(form.slug)}</span>
        {hasBinaryInput(form.inputs) && <StatusPill status="warn">multipart/form-data</StatusPill>}
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <div className="space-y-1.5">
          <span className="text-xs text-muted-foreground">Sample request</span>
          <pre className="rounded-md border border-border bg-elev-2 p-3 font-mono text-[11px] text-muted-foreground overflow-x-auto whitespace-pre">
            {sampleRequestJson(form.inputs)}
          </pre>
        </div>
        <div className="space-y-1.5">
          <span className="text-xs text-muted-foreground">Sample response</span>
          <pre className="rounded-md border border-border bg-elev-2 p-3 font-mono text-[11px] text-muted-foreground overflow-x-auto whitespace-pre">
            {sampleResponseJson(form.outputs)}
          </pre>
        </div>
      </div>

      <div className="space-y-1.5">
        <span className="text-xs text-muted-foreground">cURL</span>
        <pre className="rounded-md border border-border bg-elev-2 p-3 font-mono text-[11px] text-muted-foreground overflow-x-auto whitespace-pre">
          {curlSnippet({ slug: form.slug, inputs: form.inputs })}
        </pre>
      </div>
    </FormSection>
  );
}
