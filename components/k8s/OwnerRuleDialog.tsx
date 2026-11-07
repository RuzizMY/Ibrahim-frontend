"use client";

// Ownership rule editor (docs/KUBE.md "Team / owner / escalation contact").
//
// One dialog for both scopes — this workload, or everything in its team space
// (namespace) — and for "this cluster" or "every cluster". The most specific
// rule wins on the server, so the dialog says which one it is writing.

import { useState } from "react";
import { Loader2, Plus, Trash2 } from "lucide-react";

import { toast } from "@/components/api/toast";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { useDeleteOwnerRule, useSaveOwnerRule } from "@/hooks/api/useK8s";
import { useMembers } from "@/hooks/api/useWorkspaces";
import { isApiError } from "@/lib/api";
import type { EscalationChannel, EscalationStep, OwnerRule } from "@/lib/api/endpoints/k8s";
import { useAuthStore } from "@/lib/auth-store";

const CHANNELS: Array<{ value: EscalationChannel; label: string }> = [
  { value: "slack", label: "Slack" },
  { value: "teams", label: "Teams" },
  { value: "email", label: "Email" },
  { value: "pagerduty", label: "PagerDuty" },
  { value: "phone", label: "Phone" },
  { value: "other", label: "Other" },
];

const NOBODY = "__none";

export interface OwnerTarget {
  clusterId: string;
  namespace: string;
  kind: string;
  name: string;
}

export function OwnerRuleDialog({
  target,
  rule,
  onClose,
}: {
  target: OwnerTarget | null;
  /** the rule that currently answers for this workload, when it is a rule (not a label) */
  rule?: OwnerRule | null;
  onClose: () => void;
}) {
  return (
    <Dialog open={target !== null} onOpenChange={(o) => !o && onClose()}>
      {/* mounted per opening, so every open starts from the rule's own values */}
      {target && <OwnerRuleBody target={target} rule={rule ?? null} onClose={onClose} />}
    </Dialog>
  );
}

