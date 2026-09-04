"use client";

import Link from "next/link";
import { AlertTriangle, BadgeCheck, BrainCircuit, DollarSign, FileSearch, ShieldCheck, Table2 } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { QueryState } from "@/components/api/QueryState";
import { useAlertRules } from "@/hooks/api/useAlerts";
import { useDatasets } from "@/hooks/api/useDatasets";
import { useDeployments } from "@/hooks/api/useDeployments";
import { useModels } from "@/hooks/api/useModels";
import { modelLineageScore, modelNeedsApproval } from "@/lib/ml-lifecycle";

export default function GovernancePage() {
  const modelsQuery = useModels({ limit: 100 });
  const datasetsQuery = useDatasets({ limit: 100 });
  const deploymentsQuery = useDeployments({ limit: 100 });
  const alertRulesQuery = useAlertRules({ limit: 100 });

  const models = modelsQuery.data?.items ?? [];
  const datasets = datasetsQuery.data?.items ?? [];
  const deployments = deploymentsQuery.data?.items ?? [];
  const rules = alertRulesQuery.data?.items ?? [];
  const approvalModels = models.filter(modelNeedsApproval);
  const incompleteLineage = models.filter((model) => {
    const score = modelLineageScore(model);
    return score.complete < score.total;
  });
  const productionModels = models.filter((model) => model.registry?.stage === "production");

  return (
    <div className="space-y-6 p-6">
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div>
          <h1 className="text-3xl font-bold tracking-tight">Governance</h1>
          <p className="mt-2 text-muted-foreground">
            Approval, lineage, audit and cost readiness across datasets, models and deployments.
          </p>
        </div>
        <Link href="/settings">
          <Button variant="outline">
            <ShieldCheck className="mr-2 h-4 w-4" />
            Workspace Settings
          </Button>
        </Link>
      </div>

      <div className="grid gap-4 md:grid-cols-4">
        <Card>
          <CardContent className="flex items-center gap-3 p-4">
            <BadgeCheck className="h-5 w-5 text-primary" />
            <div>
              <p className="text-2xl font-bold">{modelsQuery.isLoading ? "..." : approvalModels.length}</p>
              <p className="text-xs text-muted-foreground">Approval required</p>
            </div>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="flex items-center gap-3 p-4">
            <FileSearch className="h-5 w-5 text-amber-500" />
            <div>
              <p className="text-2xl font-bold">{modelsQuery.isLoading ? "..." : incompleteLineage.length}</p>
              <p className="text-xs text-muted-foreground">Lineage gaps</p>
            </div>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="flex items-center gap-3 p-4">
            <Table2 className="h-5 w-5 text-sky-500" />
            <div>
              <p className="text-2xl font-bold">{datasetsQuery.isLoading ? "..." : datasets.length}</p>
              <p className="text-xs text-muted-foreground">Governed datasets</p>
            </div>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="flex items-center gap-3 p-4">
            <DollarSign className="h-5 w-5 text-emerald-500" />
            <div>
              <p className="text-2xl font-bold">Soon</p>
              <p className="text-xs text-muted-foreground">Cost records</p>
            </div>
          </CardContent>
        </Card>
      </div>

      <div className="grid gap-4 xl:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Promotion Readiness</CardTitle>
            <CardDescription>
              Production model deployments should have lineage, approval and monitoring before rollout.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <QueryState
              isLoading={modelsQuery.isLoading}
              isError={modelsQuery.isError}
              error={modelsQuery.error}
              isEmpty={models.length === 0}
              emptyIcon={BrainCircuit}
              emptyTitle="No models"
              emptyText="Register a model to start governance checks."
              onRetry={() => modelsQuery.refetch()}
            >
              <div className="space-y-3">
                {models.slice(0, 8).map((model) => {
                  const score = modelLineageScore(model);
                  return (
                    <div key={model.id} className="rounded-md border border-border p-3">
                      <div className="flex items-center justify-between gap-3">
                        <p className="truncate text-sm font-medium">{model.name}</p>
                        <Badge variant="outline">{model.registry?.stage ?? "development"}</Badge>
                      </div>
                      <p className="mt-2 text-xs text-muted-foreground">
                        Lineage {score.complete}/{score.total} · approval{" "}
                        {modelNeedsApproval(model) ? "required" : "not required"}
                      </p>
                    </div>
                  );
                })}
              </div>
            </QueryState>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="text-base">Policy Coverage</CardTitle>
            <CardDescription>
              This slice reuses existing alert, deployment and dataset controls until dedicated policy APIs exist.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            <div className="rounded-md border border-border p-3">
              <div className="flex items-center justify-between">
                <span className="text-sm font-medium">Production models</span>
                <Badge variant="outline">{productionModels.length}</Badge>
              </div>
            </div>
            <div className="rounded-md border border-border p-3">
              <div className="flex items-center justify-between">
                <span className="text-sm font-medium">Deployments in audit trail</span>
                <Badge variant="outline">{deploymentsQuery.isLoading ? "..." : deployments.length}</Badge>
              </div>
            </div>
            <div className="rounded-md border border-border p-3">
              <div className="flex items-center justify-between">
                <span className="text-sm font-medium">Alert rules as policy signals</span>
                <Badge variant="outline">{alertRulesQuery.isLoading ? "..." : rules.length}</Badge>
              </div>
            </div>
            <div className="rounded-md border border-dashed border-border p-3">
              <div className="flex items-center gap-2 text-sm font-medium">
                <AlertTriangle className="h-4 w-4 text-amber-500" />
                Custom RBAC, cost and approval records are still backend gaps.
              </div>
            </div>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
