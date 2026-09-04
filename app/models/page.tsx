"use client";

import { useState } from "react";
import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Separator } from "@/components/ui/separator";
import { Textarea } from "@/components/ui/textarea";
import { QueryState } from "@/components/api/QueryState";
import { ExplainWithAssistant } from "@/components/assistant/ExplainWithAssistant";
import { toast } from "@/components/api/toast";
import { useLayoutStore } from "@/lib/store";
import { api, isApiError } from "@/lib/api";
import { queryKeys } from "@/hooks/api/queryKeys";
import {
  useModels,
  useDeleteModel,
  useModelMonitor,
  useMonitorModel,
  useSetModelApiEnabled,
  usePredict,
  useTestModel,
} from "@/hooks/api/useModels";
import {
  curlSnippet,
  endpointPath,
  providerLabel,
  sampleRequestJson,
  sampleResponseJson,
  sourceSummary,
  taskLabel,
  hasBinaryInput,
  stageClass,
  DEPLOY_POLICY_LABEL,
  FIELD_TYPE_LABEL,
  FRAMEWORK_LABEL,
  RISK_LABEL,
  SECURITY_LABEL,
  SOURCE_KIND_LABEL,
  STAGE_LABEL,
  type Model,
  type ModelRegistryMetadata,
} from "@/lib/models";
import {
  Plus,
  BrainCircuit,
  UploadCloud,
  FolderSymlink,
  Cloud,
  Trash2,
  Globe,
  ArrowRightLeft,
  Loader2,
  Power,
  Play,
  Plug,
  Activity,
  ExternalLink,
} from "lucide-react";

const STATUS_BADGE: Record<string, string> = {
  ready: "border-emerald-500 text-emerald-500",
  active: "border-emerald-500 text-emerald-500",
  deploying: "border-amber-500 text-amber-500",
  pending: "border-amber-500 text-amber-500",
  error: "border-destructive text-destructive",
  failed: "border-destructive text-destructive",
};

const statusClass = (status: string) => STATUS_BADGE[status] ?? "border-amber-500 text-amber-500";

const SOURCE_ICON = {
  upload: UploadCloud,
  path: FolderSymlink,
  provider: Cloud,
} as const;

