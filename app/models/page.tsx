"use client";

import { useState, type ReactNode } from "react";
import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import {
  Frame,
  GlowCard,
  KpiRow,
  KpiTile,
  Meta,
  Pill,
  StatusPill,
  statusTone,
  type Status,
  confirmAction,
  ValueSkeleton,
} from "@/components/ops";
import { Separator } from "@/components/ui/separator";
import { Textarea } from "@/components/ui/textarea";
import { QueryState } from "@/components/api/QueryState";
import { ExplainWithAssistant } from "@/components/assistant/ExplainWithAssistant";
import { toast } from "@/components/api/toast";
import { useLayoutStore } from "@/lib/store";
import { useAuthStore } from "@/lib/auth-store";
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
  DEPLOY_POLICY_LABEL,
  FIELD_TYPE_LABEL,
  FRAMEWORK_LABEL,
  stageTone,
  RISK_LABEL,
  SECURITY_LABEL,
  SOURCE_KIND_LABEL,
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
  Pencil,
} from "lucide-react";

/** Production is the one stage that should read as "live" at a glance. */
/** Plain-case section label inside the API drawer. */
function SectionLabel({ children, icon }: { children: ReactNode; icon?: ReactNode }) {
  return (
    <div className="flex items-center gap-1.5 text-xs font-medium text-foreground">
      {icon && <span className="text-fg-subtle [&_svg]:size-3">{icon}</span>}
      {children}
    </div>
  );
}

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
  const workspace = useAuthStore((st) => st.workspaces.find((w) => w.id === st.activeWorkspaceId) ?? null);
  const apiLive = models.filter((m) => m.apiEnabled).length;
  const inProduction = models.filter((m) => m.registry?.stage === "production").length;
  const fromProviders = models.filter((m) => m.source.kind === "provider").length;

  const openApiPanel = (model: Model) => {
    setRightPanel(`API — ${model.name}`, <ModelApiPanel model={model} />, { width: "w-[42rem]" });
  };

  const handleToggle = async (model: Model) => {
    const ok = await confirmAction(
      model.apiEnabled
        ? {
            title: `Disable the API for "${model.name}"?`,
            description: "Callers of its prediction endpoint get errors until the API is enabled again.",
            confirmLabel: "Disable API",
            tone: "danger",
          }
        : {
            title: `Enable the API for "${model.name}"?`,
            description: "Its prediction endpoint starts serving requests from callers with access to it.",
            confirmLabel: "Enable API",
          },
    );
    if (!ok) return;
    try {
      await toggle.mutateAsync({ id: model.id, enabled: !model.apiEnabled });
      toast.success(model.apiEnabled ? "API disabled." : "API enabled.");
    } catch (err) {
      toast.error(isApiError(err) ? err.message : "Could not update API state.");
    }
  };

  const handleDelete = async (model: Model) => {
    if (
      !(await confirmAction({
        title: `Delete model "${model.name}"?`,
        description: "The model is removed from the registry. This cannot be undone.",
        confirmLabel: "Delete model",
        tone: "danger",
      }))
    )
      return;
    try {
      await del.mutateAsync(model.id);
      toast.success("Model deleted.");
    } catch (err) {
      toast.error(isApiError(err) ? err.message : "Could not delete model.");
    }
  };

  return (
    <div className="@container w-full space-y-5 p-3 sm:p-4">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Model Registry</h1>
          <p className="mt-1 text-[13px] text-muted-foreground">
            Register model families from file uploads, storage paths, or external providers — then expose approved versions as prediction APIs.
          </p>
        </div>
        <Link href="/models/new">
          <Button className="cta" size="sm">
            <Plus className="size-3.5" />
            Add Model
          </Button>
        </Link>
      </div>

      <KpiRow>
        <KpiTile label="Models" value={query.isLoading ? <ValueSkeleton /> : models.length} />
        <KpiTile
          label="API live"
          status={apiLive > 0 ? "ok" : "neutral"}
          value={query.isLoading ? <ValueSkeleton /> : apiLive}
        />
        <KpiTile
          label="In production"
          status={inProduction > 0 ? "ok" : "neutral"}
          value={query.isLoading ? <ValueSkeleton /> : inProduction}
        />
        <KpiTile label="External providers" value={query.isLoading ? <ValueSkeleton /> : fromProviders} />
      </KpiRow>

      <Frame
        crumbs={[workspace?.slug ?? "workspace", "ml", "Models"]}
        description="Registered models, their stage and whether an API is serving them."
        right={<Meta parts={[`${models.length} ${models.length === 1 ? "model" : "models"}`]} />}
      >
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
          <div className="grid gap-3 md:grid-cols-2 lg:grid-cols-3">
            {models.map((model) => {
              const SourceIcon = SOURCE_ICON[model.source.kind];
              return (
                <GlowCard key={model.id} className="flex h-full flex-col p-4 [&>div.relative]:flex [&>div.relative]:flex-1 [&>div.relative]:flex-col">
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex min-w-0 items-center gap-3">
                      <div className="flex size-9 shrink-0 items-center justify-center rounded-md border border-border bg-elev-2">
                        <SourceIcon className="size-4 text-fg-subtle transition-colors duration-300 group-hover/glow:text-primary" />
                      </div>
                      <div className="min-w-0">
                        <p className="truncate text-sm font-medium text-foreground">{model.name}</p>
                        <p className="truncate tabular-nums text-[11px] text-fg-subtle">
                          {SOURCE_KIND_LABEL[model.source.kind]} · v{model.version}
                        </p>
                      </div>
                    </div>
                    <StatusPill status={statusTone(model.status)}>{model.status}</StatusPill>
                  </div>

                  <p className="mt-3 line-clamp-2 text-xs text-muted-foreground">
                    {model.description || "No description."}
                  </p>

                  <div className="mt-3 flex flex-wrap gap-1.5">
                    {model.registry?.stage && (
                      <StatusPill status={stageTone(model.registry.stage)}>{model.registry.stage}</StatusPill>
                    )}
                    <Pill className="px-2 text-[11px]">{taskLabel(model.task)}</Pill>
                    <Pill className="px-2 text-[11px] tabular-nums">
                      {model.inputs.length} in / {model.outputs.length} out
                    </Pill>
                    {model.registry?.framework && (
                      <Pill className="px-2 text-[11px]">{FRAMEWORK_LABEL[model.registry.framework]}</Pill>
                    )}
                    {model.apiEnabled && <StatusPill status="ok">api live</StatusPill>}
                  </div>

                  <div className="mt-3 truncate rounded-md border border-border bg-elev-2 px-2.5 py-1.5 text-xs text-muted-foreground">
                    {sourceSummary(model.source)}
                  </div>

                  {model.apiEnabled && (
                    <div className="mt-2 truncate rounded-md border border-border bg-elev-2 px-2.5 py-1.5 text-xs text-muted-foreground">
                      POST {endpointPath(model.slug)}
                    </div>
                  )}

                  <div className="mt-auto flex gap-2 pt-4">
                    <Link href={`/models/${model.id}`} className="flex-1">
                      <Button variant="outline" size="sm" className="w-full">
                        <BrainCircuit className="size-3.5" />
                        Details
                      </Button>
                    </Link>
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => openApiPanel(model)}
                    >
                      <Globe className="size-3.5" />
                      API
                    </Button>
                    <Button
                      variant="ghost"
                      size="icon"
                      className={
                        model.apiEnabled
                          ? "size-8 text-ok"
                          : "size-8 text-fg-subtle"
                      }
                      title={model.apiEnabled ? "Disable API" : "Enable API"}
                      disabled={toggle.isPending}
                      onClick={() => handleToggle(model)}
                    >
                      <Power className="size-3.5" />
                    </Button>
                    {/* PLAN_9 N7 — the model drawer: traffic and stage read first, and
                        promoting or opening the API becomes a proposal, not an act */}
                    <Link href={`/models/${model.id}/edit`}>
                      <Button
                        variant="ghost"
                        size="icon"
                        className="size-8 text-fg-subtle"
                        title="Edit model"
                      >
                        <Pencil className="size-3.5" />
                      </Button>
                    </Link>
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
                      className="size-8 text-fg-subtle hover:text-error"
                      disabled={del.isPending}
                      onClick={() => handleDelete(model)}
                    >
                      <Trash2 className="size-3.5" />
                    </Button>
                  </div>
                </GlowCard>
              );
            })}
          </div>
        </QueryState>
      </Frame>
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
        <SectionLabel>Endpoint</SectionLabel>
        <div className="flex items-center gap-2">
          <StatusPill status="ok">POST</StatusPill>
          <span className="text-xs break-all">{endpointPath(model.slug)}</span>
        </div>
        <p className="text-xs text-muted-foreground">
          Authenticated with <span>Authorization: Bearer &lt;key&gt;</span>.
        </p>
        {!model.apiEnabled && (
          <p className="text-xs text-warn">API is disabled — enable it to serve predictions.</p>
        )}
      </div>

      {model.registry && <RegistryPanel registry={model.registry} />}

      {model.source.kind === "provider" && <ProviderHealth model={model} />}

      {model.apiEnabled && (
        <>
          <Separator />
          <div className="space-y-1.5">
            <SectionLabel>Stats (24h)</SectionLabel>
            {stats.isLoading ? (
              <div className="flex items-center gap-2 text-xs text-muted-foreground">
                <Loader2 className="size-3.5 animate-spin" /> Loading…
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
        <SectionLabel icon={<ArrowRightLeft />}>Inputs</SectionLabel>
        {model.inputs.map((f, i) => (
          <div key={`${f.name}-${i}`} className="flex items-center justify-between text-xs rounded-md border border-border bg-elev-2 px-2 py-1.5">
            <span className="truncate text-foreground">{f.name}</span>
            <span className="ml-2 shrink-0 text-fg-subtle">
              {FIELD_TYPE_LABEL[f.type ?? "string"]}{f.required ? "" : " · optional"}
            </span>
          </div>
        ))}
      </div>

      <div className="space-y-1.5">
        <SectionLabel>Outputs</SectionLabel>
        {model.outputs.map((f, i) => (
          <div key={`${f.name}-${i}`} className="flex items-center justify-between text-xs rounded-md border border-border bg-elev-2 px-2 py-1.5">
            <span className="truncate text-foreground">{f.name}</span>
            <span className="ml-2 shrink-0 text-fg-subtle">{FIELD_TYPE_LABEL[f.type ?? "string"]}</span>
          </div>
        ))}
      </div>

      {model.apiEnabled && <TryItPanel model={model} />}

      <Separator />

      <div className="space-y-1.5">
        <SectionLabel>cURL</SectionLabel>
        <pre className="text-[11px] font-mono rounded-md border border-border bg-elev-2 p-2 overflow-x-auto whitespace-pre">
          {curlSnippet({ slug: model.slug, inputs: model.inputs })}
        </pre>
      </div>

      <div className="space-y-1.5">
        <SectionLabel>Sample request</SectionLabel>
        <pre className="text-[11px] font-mono rounded-md border border-border bg-elev-2 p-2 overflow-x-auto whitespace-pre">
          {sampleRequestJson(model.inputs)}
        </pre>
      </div>

      <div className="space-y-1.5">
        <SectionLabel>Sample response</SectionLabel>
        <pre className="text-[11px] font-mono rounded-md border border-border bg-elev-2 p-2 overflow-x-auto whitespace-pre">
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
        <SectionLabel>Registry</SectionLabel>
        <div className="flex flex-wrap gap-1.5">
          {registry.stage && (
            <StatusPill status={stageTone(registry.stage)}>{registry.stage}</StatusPill>
          )}
          {registry.framework && (
            <Pill className="px-2 text-[11px]">{FRAMEWORK_LABEL[registry.framework]}</Pill>
          )}
          {registry.runtime && (
            <Pill className="px-2 text-[11px]">{registry.runtime}</Pill>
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
            <div className="text-[11px] text-fg-subtle">Lineage</div>
            {lineageRows.map(([key, value]) => (
              <Row key={key} label={LINEAGE_LABEL[key] ?? key} value={String(value)} mono />
            ))}
          </div>
        )}

        {metricRows.length > 0 && (
          <div className="space-y-1 pt-1">
            <div className="text-[11px] text-fg-subtle">Evaluation</div>
            <div className="grid grid-cols-3 gap-2">
              {metricRows.map(([key, value]) => (
                <Stat key={key} label={key} value={String(value)} />
              ))}
            </div>
          </div>
        )}

        {governance && (
          <div className="space-y-1 pt-1">
            <div className="text-[11px] text-fg-subtle">Governance</div>
            {governance.owner && <Row label="Owner" value={governance.owner} />}
            {governance.riskLevel && <Row label="Risk" value={RISK_LABEL[governance.riskLevel]} />}
            {governance.securityStatus && (
              <Row label="Security" value={SECURITY_LABEL[governance.securityStatus]} />
            )}
            {governance.deploymentPolicy && (
              <Row label="Policy" value={DEPLOY_POLICY_LABEL[governance.deploymentPolicy]} />
            )}
            {governance.approvalRequired && (
              <p className="text-[11px] text-warn">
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
    <div className="flex items-center justify-between gap-2 text-xs rounded-md border border-border bg-elev-2 px-2 py-1.5">
      <span className="shrink-0 text-fg-subtle">{label}</span>
      <span className={`truncate text-foreground ${mono ? "tabular-nums" : ""}`} title={value}>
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
        <SectionLabel>Upstream</SectionLabel>
        <div className="flex items-center justify-between gap-2 text-xs rounded-md border border-border bg-elev-2 px-2 py-1.5">
          <span className="truncate">{providerLabel(source.provider)}</span>
          <span className="truncate text-muted-foreground">{source.modelId}</span>
        </div>
        <p className="break-all text-[11px] text-fg-subtle">
          {source.baseUrl ?? source.resolvedBaseUrl ?? "platform default endpoint"}
        </p>
        <Button
          variant="outline"
          size="sm"
          className="h-7 text-xs"
          onClick={() => test.mutate(model.id)}
          disabled={test.isPending}
        >
          {test.isPending ? <Loader2 className="size-3 animate-spin" /> : <Plug className="size-3" />}
          Test connection
        </Button>
        {/* the probe says whether the endpoint answers; changing it is one route away */}
        <Link href={`/models/${model.id}/edit`} className="block">
          <Button variant="ghost" size="sm" className="h-7 px-0 text-xs text-muted-foreground">
            <Pencil className="size-3" />
            Edit connection
          </Button>
        </Link>
        {test.isError && (
          <p className="text-[11px] text-error">
            {isApiError(test.error) ? test.error.message : "Connection test failed."}
          </p>
        )}
        {probe && (
          <p
            className={
              probe.status === "ok"
                ? "text-[11px] text-ok"
                : probe.status === "error"
                  ? "text-[11px] text-error"
                  : "text-[11px] text-warn"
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
        <SectionLabel icon={<Activity />}>Monitoring</SectionLabel>
        {serviceId ? (
          <>
            <p className="text-[11px] text-muted-foreground">
              SLO status, uptime, error budget and charts over this model&apos;s calls.
            </p>
            <Link href={`/observe/${serviceId}`}>
              <Button variant="outline" size="sm" className="h-7 w-full text-xs">
                <ExternalLink className="size-3" />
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
                <Loader2 className="size-3 animate-spin" />
              ) : (
                <Activity className="size-3" />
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
    <div className="rounded-md border border-border bg-elev-2 p-2">
      <div className="truncate text-[11px] text-fg-subtle">{label}</div>
      <div className="mt-0.5 text-sm font-semibold tabular-nums text-foreground">{value}</div>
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
        <SectionLabel>Try it</SectionLabel>
        {binary && (
          <p className="text-[11px] text-warn">
            This model takes binary inputs — the JSON runner only supports base64/JSON fields.
          </p>
        )}
        <Textarea
          value={body}
          onChange={(e) => setBody(e.target.value)}
          className="min-h-24 font-mono text-[11px]"
          spellCheck={false}
        />
        <Button size="sm" className="w-full" onClick={run} disabled={predict.isPending}>
          {predict.isPending ? (
            <Loader2 className="size-3.5 animate-spin" />
          ) : (
            <Play className="size-3.5" />
          )}
          Run prediction
        </Button>
        {result && (
          <pre className="text-[11px] font-mono rounded-md border border-border bg-elev-2 p-2 overflow-x-auto whitespace-pre">
            {result}
          </pre>
        )}
      </div>
    </>
  );
}
