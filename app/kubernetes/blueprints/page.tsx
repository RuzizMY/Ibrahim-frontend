"use client";

// Cluster blueprints (KUBERNETES.md §11).
//
// A blueprint declares what every assigned cluster should run. This page shows
// the declaration and, per cluster, how the cluster's own Helm releases compare
// to it — read live each time, never from a stored "last applied". Nothing is
// installed from here without a preview: Install and Upgrade open the same Helm
// dialog the cluster's Helm tab uses.

import { useState } from "react";
import Link from "next/link";
import { Layers, Loader2, Pencil, Plus, RefreshCw, Trash2 } from "lucide-react";

import { QueryState } from "@/components/api/QueryState";
import { toast } from "@/components/api/toast";
import { BlueprintDialog } from "@/components/k8s/BlueprintDialog";
import { BlueprintClusterTable, clusterTone } from "@/components/k8s/BlueprintStatus";
import { Notice, relTime, useWorkspaceSlug } from "@/components/k8s/shared";
import { EmptyState, Frame, Meta, Pill, StatusDot, confirmAction } from "@/components/ops";
import { Button } from "@/components/ui/button";
import { useBlueprintStatus, useBlueprints, useDeleteBlueprint } from "@/hooks/api/useK8s";
import { isApiError } from "@/lib/api";
import type { Blueprint } from "@/lib/api/endpoints/k8s";
import { cn } from "@/lib/utils";