export default function ModelsPage() {
  const query = useModels();
  const del = useDeleteModel();
  const toggle = useSetModelApiEnabled();
  const { setRightPanel } = useLayoutStore();

  const models = query.data?.items ?? [];

  const openApiPanel = (model: Model) => {
    setRightPanel(`API — ${model.name}`, <ModelApiPanel model={model} />, { width: "w-[42rem]" });
  };

  const handleToggle = async (model: Model) => {
    try {
      await toggle.mutateAsync({ id: model.id, enabled: !model.apiEnabled });
      toast.success(model.apiEnabled ? "API disabled." : "API enabled.");
    } catch (err) {
      toast.error(isApiError(err) ? err.message : "Could not update API state.");
    }
  };

  const handleDelete = async (model: Model) => {
    if (!window.confirm(`Delete model "${model.name}"? This cannot be undone.`)) return;
    try {
      await del.mutateAsync(model.id);
      toast.success("Model deleted.");
    } catch (err) {
      toast.error(isApiError(err) ? err.message : "Could not delete model.");
    }
  };

  return (
    <div className="p-6 space-y-6">
      <div className="flex items-center justify-between">
        <div className="flex flex-col gap-2">
          <h1 className="text-3xl font-bold tracking-tight">Model Registry</h1>
          <p className="text-muted-foreground">
            Register model families from file uploads, storage paths, or external providers — then expose approved versions as prediction APIs.
          </p>
        </div>
        <Link href="/models/new">
          <Button>
            <Plus className="mr-2 h-4 w-4" />
            Add Model
          </Button>
        </Link>
      </div>

      <QueryState
        isLoading={query.isLoading}
        isError={query.isError}
        error={query.error}
        isEmpty={models.length === 0}
        onRetry={() => query.refetch()}
        emptyIcon={BrainCircuit}
        emptyTitle="No models registered"
        emptyText="Upload a model file, point to weights on storage, or connect a hosted provider."
      >
        <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
          {models.map((model) => {
            const SourceIcon = SOURCE_ICON[model.source.kind];
            return (
              <Card key={model.id} className="flex flex-col">
                <CardHeader className="pb-4">
                  <div className="flex items-start justify-between">
                    <div className="flex items-center gap-2">
                      <div className="p-2 bg-muted rounded-md">
                        <SourceIcon className="h-5 w-5 text-primary" />
                      </div>
                      <div>
                        <CardTitle className="text-base">{model.name}</CardTitle>
                        <CardDescription>
                          {SOURCE_KIND_LABEL[model.source.kind]} · v{model.version}
                        </CardDescription>
                      </div>
                    </div>
                    <Badge variant="outline" className={statusClass(model.status)}>
                      {model.status}
                    </Badge>
                  </div>
                </CardHeader>
                <CardContent className="flex-1 flex flex-col gap-3">
                  <p className="text-xs text-muted-foreground line-clamp-2">
                    {model.description || "No description."}
                  </p>

                  <div className="flex flex-wrap gap-1.5">
                    {model.registry?.stage && (
                      <Badge variant="outline" className={`text-[10px] ${stageClass(model.registry.stage)}`}>
                        {STAGE_LABEL[model.registry.stage]}
                      </Badge>
                    )}
                    <Badge variant="outline" className="text-[10px]">{taskLabel(model.task)}</Badge>
                    <Badge variant="outline" className="text-[10px]">
                      {model.inputs.length} in / {model.outputs.length} out
                    </Badge>
                    {model.registry?.framework && (
                      <Badge variant="outline" className="text-[10px]">
                        {FRAMEWORK_LABEL[model.registry.framework]}
                      </Badge>
                    )}
                    {model.apiEnabled && (
                      <Badge variant="outline" className="text-[10px] border-emerald-500 text-emerald-500">
                        API live
                      </Badge>
                    )}
                  </div>

                  <div className="text-xs font-mono text-muted-foreground bg-muted/50 p-2 rounded border border-border truncate">
                    {sourceSummary(model.source)}
                  </div>

                  {model.apiEnabled && (
                    <div className="text-xs font-mono text-muted-foreground bg-muted/50 p-2 rounded border border-border truncate">
                      POST {endpointPath(model.slug)}
                    </div>
                  )}

                  <div className="flex gap-2 mt-auto pt-2">
                    <Link href={`/models/${model.id}`} className="flex-1">
                      <Button variant="outline" size="sm" className="w-full">
                        <BrainCircuit className="mr-1.5 h-3.5 w-3.5" />
                        Details
                      </Button>
                    </Link>
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => openApiPanel(model)}
                    >
                      <Globe className="mr-1.5 h-3.5 w-3.5" />
                      API
                    </Button>
                    <Button
                      variant="ghost"
                      size="icon"
                      className={
                        model.apiEnabled
                          ? "h-8 w-8 text-emerald-500"
                          : "h-8 w-8 text-muted-foreground"
                      }
                      title={model.apiEnabled ? "Disable API" : "Enable API"}
                      disabled={toggle.isPending}
                      onClick={() => handleToggle(model)}
                    >
                      <Power className="h-3.5 w-3.5" />
                    </Button>
                    {/* PLAN_9 N7 — the model drawer: traffic and stage read first, and
                        promoting or opening the API becomes a proposal, not an act */}
                    <ExplainWithAssistant
                      iconOnly
                      variant="ghost"
                      label="Ask the assistant about this model"
                      scope={{ kind: "model", id: model.slug, label: model.name }}
                      seed="How is this model performing?"
                    />
                    <Button
                      variant="ghost"
                      size="icon"
                      className="h-8 w-8 text-muted-foreground hover:text-destructive"
                      disabled={del.isPending}
                      onClick={() => handleDelete(model)}
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </Button>
                  </div>
                </CardContent>
              </Card>
            );
          })}
        </div>
      </QueryState>
    </div>
  );
}

// ─── Right panel: generated API details, stats, and try-it ───────────────────

