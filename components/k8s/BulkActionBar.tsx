"use client";

// The K3 bulk primitive (PLAN_5 §K3).
//
// "Apply X to these N clusters", built once here so K4's addon install, K6's
// policy push and K8's upgrades reuse a selector that already knows how to show
// blast radius and per-cluster outcomes instead of inventing three more.
//
// Two ideas carry the whole component:
//   1. **Preview before act.** Every action can dry-run, which resolves the
//      selection server-side and returns it untouched. A filter that grew since
//      you looked at it is visible before anything happens.
//   2. **Partial success is the normal case.** One unreachable cluster must not
//      fail the other 39, so the result is a list of outcomes, not an error.

import { useState } from "react";
import { Loader2, PlayCircle, RefreshCw, Stethoscope } from "lucide-react";

import { toast } from "@/components/api/toast";
import { Frame, Meta, StatusPill } from "@/components/ops";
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
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useK8sBulk } from "@/hooks/api/useK8s";
import { isApiError } from "@/lib/api";
import type { BulkAction, BulkResult, ClusterSelector } from "@/lib/api/endpoints/k8s";

/** Workload verbs that make sense fleet-wide: the same object exists in many clusters. */
const FLEET_VERBS = [
  { verb: "restart", label: "Restart workload", kinds: ["deployments", "statefulsets", "daemonsets"] },
  { verb: "scale", label: "Scale workload", kinds: ["deployments", "statefulsets"] },
] as const;

type FleetVerb = (typeof FLEET_VERBS)[number]["verb"];

export function BulkActionBar({
  selected,
  onClear,
  totalVisible,
}: {
  /** cluster ids the operator ticked */
  selected: string[];
  onClear: () => void;
  totalVisible: number;
}) {
  const bulk = useK8sBulk();
  const [opOpen, setOpOpen] = useState(false);
  const [result, setResult] = useState<BulkResult | null>(null);
  const [running, setRunning] = useState<string | null>(null);

  const target: ClusterSelector = { clusterIds: selected };

  const run = async (action: BulkAction, label: string, dryRun = false) => {
    setRunning(label);
    try {
      const res = await bulk.mutateAsync({
        target,
        action,
        dryRun,
        // the guard is the selection itself — an explicit list cannot grow, but
        // sending it keeps the server-side assertion meaningful
        maxClusters: Math.max(selected.length, 1),
      });
      setResult(res);
      if (dryRun) toast.success(`${res.requested} cluster${res.requested === 1 ? "" : "s"} would be affected`);
      else if (res.failed === 0) toast.success(`${label} succeeded on ${res.succeeded} cluster${res.succeeded === 1 ? "" : "s"}`);
      else toast.error(`${label}: ${res.succeeded} succeeded, ${res.failed} failed`);
      return res;
    } catch (err) {
      toast.error(isApiError(err) ? err.message : `${label} failed`);
      return null;
    } finally {
      setRunning(null);
    }
  };

  if (selected.length === 0) return null;

  return (
    <>
      <div className="surface-highlight flex flex-wrap items-center gap-2 rounded-lg border border-border-strong bg-card px-3 py-2 sm:px-4">
        <span className="text-xs text-foreground">
          <span className="tabular-nums">{selected.length}</span>
          <span className="text-fg-subtle"> of {totalVisible} selected</span>
        </span>
        <div className="flex-1" />
        <Button
          variant="outline"
          size="sm"
          disabled={running !== null}
          onClick={() => run({ type: "sync" }, "Cache sync")}
        >
          {running === "Cache sync" ? (
            <Loader2 className="mr-2 size-3.5 animate-spin" />
          ) : (
            <RefreshCw className="mr-2 size-3.5" />
          )}
          Sync cache
        </Button>
        <Button
          variant="outline"
          size="sm"
          disabled={running !== null}
          onClick={() => run({ type: "probe" }, "Health probe")}
        >
          {running === "Health probe" ? (
            <Loader2 className="mr-2 size-3.5 animate-spin" />
          ) : (
            <Stethoscope className="mr-2 size-3.5" />
          )}
          Probe health
        </Button>
        <Button size="sm" disabled={running !== null} onClick={() => setOpOpen(true)}>
          <PlayCircle className="mr-2 size-3.5" />
          Run operation
        </Button>
        <Button variant="ghost" size="sm" onClick={onClear}>
          Clear
        </Button>
      </div>

      {result && <BulkResultList result={result} onDismiss={() => setResult(null)} />}

      <BulkOperationDialog
        open={opOpen}
        onOpenChange={setOpOpen}
        clusters={selected.length}
        busy={running !== null}
        onRun={async (action, dryRun) => {
          const res = await run(action, "Operation", dryRun);
          if (res && !dryRun) setOpOpen(false);
        }}
      />
    </>
  );
}