export default function BlueprintsPage() {
  const workspaceSlug = useWorkspaceSlug();
  const blueprints = useBlueprints();
  const remove = useDeleteBlueprint();

  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [editing, setEditing] = useState<{ blueprint: Blueprint | null } | null>(null);

  const items = blueprints.data?.items ?? [];
  const selected = items.find((b) => b.id === selectedId) ?? items[0] ?? null;

  const runDelete = async (bp: Blueprint) => {
    // the declaration goes; what it installed does not — say so, because the two look like one thing
    if (
      !(await confirmAction({
        title: `Delete the blueprint ${bp.name}?`,
        description:
          "The releases it installed stay on their clusters. Uninstall them from each cluster's Helm tab.",
        confirmLabel: "Delete blueprint",
        tone: "danger",
      }))
    )
      return;
    try {
      await remove.mutateAsync(bp.id);
      setSelectedId(null);
      toast.success("Blueprint deleted", bp.name);
    } catch (err) {
      toast.error(isApiError(err) ? err.message : "Delete failed");
    }
  };

  return (
    <div className="@container w-full space-y-5 p-3 sm:p-4">
      <div className="flex flex-wrap items-end justify-between gap-3 pb-3">
        <div className="min-w-0">
          <h1 className="text-2xl font-semibold tracking-tight">Blueprints</h1>
          <p className="mt-1 max-w-2xl text-[13px] text-muted-foreground">
            What every cluster should run: add-ons with a pinned version and the values that must hold. Each assigned
            cluster is measured against it from its own Helm releases.
          </p>
        </div>
        {/* the one brand CTA on this screen */}
        <Button className="cta" onClick={() => setEditing({ blueprint: null })}>
          <Plus className="mr-2 size-4" />
          New blueprint
        </Button>
      </div>

      <QueryState
        isLoading={blueprints.isLoading}
        isError={blueprints.isError}
        error={blueprints.error}
        isEmpty={items.length === 0}
        emptyIcon={Layers}
        emptyTitle="No blueprint yet"
        emptyText="Declare the add-ons every cluster needs — an ingress controller, cert-manager, metrics-server — then see which clusters are missing one or running another version."
        emptyAction={
          <Button size="sm" onClick={() => setEditing({ blueprint: null })}>
            New blueprint
          </Button>
        }
      >
        <div className="grid gap-3 lg:grid-cols-[260px_1fr]">
          <Frame crumbs={[workspaceSlug, "kubernetes", "Blueprints"]} bodyClassName="p-1.5">
            <ul>
              {items.map((bp) => (
                <li key={bp.id}>
                  <button
                    type="button"
                    onClick={() => setSelectedId(bp.id)}
                    className={cn(
                      "flex h-9 w-full items-center justify-between gap-2 rounded-md px-2.5 text-left text-xs hover:bg-elev-3",
                      selected?.id === bp.id ? "bg-elev-3 text-foreground" : "text-muted-foreground",
                    )}
                  >
                    <span className="truncate">{bp.name}</span>
                    <span className="shrink-0 tabular-nums text-[11px] text-fg-subtle">
                      {bp.items.length} · {bp.clusters.length}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          </Frame>

          {selected && (
            <BlueprintDetail
              key={selected.id}
              blueprint={selected}
              crumbs={[workspaceSlug, "kubernetes", "blueprints", selected.name]}
              onEdit={() => setEditing({ blueprint: selected })}
              onDelete={() => runDelete(selected)}
            />
          )}
        </div>
      </QueryState>

      <BlueprintDialog
        open={editing !== null}
        blueprint={editing?.blueprint ?? null}
        onClose={() => setEditing(null)}
        onSaved={(bp) => setSelectedId(bp.id)}
      />
    </div>
  );
}

function BlueprintDetail({
  blueprint,
  crumbs,
  onEdit,
  onDelete,
}: {
  blueprint: Blueprint;
  crumbs: string[];
  onEdit: () => void;
  onDelete: () => void;
}) {
  const status = useBlueprintStatus(blueprint.clusters.length > 0 ? blueprint.id : null);
  const clusters = status.data?.clusters ?? [];
  const settled = clusters.filter((c) => c.total > 0 && c.inSync === c.total).length;

  return (
    <div className="min-w-0 space-y-3">
      <Frame
        crumbs={crumbs}
        right={
          <span className="flex items-center gap-1">
            <Meta
              parts={[
                `${blueprint.items.length} add-on${blueprint.items.length === 1 ? "" : "s"}`,
                `${blueprint.clusters.length} cluster${blueprint.clusters.length === 1 ? "" : "s"}`,
              ]}
            />
            {/* a viewer is not sent the values, so an edit from that copy would blank them */}
            {!blueprint.valuesHidden && (
              <Button variant="ghost" size="sm" onClick={onEdit}>
                <Pencil className="mr-1.5 size-3.5" />
                Edit
              </Button>
            )}
            <Button
              variant="ghost"
              size="icon-sm"
              className="hover:bg-error/12 hover:text-error"
              onClick={onDelete}
              title="Delete the blueprint"
            >
              <Trash2 className="size-3.5" />
            </Button>
          </span>
        }
      >
        {blueprint.description && <p className="text-[13px] text-muted-foreground">{blueprint.description}</p>}
        {blueprint.items.length === 0 ? (
          <p className="text-xs text-fg-subtle">This blueprint lists no add-on yet.</p>
        ) : (
          <div className="flex flex-wrap gap-1.5">
            {blueprint.items.map((item) => (
              <Pill key={item.id} className="gap-1.5">
                {item.chart}
                <span className="tabular-nums text-fg-subtle">{item.version}</span>
              </Pill>
            ))}
          </div>
        )}
      </Frame>

      {blueprint.clusters.length === 0 ? (
        <Frame crumbs={[...crumbs, "Clusters"]}>
          <EmptyState
            icon={<Layers />}
            title="Not assigned to a cluster"
            description="Assign clusters to measure them against this blueprint. Assigning installs nothing."
            action={
              !blueprint.valuesHidden ? (
                <Button size="sm" onClick={onEdit}>
                  Assign clusters
                </Button>
              ) : undefined
            }
          />
        </Frame>
      ) : (
        <>
          <div className="flex flex-wrap items-center justify-between gap-2 px-1 text-xs text-muted-foreground">
            <span className="tabular-nums">
              {status.data
                ? `${settled} of ${clusters.length} cluster${clusters.length === 1 ? "" : "s"} fully in sync · read ${relTime(status.data.checkedAt)} ago`
                : "Reading each cluster's Helm releases…"}
            </span>
            <Button variant="ghost" size="sm" disabled={status.isFetching} onClick={() => status.refetch()}>
              {status.isFetching ? (
                <Loader2 className="mr-1.5 size-3.5 animate-spin" />
              ) : (
                <RefreshCw className="mr-1.5 size-3.5" />
              )}
              Read again
            </Button>
          </div>

          {status.isError && (
            <Notice tone="error">
              {isApiError(status.error) ? status.error.message : "The clusters could not be read"}
            </Notice>
          )}

          {clusters.map((c) => (
            <Frame
              key={c.clusterId}
              crumbs={[
                <span key="name" className="flex items-center gap-2">
                  <StatusDot status={clusterTone(c)} />
                  <Link href={`/kubernetes/clusters/${c.clusterId}`} className="text-foreground hover:text-primary">
                    {c.clusterName}
                  </Link>
                </span>,
              ]}
              right={<Meta parts={[`${c.inSync}/${c.total} in sync`]} />}
            >
              <BlueprintClusterTable blueprintId={blueprint.id} status={c} />
            </Frame>
          ))}
        </>
      )}
    </div>
  );
}