function ModelApiPanel({ model }: { model: Model }) {
  const stats = useQuery({
    queryKey: queryKeys.models({ id: model.id, stats: true }),
    queryFn: () => api.models.stats(model.id),
    enabled: model.apiEnabled,
  });

  return (
    <div className="p-4 space-y-4 text-sm">
      <div className="space-y-1.5">
        <div className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">Endpoint</div>
        <div className="flex items-center gap-2">
          <Badge variant="outline" className="border-emerald-500 text-emerald-500 font-mono text-[10px]">
            POST
          </Badge>
          <span className="font-mono text-xs break-all">{endpointPath(model.slug)}</span>
        </div>
        <p className="text-xs text-muted-foreground">
          Authenticated with <span className="font-mono">Authorization: Bearer &lt;key&gt;</span>.
        </p>
        {!model.apiEnabled && (
          <p className="text-xs text-amber-500">API is disabled — enable it to serve predictions.</p>
        )}
      </div>

      {model.registry && <RegistryPanel registry={model.registry} />}

      {model.source.kind === "provider" && <ProviderHealth model={model} />}

      {model.apiEnabled && (
        <>
          <Separator />
          <div className="space-y-1.5">
            <div className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">Stats (24h)</div>
            {stats.isLoading ? (
              <div className="flex items-center gap-2 text-xs text-muted-foreground">
                <Loader2 className="h-3.5 w-3.5 animate-spin" /> Loading…
              </div>
            ) : stats.isError ? (
              <p className="text-xs text-muted-foreground">Stats unavailable.</p>
            ) : (
              <>
                <div className="grid grid-cols-3 gap-2">
                  <Stat label="Calls" value={String(stats.data?.predictions24h ?? 0)} />
                  <Stat label="p95" value={`${stats.data?.p95LatencyMs ?? 0} ms`} />
                  <Stat label="Errors" value={`${((stats.data?.errorRate ?? 0) * 100).toFixed(1)}%`} />
                </div>
                {/* a model the assistant or a workflow calls is in use even with no predict traffic */}
                <p className="text-[11px] text-muted-foreground">
                  {stats.data?.predictRequests24h ?? 0} via the predict API ·{" "}
                  {stats.data?.assistantTurns24h ?? 0} assistant turns ·{" "}
                  {stats.data?.workflowCalls24h ?? 0} workflow tasks
                </p>
              </>
            )}
          </div>

          <MonitorPanel model={model} />
        </>
      )}

      <Separator />

      <div className="space-y-1.5">
        <div className="text-xs font-semibold text-muted-foreground uppercase tracking-wider flex items-center gap-1.5">
          <ArrowRightLeft className="h-3 w-3" />
          Inputs
        </div>
        {model.inputs.map((f, i) => (
          <div key={`${f.name}-${i}`} className="flex items-center justify-between text-xs bg-muted/50 rounded border border-border px-2 py-1.5">
            <span className="font-mono truncate">{f.name}</span>
            <span className="text-muted-foreground shrink-0 ml-2">
              {FIELD_TYPE_LABEL[f.type ?? "string"]}{f.required ? "" : " · optional"}
            </span>
          </div>
        ))}
      </div>

      <div className="space-y-1.5">
        <div className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">Outputs</div>
        {model.outputs.map((f, i) => (
          <div key={`${f.name}-${i}`} className="flex items-center justify-between text-xs bg-muted/50 rounded border border-border px-2 py-1.5">
            <span className="font-mono truncate">{f.name}</span>
            <span className="text-muted-foreground shrink-0 ml-2">{FIELD_TYPE_LABEL[f.type ?? "string"]}</span>
          </div>
        ))}
      </div>

      {model.apiEnabled && <TryItPanel model={model} />}

      <Separator />

      <div className="space-y-1.5">
        <div className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">cURL</div>
        <pre className="text-[10px] font-mono bg-muted/50 border border-border rounded p-2 overflow-x-auto whitespace-pre">
          {curlSnippet({ slug: model.slug, inputs: model.inputs })}
        </pre>
      </div>

      <div className="space-y-1.5">
        <div className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">Sample request</div>
        <pre className="text-[10px] font-mono bg-muted/50 border border-border rounded p-2 overflow-x-auto whitespace-pre">
          {sampleRequestJson(model.inputs)}
        </pre>
      </div>

      <div className="space-y-1.5">
        <div className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">Sample response</div>
        <pre className="text-[10px] font-mono bg-muted/50 border border-border rounded p-2 overflow-x-auto whitespace-pre">
          {sampleResponseJson(model.outputs)}
        </pre>
      </div>
    </div>
  );
}

