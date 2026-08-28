"use client";

// PLAN_10 Phase 1 — SLA policies: per-priority first-response / resolution targets.
import { useState } from "react";
import { Plus, Timer, Trash2 } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { QueryState } from "@/components/api/QueryState";
import { toast } from "@/components/api/toast";
import { isApiError } from "@/lib/api";
import type { CasePriority, SlaTarget, SupportSlaPolicy } from "@/lib/api/endpoints/support";
import { CASE_PRIORITIES } from "@/lib/api/endpoints/support";
import {
  useCreateSlaPolicy,
  useDeleteSlaPolicy,
  useSupportSlaPolicies,
  useUpdateSlaPolicy,
} from "@/hooks/api/useSupport";

function formatMinutes(mins: number | undefined): string {
  if (!mins) return "—";
  if (mins < 60) return `${mins}m`;
  if (mins < 60 * 24) return `${Math.round((mins / 60) * 10) / 10}h`;
  return `${Math.round((mins / (60 * 24)) * 10) / 10}d`;
}

const DEFAULT_TARGETS: Record<CasePriority, SlaTarget> = {
  P1: { firstResponseMinutes: 15, resolutionMinutes: 120 },
  P2: { firstResponseMinutes: 60, resolutionMinutes: 480 },
  P3: { firstResponseMinutes: 240, resolutionMinutes: 1440 },
  P4: { firstResponseMinutes: 480, resolutionMinutes: 4320 },
};

