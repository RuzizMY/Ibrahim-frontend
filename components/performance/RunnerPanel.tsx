"use client";

// K6_TESTING L0 + L4 — where load is generated. The platform's own Docker host
// is always there and needs nothing; a workspace may add its own daemons, reached
// over the Docker API (by IP or hostname) or over ssh, or a namespace on a
// cluster it already registered under Kubernetes.
import { useState } from "react";
import { Loader2, Plus, Server, Star, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { Notice, Panel, StatusPill, confirmAction } from "@/components/ops";
import { toast } from "@/components/api/toast";
import { isApiError } from "@/lib/api/errors";
import type { LoadTestRunner, LoadTestRunnerInfo, SaveLoadTestRunnerInput } from "@/lib/api/endpoints/loadtests";
import {
  useDeleteLoadTestRunner,
  useLoadTestRunners,
  useSaveLoadTestRunner,
  useTestLoadTestRunner,
  useTestPlatformRunner,
} from "@/hooks/api/useLoadTests";
import { useClusters } from "@/hooks/api/useK8s";
import { fmtBytes, runnerAddress } from "./shared";

type RunnerKind = "tcp" | "ssh" | "k8s";
const KIND_LABEL: Record<RunnerKind, string> = { tcp: "Docker API (TCP)", ssh: "SSH", k8s: "Kubernetes cluster" };

const message = (err: unknown, fallback: string): string => (isApiError(err) ? err.message : fallback);

const describeInfo = (info: LoadTestRunnerInfo | null): string => {
  if (!info) return "";
  // a cluster is not one machine: there is no CPU count to give
  if (info.os === "Kubernetes") return `Kubernetes ${info.version}${info.name ? ` · ${info.name}` : ""}`;
  return `Docker ${info.version} · ${info.cpus} CPU · ${fmtBytes(info.memoryBytes)}${info.os ? ` · ${info.os}` : ""}`;
};

function RunnerDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const save = useSaveLoadTestRunner();
  const [name, setName] = useState("");
  const [kind, setKind] = useState<RunnerKind>("tcp");
  const [clusterId, setClusterId] = useState("");
  const [namespace, setNamespace] = useState("");
  const clusters = useClusters(undefined, { enabled: kind === "k8s" });
  const clusterItems = clusters.data?.items ?? [];
  const [host, setHost] = useState("");
  const [port, setPort] = useState("");
  const [username, setUsername] = useState("root");
  const [useTls, setUseTls] = useState(false);
  const [ca, setCa] = useState("");
  const [cert, setCert] = useState("");
  const [key, setKey] = useState("");
  const [sshKey, setSshKey] = useState("");
  const [sshPassphrase, setSshPassphrase] = useState("");
  const [isDefault, setIsDefault] = useState(false);

  const defaultPort = kind === "ssh" ? 22 : useTls ? 2376 : 2375;
  const ready =
    name.trim() &&
    (kind === "k8s"
      ? clusterId && /^[a-z0-9]([a-z0-9-]*[a-z0-9])?$/.test(namespace.trim())
      : host.trim() && (kind === "ssh" ? sshKey.trim() : !useTls || (ca.trim() && cert.trim() && key.trim())));

  const submit = async () => {
    const body: SaveLoadTestRunnerInput =
      kind === "k8s"
        ? { name: name.trim(), kind, clusterId, namespace: namespace.trim(), isDefault }
        : {
            name: name.trim(),
            kind,
            host: host.trim(),
            port: port ? Number(port) : undefined,
            isDefault,
            ...(kind === "ssh"
              ? { username: username.trim() || "root", secrets: { sshKey, ...(sshPassphrase ? { sshPassphrase } : {}) } }
              : useTls
                ? { secrets: { ca, cert, key } }
                : {}),
          };
    try {
      await save.mutateAsync({ body });
      toast.success(`${body.name} added. Press Test to check the connection.`);
      onClose();
    } catch (err) {
      toast.error(message(err, "Could not add the runner"));
    }
  };

  return (
    <Dialog open={open} onOpenChange={(next) => !next && onClose()}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>Add a traffic source</DialogTitle>
          <DialogDescription>
            A machine with Docker on it, or a namespace on a Kubernetes cluster. Tests run there as a container, so the
            traffic comes from that network.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-3 text-[13px]">
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label>Name</Label>
              <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="load-gen-sg-1" />
            </div>
            <div className="space-y-1.5">
              <Label>Connect over</Label>
              <Select value={kind} onValueChange={(v) => setKind((v ?? "tcp") as RunnerKind)}>
                <SelectTrigger>
                  <SelectValue>{(v: string) => KIND_LABEL[v as RunnerKind] ?? v}</SelectValue>
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="tcp">{KIND_LABEL.tcp}</SelectItem>
                  <SelectItem value="ssh">{KIND_LABEL.ssh}</SelectItem>
                  <SelectItem value="k8s">{KIND_LABEL.k8s}</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>

          {kind === "k8s" && (
            <>
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <Label>Cluster</Label>
                  <Select value={clusterId} onValueChange={(v) => setClusterId(v ?? "")}>
                    <SelectTrigger>
                      <SelectValue placeholder={clusters.isLoading ? "Loading…" : "Choose a cluster"}>
                        {(v: string) => clusterItems.find((c) => c.id === v)?.name ?? "Choose a cluster"}
                      </SelectValue>
                    </SelectTrigger>
                    <SelectContent>
                      {clusterItems.map((c) => (
                        <SelectItem key={c.id} value={c.id}>
                          {c.name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-1.5">
                  <Label>Namespace</Label>
                  <Input value={namespace} onChange={(e) => setNamespace(e.target.value)} placeholder="loadtest" className="font-mono text-xs" />
                </div>
              </div>
              {!clusters.isLoading && clusterItems.length === 0 && (
                <Notice tone="warn">No cluster is registered in this workspace yet. Add one under Kubernetes first.</Notice>
              )}
              <Notice tone="info">
                Each run creates one Job and one Secret in this namespace and removes both when it ends. The pod gets a CPU and
                memory limit, no service-account token, and is deleted the moment a run is cancelled. The namespace must
                already exist, and the cluster&apos;s credential must be able to create jobs and secrets and exec into pods
                there — Test says which of those is missing. Pick a namespace nothing else runs in.
              </Notice>
            </>
          )}

          {kind !== "k8s" && (
          <div className="grid grid-cols-[1fr_110px] gap-3">
            <div className="space-y-1.5">
              <Label>Host or IP address</Label>
              <Input value={host} onChange={(e) => setHost(e.target.value)} placeholder="203.0.113.10" />
            </div>
            <div className="space-y-1.5">
              <Label>Port</Label>
              <Input
                value={port}
                onChange={(e) => setPort(e.target.value.replace(/\D/g, ""))}
                placeholder={String(defaultPort)}
                inputMode="numeric"
              />
            </div>
          </div>
          )}

          {kind === "k8s" ? null : kind === "ssh" ? (
            <>
              <div className="space-y-1.5">
                <Label>User</Label>
                <Input value={username} onChange={(e) => setUsername(e.target.value)} placeholder="root" />
              </div>
              <div className="space-y-1.5">
                <Label>Private key</Label>
                <Textarea
                  value={sshKey}
                  onChange={(e) => setSshKey(e.target.value)}
                  rows={4}
                  className="font-mono text-xs"
                  placeholder="-----BEGIN OPENSSH PRIVATE KEY-----"
                />
              </div>
              <div className="space-y-1.5">
                <Label>Passphrase (if the key has one)</Label>
                <Input type="password" value={sshPassphrase} onChange={(e) => setSshPassphrase(e.target.value)} />
              </div>
              <p className="text-xs text-fg-subtle">The user must be able to run docker on that machine.</p>
            </>
          ) : (
            <>
              <label className="flex items-center gap-2 text-xs">
                <input type="checkbox" checked={useTls} onChange={(e) => setUseTls(e.target.checked)} />
                The daemon requires a client certificate (TLS)
              </label>
              {useTls ? (
                <div className="space-y-2">
                  {(
                    [
                      ["CA certificate", ca, setCa],
                      ["Client certificate", cert, setCert],
                      ["Client key", key, setKey],
                    ] as const
                  ).map(([label, value, set]) => (
                    <div key={label} className="space-y-1.5">
                      <Label>{label}</Label>
                      <Textarea value={value} onChange={(e) => set(e.target.value)} rows={3} className="font-mono text-xs" />
                    </div>
                  ))}
                </div>
              ) : (
                <Notice tone="warn">
                  Without TLS the Docker API is unauthenticated: anyone who can reach {host || "this address"}:
                  {port || defaultPort} controls that machine. Use it only on a private network, or connect over SSH.
                </Notice>
              )}
            </>
          )}

          {kind !== "k8s" && (
            <Notice tone="info">
              A private address (10.x, 192.168.x) must first be allowed in Settings → Server Egress. Keys are stored in the
              vault and never shown again.
            </Notice>
          )}

          <label className="flex items-center gap-2 text-xs">
            <input type="checkbox" checked={isDefault} onChange={(e) => setIsDefault(e.target.checked)} />
            Use for every test that does not choose a runner
          </label>
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button onClick={submit} disabled={!ready || save.isPending}>
            {save.isPending && <Loader2 className="mr-1.5 size-3.5 animate-spin" />}
            Add runner
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function RunnerRow({ runner }: { runner: LoadTestRunner }) {
  const test = useTestLoadTestRunner();
  const save = useSaveLoadTestRunner();
  const remove = useDeleteLoadTestRunner();

  const onTest = async () => {
    try {
      const result = await test.mutateAsync(runner.id);
      if (result.lastStatus === "ok") toast.success(`${runner.name}: ${describeInfo(result.info)}`);
      else toast.error(result.lastError ?? "No answer", `${runner.name} is not reachable`);
    } catch (err) {
      toast.error(message(err, "Test failed"));
    }
  };

  const onDelete = async () => {
    if (
      !(await confirmAction({
        title: `Remove runner ${runner.name}?`,
        description: "Runs that used it keep their results.",
        confirmLabel: "Remove runner",
        tone: "danger",
      }))
    )
      return;
    try {
      await remove.mutateAsync(runner.id);
    } catch (err) {
      toast.error(message(err, "Could not remove the runner"));
    }
  };

  return (
    <div className="flex flex-wrap items-center gap-3 border-b border-border px-3 py-2.5 last:border-b-0">
      <Server className="size-4 shrink-0 text-fg-subtle" />
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-2">
          <span className="truncate font-medium text-foreground">{runner.name}</span>
          {runner.isDefault && <StatusPill status="info">default</StatusPill>}
          {runner.kind === "tcp" && !runner.tls && <StatusPill status="warn">no tls</StatusPill>}
        </div>
        <p className="truncate text-xs tabular-nums text-fg-subtle">
          {runner.kind === "k8s" ? "kubernetes · " : runner.kind === "ssh" ? `ssh ${runner.username}@` : "tcp "}
          {runnerAddress(runner)}
          {runner.info ? ` · ${describeInfo(runner.info)}` : ""}
        </p>
        {/* not truncated: for a cluster this line names the permission that is missing */}
        {runner.lastStatus === "error" && <p className="mt-0.5 text-xs text-error">{runner.lastError}</p>}
      </div>
      <StatusPill status={runner.lastStatus === "ok" ? "ok" : runner.lastStatus === "error" ? "error" : "neutral"} className="w-[74px] justify-center">
        {runner.lastStatus === "ok" ? "reachable" : runner.lastStatus === "error" ? "error" : "untested"}
      </StatusPill>
      <Button variant="outline" size="sm" onClick={onTest} disabled={test.isPending}>
        {test.isPending ? <Loader2 className="size-3.5 animate-spin" /> : "Test"}
      </Button>
      {!runner.isDefault && (
        <Button
          variant="ghost"
          size="icon"
          title="Make default"
          onClick={() =>
            save
              .mutateAsync({ id: runner.id, body: { isDefault: true } })
              .catch((err) => toast.error(message(err, "Could not set the default")))
          }
        >
          <Star className="size-4" />
        </Button>
      )}
      <Button variant="ghost" size="icon" title="Remove" onClick={onDelete} disabled={remove.isPending}>
        <Trash2 className="size-4" />
      </Button>
    </div>
  );
}

export function RunnerPanel() {
  const { data, isLoading, error } = useLoadTestRunners();
  const platform = useTestPlatformRunner();
  const [adding, setAdding] = useState(false);
  const runners = data?.items ?? [];
  const hasDefault = runners.some((r) => r.isDefault);

  return (
    <div className="space-y-3">
      <Panel
        title="Traffic sources"
        meta={
          <Button size="sm" variant="outline" onClick={() => setAdding(true)}>
            <Plus className="mr-1 size-3.5" />
            Add
          </Button>
        }
      >
        <p className="mb-3 text-xs text-muted-foreground">
          A test runs as a container on one of these. A test names one, follows the default, or spreads a run across several
          with a weight each.
        </p>
        <div className="rounded-md border border-border">
          <div className="flex flex-wrap items-center gap-3 border-b border-border px-3 py-2.5">
            <Server className="size-4 shrink-0 text-fg-subtle" />
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-2">
                <span className="font-medium text-foreground">{data?.platform.label ?? "Platform Docker host"}</span>
                {!hasDefault && <StatusPill status="info">default</StatusPill>}
              </div>
              <p className="truncate text-xs text-fg-subtle">
                The Docker host this deployment already builds on. Nothing to set up.
                {platform.data?.info ? ` · ${describeInfo(platform.data.info)}` : ""}
              </p>
              {platform.data && !platform.data.ok && <p className="mt-0.5 truncate text-xs text-error">{platform.data.error}</p>}
            </div>
            {platform.data && (
              <StatusPill status={platform.data.ok ? "ok" : "error"} className="w-[74px] justify-center">
                {platform.data.ok ? "reachable" : "error"}
              </StatusPill>
            )}
            <Button variant="outline" size="sm" onClick={() => platform.mutate()} disabled={platform.isPending}>
              {platform.isPending ? <Loader2 className="size-3.5 animate-spin" /> : "Test"}
            </Button>
          </div>
          {isLoading && <p className="px-3 py-3 text-xs text-fg-subtle">Loading…</p>}
          {error && <p className="px-3 py-3 text-xs text-error">{message(error, "Could not load runners")}</p>}
          {runners.map((r) => (
            <RunnerRow key={r.id} runner={r} />
          ))}
        </div>
      </Panel>
      {adding && <RunnerDialog open onClose={() => setAdding(false)} />}
    </div>
  );
}
