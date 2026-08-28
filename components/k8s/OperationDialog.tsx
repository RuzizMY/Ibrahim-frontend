"use client";

// Confirm-and-run for a K2 verb (PLAN_5 K2).
//
// One dialog for every verb rather than nine. The verb decides which extra field
// appears and how loud the warning is: scaling to zero and draining a node are
// both "confirm", but only one of them takes a service offline, and the copy
// should say which.

import { useEffect, useState } from "react";
import { AlertTriangle, Loader2 } from "lucide-react";

import { toast } from "@/components/api/toast";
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
import { useK8sOperation } from "@/hooks/api/useK8s";
import { isApiError } from "@/lib/api";
import type { K8sVerb, OperationInput } from "@/lib/api/endpoints/k8s";

export interface OperationTarget {
  verb: K8sVerb;
  kind: string;
  namespace: string;
  name: string;
  /** current replica count, so the scale field starts where the object is */
  currentReplicas?: number;
}

const COPY: Record<K8sVerb, { title: string; body: string; destructive?: boolean }> = {
  restart: {
    title: "Restart workload",
    body: "Patches the pod template with a restart annotation — the same thing `kubectl rollout restart` does. Pods roll according to the workload's own update strategy.",
  },
  scale: { title: "Scale workload", body: "Sets the desired replica count." },
  "rollout-undo": {
    title: "Roll back rollout",
    body: "Steps the Deployment's pod template back to the previous ReplicaSet. This is the kubectl operation, not a release rollback — use Deployments for that.",
  },
  delete: {
    title: "Delete resource",
    body: "Deletes the object. Anything a controller owns will be recreated; anything it does not will not.",
    destructive: true,
  },
  cordon: { title: "Cordon node", body: "Marks the node unschedulable. Running pods stay where they are." },
  uncordon: { title: "Uncordon node", body: "Makes the node schedulable again." },
  drain: {
    title: "Drain node",
    body: "Cordons the node, then evicts its pods. Eviction honours PodDisruptionBudgets, so a drain that would breach one is refused rather than forced.",
    destructive: true,
  },
  "trigger-cronjob": { title: "Run CronJob now", body: "Creates a one-off Job from the CronJob's template." },
  "edit-configmap": { title: "Edit ConfigMap", body: "Merges the given keys into the ConfigMap." },
};

export function OperationDialog({
  clusterId,
  target,
  onClose,
}: {
  clusterId: string;
  target: OperationTarget | null;
  onClose: () => void;
}) {
  const run = useK8sOperation(clusterId);
  const [replicas, setReplicas] = useState("1");
  const [deleteEmptyDirData, setDeleteEmptyDirData] = useState(false);

  useEffect(() => {
    if (target?.verb === "scale") setReplicas(String(target.currentReplicas ?? 1));
    if (target?.verb === "drain") setDeleteEmptyDirData(false);
  }, [target]);

  if (!target) return null;
  const copy = COPY[target.verb];

  const buildInput = (): OperationInput => {
    switch (target.verb) {
      case "scale":
        return {
          verb: "scale",
          kind: target.kind,
          namespace: target.namespace,
          name: target.name,
          replicas: Math.max(0, Number(replicas) || 0),
        };
      case "drain":
        return { verb: "drain", name: target.name, deleteEmptyDirData };
      case "cordon":
      case "uncordon":
        return { verb: target.verb, name: target.name };
      case "rollout-undo":
        return { verb: "rollout-undo", namespace: target.namespace, name: target.name };
      case "delete":
        return { verb: "delete", kind: target.kind, namespace: target.namespace, name: target.name };
      case "trigger-cronjob":
        return { verb: "trigger-cronjob", namespace: target.namespace, name: target.name };
      case "restart":
        return { verb: "restart", kind: target.kind, namespace: target.namespace, name: target.name };
      case "edit-configmap":
        return { verb: "edit-configmap", namespace: target.namespace, name: target.name, data: {} };
    }
  };

  const submit = async () => {
    try {
      await run.mutateAsync(buildInput());
      toast.success(`${target.kind}/${target.name}`, copy.title);
      onClose();
    } catch (err) {
      // a blocked drain carries structured detail; the message names the pods
      toast.error(isApiError(err) ? err.message : "Operation failed");
    }
  };

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>{copy.title}</DialogTitle>
          <DialogDescription>{copy.body}</DialogDescription>
        </DialogHeader>

        <div className="space-y-3">
          <div className="rounded-lg border border-border/60 bg-muted/30 p-3 font-mono text-xs">
            {target.kind}/{target.name}
            {target.namespace ? ` · ${target.namespace}` : ""}
          </div>

          {target.verb === "scale" && (
            <div className="space-y-1">
              <Label className="text-xs text-muted-foreground">Replicas</Label>
              <Input
                type="number"
                min={0}
                value={replicas}
                onChange={(e) => setReplicas(e.target.value)}
                className="w-32"
              />
              {Number(replicas) === 0 && (
                <p className="text-xs text-amber-500">Scaling to zero stops the workload entirely.</p>
              )}
            </div>
          )}

          {target.verb === "drain" && (
            <label className="flex items-start gap-2 text-xs">
              <input
                type="checkbox"
                checked={deleteEmptyDirData}
                onChange={(e) => setDeleteEmptyDirData(e.target.checked)}
                className="mt-0.5"
              />
              <span className="text-muted-foreground">
                Evict pods with <span className="font-mono">emptyDir</span> volumes. Their data does not survive the
                move — skipped unless you say so.
              </span>
            </label>
          )}

          {copy.destructive && (
            <div className="flex items-start gap-2 rounded-lg border border-destructive/40 bg-destructive/10 p-3 text-xs text-destructive">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>This changes a live cluster. The operation is recorded with your name either way.</span>
            </div>
          )}
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button variant={copy.destructive ? "destructive" : "default"} onClick={submit} disabled={run.isPending}>
            {run.isPending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
            {copy.title}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** Which verbs make sense for a kind — drives the action row on the detail panel. */
export function verbsForKind(kind: string): K8sVerb[] {
  switch (kind) {
    case "deployments":
      return ["restart", "scale", "rollout-undo", "delete"];
    case "statefulsets":
      return ["restart", "scale", "delete"];
    case "daemonsets":
      return ["restart", "delete"];
    case "replicasets":
      return ["scale", "delete"];
    case "pods":
      return ["delete"];
    case "cronjobs":
      return ["trigger-cronjob", "delete"];
    case "nodes":
      return ["cordon", "uncordon", "drain"];
    default:
      return ["delete"];
  }
}
