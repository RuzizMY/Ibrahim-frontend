"use client";

// Kubernetes role bindings (PLAN_5 K2).
//
// A binding NARROWS. It cannot promote a viewer, and it does not apply to owners
// and admins — they can edit this table, so a fence they control is not a fence.
// The consequence worth stating in the UI: an editor with no binding cannot run
// any verb, which is deny-by-default rather than an oversight.

import { useState } from "react";
import { Loader2, Plus, Trash2 } from "lucide-react";

import { QueryState } from "@/components/api/QueryState";
import { toast } from "@/components/api/toast";
import { Badge } from "@/components/ui/badge";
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
import { K8S_VERBS, type K8sVerb } from "@/lib/api/endpoints/k8s";
import { useAuthStore } from "@/lib/auth-store";
import { cn } from "@/lib/utils";

export function AccessBindings({ clusterId }: { clusterId: string }) {
  const workspaceId = useAuthStore((s) => s.activeWorkspaceId);
  const bindings = useK8sBindings({ clusterId });
  const members = useMembers(workspaceId ?? "");
  const create = useCreateK8sBinding();
  const remove = useDeleteK8sBinding();

  const [subjectId, setSubjectId] = useState("");
  const [namespacePattern, setNamespacePattern] = useState("*");
  const [verbs, setVerbs] = useState<Array<K8sVerb | "*">>(["restart"]);
  const [allClusters, setAllClusters] = useState(false);

  const memberName = (userId: string) => {
    const found = members.data?.items.find((m) => m.userId === userId);
    return found ? `${found.name || found.email} (${found.role})` : `${userId.slice(0, 8)}…`;
  };

  const toggleVerb = (verb: K8sVerb | "*") =>
    setVerbs((prev) => (prev.includes(verb) ? prev.filter((v) => v !== verb) : [...prev, verb]));

  const submit = async () => {
    if (!subjectId || verbs.length === 0) return;
    try {
      await create.mutateAsync({
        subjectId,
        clusterId: allClusters ? null : clusterId,
        namespacePattern,
        verbs,
      });
      toast.success("Binding created");
      setSubjectId("");
      setVerbs(["restart"]);
    } catch (err) {
      toast.error(isApiError(err) ? err.message : "Could not create the binding");
    }
  };

  return (
    <div className="space-y-4">
      <div className="rounded-lg border border-border/60 p-4 space-y-3">
        <div className="flex flex-wrap items-end gap-3">
          <div className="w-64 space-y-1">
            <Label className="text-xs text-muted-foreground">Member</Label>
            <Select value={subjectId} onValueChange={(v) => setSubjectId(v ?? "")}>
              <SelectTrigger size="sm">
                <SelectValue placeholder="Pick a member" />
              </SelectTrigger>
              <SelectContent>
                {(members.data?.items ?? []).map((m) => (
                  <SelectItem key={m.userId} value={m.userId}>
                    {m.name || m.email} · {m.role}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div className="w-48 space-y-1">
            <Label className="text-xs text-muted-foreground">Namespaces</Label>
            <Input
              value={namespacePattern}
              onChange={(e) => setNamespacePattern(e.target.value)}
              placeholder="team-*"
              className="h-8 font-mono text-xs"
            />
          </div>

          <label className="flex items-center gap-1.5 pb-1.5 text-xs text-muted-foreground">
            <input type="checkbox" checked={allClusters} onChange={(e) => setAllClusters(e.target.checked)} />
            Every cluster
          </label>

          <Button size="sm" onClick={submit} disabled={!subjectId || verbs.length === 0 || create.isPending}>
            {create.isPending ? (
              <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
            ) : (
              <Plus className="mr-1.5 h-3.5 w-3.5" />
            )}
            Grant
          </Button>
        </div>

        <div className="space-y-1">
          <Label className="text-xs text-muted-foreground">Verbs</Label>
          <div className="flex flex-wrap gap-1.5">
            {(["*", ...K8S_VERBS] as Array<K8sVerb | "*">).map((verb) => (
              <button
                key={verb}
                type="button"
                onClick={() => toggleVerb(verb)}
                className={cn(
                  "rounded-md border px-2 py-1 text-xs",
                  verbs.includes(verb)
                    ? "border-primary bg-primary/15 text-primary"
                    : "border-border/60 text-muted-foreground hover:bg-accent",
                )}
              >
                {verb === "*" ? "all verbs" : verb}
              </button>
            ))}
          </div>
          <p className="text-xs text-muted-foreground">
            A namespace pattern accepts one <span className="font-mono">*</span>. Cluster-scoped verbs (cordon, drain)
            need <span className="font-mono">*</span>, since a node has no namespace.
          </p>
        </div>
      </div>

      <QueryState
        isLoading={bindings.isLoading}
        isError={bindings.isError}
        error={bindings.error}
        isEmpty={(bindings.data?.items.length ?? 0) === 0}
        emptyTitle="No bindings"
        emptyText="Owners and admins can already act. Everyone else needs a binding here first."
      >
        <div className="overflow-x-auto">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Subject</TableHead>
                <TableHead>Scope</TableHead>
                <TableHead>Namespaces</TableHead>
                <TableHead>Verbs</TableHead>
                <TableHead className="text-right">Actions</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {(bindings.data?.items ?? []).map((b) => (
                <TableRow key={b.id}>
                  <TableCell className="font-medium">{memberName(b.subjectId)}</TableCell>
                  <TableCell className="text-muted-foreground">
                    {b.clusterId ? "this cluster" : "every cluster"}
                  </TableCell>
                  <TableCell className="font-mono text-xs">{b.namespacePattern}</TableCell>
                  <TableCell>
                    <div className="flex flex-wrap gap-1">
                      {b.verbs.map((v) => (
                        <Badge key={v} variant="outline" className="border-border/60 font-normal">
                          {v === "*" ? "all" : v}
                        </Badge>
                      ))}
                    </div>
                  </TableCell>
                  <TableCell className="text-right">
                    <Button
                      variant="ghost"
                      size="icon"
                      onClick={async () => {
                        try {
                          await remove.mutateAsync(b.id);
                        } catch (err) {
                          toast.error(isApiError(err) ? err.message : "Delete failed");
                        }
                      }}
                      title="Revoke"
                    >
                      <Trash2 className="h-4 w-4 text-destructive" />
                    </Button>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      </QueryState>
    </div>
  );
}
