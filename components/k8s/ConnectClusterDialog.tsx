"use client";

// Connect a cluster (PLAN_5 K0). Three ways in, all additive:
//
//   Adopt  — a deploy target you already deploy to. Nothing is copied: the cluster
//            points at the target and reads the same vault kubeconfig, so the
//            deploy driver keeps working exactly as before.
//   Paste  — a kubeconfig, stored in the vault under the new cluster.
//   Cloud  — an EKS/DOKS cluster your cloud account already sees; credentials are
//            derived from that account, so there is no second secret to rotate.

import { useState } from "react";
import { Cloud, FileKey, Loader2, Link2 } from "lucide-react";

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
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import { useCloudAccounts } from "@/hooks/api/useCloudAccounts";
import { useAdoptable, useCreateCluster } from "@/hooks/api/useK8s";
import { isApiError } from "@/lib/api";
import type { CreateClusterInput, K8sProvider } from "@/lib/api/endpoints/k8s";

type Mode = "adopt" | "kubeconfig" | "cloud";

export function ConnectClusterDialog({
  open,
  onOpenChange,
  onCreated,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onCreated?: (clusterId: string) => void;
}) {
  const [mode, setMode] = useState<Mode>("adopt");
  const [name, setName] = useState("");
  const [region, setRegion] = useState("");
  const [provider, setProvider] = useState<K8sProvider>("other");

  const [targetId, setTargetId] = useState("");
  const [kubeconfig, setKubeconfig] = useState("");
  const [context, setContext] = useState("");
  const [cloudAccountId, setCloudAccountId] = useState("");
  const [clusterRef, setClusterRef] = useState("");

  // cloud enumeration costs a provider API call, so it only runs once an account
  // is picked — the adopt list is free and always loaded
  const adoptable = useAdoptable(cloudAccountId ? { cloudAccountId, ...(region ? { region } : {}) } : undefined);
  const accounts = useCloudAccounts();
  const create = useCreateCluster();

  const reset = () => {
    setName("");
    setRegion("");
    setProvider("other");
    setTargetId("");
    setKubeconfig("");
    setContext("");
    setCloudAccountId("");
    setClusterRef("");
  };

  const close = (next: boolean) => {
    if (!next) reset();
    onOpenChange(next);
  };

  const connectFor = (): CreateClusterInput["connect"] | null => {
    if (mode === "adopt") return targetId ? { mode: "deploy_target", targetId, ...(context ? { context } : {}) } : null;
    if (mode === "kubeconfig")
      return kubeconfig.trim() ? { mode: "kubeconfig", kubeconfig, ...(context ? { context } : {}) } : null;
    return cloudAccountId && clusterRef
      ? { mode: "cloud", cloudAccountId, clusterRef, ...(region ? { region } : {}) }
      : null;
  };

  const submit = async () => {
    const connect = connectFor();
    if (!name.trim() || !connect) return;
    try {
      const cluster = await create.mutateAsync({
        name: name.trim(),
        provider,
        region,
        labels: {},
        connect,
      });
      toast.success(`Connected ${cluster.name}`);
      close(false);
      onCreated?.(cluster.id);
    } catch (err) {
      toast.error(isApiError(err) ? err.message : "Failed to connect the cluster");
    }
  };

  const targets = adoptable.data?.targets ?? [];
  const cloudClusters = adoptable.data?.cloud ?? [];
  const canSubmit = Boolean(name.trim()) && connectFor() !== null && !create.isPending;

  return (
    <Dialog open={open} onOpenChange={close}>
      <DialogContent className="max-h-[88vh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>Connect a cluster</DialogTitle>
          <DialogDescription>
            Registering a cluster never changes an existing deploy target — adoption links, it does not copy.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-3">
          <div className="grid gap-3 sm:grid-cols-3">
            <div className="space-y-1 sm:col-span-2">
              <Label className="text-[11px] font-normal text-fg-subtle">Name</Label>
              <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="prod-eu" />
            </div>
            <div className="space-y-1">
              <Label className="text-[11px] font-normal text-fg-subtle">Provider</Label>
              <Select value={provider} onValueChange={(v) => setProvider((v ?? "other") as K8sProvider)}>
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {(["aws", "gcp", "azure", "digitalocean", "onprem", "other"] as K8sProvider[]).map((p) => (
                    <SelectItem key={p} value={p}>
                      {p}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>

          <Tabs value={mode} onValueChange={(v) => setMode((v ?? "adopt") as Mode)}>
            <TabsList>
              <TabsTrigger value="adopt">
                <Link2 className="mr-1.5 size-3.5" />
                Adopt existing
              </TabsTrigger>
              <TabsTrigger value="kubeconfig">
                <FileKey className="mr-1.5 size-3.5" />
                Kubeconfig
              </TabsTrigger>
              <TabsTrigger value="cloud">
                <Cloud className="mr-1.5 size-3.5" />
                Cloud account
              </TabsTrigger>
            </TabsList>

            <TabsContent value="adopt" className="space-y-3 pt-3">
              {targets.length === 0 ? (
                <p className="rounded-md border border-dashed border-border px-3 py-3 text-[13px] text-muted-foreground">
                  No Kubernetes deploy targets in this workspace yet. Add one under Deployments, or paste a kubeconfig.
                </p>
              ) : (
                <div className="space-y-1">
                  <Label className="text-[11px] font-normal text-fg-subtle">Deploy target</Label>
                  <Select value={targetId} onValueChange={(v) => setTargetId(v ?? "")}>
                    <SelectTrigger>
                      <SelectValue placeholder="Pick a target" />
                    </SelectTrigger>
                    <SelectContent>
                      {targets.map((t) => (
                        <SelectItem key={t.id} value={t.id} disabled={Boolean(t.clusterId)}>
                          {t.name}
                          {t.namespace ? ` · ${t.namespace}` : ""}
                          {t.clusterId ? " (already imported)" : ""}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  <p className="text-[11px] text-fg-subtle">
                    The kubeconfig stays with the deploy target. Rotating it there rotates it here.
                  </p>
                </div>
              )}
            </TabsContent>

            <TabsContent value="kubeconfig" className="space-y-3 pt-3">
              <div className="space-y-1">
                <Label className="text-[11px] font-normal text-fg-subtle">Kubeconfig</Label>
                <Textarea
                  value={kubeconfig}
                  onChange={(e) => setKubeconfig(e.target.value)}
                  placeholder="apiVersion: v1&#10;kind: Config&#10;clusters: …"
                  className="h-48 font-mono text-xs"
                />
                <p className="text-[11px] text-fg-subtle">
                  Stored encrypted in the platform vault and never returned to the browser.
                </p>
              </div>
            </TabsContent>

            <TabsContent value="cloud" className="space-y-3 pt-3">
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="space-y-1">
                  <Label className="text-[11px] font-normal text-fg-subtle">Cloud account</Label>
                  <Select
                    value={cloudAccountId}
                    onValueChange={(v) => {
                      setCloudAccountId(v ?? "");
                      setClusterRef("");
                    }}
                  >
                    <SelectTrigger>
                      <SelectValue placeholder="Pick an account" />
                    </SelectTrigger>
                    <SelectContent>
                      {(accounts.data?.items ?? [])
                        .filter((a) => a.provider === "aws" || a.provider === "digitalocean")
                        .map((a) => (
                          <SelectItem key={a.id} value={a.id}>
                            {a.name} · {a.provider}
                          </SelectItem>
                        ))}
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-1">
                  <Label className="text-[11px] font-normal text-fg-subtle">Region (EKS)</Label>
                  <Input value={region} onChange={(e) => setRegion(e.target.value)} placeholder="ap-southeast-1" />
                </div>
              </div>

              <div className="space-y-1">
                <Label className="text-[11px] font-normal text-fg-subtle">Cluster</Label>
                <Select value={clusterRef} onValueChange={(v) => setClusterRef(v ?? "")}>
                  <SelectTrigger>
                    <SelectValue placeholder={adoptable.isFetching ? "Loading…" : "Pick a cluster"} />
                  </SelectTrigger>
                  <SelectContent>
                    {cloudClusters.map((c) => (
                      <SelectItem key={c.ref} value={c.ref} disabled={Boolean(c.clusterId)}>
                        {c.name}
                        {c.region ? ` · ${c.region}` : ""}
                        {c.clusterId ? " (already imported)" : ""}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                {adoptable.isError && (
                  <p className="text-[11px] text-error">
                    {isApiError(adoptable.error) ? adoptable.error.message : "Could not enumerate clusters"}
                  </p>
                )}
              </div>
            </TabsContent>
          </Tabs>

          {mode !== "cloud" && (
            <div className="space-y-1">
              <Label className="text-[11px] font-normal text-fg-subtle">Context (optional)</Label>
              <Input value={context} onChange={(e) => setContext(e.target.value)} placeholder="current-context" />
            </div>
          )}
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={() => close(false)}>
            Cancel
          </Button>
          <Button onClick={submit} disabled={!canSubmit}>
            {create.isPending && <Loader2 className="mr-2 size-4 animate-spin" />}
            Connect
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