/** Per-cluster outcomes. Failures first — that is the list anyone actually reads. */
export function BulkResultList({ result, onDismiss }: { result: BulkResult; onDismiss: () => void }) {
  const rows = [...result.results].sort((a, b) => Number(a.ok) - Number(b.ok));
  return (
    <Frame
      crumbs={["kubernetes", "bulk", result.dryRun ? "dry run" : result.action]}
      right={
        <>
          <Meta
            parts={[
              `${result.requested} cluster${result.requested === 1 ? "" : "s"}`,
              result.dryRun ? null : `${result.succeeded} ok`,
              result.dryRun ? null : `${result.failed} failed`,
            ]}
          />
          <Button variant="ghost" size="xs" onClick={onDismiss}>
            Dismiss
          </Button>
        </>
      }
      bodyClassName="p-1.5 sm:p-2"
    >
      <ul className="max-h-64 overflow-y-auto">
        {result.dryRun
          ? result.clusters.map((c) => (
              <li key={c.id} className="flex h-9 items-center gap-3 rounded-md px-2 text-xs">
                <span className="truncate text-foreground">{c.name}</span>
                <span className="ml-auto tabular-nums text-[11px] text-fg-subtle">{c.status}</span>
              </li>
            ))
          : rows.map((r) => (
              <li key={r.clusterId} className="flex min-h-9 items-center gap-3 rounded-md px-2 py-1.5 text-xs">
                <StatusPill status={r.ok ? "ok" : "error"} className="w-[74px] justify-center">
                  {r.ok ? "ok" : "failed"}
                </StatusPill>
                <span className="shrink-0 text-foreground">{r.name}</span>
                {r.error && <span className="min-w-0 truncate text-[11px] text-error" title={r.error}>{r.error}</span>}
              </li>
            ))}
      </ul>
    </Frame>
  );
}

function BulkOperationDialog({
  open,
  onOpenChange,
  clusters,
  busy,
  onRun,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  clusters: number;
  busy: boolean;
  onRun: (action: BulkAction, dryRun: boolean) => void | Promise<void>;
}) {
  const [verb, setVerb] = useState<FleetVerb>("restart");
  const [kind, setKind] = useState("deployments");
  const [namespace, setNamespace] = useState("");
  const [name, setName] = useState("");
  const [replicas, setReplicas] = useState(1);

  const spec = FLEET_VERBS.find((v) => v.verb === verb)!;
  const valid = namespace.trim().length > 0 && name.trim().length > 0;

  const build = (): BulkAction => ({
    type: "op",
    op:
      verb === "scale"
        ? { verb: "scale", kind, namespace: namespace.trim(), name: name.trim(), replicas }
        : { verb: "restart", kind, namespace: namespace.trim(), name: name.trim() },
  });

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Run on {clusters} cluster{clusters === 1 ? "" : "s"}</DialogTitle>
          <DialogDescription>
            The same object is addressed in every selected cluster. Your Kubernetes role binding is checked per
            cluster — one you may not touch comes back refused, it does not stop the rest.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label>Operation</Label>
              <Select
                value={verb}
                onValueChange={(v) => {
                  const next = (v ?? "restart") as FleetVerb;
                  setVerb(next);
                  const allowed = FLEET_VERBS.find((f) => f.verb === next)!.kinds as readonly string[];
                  if (!allowed.includes(kind)) setKind(allowed[0]!);
                }}
              >
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {FLEET_VERBS.map((v) => (
                    <SelectItem key={v.verb} value={v.verb}>
                      {v.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label>Kind</Label>
              <Select value={kind} onValueChange={(v) => setKind(v ?? "deployments")}>
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {spec.kinds.map((k) => (
                    <SelectItem key={k} value={k}>
                      {k}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="bulk-ns">Namespace</Label>
              <Input id="bulk-ns" value={namespace} onChange={(e) => setNamespace(e.target.value)} placeholder="production" />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="bulk-name">Name</Label>
              <Input id="bulk-name" value={name} onChange={(e) => setName(e.target.value)} placeholder="payment-api" />
            </div>
          </div>

          {verb === "scale" && (
            <div className="space-y-1.5">
              <Label htmlFor="bulk-replicas">Replicas</Label>
              <Input
                id="bulk-replicas"
                type="number"
                min={0}
                value={replicas}
                onChange={(e) => setReplicas(Math.max(0, Number(e.target.value) || 0))}
              />
              {replicas === 0 && (
                <p className="text-xs text-warn">
                  Scaling to zero takes this workload offline in every selected cluster.
                </p>
              )}
            </div>
          )}
        </div>

        <DialogFooter>
          <Button variant="outline" disabled={!valid || busy} onClick={() => onRun(build(), true)}>
            Preview
          </Button>
          <Button disabled={!valid || busy} onClick={() => onRun(build(), false)}>
            {busy ? <Loader2 className="mr-2 size-3.5 animate-spin" /> : null}
            Run on {clusters}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
