"use client";

import { useMemo } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useQuery } from "@tanstack/react-query";
import {
  Activity,
  Archive,
  BadgeCheck,
  Boxes,
  BrainCircuit,
  Code2,
  Database,
  GitFork,
  Globe,
  Layers,
  ShieldCheck,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { QueryState } from "@/components/api/QueryState";
import { api } from "@/lib/api";
import { queryKeys } from "@/hooks/api/queryKeys";
import { useModel } from "@/hooks/api/useModels";
import {
  DEPLOY_POLICY_LABEL,
  FRAMEWORK_LABEL,
  RISK_LABEL,
  SECURITY_LABEL,
  SOURCE_KIND_LABEL,
  STAGE_LABEL,
  sourceSummary,
  stageClass,
} from "@/lib/models";
import { modelLineageScore, modelNeedsApproval } from "@/lib/ml-lifecycle";

function asId(v: string | string[] | undefined): string {
  return Array.isArray(v) ? v[0] ?? "" : v ?? "";
}

function fmtDate(iso: string | null | undefined): string {
  if (!iso) return "-";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "-";
  return date.toLocaleString();
}

function kv(items: Array<[string, string | undefined | null]>) {
  return items.filter((item): item is [string, string] => Boolean(item[1]));
}

export default function ModelDetailPage() {
  const params = useParams();
  const id = asId(params.id);
  const modelQuery = useModel(id);
  const model = modelQuery.data;
  const versionsQuery = useQuery({
    queryKey: [...queryKeys.models({ id }), "versions"],
    queryFn: () => api.models.versions.list(id),
    enabled: !!id,
  });

  const lineage = model ? modelLineageScore(model) : { complete: 0, total: 5 };
  const metrics = useMemo(() => Object.entries(model?.registry?.metrics ?? {}), [model]);

  return (
    <div className="space-y-6 p-6">
      <QueryState
        isLoading={modelQuery.isLoading}
        isError={modelQuery.isError}
        error={modelQuery.error}
        isEmpty={!model}
        emptyIcon={BrainCircuit}
        emptyTitle="Model not found"
        emptyText="This registry entry may have been removed or you may not have access."
        onRetry={() => modelQuery.refetch()}
      >
        {model && (
          <>
            <div className="flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between">
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <h1 className="text-3xl font-bold tracking-tight">{model.name}</h1>
                  <Badge variant="outline" className={model.registry?.stage ? stageClass(model.registry.stage) : ""}>
                    {model.registry?.stage ? STAGE_LABEL[model.registry.stage] : "Development"}
                  </Badge>
                </div>
                <p className="mt-2 text-muted-foreground">
                  {SOURCE_KIND_LABEL[model.source.kind]} · v{model.version} · {model.task ?? "general"}
                </p>
              </div>
              <div className="flex gap-2">
                <Link href="/apps?tab=activity">
                  <Button variant="outline">
                    <Layers className="mr-2 h-4 w-4" />
                    Deployments
                  </Button>
                </Link>
                <Link href="/observe">
                  <Button>
                    <Activity className="mr-2 h-4 w-4" />
                    Monitoring
                  </Button>
                </Link>
              </div>
            </div>

            <div className="grid gap-4 md:grid-cols-4">
              <Card>
                <CardContent className="p-4">
                  <p className="text-xs text-muted-foreground">Lineage</p>
                  <p className="mt-1 text-2xl font-bold">
                    {lineage.complete}/{lineage.total}
                  </p>
                </CardContent>
              </Card>
              <Card>
                <CardContent className="p-4">
                  <p className="text-xs text-muted-foreground">Approval</p>
                  <p className="mt-1 text-2xl font-bold">{modelNeedsApproval(model) ? "Required" : "Open"}</p>
                </CardContent>
              </Card>
              <Card>
                <CardContent className="p-4">
                  <p className="text-xs text-muted-foreground">API</p>
                  <p className="mt-1 text-2xl font-bold">{model.apiEnabled ? "Live" : "Off"}</p>
                </CardContent>
              </Card>
              <Card>
                <CardContent className="p-4">
                  <p className="text-xs text-muted-foreground">Versions</p>
                  <p className="mt-1 text-2xl font-bold">
                    {versionsQuery.isLoading ? "..." : versionsQuery.data?.items.length ?? 0}
                  </p>
                </CardContent>
              </Card>
            </div>

            <Tabs defaultValue="overview" className="space-y-4">
              <TabsList className="flex w-full flex-wrap justify-start">
                <TabsTrigger value="overview">Overview</TabsTrigger>
                <TabsTrigger value="versions">Versions</TabsTrigger>
                <TabsTrigger value="experiments">Experiments</TabsTrigger>
                <TabsTrigger value="metrics">Metrics</TabsTrigger>
                <TabsTrigger value="artifacts">Artifacts</TabsTrigger>
                <TabsTrigger value="lineage">Lineage</TabsTrigger>
                <TabsTrigger value="deployments">Deployments</TabsTrigger>
                <TabsTrigger value="monitoring">Monitoring</TabsTrigger>
                <TabsTrigger value="api">API</TabsTrigger>
                <TabsTrigger value="access">Access</TabsTrigger>
                <TabsTrigger value="audit">Audit</TabsTrigger>
              </TabsList>

              <TabsContent value="overview">
                <Card>
                  <CardHeader>
                    <CardTitle className="text-base">Registry Metadata</CardTitle>
                  </CardHeader>
                  <CardContent className="grid gap-3 md:grid-cols-2">
                    {kv([
                      ["Framework", model.registry?.framework ? FRAMEWORK_LABEL[model.registry.framework] : undefined],
                      ["Runtime", model.registry?.runtime],
                      ["Container", model.registry?.containerImage],
                      ["Risk", model.registry?.governance?.riskLevel ? RISK_LABEL[model.registry.governance.riskLevel] : undefined],
                      [
                        "Security",
                        model.registry?.governance?.securityStatus
                          ? SECURITY_LABEL[model.registry.governance.securityStatus]
                          : undefined,
                      ],
                      [
                        "Deployment policy",
                        model.registry?.governance?.deploymentPolicy
                          ? DEPLOY_POLICY_LABEL[model.registry.governance.deploymentPolicy]
                          : undefined,
                      ],
                    ]).map(([label, value]) => (
                      <div key={label} className="rounded-md border border-border p-3">
                        <p className="text-xs text-muted-foreground">{label}</p>
                        <p className="mt-1 text-sm font-medium">{value}</p>
                      </div>
                    ))}
                    <div className="rounded-md border border-border p-3 md:col-span-2">
                      <p className="text-xs text-muted-foreground">Source</p>
                      <p className="mt-1 truncate font-mono text-sm">{sourceSummary(model.source)}</p>
                    </div>
                  </CardContent>
                </Card>
              </TabsContent>

              <TabsContent value="versions">
                <Card>
                  <CardHeader>
                    <CardTitle className="flex items-center gap-2 text-base">
                      <Archive className="h-4 w-4 text-primary" />
                      Immutable Versions
                    </CardTitle>
                    <CardDescription>New versions are appended through the model version API.</CardDescription>
                  </CardHeader>
                  <CardContent>
                    <QueryState
                      isLoading={versionsQuery.isLoading}
                      isError={versionsQuery.isError}
                      error={versionsQuery.error}
                      isEmpty={(versionsQuery.data?.items.length ?? 0) === 0}
                      emptyIcon={Archive}
                      emptyTitle="No version rows"
                      emptyText="This model is still represented by the registry head only."
                      onRetry={() => versionsQuery.refetch()}
                    >
                      <div className="space-y-3">
                        {(versionsQuery.data?.items ?? []).map((version) => (
                          <div key={version.id} className="rounded-md border border-border p-3">
                            <div className="flex items-center justify-between gap-3">
                              <p className="font-medium">v{version.version}</p>
                              <Badge variant="outline">{fmtDate(version.createdAt)}</Badge>
                            </div>
                            <p className="mt-2 truncate font-mono text-xs text-muted-foreground">
                              {sourceSummary(version.source)}
                            </p>
                          </div>
                        ))}
                      </div>
                    </QueryState>
                  </CardContent>
                </Card>
              </TabsContent>

              <TabsContent value="experiments">
                <Card>
                  <CardHeader>
                    <CardTitle className="text-base">Experiment Link</CardTitle>
                  </CardHeader>
                  <CardContent>
                    <Link href="/experiments">
                      <Button variant="outline">Open Experiments</Button>
                    </Link>
                  </CardContent>
                </Card>
              </TabsContent>

              <TabsContent value="metrics">
                <Card>
                  <CardHeader>
                    <CardTitle className="text-base">Evaluation Metrics</CardTitle>
                  </CardHeader>
                  <CardContent className="grid gap-3 md:grid-cols-3">
                    {metrics.length === 0 ? (
                      <p className="text-sm text-muted-foreground">No evaluation metrics saved yet.</p>
                    ) : (
                      metrics.map(([key, value]) => (
                        <div key={key} className="rounded-md border border-border p-3">
                          <p className="text-xs text-muted-foreground">{key}</p>
                          <p className="mt-1 text-lg font-semibold">{String(value)}</p>
                        </div>
                      ))
                    )}
                  </CardContent>
                </Card>
              </TabsContent>

              <TabsContent value="artifacts">
                <Card>
                  <CardHeader>
                    <CardTitle className="flex items-center gap-2 text-base">
                      <Code2 className="h-4 w-4 text-primary" />
                      Artifacts
                    </CardTitle>
                  </CardHeader>
                  <CardContent className="space-y-3">
                    <div className="rounded-md border border-border p-3">
                      <p className="text-xs text-muted-foreground">Model source</p>
                      <p className="mt-1 truncate font-mono text-sm">{sourceSummary(model.source)}</p>
                    </div>
                    {model.registry?.dependencies?.length ? (
                      <div className="flex flex-wrap gap-1.5">
                        {model.registry.dependencies.map((dependency) => (
                          <Badge key={dependency} variant="outline">
                            {dependency}
                          </Badge>
                        ))}
                      </div>
                    ) : null}
                  </CardContent>
                </Card>
              </TabsContent>

              <TabsContent value="lineage">
                <Card>
                  <CardHeader>
                    <CardTitle className="flex items-center gap-2 text-base">
                      <GitFork className="h-4 w-4 text-primary" />
                      Lineage
                    </CardTitle>
                  </CardHeader>
                  <CardContent className="grid gap-3 md:grid-cols-5">
                    {[
                      ["Dataset", model.registry?.lineage?.datasetVersionId, Database],
                      ["Feature", model.registry?.lineage?.featureSetId, Boxes],
                      ["Experiment", model.registry?.lineage?.experimentRunId, BadgeCheck],
                      ["Training", model.registry?.lineage?.trainingJobId, Activity],
                      ["Workflow", model.registry?.lineage?.workflowRunId, GitFork],
                    ].map(([label, value, Icon]) => {
                      const LineageIcon = Icon as typeof Database;
                      return (
                        <div key={label as string} className="rounded-md border border-border p-3">
                          <LineageIcon className="h-4 w-4 text-primary" />
                          <p className="mt-3 text-sm font-medium">{label as string}</p>
                          <p className="mt-1 truncate text-xs text-muted-foreground">{(value as string) || "Not linked"}</p>
                        </div>
                      );
                    })}
                  </CardContent>
                </Card>
              </TabsContent>

              <TabsContent value="deployments">
                <Card>
                  <CardHeader>
                    <CardTitle className="text-base">Deployment Path</CardTitle>
                    <CardDescription>Model serving reuses the existing deployment system.</CardDescription>
                  </CardHeader>
                  <CardContent>
                    <Link href="/apps?tab=activity">
                      <Button variant="outline">Open Deployments</Button>
                    </Link>
                  </CardContent>
                </Card>
              </TabsContent>

              <TabsContent value="monitoring">
                <Card>
                  <CardHeader>
                    <CardTitle className="text-base">Monitoring</CardTitle>
                    <CardDescription>Latency, throughput, errors and drift live in Observe.</CardDescription>
                  </CardHeader>
                  <CardContent>
                    <Link href="/observe">
                      <Button variant="outline">Open Observe</Button>
                    </Link>
                  </CardContent>
                </Card>
              </TabsContent>

              <TabsContent value="api">
                <Card>
                  <CardHeader>
                    <CardTitle className="flex items-center gap-2 text-base">
                      <Globe className="h-4 w-4 text-primary" />
                      Prediction API
                    </CardTitle>
                  </CardHeader>
                  <CardContent>
                    <p className="font-mono text-sm">POST /models/{model.slug}/predict</p>
                  </CardContent>
                </Card>
              </TabsContent>

              <TabsContent value="access">
                <Card>
                  <CardHeader>
                    <CardTitle className="flex items-center gap-2 text-base">
                      <ShieldCheck className="h-4 w-4 text-primary" />
                      Access
                    </CardTitle>
                  </CardHeader>
                  <CardContent className="text-sm text-muted-foreground">
                    Access is governed by workspace roles and the model&apos;s registry policy.
                  </CardContent>
                </Card>
              </TabsContent>

              <TabsContent value="audit">
                <Card>
                  <CardHeader>
                    <CardTitle className="text-base">Audit</CardTitle>
                  </CardHeader>
                  <CardContent>
                    <p className="text-sm text-muted-foreground">
                      Created {fmtDate(model.createdAt)} · updated {fmtDate(model.updatedAt)}
                    </p>
                  </CardContent>
                </Card>
              </TabsContent>
            </Tabs>
          </>
        )}
      </QueryState>
    </div>
  );
}
