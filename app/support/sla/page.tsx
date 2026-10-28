"use client";

// PLAN_10 Phase 1 — SLA policies: per-priority first-response / resolution targets.
import { useState } from "react";
import { Plus, Timer, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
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
import { Frame, Meta, StatusPill } from "@/components/ops";
import { PriorityBadge, SupportHeader, useWorkspaceSlug } from "@/components/support/shared";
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
  const slug = useWorkspaceSlug();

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
    <div className="@container mx-auto w-full max-w-7xl space-y-5 p-4 lg:p-6">
      <SupportHeader
        eyebrow="support · sla"
        title="SLA"
        description="Response and resolution targets stamped onto new cases by priority."
        actions={
          <Button size="sm" className="cta" onClick={() => setCreateOpen(true)}>
            <Plus className="size-4" />
            New policy
          </Button>
        }
      />

      <Frame
        crumbs={[slug, "support", "sla policies"]}
        right={<Meta parts={[policies.isLoading ? null : `${items.length} policies`, "resp / resolve"]} />}
      >
        <p className="text-[13px] text-muted-foreground">
          The default policy applies to every new case without an explicit one. Editing a policy never
          rewrites SLA clocks already stamped on open cases.
        </p>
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
          <div className="-mx-3 overflow-x-auto border-t border-border sm:-mx-4">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="pl-4">policy</TableHead>
                  {CASE_PRIORITIES.map((p) => (
                    <TableHead key={p} className="text-right">
                      {p} resp / resolve
                    </TableHead>
                  ))}
                  <TableHead className="pr-4 text-right">actions</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {items.map((policy) => (
                  <TableRow key={policy.id}>
                    <TableCell className="pl-4">
                      <div className="flex items-center gap-2">
                        <span className="text-[13px] text-foreground">{policy.name}</span>
                        {policy.isDefault && <StatusPill status="ok">default</StatusPill>}
                        {!policy.enabled && <StatusPill status="neutral">disabled</StatusPill>}
                      </div>
                    </TableCell>
                    {CASE_PRIORITIES.map((p) => {
                      const t = policy.targets[p];
                      return (
                        <TableCell key={p} className="text-right tabular-nums text-xs text-muted-foreground">
                          {t
                            ? `${formatMinutes(t.firstResponseMinutes)} / ${formatMinutes(t.resolutionMinutes)}`
                            : "—"}
                        </TableCell>
                      );
                    })}
                    <TableCell className="pr-4 text-right">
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
                          <Trash2 className="size-4 text-fg-subtle hover:text-error" />
                        </Button>
                      </div>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        </QueryState>
      </Frame>

      <Dialog open={createOpen} onOpenChange={setCreateOpen}>
        <DialogContent className="sm:max-w-lg">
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
                  <PriorityBadge priority={p} />
                  <div className="space-y-1">
                    <Label className="text-[11px] text-fg-subtle">First response (min)</Label>
                    <Input
                      className="h-8 tabular-nums"
                      type="number"
                      value={targets[p].firstResponseMinutes}
                      onChange={(e) => setTarget(p, "firstResponseMinutes", e.target.value)}
                    />
                  </div>
                  <div className="space-y-1">
                    <Label className="text-[11px] text-fg-subtle">Resolution (min)</Label>
                    <Input
                      className="h-8 tabular-nums"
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