export default function SupportSlaPage() {
  const policies = useSupportSlaPolicies();
  const createPolicy = useCreateSlaPolicy();
  const updatePolicy = useUpdateSlaPolicy();
  const deletePolicy = useDeleteSlaPolicy();

  const [createOpen, setCreateOpen] = useState(false);
  const [name, setName] = useState("");
  const [targets, setTargets] = useState<Record<CasePriority, SlaTarget>>(DEFAULT_TARGETS);
  const [pendingDelete, setPendingDelete] = useState<SupportSlaPolicy | null>(null);

  const items = policies.data?.items ?? [];

  const setTarget = (p: CasePriority, field: keyof SlaTarget, value: string) => {
    const n = Number(value);
    setTargets((prev) => ({ ...prev, [p]: { ...prev[p], [field]: Number.isFinite(n) ? n : 0 } }));
  };

  const submit = async () => {
    if (!name.trim()) {
      toast.error("Name is required");
      return;
    }
    try {
      await createPolicy.mutateAsync({
        name: name.trim(),
        targets,
        isDefault: items.length === 0,
      });
      toast.success("SLA policy created");
      setName("");
      setTargets(DEFAULT_TARGETS);
      setCreateOpen(false);
    } catch (err) {
      toast.error(isApiError(err) ? err.message : "Failed to create policy");
    }
  };

  const makeDefault = async (policy: SupportSlaPolicy) => {
    try {
      await updatePolicy.mutateAsync({ id: policy.id, body: { isDefault: true } });
      toast.success(`${policy.name} is now the default policy`);
    } catch (err) {
      toast.error(isApiError(err) ? err.message : "Update failed");
    }
  };

  const confirmDelete = async () => {
    if (!pendingDelete) return;
    try {
      await deletePolicy.mutateAsync(pendingDelete.id);
      toast.success("Policy deleted");
      setPendingDelete(null);
    } catch (err) {
      toast.error(isApiError(err) ? err.message : "Delete failed");
    }
  };

  return (
    <div className="p-6 space-y-6">
      <div className="flex items-start justify-between gap-4">
        <div>
          <h1 className="text-3xl font-bold tracking-tight">SLA</h1>
          <p className="text-sm text-muted-foreground">
            Response and resolution targets stamped onto new cases by priority.
          </p>
        </div>
        <Button size="sm" onClick={() => setCreateOpen(true)}>
          <Plus className="mr-1.5 h-4 w-4" />
          New policy
        </Button>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Policies</CardTitle>
          <CardDescription>
            The default policy applies to every new case without an explicit one. Editing a policy
            never rewrites SLA clocks already stamped on open cases.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <QueryState
            isLoading={policies.isLoading}
            isError={policies.isError}
            error={policies.error}
            isEmpty={items.length === 0}
            emptyIcon={Timer}
            emptyTitle="No SLA policies"
            emptyText="Create a policy to start tracking first-response and resolution targets."
            onRetry={() => policies.refetch()}
          >
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Policy</TableHead>
                  {CASE_PRIORITIES.map((p) => (
                    <TableHead key={p}>{p} (resp / resolve)</TableHead>
                  ))}
                  <TableHead className="text-right">Actions</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {items.map((policy) => (
                  <TableRow key={policy.id}>
                    <TableCell>
                      <div className="flex items-center gap-2">
                        <span className="text-sm font-medium">{policy.name}</span>
                        {policy.isDefault && (
                          <Badge variant="outline" className="border-emerald-500 text-emerald-500">
                            default
                          </Badge>
                        )}
                        {!policy.enabled && (
                          <Badge variant="outline" className="border-border/60 text-muted-foreground">
                            disabled
                          </Badge>
                        )}
                      </div>
                    </TableCell>
                    {CASE_PRIORITIES.map((p) => {
                      const t = policy.targets[p];
                      return (
                        <TableCell key={p} className="text-sm text-muted-foreground">
                          {t
                            ? `${formatMinutes(t.firstResponseMinutes)} / ${formatMinutes(t.resolutionMinutes)}`
                            : "—"}
                        </TableCell>
                      );
                    })}
                    <TableCell className="text-right">
                      <div className="flex items-center justify-end gap-1">
                        {!policy.isDefault && (
                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={() => void makeDefault(policy)}
                          >
                            Make default
                          </Button>
                        )}
                        <Button
                          variant="ghost"
                          size="icon"
                          onClick={() => setPendingDelete(policy)}
                        >
                          <Trash2 className="h-4 w-4 text-muted-foreground hover:text-destructive" />
                        </Button>
                      </div>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </QueryState>
        </CardContent>
      </Card>

      <Dialog open={createOpen} onOpenChange={setCreateOpen}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>New SLA policy</DialogTitle>
            <DialogDescription>Targets are minutes from case creation.</DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            <div className="space-y-1.5">
              <Label>Name</Label>
              <Input
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Standard support"
              />
            </div>
            <div className="space-y-2">
              {CASE_PRIORITIES.map((p) => (
                <div key={p} className="grid grid-cols-[3rem_1fr_1fr] items-center gap-2">
                  <span className="text-sm font-medium">{p}</span>
                  <div className="space-y-1">
                    <Label className="text-xs text-muted-foreground">First response (min)</Label>
                    <Input
                      className="h-8"
                      type="number"
                      value={targets[p].firstResponseMinutes}
                      onChange={(e) => setTarget(p, "firstResponseMinutes", e.target.value)}
                    />
                  </div>
                  <div className="space-y-1">
                    <Label className="text-xs text-muted-foreground">Resolution (min)</Label>
                    <Input
                      className="h-8"
                      type="number"
                      value={targets[p].resolutionMinutes}
                      onChange={(e) => setTarget(p, "resolutionMinutes", e.target.value)}
                    />
                  </div>
                </div>
              ))}
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setCreateOpen(false)}>
              Cancel
            </Button>
            <Button onClick={() => void submit()} disabled={createPolicy.isPending}>
              {createPolicy.isPending ? "Creating…" : "Create policy"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={!!pendingDelete} onOpenChange={(open) => !open && setPendingDelete(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Delete policy?</DialogTitle>
            <DialogDescription>
              “{pendingDelete?.name}” will be removed. Clocks already stamped on cases keep running.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setPendingDelete(null)}>
              Cancel
            </Button>
            <Button variant="destructive" onClick={() => void confirmDelete()}>
              Delete
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
