"use client";

// Kubernetes role bindings (PLAN_5 K2).
//
// A binding NARROWS. It cannot promote a viewer, and it does not apply to owners
// and admins — they can edit this table, so a fence they control is not a fence.
// The consequence worth stating in the UI: an editor with no binding cannot run
// any verb, which is deny-by-default rather than an oversight.

import { useState } from "react";
import { useTeams } from "@/hooks/api/useTeams";
import { Loader2, Plus, Trash2 } from "lucide-react";

import { QueryState } from "@/components/api/QueryState";
import { toast } from "@/components/api/toast";
import { confirmAction, Panel, Pill } from "@/components/ops";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { useCreateK8sBinding, useDeleteK8sBinding, useK8sBindings } from "@/hooks/api/useK8s";
import { useMembers } from "@/hooks/api/useWorkspaces";
import { isApiError } from "@/lib/api";
import { K8S_BINDING_VERBS, type K8sBindingVerb } from "@/lib/api/endpoints/k8s";
import { useAuthStore } from "@/lib/auth-store";
import { cn } from "@/lib/utils";

import { FrameTable } from "./shared";

export function AccessBindings({ clusterId }: { clusterId: string }) {
  const workspaceId = useAuthStore((s) => s.activeWorkspaceId);
  const bindings = useK8sBindings({ clusterId });
  const members = useMembers(workspaceId ?? "");
  const create = useCreateK8sBinding();
  const remove = useDeleteK8sBinding();

  // docs/TEAMS.md TM3 — a binding names a person or a team; `team:<id>` / `user:<id>`
  const [subject, setSubject] = useState("");
  const teams = useTeams();
  const [subjectType, subjectId] = (subject ? subject.split(":") : ["user", ""]) as ["user" | "team", string];
  const [namespacePattern, setNamespacePattern] = useState("*");
  const [verbs, setVerbs] = useState<Array<K8sBindingVerb | "*">>(["restart"]);
  const [allClusters, setAllClusters] = useState(false);

  const memberName = (userId: string, type: "user" | "team" = "user") => {
    if (type === "team") {
      const team = teams.data?.items.find((t) => t.id === userId);
      return team ? `Team · ${team.name}` : `team ${userId.slice(0, 8)}…`;
    }
    const found = members.data?.items.find((m) => m.userId === userId);
    return found ? `${found.name || found.email} (${found.role})` : `${userId.slice(0, 8)}…`;
  };

  const toggleVerb = (verb: K8sBindingVerb | "*") =>
    setVerbs((prev) => (prev.includes(verb) ? prev.filter((v) => v !== verb) : [...prev, verb]));

  const submit = async () => {
    if (!subjectId || verbs.length === 0) return;
    try {
      await create.mutateAsync({
        subjectType,
        subjectId,
        clusterId: allClusters ? null : clusterId,
        namespacePattern,
        verbs,
      });
      toast.success("Binding created");
      setSubject("");
      setVerbs(["restart"]);
    } catch (err) {
      toast.error(isApiError(err) ? err.message : "Could not create the binding");
    }
  };

  return (
    <div className="space-y-3">
      <Panel title="Grant a binding" className="space-y-3" icon={<Plus />}>
        <div className="space-y-3">
        <div className="flex flex-wrap items-end gap-3">
          <div className="w-64 space-y-1">
            <Label className="text-[11px] font-normal text-fg-subtle">Member or team</Label>
            <Select value={subject} onValueChange={(v) => setSubject(v ?? "")}>
              <SelectTrigger size="sm">
                <SelectValue placeholder="Pick a member or team" />
              </SelectTrigger>
              <SelectContent>
                {(teams.data?.items ?? []).map((t) => (
                  <SelectItem key={`team:${t.id}`} value={`team:${t.id}`}>
                    Team · {t.name}
                  </SelectItem>
                ))}
                {(members.data?.items ?? []).filter((m) => !m.serviceTeamId).map((m) => (
                  <SelectItem key={`user:${m.userId}`} value={`user:${m.userId}`}>
                    {m.name || m.email} · {m.role}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div className="w-48 space-y-1">
            <Label className="text-[11px] font-normal text-fg-subtle">Namespaces</Label>
            <Input
              value={namespacePattern}
              onChange={(e) => setNamespacePattern(e.target.value)}
              placeholder="team-*"
              className="h-8 text-xs"
            />
          </div>

          <label className="flex items-center gap-1.5 pb-1.5 text-xs text-muted-foreground">
            <input type="checkbox" className="accent-primary" checked={allClusters} onChange={(e) => setAllClusters(e.target.checked)} />
            Every cluster
          </label>

          <Button size="sm" onClick={submit} disabled={!subjectId || verbs.length === 0 || create.isPending}>
            {create.isPending ? (
              <Loader2 className="mr-1.5 size-3.5 animate-spin" />
            ) : (
              <Plus className="mr-1.5 size-3.5" />
            )}
            Grant
          </Button>
        </div>

        <div className="space-y-1">
          <Label className="text-[11px] font-normal text-fg-subtle">Verbs</Label>
          <div className="flex flex-wrap gap-1.5">
            {(["*", ...K8S_BINDING_VERBS] as Array<K8sBindingVerb | "*">).map((verb) => (
              <button
                key={verb}
                type="button"
                onClick={() => toggleVerb(verb)}
                aria-pressed={verbs.includes(verb)}
                className={cn(
                  "rounded-md px-2 py-1 text-xs transition-colors duration-200",
                  verbs.includes(verb)
                    ? "bg-elev-3 text-foreground"
                    : "text-fg-subtle hover:text-foreground",
                )}
              >
                {verb === "*" ? "all verbs" : verb}
              </button>
            ))}
          </div>
          <p className="text-[11px] text-fg-subtle">
            A namespace pattern accepts one <code className="font-mono">*</code>. Cluster-scoped verbs (cordon, drain)
            need <code className="font-mono">*</code>, since a node has no namespace.
          </p>
        </div>
        </div>
      </Panel>

      <QueryState
        isLoading={bindings.isLoading}
        isError={bindings.isError}
        error={bindings.error}
        isEmpty={(bindings.data?.items.length ?? 0) === 0}
        emptyTitle="No bindings"
        emptyText="Owners and admins can already act. Everyone else needs a binding here first."
      >
        <FrameTable>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="pl-4">subject</TableHead>
                <TableHead>scope</TableHead>
                <TableHead>namespaces</TableHead>
                <TableHead>verbs</TableHead>
                <TableHead className="pr-4 text-right">actions</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {(bindings.data?.items ?? []).map((b) => (
                <TableRow key={b.id}>
                  <TableCell className="pl-4 text-xs text-foreground">{memberName(b.subjectId, b.subjectType)}</TableCell>
                  <TableCell className="text-xs text-muted-foreground">
                    {b.clusterId ? "this cluster" : "every cluster"}
                  </TableCell>
                  <TableCell className="text-xs text-muted-foreground">{b.namespacePattern}</TableCell>
                  <TableCell>
                    <div className="flex flex-wrap gap-1">
                      {b.verbs.map((v) => (
                        <Pill key={v} className="px-2 py-0 text-[11px]">
                          {v === "*" ? "all" : v}
                        </Pill>
                      ))}
                    </div>
                  </TableCell>
                  <TableCell className="pr-4 text-right">
                    <Button
                      variant="ghost"
                      size="icon-sm"
                      className="hover:bg-error/12 hover:text-error"
                      onClick={async () => {
                        const subject = memberName(b.subjectId, b.subjectType);
                        const ok = await confirmAction({
                          title: `Revoke ${subject}'s Kubernetes access?`,
                          description: `${subject} can no longer run ${b.verbs.includes("*") ? "any operation" : b.verbs.join(", ")} in namespaces matching ${b.namespacePattern} on ${b.clusterId ? "this cluster" : "every cluster"} through this binding.`,
                          confirmLabel: "Revoke",
                          tone: "danger",
                          typed: subject,
                        });
                        if (!ok) return;
                        try {
                          await remove.mutateAsync(b.id);
                        } catch (err) {
                          toast.error(isApiError(err) ? err.message : "Delete failed");
                        }
                      }}
                      title="Revoke"
                    >
                      <Trash2 className="size-3.5" />
                    </Button>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </FrameTable>
      </QueryState>
    </div>
  );
}
