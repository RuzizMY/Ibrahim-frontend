"use client";

// WORKFLOW_DAG W4 — concurrency pools.
//
// A pool is the throttle in front of a shared thing: a connector's connection
// limit, a rate-limited API, the one box with four GPUs. It is workspace-wide on
// purpose, so the bar shows contention ACROSS workflows — which is the number an
// operator actually needs when a task sits `scheduled`.

import { useState } from "react";
import { Gauge, Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Meta, Widget, confirmAction } from "@/components/ops";
import { toast } from "@/components/api/toast";
import { QueryState } from "@/components/api/QueryState";
import { useCreatePool, useDeletePool, useUpdatePool, useWorkflowPools } from "@/hooks/api/useWorkflows";
import { isApiError } from "@/lib/api";
import { cn } from "@/lib/utils";

export function PoolsPanel() {
  const q = useWorkflowPools();
  const create = useCreatePool();
  const update = useUpdatePool();
  const remove = useDeletePool();
  const [name, setName] = useState("");
  const [slots, setSlots] = useState("4");
  const [description, setDescription] = useState("");

  const pools = q.data?.items ?? [];

  async function handleCreate() {
    if (!name.trim()) return;
    try {
      await create.mutateAsync({ name: name.trim(), slots: Math.max(1, Number(slots) || 4), description });
      setName("");
      setSlots("4");
      setDescription("");
      toast.success(`Pool "${name.trim()}" created`);
    } catch (err) {
      toast.error(isApiError(err) ? err.message : "Failed to create the pool");
    }
  }

  async function handleSlots(id: string, next: number) {
    try {
      await update.mutateAsync({ id, body: { slots: Math.max(1, next) } });
    } catch (err) {
      toast.error(isApiError(err) ? err.message : "Failed to resize the pool");
    }
  }

  return (
    <div className="space-y-3">
      <Widget title="New pool" icon={<Plus />}>
        <div className="grid grid-cols-1 items-end gap-3 md:grid-cols-4">
          <div className="space-y-1.5">
            <Label className="text-xs text-fg-subtle">Name</Label>
            <Input
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="warehouse"
              className="h-8 text-xs"
            />
          </div>
          <div className="space-y-1.5">
            <Label className="text-xs text-fg-subtle">Slots</Label>
            <Input
              value={slots}
              onChange={(e) => setSlots(e.target.value)}
              className="h-8 text-xs tabular-nums"
            />
          </div>
          <div className="space-y-1.5 md:col-span-1">
            <Label className="text-xs text-fg-subtle">Description</Label>
            <Input
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="What this protects"
              className="h-8 text-xs"
            />
          </div>
          <Button size="sm" disabled={!name.trim() || create.isPending} onClick={handleCreate}>
            Create pool
          </Button>
        </div>
      </Widget>

      <QueryState
        isLoading={q.isLoading}
        isError={q.isError}
        error={q.error}
        isEmpty={pools.length === 0}
        emptyIcon={Gauge}
        emptyTitle="No concurrency pools"
        emptyText="A pool caps how many tasks touch one shared thing at a time — across every workflow that names it."
        onRetry={() => q.refetch()}
      >
        <div className="surface-highlight overflow-hidden rounded-lg border border-border bg-card">
          <div className="flex items-center justify-between gap-3 px-3 py-2.5 sm:px-4">
            <span className="flex items-center gap-2 text-[13px] font-medium text-foreground">
              <Gauge className="size-4 text-fg-subtle" /> Pools
            </span>
            <Meta parts={[`${pools.length} pool${pools.length === 1 ? "" : "s"}`, "shared across workflows"]} />
          </div>
          <div className="overflow-x-auto border-t border-border bg-elev-2">
            <table className="w-full text-xs">
              <thead>
                <tr className="border-b border-border text-left text-[11px] text-fg-subtle">
                  <th className="px-3 py-2 font-normal sm:px-4">pool</th>
                  <th className="px-3 py-2 font-normal sm:px-4">in use</th>
                  <th className="w-40 px-3 py-2 font-normal sm:px-4">slots</th>
                  <th className="px-3 py-2 font-normal sm:px-4">description</th>
                  <th className="w-10 px-3 py-2 sm:px-4" />
                </tr>
              </thead>
              <tbody>
                {pools.map((pool) => {
                  const used = pool.used ?? 0;
                  const pct = Math.min(100, (used / Math.max(1, pool.slots)) * 100);
                  const full = pct >= 100;
                  return (
                    <tr key={pool.id} className="border-b border-border last:border-b-0">
                      <td className="px-3 py-2 text-foreground sm:px-4">{pool.name}</td>
                      <td className="px-3 py-2 sm:px-4">
                        <div className="flex items-center gap-2">
                          <div className="h-1.5 w-24 overflow-hidden rounded-full bg-elev-3">
                            <div
                              className={cn(
                                "h-full rounded-full transition-[width] duration-700 ease-out-expo",
                                full ? "bg-warn" : "bg-ok",
                              )}
                              style={{ width: `${pct}%` }}
                            />
                          </div>
                          <span className="tabular-nums text-muted-foreground">
                            {used}/{pool.slots}
                          </span>
                        </div>
                      </td>
                      <td className="px-3 py-2 sm:px-4">
                        <Input
                          defaultValue={String(pool.slots)}
                          className="h-7 w-20 text-xs tabular-nums"
                          onBlur={(e) => {
                            const next = Number(e.target.value);
                            if (next && next !== pool.slots) void handleSlots(pool.id, next);
                          }}
                        />
                      </td>
                      <td className="px-3 py-2 text-muted-foreground sm:px-4">{pool.description || "—"}</td>
                      <td className="px-3 py-2 sm:px-4">
                        <Button
                          variant="ghost"
                          size="icon"
                          className="size-7 text-fg-subtle hover:text-error"
                          aria-label={`Delete pool ${pool.name}`}
                          onClick={async () => {
                            if (
                              !(await confirmAction({
                                title: `Delete pool ${pool.name}?`,
                                description: `Its ${pool.slots} slot${pool.slots === 1 ? "" : "s"} stop limiting the tasks that name this pool.`,
                                confirmLabel: "Delete pool",
                                tone: "danger",
                              }))
                            )
                              return;
                            void remove
                              .mutateAsync(pool.id)
                              .catch((err) =>
                                toast.error(isApiError(err) ? err.message : "Failed to delete the pool"),
                              );
                          }}
                        >
                          <Trash2 className="size-3.5" />
                        </Button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      </QueryState>
    </div>
  );
}