/** PLAN_8 P5 registry metadata as stored on the model's current version. */
function RegistryPanel({ registry }: { registry: ModelRegistryMetadata }) {
  const { git, lineage, metrics, governance } = registry;
  const lineageRows = Object.entries(lineage ?? {}).filter(([, v]) => v);
  const metricRows = Object.entries(metrics ?? {});

  return (
    <>
      <Separator />
      <div className="space-y-2">
        <div className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">Registry</div>
        <div className="flex flex-wrap gap-1.5">
          {registry.stage && (
            <Badge variant="outline" className={`text-[10px] ${stageClass(registry.stage)}`}>
              {STAGE_LABEL[registry.stage]}
            </Badge>
          )}
          {registry.framework && (
            <Badge variant="outline" className="text-[10px]">
              {FRAMEWORK_LABEL[registry.framework]}
            </Badge>
          )}
          {registry.runtime && (
            <Badge variant="outline" className="text-[10px]">
              {registry.runtime}
            </Badge>
          )}
        </div>

        {registry.containerImage && <Row label="Image" value={registry.containerImage} mono />}
        {registry.dependencies && registry.dependencies.length > 0 && (
          <Row label="Dependencies" value={registry.dependencies.join(", ")} mono />
        )}
        {git?.repo && <Row label="Repo" value={`${git.repo}${git.ref ? `@${git.ref}` : ""}`} mono />}
        {git?.commitSha && <Row label="Commit" value={git.commitSha} mono />}
        {git?.path && <Row label="Path" value={git.path} mono />}

        {lineageRows.length > 0 && (
          <div className="space-y-1 pt-1">
            <div className="text-[10px] uppercase tracking-wider text-muted-foreground">Lineage</div>
            {lineageRows.map(([key, value]) => (
              <Row key={key} label={LINEAGE_LABEL[key] ?? key} value={String(value)} mono />
            ))}
          </div>
        )}

        {metricRows.length > 0 && (
          <div className="space-y-1 pt-1">
            <div className="text-[10px] uppercase tracking-wider text-muted-foreground">Evaluation</div>
            <div className="grid grid-cols-3 gap-2">
              {metricRows.map(([key, value]) => (
                <Stat key={key} label={key} value={String(value)} />
              ))}
            </div>
          </div>
        )}

        {governance && (
          <div className="space-y-1 pt-1">
            <div className="text-[10px] uppercase tracking-wider text-muted-foreground">Governance</div>
            {governance.owner && <Row label="Owner" value={governance.owner} />}
            {governance.riskLevel && <Row label="Risk" value={RISK_LABEL[governance.riskLevel]} />}
            {governance.securityStatus && (
              <Row label="Security" value={SECURITY_LABEL[governance.securityStatus]} />
            )}
            {governance.deploymentPolicy && (
              <Row label="Policy" value={DEPLOY_POLICY_LABEL[governance.deploymentPolicy]} />
            )}
            {governance.approvalRequired && (
              <p className="text-[10px] text-amber-500">
                Promotion to production requires an approval.
              </p>
            )}
          </div>
        )}
      </div>
    </>
  );
}

const LINEAGE_LABEL: Record<string, string> = {
  datasetVersionId: "Dataset version",
  featureSetId: "Feature set",
  experimentRunId: "Experiment run",
  trainingJobId: "Training job",
  workflowRunId: "Workflow run",
};

function Row({ label, value, mono }: { label: string; value: string; mono?: boolean }) {
  return (
    <div className="flex items-center justify-between gap-2 text-xs bg-muted/50 rounded border border-border px-2 py-1.5">
      <span className="text-muted-foreground shrink-0">{label}</span>
      <span className={`truncate ${mono ? "font-mono" : ""}`} title={value}>
        {value}
      </span>
    </div>
  );
}

/** Upstream endpoint the driver calls + a credentialed reachability probe (no inference). */
function ProviderHealth({ model }: { model: Model }) {
  const test = useTestModel();
  const source = model.source;
  if (source.kind !== "provider") return null;
  const probe = test.data;

  return (
    <>
      <Separator />
      <div className="space-y-1.5">
        <div className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">Upstream</div>
        <div className="flex items-center justify-between gap-2 text-xs bg-muted/50 rounded border border-border px-2 py-1.5">
          <span className="truncate">{providerLabel(source.provider)}</span>
          <span className="font-mono text-muted-foreground truncate">{source.modelId}</span>
        </div>
        <p className="text-[10px] text-muted-foreground font-mono break-all">
          {source.baseUrl ?? source.resolvedBaseUrl ?? "platform default endpoint"}
        </p>
        <Button
          variant="outline"
          size="sm"
          className="h-7 text-xs"
          onClick={() => test.mutate(model.id)}
          disabled={test.isPending}
        >
          {test.isPending ? <Loader2 className="h-3 w-3 animate-spin" /> : <Plug className="h-3 w-3" />}
          Test connection
        </Button>
        {test.isError && (
          <p className="text-[10px] text-destructive">
            {isApiError(test.error) ? test.error.message : "Connection test failed."}
          </p>
        )}
        {probe && (
          <p
            className={
              probe.status === "ok"
                ? "text-[10px] text-emerald-500"
                : probe.status === "error"
                  ? "text-[10px] text-destructive"
                  : "text-[10px] text-amber-500"
            }
          >
            {probe.status === "ok"
              ? `Reachable · ${probe.models.length} model(s) · ${probe.latencyMs} ms${
                  probe.modelIdFound === false ? " · model id not listed" : ""
                }`
              : (probe.error?.message ?? "Unavailable")}
          </p>
        )}
      </div>
    </>
  );
}

