"use client";

// Confirm-and-run for a K2 verb (PLAN_5 K2).
//
// One dialog for every verb rather than nine. The verb decides which extra field
// appears and how loud the warning is: scaling to zero and draining a node are
// both "confirm", but only one of them takes a service offline, and the copy
// should say which.

import { useState } from "react";
import Link from "next/link";
import { CheckCircle2, History, Loader2 } from "lucide-react";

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

import { Notice } from "./shared";
import type { K8sOperation, K8sVerb, OperationInput } from "@/lib/api/endpoints/k8s";

export interface OperationTarget {
  verb: K8sVerb;
  kind: string;
  namespace: string;
  name: string;
  /** current replica count, so the scale field starts where the object is */
  currentReplicas?: number;
}

/**
 * docs/KUBE.md "Safer, clearer actions": every verb says, before it runs, what
 * changes, what may be interrupted, how wide the blast is, whether it can be
 * undone, and who may run it. The technical sentence stays — it is the body an
 * expert reads to know which kubectl operation this is.
 */
interface VerbCopy {
  /** plain-language title — also the confirm button */
  title: string;
  /** the technical operation, for whoever needs to know exactly */
  body: string;
  changes: string;
  interrupts: string;
  scope: "workload" | "object" | "machine";
  reversible: string;
  destructive?: boolean;
}

const COPY: Record<K8sVerb, VerbCopy> = {
  restart: {
    title: "Restart unhealthy copies",
    body: "Patches the pod template with a restart annotation — the same thing `kubectl rollout restart` does. Pods roll according to the workload's own update strategy.",
    changes: "Every running copy is replaced by a fresh one, a few at a time.",
    interrupts: "In-flight requests on a copy being replaced, if the app does not shut down gracefully. A single-copy app is briefly unavailable.",
    scope: "workload",
    reversible: "Nothing to undo — configuration is unchanged.",
  },
  scale: {
    title: "Change running copies",
    body: "Sets the desired replica count.",
    changes: "The number of copies the cluster keeps running.",
    interrupts: "Scaling down stops the removed copies and their in-flight requests. Scaling up needs free capacity on the machines.",
    scope: "workload",
    reversible: "Yes — set the previous number again. An autoscaler may override it.",
  },
  "rollout-undo": {
    title: "Return to previous release",
    body: "Steps the Deployment's pod template back to the previous ReplicaSet. This is the kubectl operation, not a release rollback — use Deployments for that.",
    changes: "The workload runs the previous version's image and settings again.",
    interrupts: "Copies roll one batch at a time; anything that depends on the newer version's behaviour stops seeing it.",
    scope: "workload",
    reversible: "Yes — returning again steps forward to the version you left.",
  },
  delete: {
    title: "Remove this resource",
    body: "Deletes the object. Anything a controller owns will be recreated; anything it does not will not.",
    changes: "The object is deleted from the cluster.",
    interrupts: "Whatever this object serves. A pod owned by a workload is recreated; a workload, service or setting is not.",
    scope: "object",
    reversible: "No — only by re-applying its YAML. Open YAML first if you may need it.",
    destructive: true,
  },
  cordon: {
    title: "Stop new work on this machine",
    body: "Marks the node unschedulable. Running pods stay where they are.",
    changes: "No new copies are placed on this machine.",
    interrupts: "Nothing running. Workloads that can only fit here will wait.",
    scope: "machine",
    reversible: "Yes — allow new work again (uncordon).",
  },
  uncordon: {
    title: "Allow new work on this machine",
    body: "Makes the node schedulable again.",
    changes: "The scheduler may place new copies on this machine again.",
    interrupts: "Nothing.",
    scope: "machine",
    reversible: "Yes — stop new work again (cordon).",
  },
  drain: {
    title: "Prepare this machine for maintenance",
    body: "Cordons the node, then evicts its pods. Eviction honours PodDisruptionBudgets, so a drain that would breach one is refused rather than forced.",
    changes: "The machine stops taking work and every copy on it is moved elsewhere.",
    interrupts: "Every copy on this machine is stopped and restarted on another one — a single-copy app is briefly down. Needs free room on the other machines.",
    scope: "machine",
    reversible: "Partly — allow new work again (uncordon); moved copies do not come back on their own.",
    destructive: true,
  },
  "trigger-cronjob": {
    title: "Run this scheduled task now",
    body: "Creates a one-off Job from the CronJob's template.",
    changes: "One extra run starts immediately; the schedule is unchanged.",
    interrupts: "Nothing — but the task's own side effects happen one more time.",
    scope: "workload",
    reversible: "No — a run that started cannot be un-run.",
  },
  "edit-configmap": {
    title: "Change app settings",
    body: "Merges the given keys into the ConfigMap.",
    changes: "The stored settings. Running copies only see them after a restart, unless they re-read the file.",
    interrupts: "Nothing directly.",
    scope: "object",
    reversible: "Yes — write the previous values back.",
  },
};

