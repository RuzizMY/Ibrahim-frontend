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
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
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
    <div className="space-y-4">
      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-sm flex items-center gap-2">
            <Plus className="h-4 w-4" />
            New pool
          </CardTitle>
        </CardHeader>
        <CardContent>
          <div className="grid grid-cols-1 md:grid-cols-4 gap-3 items-end">
            <div className="space-y-2">
              <Label className="text-xs">Name</Label>
              <Input
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="warehouse"
                className="h-8 text-xs font-mono"
              />
            </div>
            <div className="space-y-2">
              <Label className="text-xs">Slots</Label>
              <Input
                value={slots}
                onChange={(e) => setSlots(e.target.value)}
                className="h-8 text-xs font-mono"
              />
            </div>
            <div className="space-y-2 md:col-span-1">
              <Label className="text-xs">Description</Label>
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
        </CardContent>
      </Card>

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
        <Card>
          <CardContent className="p-0">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Pool</TableHead>
                  <TableHead>In use</TableHead>
                  <TableHead className="w-40">Slots</TableHead>
                  <TableHead>Description</TableHead>
                  <TableHead className="w-10" />
                </TableRow>
              </TableHeader>
              <TableBody>
                {pools.map((pool) => {
                  const used = pool.used ?? 0;
                  const pct = Math.min(100, (used / Math.max(1, pool.slots)) * 100);
                  return (
                    <TableRow key={pool.id}>
                      <TableCell className="font-mono text-xs">{pool.name}</TableCell>
                      <TableCell>
                        <div className="flex items-center gap-2">
                          <div className="h-1.5 w-24 rounded-full bg-muted overflow-hidden">
                            <div
                              className={cn(
                                "h-full rounded-full transition-all",
                                pct >= 100 ? "bg-amber-500" : "bg-emerald-500",
                              )}
                              style={{ width: `${pct}%` }}
                            />
                          </div>
                          <span className="font-mono text-xs text-muted-foreground">
                            {used}/{pool.slots}
                          </span>
                        </div>
                      </TableCell>
                      <TableCell>
                        <Input
                          defaultValue={String(pool.slots)}
                          className="h-7 w-20 text-xs font-mono"
                          onBlur={(e) => {
                            const next = Number(e.target.value);
                            if (next && next !== pool.slots) void handleSlots(pool.id, next);
                          }}
                        />
                      </TableCell>
                      <TableCell className="text-xs text-muted-foreground">{pool.description || "—"}</TableCell>
                      <TableCell>
                        <Button
                          variant="ghost"
                          size="icon"
                          className="h-7 w-7 text-destructive"
                          onClick={() => {
                            void remove
                              .mutateAsync(pool.id)
                              .catch((err) =>
                                toast.error(isApiError(err) ? err.message : "Failed to delete the pool"),
                              );
                          }}
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </Button>
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </CardContent>
        </Card>
      </QueryState>
    </div>
  );
}