/**
 * The Observe seam. The 24h stats above are a summary and stop there — no status,
 * no uptime, no error budget, no chart over time and nothing to write an alert rule
 * against. Monitoring the model creates an ordinary service on `/observe` over the
 * call traffic it already writes, and every one of those follows for free.
 */
function MonitorPanel({ model }: { model: Model }) {
  const monitor = useModelMonitor(model.id);
  const create = useMonitorModel();
  const serviceId = monitor.data?.serviceId ?? null;

  const start = async () => {
    try {
      const res = await create.mutateAsync(model.id);
      toast.success(res.created ? "Monitoring started." : "Already monitored.");
      monitor.refetch();
    } catch (err) {
      toast.error(isApiError(err) ? err.message : "Could not start monitoring.");
    }
  };

  return (
    <>
      <Separator />
      <div className="space-y-1.5">
        <div className="text-xs font-semibold text-muted-foreground uppercase tracking-wider flex items-center gap-1.5">
          <Activity className="h-3 w-3" />
          Monitoring
        </div>
        {serviceId ? (
          <>
            <p className="text-[11px] text-muted-foreground">
              SLO status, uptime, error budget and charts over this model&apos;s calls.
            </p>
            <Link href={`/observe/${serviceId}`}>
              <Button variant="outline" size="sm" className="h-7 w-full text-xs">
                <ExternalLink className="mr-1.5 h-3 w-3" />
                Open in Observe
              </Button>
            </Link>
          </>
        ) : (
          <>
            <p className="text-[11px] text-muted-foreground">
              Not monitored. Adding it creates an Observe service over the calls this model already
              records — no new instrumentation, and alert rules can then fire on it.
            </p>
            <Button
              variant="outline"
              size="sm"
              className="h-7 w-full text-xs"
              onClick={start}
              disabled={create.isPending || monitor.isLoading}
            >
              {create.isPending ? (
                <Loader2 className="mr-1.5 h-3 w-3 animate-spin" />
              ) : (
                <Activity className="mr-1.5 h-3 w-3" />
              )}
              Monitor this model
            </Button>
          </>
        )}
      </div>
    </>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="bg-muted/50 border border-border rounded p-2">
      <div className="text-[10px] text-muted-foreground uppercase tracking-wider">{label}</div>
      <div className="text-sm font-mono font-semibold">{value}</div>
    </div>
  );
}

function TryItPanel({ model }: { model: Model }) {
  const predict = usePredict();
  const [body, setBody] = useState(() => sampleRequestJson(model.inputs));
  const [result, setResult] = useState<string | null>(null);
  const binary = hasBinaryInput(model.inputs);

  const run = async () => {
    setResult(null);
    let payload: Record<string, unknown>;
    try {
      payload = JSON.parse(body) as Record<string, unknown>;
    } catch {
      toast.error("Request body is not valid JSON.");
      return;
    }
    try {
      const res = await predict.mutateAsync({ id: model.id, input: payload });
      setResult(JSON.stringify(res, null, 2));
    } catch (err) {
      toast.error(isApiError(err) ? err.message : "Prediction failed.");
    }
  };

  return (
    <>
      <Separator />
      <div className="space-y-1.5">
        <div className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">Try it</div>
        {binary && (
          <p className="text-[10px] text-amber-500">
            This model takes binary inputs — the JSON runner only supports base64/JSON fields.
          </p>
        )}
        <Textarea
          value={body}
          onChange={(e) => setBody(e.target.value)}
          className="text-[10px] font-mono min-h-24"
          spellCheck={false}
        />
        <Button size="sm" className="w-full" onClick={run} disabled={predict.isPending}>
          {predict.isPending ? (
            <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
          ) : (
            <Play className="mr-1.5 h-3.5 w-3.5" />
          )}
          Run prediction
        </Button>
        {result && (
          <pre className="text-[10px] font-mono bg-muted/50 border border-border rounded p-2 overflow-x-auto whitespace-pre">
            {result}
          </pre>
        )}
      </div>
    </>
  );
}