function OwnerRuleBody({ target, rule, onClose }: { target: OwnerTarget; rule: OwnerRule | null; onClose: () => void }) {
  const workspaceId = useAuthStore((s) => s.activeWorkspaceId) ?? "";
  const members = useMembers(workspaceId);
  const save = useSaveOwnerRule();
  const remove = useDeleteOwnerRule();

  const [scope, setScope] = useState<"workload" | "namespace">(rule ? (rule.kind ? "workload" : "namespace") : "workload");
  const [anyCluster, setAnyCluster] = useState(rule ? rule.clusterId === null : false);
  const [team, setTeam] = useState(rule?.team ?? "");
  const [ownerUserId, setOwnerUserId] = useState<string | null>(rule?.ownerUserId ?? null);
  const [contact, setContact] = useState(rule?.contact ?? "");
  const [runbookUrl, setRunbookUrl] = useState(rule?.runbookUrl ?? "");
  const [notes, setNotes] = useState(rule?.notes ?? "");
  const [steps, setSteps] = useState<EscalationStep[]>(rule?.escalation ?? []);
  // editing keeps the rule's scope — moving a rule is a delete plus a new one
  const editing = rule !== null;

  const setStep = (i: number, patch: Partial<EscalationStep>) => setSteps((s) => s.map((x, j) => (j === i ? { ...x, ...patch } : x)));

  const submit = async () => {
    try {
      await save.mutateAsync({
        ...(rule ? { id: rule.id } : {}),
        body: {
          clusterId: anyCluster ? null : target.clusterId,
          namespace: target.namespace,
          kind: scope === "workload" ? target.kind : null,
          name: scope === "workload" ? target.name : null,
          team: team.trim(),
          ownerUserId,
          contact: contact.trim(),
          escalation: steps
            .filter((s) => s.contact.trim())
            .map((s) => ({ ...s, contact: s.contact.trim() }))
            .sort((a, b) => a.afterMinutes - b.afterMinutes),
          runbookUrl: runbookUrl.trim() || null,
          notes,
        },
      });
      toast.success(scope === "workload" ? `Owner set for ${target.name}` : `Owner set for team space ${target.namespace}`);
      onClose();
    } catch (err) {
      toast.error(isApiError(err) ? err.message : "Could not save the owner");
    }
  };

  const del = async () => {
    if (!rule) return;
    try {
      await remove.mutateAsync(rule.id);
      toast.success("Ownership rule removed");
      onClose();
    } catch (err) {
      toast.error(isApiError(err) ? err.message : "Could not remove the rule");
    }
  };

  return (
    <DialogContent className="sm:max-w-lg">
      <DialogHeader>
        <DialogTitle>{editing ? "Edit owner" : "Set owner"}</DialogTitle>
        <DialogDescription>
          Who owns this, how to reach them, and who to try next. Shown beside every issue on it; alerts keep their own
          escalation.
        </DialogDescription>
      </DialogHeader>

      <div className="space-y-3">
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="space-y-1">
            <Label className="text-[11px] font-normal text-fg-subtle">Applies to</Label>
            <Select value={scope} onValueChange={(v) => !editing && setScope((v as typeof scope) ?? scope)} disabled={editing}>
              <SelectTrigger size="sm">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="workload">This application ({target.name})</SelectItem>
                <SelectItem value="namespace">Everything in team space {target.namespace}</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1">
            <Label className="text-[11px] font-normal text-fg-subtle">On</Label>
            <Select value={anyCluster ? "any" : "this"} onValueChange={(v) => !editing && setAnyCluster(v === "any")} disabled={editing}>
              <SelectTrigger size="sm">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="this">This cluster</SelectItem>
                <SelectItem value="any">Every cluster</SelectItem>
              </SelectContent>
            </Select>
          </div>
        </div>

        <div className="grid gap-3 sm:grid-cols-2">
          <div className="space-y-1">
            <Label className="text-[11px] font-normal text-fg-subtle">Team</Label>
            <Input value={team} onChange={(e) => setTeam(e.target.value)} placeholder="payments" className="h-8" />
          </div>
          <div className="space-y-1">
            <Label className="text-[11px] font-normal text-fg-subtle">Owner</Label>
            <Select value={ownerUserId ?? NOBODY} onValueChange={(v) => setOwnerUserId(v && v !== NOBODY ? v : null)}>
              <SelectTrigger size="sm">
                <SelectValue placeholder="Nobody named" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={NOBODY}>Nobody named</SelectItem>
                {(members.data?.items ?? []).map((m) => (
                  <SelectItem key={m.userId} value={m.userId}>
                    {m.name || m.email}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        </div>

        <div className="space-y-1">
          <Label className="text-[11px] font-normal text-fg-subtle">First contact</Label>
          <Input value={contact} onChange={(e) => setContact(e.target.value)} placeholder="#payments-oncall or payments@example.com" className="h-8" />
        </div>

        <div className="space-y-1.5">
          <Label className="text-[11px] font-normal text-fg-subtle">Escalation — if nobody answers</Label>
          {steps.map((s, i) => (
            <div key={i} className="flex items-center gap-1.5">
              <Input
                type="number"
                min={0}
                value={s.afterMinutes}
                onChange={(e) => setStep(i, { afterMinutes: Math.max(0, Number(e.target.value) || 0) })}
                className="h-8 w-20 tabular-nums"
                aria-label="After minutes"
              />
              <span className="text-[11px] text-fg-subtle">min →</span>
              <Select value={s.channel} onValueChange={(v) => setStep(i, { channel: (v as EscalationChannel) ?? s.channel })}>
                <SelectTrigger size="sm" className="w-28">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {CHANNELS.map((c) => (
                    <SelectItem key={c.value} value={c.value}>
                      {c.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <Input value={s.contact} onChange={(e) => setStep(i, { contact: e.target.value })} placeholder="who" className="h-8 flex-1" />
              <Button variant="ghost" size="icon-sm" onClick={() => setSteps((x) => x.filter((_, j) => j !== i))} title="Remove step">
                <Trash2 className="size-3.5" />
              </Button>
            </div>
          ))}
          {steps.length < 6 && (
            <Button
              variant="ghost"
              size="sm"
              onClick={() => setSteps((x) => [...x, { afterMinutes: (x.at(-1)?.afterMinutes ?? 0) + 15, channel: "slack", contact: "" }])}
            >
              <Plus className="mr-1 size-3.5" />
              Add a step
            </Button>
          )}
        </div>

        <div className="space-y-1">
          <Label className="text-[11px] font-normal text-fg-subtle">Runbook</Label>
          <Input value={runbookUrl} onChange={(e) => setRunbookUrl(e.target.value)} placeholder="https://…" className="h-8" />
        </div>
        <div className="space-y-1">
          <Label className="text-[11px] font-normal text-fg-subtle">Notes</Label>
          <Textarea value={notes} onChange={(e) => setNotes(e.target.value)} rows={2} />
        </div>
      </div>

      <DialogFooter>
        {editing && (
          <Button variant="outline" className="mr-auto text-error hover:bg-error/12 hover:text-error" onClick={del} disabled={remove.isPending}>
            Remove rule
          </Button>
        )}
        <Button variant="outline" onClick={onClose}>
          Cancel
        </Button>
        <Button onClick={submit} disabled={save.isPending}>
          {save.isPending && <Loader2 className="mr-2 size-4 animate-spin" />}
          Save owner
        </Button>
      </DialogFooter>
    </DialogContent>
  );
}
