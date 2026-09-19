"use client";

import { useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Eyebrow, Frame, Pill, StatusPill } from "@/components/ops";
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
import { useAuthStore } from "@/lib/auth-store";
import { api, isApiError } from "@/lib/api";
import { useDatasets } from "@/hooks/api/useDatasets";
import { useCreateModel, useModelProviders, useTestModelProvider } from "@/hooks/api/useModels";
import { useGitConnections, useGitRepos } from "@/hooks/api/usePipelines";
import { useWorkflowDatasets } from "@/hooks/api/useWorkflows";
import type {
  CreateModelInput,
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
  hasBinaryInput,
  newField,
  sampleRequestJson,
  sampleResponseJson,
  slugify,
  toModelFields,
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
  ArrowLeft,
  UploadCloud,
  FolderSymlink,
  Cloud,
  Plus,
  Trash2,
  Type,
  Hash,
  ToggleLeft,
  Braces,
  Image as ImageIcon,
  AudioLines,
  Video,
  File as FileIcon,
  KeyRound,
  Globe,
  Loader2,
  Server,
  Plug,
  CheckCircle2,
  AlertTriangle,
  Box,
  GitBranch,
  Link2,
  Gauge,
  ShieldCheck,
  Workflow,
} from "lucide-react";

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

export default function NewModelPage() {
  const router = useRouter();
  const create = useCreateModel();
  const gitConnections = useGitConnections({ limit: 100 });
  const datasetsQuery = useDatasets({ limit: 100 });
  const workflowDatasetsQuery = useWorkflowDatasets({ limit: 100 });

  // ── Details ──
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [task, setTask] = useState<string>("classification");
  const [version, setVersion] = useState("1.0.0");

  // ── Registry metadata ──
  const [stage, setStage] = useState<ModelStage>("development");
  const [framework, setFramework] = useState<ModelFramework>("onnx");
  const [runtime, setRuntime] = useState("");
  const [containerImage, setContainerImage] = useState("");
  const [dependencies, setDependencies] = useState("");

  // ── Git source context ──
  const [gitConnectionId, setGitConnectionId] = useState(NONE);
  const [gitRepo, setGitRepo] = useState(NONE);
  const [gitRef, setGitRef] = useState("");
  const [gitCommit, setGitCommit] = useState("");
  const [gitPath, setGitPath] = useState("");
  const repos = useGitRepos(gitConnectionId === NONE ? "" : gitConnectionId);

  // ── Lineage ──
  const [datasetVersionId, setDatasetVersionId] = useState("");
  const [featureSetId, setFeatureSetId] = useState("");
  const [experimentRunId, setExperimentRunId] = useState("");
  const [trainingJobId, setTrainingJobId] = useState("");
  const [workflowRunId, setWorkflowRunId] = useState("");

  // ── Metrics + governance ──
  const [metrics, setMetrics] = useState<MetricRow[]>([
    { id: "metric-accuracy", key: "accuracy", value: "" },
    { id: "metric-f1", key: "f1", value: "" },
    { id: "metric-auc", key: "auc", value: "" },
  ]);
  const [owner, setOwner] = useState("");
  const [approvalRequired, setApprovalRequired] = useState(true);
  const [riskLevel, setRiskLevel] = useState<ModelRiskLevel>("medium");
  const [securityStatus, setSecurityStatus] = useState<"not_scanned" | "passed" | "warning" | "failed">("not_scanned");
  const [deploymentPolicy, setDeploymentPolicy] = useState<"manual_approval" | "allow_staging" | "allow_production">("manual_approval");

  // ── Source ──
  const [sourceKind, setSourceKind] = useState<SourceKind>("upload");
  // upload
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [uploadFile, setUploadFile] = useState<File | null>(null);
  const [uploadRef, setUploadRef] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  // path
  const [path, setPath] = useState("");
  // provider
  const [provider, setProvider] = useState<ModelProvider>("openai");
  const [providerModelId, setProviderModelId] = useState("");
  const [apiKey, setApiKey] = useState("");
  const [providerBaseUrl, setProviderBaseUrl] = useState("");
  const [probe, setProbe] = useState<ProviderProbeResult | null>(null);
  const providers = useModelProviders();
  const testProvider = useTestModelProvider();
  const providerList: ModelProviderMeta[] = providers.data?.items ?? [];
  const meta = providerList.find((p) => p.kind === provider) ?? null;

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

  // ── Schemas ──
  const [inputs, setInputs] = useState<SchemaField[]>([
    newField({ name: "input", type: "string" }),
  ]);
  const [outputs, setOutputs] = useState<SchemaField[]>([
    newField({ name: "result", type: "string" }),
  ]);

  const slug = slugify(name);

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

  const canRegister = name.trim().length > 0 && sourceValid && schemasValid && !create.isPending;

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
      ...(apiKey.trim() ? { apiKey: apiKey.trim() } : {}),
    };
  };

  const buildRegistry = (): CreateModelInput["registry"] => {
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

  const handleRegister = async () => {
    if (!canRegister) return;
    const body: CreateModelInput = {
      name: name.trim(),
      slug: slug || undefined,
      description: description.trim() || undefined,
      task: task || undefined,
      version: version.trim() || undefined,
      source: buildSource(),
      inputs: toModelFields(inputs),
      outputs: toModelFields(outputs),
      registry: buildRegistry(),
    };
    try {
      const model = await create.mutateAsync(body);
      toast.success(`Registered ${model.name}.`);
      router.push("/models");
    } catch (err) {
      toast.error(isApiError(err) ? err.message : "Could not register model.");
    }
  };

  return (
    <div className="max-w-5xl space-y-6 p-6">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div>
          <Link
            href="/models"
            className="flex w-fit items-center gap-1.5 text-xs text-fg-subtle transition-colors hover:text-foreground"
          >
            <ArrowLeft className="size-3.5" />
            Back to models
          </Link>
          <Eyebrow className="mt-3">ml · models · new</Eyebrow>
          <h1 className="mt-1.5 text-2xl font-semibold tracking-tight">Register Model Version</h1>
          <p className="mt-1 text-[13px] text-muted-foreground">
            Bring your own weights or connect a hosted provider, capture registry metadata, define the I/O contract, and prepare a prediction API.
          </p>
        </div>
      </div>

      {/* ── Details ── */}
      <Section
        title="Details"
        description="Name and purpose of the model."
        className="grid gap-4 md:grid-cols-2"
      >
          <div className="space-y-1.5">
            <span className="text-xs text-muted-foreground">Name</span>
            <Input
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. Churn Predictor"
              className="h-8 text-xs"
            />
            {slug && (
              <p className="text-[11px] text-fg-subtle">slug: {slug}</p>
            )}
          </div>
          <div className="space-y-1.5">
            <span className="text-xs text-muted-foreground">Version</span>
            <Input
              value={version}
              onChange={(e) => setVersion(e.target.value)}
              placeholder="1.0.0"
              className="h-8 text-xs tabular-nums"
            />
          </div>
          <div className="space-y-1.5">
            <span className="text-xs text-muted-foreground">Task</span>
            <Select value={task} onValueChange={(v) => setTask(v ?? "other")}>
              <SelectTrigger className="h-8 text-xs w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {TASK_OPTIONS.map((t) => (
                  <SelectItem key={t} value={t}>{taskLabel(t)}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1.5 md:col-span-2">
            <span className="text-xs text-muted-foreground">Description</span>
            <Textarea
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="What does this model do?"
              className="text-xs min-h-16"
            />
          </div>
      </Section>

      {/* ── Registry metadata ── */}
      <Section
        title="Registry Metadata"
        icon={<Box />}
        description="Version metadata used by the Model Registry before approval, deployment, and monitoring."
        className="grid gap-4 md:grid-cols-2"
      >
          <div className="space-y-1.5">
            <span className="text-xs text-muted-foreground">Stage</span>
            <Select value={stage} onValueChange={(v) => setStage((v as ModelStage) ?? "development")}>
              <SelectTrigger className="h-8 text-xs w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {(Object.keys(STAGE_LABEL) as ModelStage[]).map((s) => (
                  <SelectItem key={s} value={s}>{STAGE_LABEL[s]}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1.5">
            <span className="text-xs text-muted-foreground">Framework</span>
            <Select value={framework} onValueChange={(v) => setFramework((v as ModelFramework) ?? "onnx")}>
              <SelectTrigger className="h-8 text-xs w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {(Object.keys(FRAMEWORK_LABEL) as ModelFramework[]).map((f) => (
                  <SelectItem key={f} value={f}>{FRAMEWORK_LABEL[f]}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1.5">
            <span className="text-xs text-muted-foreground">Runtime</span>
            <Input
              value={runtime}
              onChange={(e) => setRuntime(e.target.value)}
              placeholder="onnxruntime 1.19, torch 2.4, python 3.12..."
              className="h-8 text-xs"
            />
          </div>
          <div className="space-y-1.5">
            <span className="text-xs text-muted-foreground">Container image</span>
            <Input
              value={containerImage}
              onChange={(e) => setContainerImage(e.target.value)}
              placeholder="registry.example.com/ml/churn:v1.0.0"
              className="h-8 text-xs"
            />
          </div>
          <div className="space-y-1.5 md:col-span-2">
            <span className="text-xs text-muted-foreground">Dependencies</span>
            <Textarea
              value={dependencies}
              onChange={(e) => setDependencies(e.target.value)}
              placeholder={"numpy==2.1.0\nscikit-learn==1.5.1\nxgboost==2.1.0"}
              className="min-h-24 text-xs font-mono"
            />
            <p className="text-[11px] text-muted-foreground">One dependency per line. These become reproducibility metadata for the model version.</p>
          </div>
      </Section>

      {/* ── Git source context ── */}
      <Section
        title="Git Source"
        icon={<GitBranch />}
        description="Link this model version to the code that trained, packaged, or served it."
        className="grid gap-4 md:grid-cols-2"
      >
          <div className="space-y-1.5">
            <span className="text-xs text-muted-foreground">Git connection</span>
            <Select
              value={gitConnectionId}
              onValueChange={(v) => {
                setGitConnectionId(v || NONE);
                setGitRepo(NONE);
              }}
            >
              <SelectTrigger className="h-8 text-xs w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={NONE}>No Git connection</SelectItem>
                {(gitConnections.data?.items ?? []).map((connection) => (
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
              value={gitRepo}
              onValueChange={(v) => setGitRepo(v || NONE)}
              disabled={gitConnectionId === NONE || repos.isLoading}
            >
              <SelectTrigger className="h-8 text-xs w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={NONE}>
                  {gitConnectionId === NONE ? "Choose a connection first" : "No repository"}
                </SelectItem>
                {(repos.data?.items ?? []).map((repo) => (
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
              value={gitRef}
              onChange={(e) => setGitRef(e.target.value)}
              placeholder="main, v1.0.0, release/churn"
              className="h-8 text-xs"
            />
          </div>
          <div className="space-y-1.5">
            <span className="text-xs text-muted-foreground">Commit SHA</span>
            <Input
              value={gitCommit}
              onChange={(e) => setGitCommit(e.target.value)}
              placeholder="abc123..."
              className="h-8 text-xs"
            />
          </div>
          <div className="space-y-1.5 md:col-span-2">
            <span className="text-xs text-muted-foreground">Model/code path</span>
            <Input
              value={gitPath}
              onChange={(e) => setGitPath(e.target.value)}
              placeholder="models/churn/train.py or serving/model.py"
              className="h-8 text-xs"
            />
          </div>
      </Section>

      {/* ── Lineage ── */}
      <Section
        title="Lineage"
        icon={<Link2 />}
        description="Connect this version to the exact dataset, feature set, experiment, and training workflow that produced it."
        className="grid gap-4 md:grid-cols-2"
      >
          <div className="space-y-1.5">
            <span className="text-xs text-muted-foreground">Training / evaluation dataset</span>
            <Select value={datasetVersionId || NONE} onValueChange={(v) => setDatasetVersionId(v === NONE || v === null ? "" : v)}>
              <SelectTrigger className="h-8 text-xs w-full">
                <SelectValue placeholder="Pick a dataset version" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={NONE}>No dataset lineage</SelectItem>
                {trainingDatasets.map((option) => (
                  <SelectItem key={option.id} value={option.id}>
                    {option.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <p className="text-[11px] text-muted-foreground">
              {trainingDatasets.find((option) => option.id === datasetVersionId)?.detail ??
                "Choose a registered dataset or a workflow output used for training/evaluation."}
            </p>
          </div>
          <div className="space-y-1.5">
            <span className="text-xs text-muted-foreground">Feature set ID</span>
            <Input value={featureSetId} onChange={(e) => setFeatureSetId(e.target.value)} placeholder="fs_..." className="h-8 text-xs" />
          </div>
          <div className="space-y-1.5">
            <span className="text-xs text-muted-foreground">Experiment run ID</span>
            <Input value={experimentRunId} onChange={(e) => setExperimentRunId(e.target.value)} placeholder="exprun_..." className="h-8 text-xs" />
          </div>
          <div className="space-y-1.5">
            <span className="text-xs text-muted-foreground">Training job ID</span>
            <Input value={trainingJobId} onChange={(e) => setTrainingJobId(e.target.value)} placeholder="train_..." className="h-8 text-xs" />
          </div>
          <div className="space-y-1.5 md:col-span-2">
            <span className="text-xs text-muted-foreground flex items-center gap-1">
              <Workflow className="size-3" />
              Workflow run ID
            </span>
            <Input value={workflowRunId} onChange={(e) => setWorkflowRunId(e.target.value)} placeholder="run_..." className="h-8 text-xs" />
          </div>
      </Section>

      {/* ── Source ── */}
      <Section
        title="Model Source"
        description="Upload a file, reference weights on a storage path (for large models), or use a hosted provider."
      >
          <Tabs
            value={sourceKind}
            onValueChange={(v) => setSourceKind((v as SourceKind) ?? "upload")}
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
                onChange={handleFilePick}
              />
              <div
                className="rounded-lg border border-dashed border-border-strong p-8 flex flex-col items-center justify-center text-center cursor-pointer transition-colors duration-200 hover:border-border-strong hover:bg-elev-2"
                onClick={() => !uploading && fileInputRef.current?.click()}
              >
                {uploading ? (
                  <>
                    <Loader2 className="mb-2 size-8 animate-spin text-fg-subtle" />
                    <p className="text-sm font-medium">Uploading…</p>
                  </>
                ) : uploadFile ? (
                  <>
                    <UploadCloud className="mb-2 size-8 text-ok" />
                    <p className="text-sm font-medium text-foreground">{uploadFile.name}</p>
                    <p className="mt-1 tabular-nums text-xs text-muted-foreground">
                      {formatBytes(uploadFile.size)}
                      {uploadRef && <span className="text-ok"> · uploaded</span>}
                    </p>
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
                Very large weights? Use the <span className="font-medium text-foreground">Storage path</span> tab
                and point directly at the file instead of uploading.
              </p>
            </TabsContent>

            {/* Path */}
            <TabsContent value="path" className="pt-4 space-y-4">
              <div className="space-y-1.5">
                <span className="text-xs text-muted-foreground">Path / URI</span>
                <Input
                  value={path}
                  onChange={(e) => setPath(e.target.value)}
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
                    value={provider}
                    onValueChange={(v) => selectProvider((v as ModelProvider) ?? "openai")}
                  >
                    <SelectTrigger className="h-8 text-xs w-full">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {providerList.length > 0
                        ? providerList.map((p) => (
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
                    value={providerModelId}
                    onChange={(e) => setProviderModelId(e.target.value)}
                    placeholder={meta?.modelIdPlaceholder ?? "model identifier"}
                    className="h-8 text-xs"
                  />
                  {probe && probe.models.length > 0 && (
                    <Select
                      value={probe.models.includes(providerModelId) ? providerModelId : ""}
                      onValueChange={(v) => setProviderModelId(v ?? "")}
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
                      value={providerBaseUrl}
                      onChange={(e) => {
                        setProviderBaseUrl(e.target.value);
                        setProbe(null);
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
                      value={apiKey}
                      onChange={(e) => {
                        setApiKey(e.target.value);
                        setProbe(null);
                      }}
                      placeholder="sk-…"
                      className="h-8 text-xs"
                    />
                    <p className="text-[11px] text-muted-foreground">
                      Stored encrypted in the vault; only referenced by the model after saving.
                    </p>
                  </div>
                )}

                {/* Connectivity check — lists the endpoint's models, runs no inference */}
                <div className="md:col-span-2 space-y-2">
                  <Button
                    variant="outline"
                    size="sm"
                    className="h-8 text-xs"
                    onClick={handleTestProvider}
                    disabled={testProvider.isPending || (meta?.baseUrlRequired && !providerBaseUrl.trim())}
                  >
                    {testProvider.isPending ? (
                      <Loader2 className="size-3.5 animate-spin" />
                    ) : (
                      <Plug className="size-3.5" />
                    )}
                    Test connection
                  </Button>
                  {probe && (
                    <div className="space-y-1 rounded-md border border-border bg-elev-2 p-3">
                      <div className="flex items-center gap-2 text-xs">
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
                                probe.status === "error"
                                  ? "size-3.5 text-error"
                                  : "size-3.5 text-warn"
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
                          `{providerModelId}` is not in the endpoint&apos;s model list — it may still work if the
                          endpoint pulls on demand (Ollama) or routes aliases.
                        </p>
                      )}
                    </div>
                  )}
                </div>
              </div>
            </TabsContent>
          </Tabs>
      </Section>

      {/* ── Input schema ── */}
      <SchemaCard
        title="Input Schema"
        description="Fields the caller sends. Image / audio / file inputs switch the API to multipart uploads."
        fields={inputs}
        setFields={setInputs}
        addLabel="Add input field"
      />

      {/* ── Output schema ── */}
      <SchemaCard
        title="Output Schema"
        description="Fields returned in the prediction response."
        fields={outputs}
        setFields={setOutputs}
        addLabel="Add output field"
      />

      {/* ── Evaluation metrics ── */}
      <Section
        title="Evaluation Metrics"
        icon={<Gauge />}
        description="Capture offline evaluation results so versions can be compared before promotion."
        className="space-y-2"
      >
          {metrics.map((metric) => (
            <div key={metric.id} className="grid gap-2 md:grid-cols-[1fr_1fr_auto]">
              <Input
                value={metric.key}
                onChange={(e) =>
                  setMetrics((prev) =>
                    prev.map((m) => (m.id === metric.id ? { ...m, key: e.target.value } : m)),
                  )
                }
                placeholder="metric_name"
                className="h-8 text-xs"
              />
              <Input
                value={metric.value}
                onChange={(e) =>
                  setMetrics((prev) =>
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
                disabled={metrics.length === 1}
                onClick={() => setMetrics((prev) => prev.filter((m) => m.id !== metric.id))}
              >
                <Trash2 className="size-3.5" />
              </Button>
            </div>
          ))}
          <Button
            variant="outline"
            size="sm"
            onClick={() =>
              setMetrics((prev) => [
                ...prev,
                { id: `metric-${crypto.randomUUID().slice(0, 8)}`, key: "", value: "" },
              ])
            }
          >
            <Plus className="size-3.5" />
            Add metric
          </Button>
      </Section>

      {/* ── Governance ── */}
      <Section
        title="Governance"
        icon={<ShieldCheck />}
        description="Policy metadata used for approvals, audit, security review, and production deployment."
        className="grid gap-4 md:grid-cols-2"
      >
          <div className="space-y-1.5">
            <span className="text-xs text-muted-foreground">Owner</span>
            <Input
              value={owner}
              onChange={(e) => setOwner(e.target.value)}
              placeholder="ml-team@company.com"
              className="h-8 text-xs"
            />
          </div>
          <div className="space-y-1.5">
            <span className="text-xs text-muted-foreground">Risk level</span>
            <Select value={riskLevel} onValueChange={(v) => setRiskLevel((v as ModelRiskLevel) ?? "medium")}>
              <SelectTrigger className="h-8 text-xs w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {(Object.keys(RISK_LABEL) as ModelRiskLevel[]).map((risk) => (
                  <SelectItem key={risk} value={risk}>{RISK_LABEL[risk]}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1.5">
            <span className="text-xs text-muted-foreground">Approval</span>
            <Button
              variant="outline"
              className={
                approvalRequired
                  ? "h-8 w-full justify-start bg-warn/12 text-warn"
                  : "h-8 w-full justify-start text-muted-foreground"
              }
              onClick={() => setApprovalRequired((v) => !v)}
            >
              {approvalRequired ? "Approval required" : "No approval required"}
            </Button>
          </div>
          <div className="space-y-1.5">
            <span className="text-xs text-muted-foreground">Security status</span>
            <Select
              value={securityStatus}
              onValueChange={(v) =>
                setSecurityStatus((v as typeof securityStatus) ?? "not_scanned")
              }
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
              value={deploymentPolicy}
              onValueChange={(v) =>
                setDeploymentPolicy((v as typeof deploymentPolicy) ?? "manual_approval")
              }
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
      </Section>

      {/* ── Generated API ── */}
      <Section
        title="Prediction Contract"
        icon={<Globe />}
        description="A prediction endpoint generated from the schemas above. Enable it from the Model Registry after registering."
        className="space-y-4"
      >
          <div className="flex items-center gap-2">
            <StatusPill status="ok">POST</StatusPill>
            <span className="text-xs">{endpointPath(slug)}</span>
            {hasBinaryInput(inputs) && (
              <StatusPill status="warn">multipart/form-data</StatusPill>
            )}
          </div>

          <div className="grid gap-4 lg:grid-cols-2">
            <div className="space-y-1.5">
              <span className="text-xs text-muted-foreground">Sample request</span>
              <pre className="rounded-md border border-border bg-elev-2 p-3 font-mono text-[11px] text-muted-foreground overflow-x-auto whitespace-pre">
                {sampleRequestJson(inputs)}
              </pre>
            </div>
            <div className="space-y-1.5">
              <span className="text-xs text-muted-foreground">Sample response</span>
              <pre className="rounded-md border border-border bg-elev-2 p-3 font-mono text-[11px] text-muted-foreground overflow-x-auto whitespace-pre">
                {sampleResponseJson(outputs)}
              </pre>
            </div>
          </div>

          <div className="space-y-1.5">
            <span className="text-xs text-muted-foreground">cURL</span>
            <pre className="rounded-md border border-border bg-elev-2 p-3 font-mono text-[11px] text-muted-foreground overflow-x-auto whitespace-pre">
              {curlSnippet({ slug, inputs })}
            </pre>
          </div>
      </Section>

      {/* ── Footer ── */}
      <div className="flex justify-end gap-2 pb-6">
        <Link href="/models">
          <Button variant="outline">Cancel</Button>
        </Link>
        <Button className="cta" disabled={!canRegister} onClick={handleRegister}>
          {create.isPending && <Loader2 className="size-3.5 animate-spin" />}
          Register Version
        </Button>
      </div>
    </div>
  );
}

// ─── Form section ────────────────────────────────────────────────────────────

/** One form section as a Frame: workspace / models / new / section, title + description, then the body. */
function Section({
  title,
  description,
  icon,
  className,
  children,
}: {
  title: string;
  description?: React.ReactNode;
  icon?: React.ReactNode;
  className?: string;
  children: React.ReactNode;
}) {
  const workspace = useAuthStore((st) => st.workspaces.find((w) => w.id === st.activeWorkspaceId) ?? null);
  return (
    <Frame crumbs={[workspace?.slug ?? "workspace", "models", "new", title.toLowerCase()]}>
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

// ─── Schema builder card ─────────────────────────────────────────────────────

function SchemaCard({
  title,
  description,
  fields,
  setFields,
  addLabel,
}: {
  title: string;
  description: string;
  fields: SchemaField[];
  setFields: React.Dispatch<React.SetStateAction<SchemaField[]>>;
  addLabel: string;
}) {
  const updateField = (id: string, patch: Partial<SchemaField>) =>
    setFields((prev) => prev.map((f) => (f.id === id ? { ...f, ...patch } : f)));
  const removeField = (id: string) =>
    setFields((prev) => prev.filter((f) => f.id !== id));

  return (
    <Section
        title={title}
        description={description}
        className="space-y-2"
      >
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
                  field.required
                    ? "h-8 bg-ok/12 text-[11px] text-ok"
                    : "h-8 text-[11px] text-fg-subtle"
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
      </Section>
  );
}