const SCOPE_WORD: Record<VerbCopy["scope"], string> = {
  workload: "This workload only",
  object: "This one object",
  machine: "One machine — and every workload with copies on it",
};

/** Plain-language label for a verb — the action row and the dialog say the same thing. */
export const verbLabel = (verb: K8sVerb): string => COPY[verb].title;

function ImpactRow({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="grid grid-cols-[110px_1fr] gap-3 py-1.5 text-xs">
      <span className="text-fg-subtle">{label}</span>
      <span className="text-foreground">{children}</span>
    </div>
  );
}

export function OperationDialog({
  clusterId,
  target,
  onClose,
}: {
  clusterId: string;
  target: OperationTarget | null;
  onClose: () => void;
}) {
  if (!target) return null;
  // keyed per target, so every opening starts from the object's own values
  return (
    <OperationBody
      key={`${target.verb}/${target.kind}/${target.namespace}/${target.name}`}
      clusterId={clusterId}
      target={target}
      onClose={onClose}
    />
  );
}

function OperationBody({
  clusterId,
  target,
  onClose,
}: {
  clusterId: string;
  target: OperationTarget;
  onClose: () => void;
}) {
  const run = useK8sOperation(clusterId);
  const [replicas, setReplicas] = useState(() => String(target.currentReplicas ?? 1));
  const [deleteEmptyDirData, setDeleteEmptyDirData] = useState(false);
  // the recorded operation — the dialog stays open on it so the audit link is one click away
  const [done, setDone] = useState<K8sOperation | null>(null);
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
      const res = await run.mutateAsync(buildInput());
      toast.success(`${target.kind}/${target.name}`, copy.title);
      setDone(res.operation);
    } catch (err) {
      // a blocked drain carries structured detail; the message names the pods
      toast.error(isApiError(err) ? err.message : "Operation failed");
    }
  };

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{copy.title}</DialogTitle>
          <DialogDescription>{copy.body}</DialogDescription>
        </DialogHeader>

        {done ? (
          <div className="space-y-3">
            <Notice tone="ok" icon={<CheckCircle2 />}>
              Done in {done.durationMs ?? 0} ms. Recorded under your name in the cluster&apos;s operation log and the
              workspace audit log.
            </Notice>
          </div>
        ) : (
          <div className="space-y-3">
            <div className="rounded-lg border border-border bg-elev-2 px-3.5 py-2.5 text-xs text-foreground">
              {target.kind}/{target.name}
              {target.namespace ? <span className="text-fg-subtle"> · {target.namespace}</span> : ""}
            </div>

            <div className="divide-y divide-border rounded-lg border border-border px-3.5 py-1">
              <ImpactRow label="What changes">{copy.changes}</ImpactRow>
              <ImpactRow label="May interrupt">{copy.interrupts}</ImpactRow>
              <ImpactRow label="Scope">{SCOPE_WORD[copy.scope]}</ImpactRow>
              <ImpactRow label="Reversible">{copy.reversible}</ImpactRow>
              <ImpactRow label="Required role">
                Editor or above — plus a cluster access binding for this verb when the cluster has bindings
              </ImpactRow>
            </div>

            {target.verb === "scale" && (
              <div className="space-y-1">
                <Label className="text-[11px] font-normal text-fg-subtle">Running copies</Label>
                <Input
                  type="number"
                  min={0}
                  value={replicas}
                  onChange={(e) => setReplicas(e.target.value)}
                  className="w-32 tabular-nums"
                />
                {Number(replicas) === 0 && (
                  <p className="text-xs text-warn">Zero copies stops the workload entirely.</p>
                )}
              </div>
            )}

            {target.verb === "drain" && (
              <label className="flex items-start gap-2 text-xs">
                <input
                  type="checkbox"
                  checked={deleteEmptyDirData}
                  onChange={(e) => setDeleteEmptyDirData(e.target.checked)}
                  className="mt-0.5 accent-primary"
                />
                <span className="text-muted-foreground">
                  Evict pods with <code className="font-mono">emptyDir</code> volumes. Their data does not survive the
                  move — skipped unless you say so.
                </span>
              </label>
            )}

            {copy.destructive && (
              <Notice tone="error">
                This changes a live cluster. The operation is recorded with your name either way.
              </Notice>
            )}
          </div>
        )}

        <DialogFooter>
          {done ? (
            <>
              <Button variant="outline" render={<Link href={`/kubernetes/clusters/${clusterId}?view=audit`} />}>
                <History className="mr-2 size-4" />
                View audit record
              </Button>
              <Button onClick={onClose}>Close</Button>
            </>
          ) : (
            <>
              <Button variant="outline" onClick={onClose}>
                Cancel
              </Button>
              <Button variant={copy.destructive ? "destructive" : "default"} onClick={submit} disabled={run.isPending}>
                {run.isPending && <Loader2 className="mr-2 size-4 animate-spin" />}
                {copy.title}
              </Button>
            </>
          )}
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
