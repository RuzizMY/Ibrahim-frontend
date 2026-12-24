"use client";

// New database: an engine, a name, and where it runs — a server (a Docker container)
// or a Kubernetes cluster (one pod with its own disk). Everything else has a default
// and sits under "More options". A place that cannot take a database says why here,
// before anything is created.

import { useMemo, useState } from "react";
import Link from "next/link";
import { Loader2 } from "lucide-react";

import { toast } from "@/components/api/toast";
import { AdvancedSection } from "@/components/apps/AdvancedSection";
import { ChoiceGrid, ChoiceTile, confirmAction, Notice } from "@/components/ops";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Sheet, SheetContent, SheetDescription, SheetFooter, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { useClusterDatabaseOptions, useManagedDatabaseMutations } from "@/hooks/api/useDatabases";
import { useCanGovernEgress } from "@/hooks/api/useEgress";
import type { DatabasesOverview, ManagedDatabase } from "@/lib/api/endpoints/databases";
import type { DatabaseEngineId } from "@/lib/api/endpoints/infra";

import { DB_NAME_RE, EngineMark, errText } from "./shared";

type PlaceKind = "node" | "cluster";

export function CreateDatabaseSheet({
  overview,
  preset,
  onClose,
}: {
  overview: DatabasesOverview;
  /** open with this place already picked (a server's or a cluster's own page) */
  preset?: { kind: PlaceKind; id: string };
  onClose: () => void;
}) {
  const m = useManagedDatabaseMutations();
  const isAdmin = useCanGovernEgress();
  const { engines, places, items } = overview;
  const hosts = places.hosts;
  const clusters = places.clusters;

  const firstKind: PlaceKind = preset?.kind ?? (hosts.some((h) => h.supported) || clusters.length === 0 ? "node" : "cluster");
  const [kind, setKind] = useState<PlaceKind>(firstKind);
  const [nodeId, setNodeId] = useState(preset?.kind === "node" ? preset.id : (hosts.find((h) => h.supported)?.nodeId ?? hosts[0]?.nodeId ?? ""));
  const [clusterId, setClusterId] = useState(preset?.kind === "cluster" ? preset.id : (clusters[0]?.clusterId ?? ""));
  const [namespace, setNamespace] = useState("");
  const [engineId, setEngineId] = useState<DatabaseEngineId>(engines[0]?.id ?? "postgres");
  const [name, setName] = useState("");
  const [version, setVersion] = useState("");
  const [port, setPort] = useState("");
  const [memory, setMemory] = useState("");
  const [storage, setStorage] = useState("");
  const [storageClass, setStorageClass] = useState("");
  const [access, setAccess] = useState<"local" | "public">("local");

  const engine = engines.find((e) => e.id === engineId) ?? engines[0];
  const host = hosts.find((h) => h.nodeId === nodeId);
  const cluster = clusters.find((c) => c.clusterId === clusterId);
  const options = useClusterDatabaseOptions(kind === "cluster" && clusterId ? clusterId : null);
  const opts = options.data;
  // the namespace somebody picked, else `default` when the cluster has one, else its first
  const ns = namespace || (opts?.namespaces.includes("default") ? "default" : (opts?.namespaces[0] ?? ""));

  // an engine's version, port, memory and disk are its own: another engine starts them over
  function pickEngine(id: DatabaseEngineId) {
    if (id === engineId) return;
    setEngineId(id);
    setVersion("");
    setPort("");
    setMemory("");
    setStorage("");
  }

  const taken = useMemo(
    () =>
      items
        .filter((d: ManagedDatabase) =>
          kind === "node"
            ? d.place.kind === "node" && d.place.nodeId === nodeId
            : d.place.kind === "cluster" && d.place.clusterId === clusterId && d.place.namespace === ns,
        )
        .map((d) => d.name),
    [items, kind, nodeId, clusterId, ns],
  );

  const memoryMb = memory.trim() ? Number(memory) : undefined;
  const portNum = port.trim() ? Number(port) : undefined;
  const storageGb = storage.trim() ? Number(storage) : undefined;

  const problem = useMemo(() => {
    if (!engine) return "No engines are offered.";
    if (!name) return null;
    if (!DB_NAME_RE.test(name)) return "Lowercase letters, digits and -, starting with a letter, up to 28 characters.";
    if (taken.includes(name)) return `A database named ${name} already exists there.`;
    if (kind === "node" && portNum !== undefined && (!Number.isInteger(portNum) || portNum < 1024 || portNum > 65535))
      return "The port must be between 1024 and 65535.";
    if (memoryMb !== undefined && (!Number.isInteger(memoryMb) || memoryMb < 128)) return "Memory must be at least 128 MB.";
    if (memoryMb !== undefined && engine.minMemoryMb && memoryMb < engine.minMemoryMb) return `${engine.label} needs at least ${engine.minMemoryMb} MB.`;
    if (kind === "cluster" && storageGb !== undefined && (!Number.isInteger(storageGb) || storageGb < 1 || storageGb > 2000))
      return "The disk must be between 1 and 2000 GB.";
    return null;
  }, [engine, name, taken, kind, portNum, memoryMb, storageGb]);

  // why the picked place cannot take a database now — said before Create, not after
  const noDisk = kind === "cluster" && opts?.reachable && !opts.defaultStorageClass && !storageClass;
  const placeBlocked =
    kind === "node" ? !host || !host.supported : !cluster || options.isLoading || !opts?.reachable || !ns || Boolean(noDisk);

  async function allowHost() {
    if (!host) return;
    if (
      !(await confirmAction({
        title: `Allow databases on ${host.name}?`,
        description: `Adds ${(host.block?.missingActions ?? []).join(", ")} to this server's command policy, so members who can edit servers can create, stop and start databases on it.`,
        confirmLabel: "Allow",
        tone: "danger",
      }))
    )
      return;
    try {
      await m.enableHost.mutateAsync(host.nodeId);
      toast.success(`Databases allowed on ${host.name}`);
    } catch (err) {
      toast.error(errText(err, "Could not update the policy"));
    }
  }

  async function submit() {
    if (!engine || !name || problem || placeBlocked) return;
    if (
      kind === "node" &&
      access === "public" &&
      !(await confirmAction({
        title: `Open ${name} to every network?`,
        description:
          "The port is published on every network interface of this server, and Docker does that past the host firewall (UFW). Anyone who can reach the server can try the password, and the connection is not encrypted. Restrict it with your cloud firewall.",
        confirmLabel: "Create and open it",
        tone: "danger",
        typed: name,
      }))
    )
      return;
    try {
      const res =
        kind === "node"
          ? await m.createOnHost.mutateAsync({
              nodeId,
              body: {
                name,
                engine: engine.id,
                ...(version ? { version } : {}),
                ...(portNum !== undefined ? { port: portNum } : {}),
                ...(memoryMb !== undefined ? { memoryMb } : {}),
                access,
              },
            })
          : await m.createInCluster.mutateAsync({
              clusterId,
              body: {
                name,
                engine: engine.id,
                namespace: ns,
                ...(version ? { version } : {}),
                ...(memoryMb !== undefined ? { memoryMb } : {}),
                ...(storageGb !== undefined ? { storageGb } : {}),
                ...(storageClass ? { storageClass } : {}),
              },
            });
      if (res.state === "failed") toast.error(res.lastError ?? `${name} could not be created`);
      else if (res.state === "creating") toast.info(`Creating ${name}. The image is being downloaded.`);
      else toast.success(`${name} is running`);
      onClose();
    } catch (err) {
      toast.error(errText(err, "Could not create the database"));
    }
  }

  const pending = m.createOnHost.isPending || m.createInCluster.isPending;
  const nothing = hosts.length === 0 && clusters.length === 0;

  return (
    <Sheet open onOpenChange={(o) => !o && onClose()}>
      <SheetContent side="right" className="w-full gap-0 p-0 data-[side=right]:sm:max-w-lg">
        <SheetHeader className="border-b border-border p-4">
          <SheetTitle>New database</SheetTitle>
          <SheetDescription>Pick an engine, a name and where it runs. The password is generated and kept for you.</SheetDescription>
        </SheetHeader>
        <div className="flex-1 space-y-4 overflow-y-auto p-4">
          <div className="space-y-1.5">
            <Label>Engine</Label>
            <ChoiceGrid label="Engine">
              {engines.map((e) => (
                <ChoiceTile
                  key={e.id}
                  icon={<EngineMark engine={e.id} label={e.label} />}
                  title={e.label}
                  hint={e.blurb}
                  selected={e.id === engineId}
                  onSelect={() => pickEngine(e.id)}
                />
              ))}
            </ChoiceGrid>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="db-name">Name</Label>
            <Input id="db-name" autoFocus placeholder="orders" value={name} onChange={(ev) => setName(ev.target.value.toLowerCase())} />
            {problem && <p className="text-[12px] text-error">{problem}</p>}
          </div>

          <div className="space-y-1.5">
            <Label>Where it runs</Label>
            <ChoiceGrid label="Where it runs">
              <ChoiceTile
                title="On a server"
                hint="A Docker container with its own data volume, on a server that runs the Ibrahim agent."
                note={hosts.length === 0 ? "No server is connected, or you cannot see servers." : undefined}
                disabled={hosts.length === 0}
                selected={kind === "node"}
                onSelect={() => setKind("node")}
              />
              <ChoiceTile
                title="In a Kubernetes cluster"
                hint="One pod with its own disk. Apps in the cluster reach it by name."
                note={clusters.length === 0 ? "No cluster is connected, or you cannot see clusters." : undefined}
                disabled={clusters.length === 0}
                selected={kind === "cluster"}
                onSelect={() => setKind("cluster")}
              />
            </ChoiceGrid>
          </div>

          {nothing && (
            <Notice tone="info">
              <p>
                A database needs a place to run. Connect a server from <Link href="/infrastructure" className="underline">Servers</Link> or a
                cluster from <Link href="/kubernetes" className="underline">Kubernetes</Link> first.
              </p>
            </Notice>
          )}

          {kind === "node" && hosts.length > 0 && (
            <div className="space-y-1.5">
              <Label>Server</Label>
              <Select value={nodeId} onValueChange={(v) => setNodeId(v ?? "")}>
                <SelectTrigger className="w-full">
                  <SelectValue placeholder="Pick a server" />
                </SelectTrigger>
                <SelectContent>
                  {hosts.map((h) => (
                    <SelectItem key={h.nodeId} value={h.nodeId}>
                      {h.name}
                      {h.supported ? "" : " (not ready)"}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              {host && !host.supported && host.block && (
                <Notice tone="info">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p>
                      {host.block.code === "policy" && isAdmin
                        ? `${host.name} is ready for databases; its command policy does not allow them yet.`
                        : host.block.message}
                    </p>
                    {host.block.code === "policy" && isAdmin ? (
                      <Button size="sm" disabled={m.enableHost.isPending} onClick={() => void allowHost()}>
                        Allow databases
                      </Button>
                    ) : (
                      <Link href={`/infrastructure/nodes/${host.nodeId}/databases`} className="text-[12px] underline">
                        Open this server
                      </Link>
                    )}
                  </div>
                </Notice>
              )}
            </div>
          )}

          {kind === "cluster" && clusters.length > 0 && (
            <div className="space-y-3">
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <Label>Cluster</Label>
                  <Select
                    value={clusterId}
                    onValueChange={(v) => {
                      setClusterId(v ?? "");
                      setNamespace("");
                      setStorageClass("");
                    }}
                  >
                    <SelectTrigger className="w-full">
                      <SelectValue placeholder="Pick a cluster" />
                    </SelectTrigger>
                    <SelectContent>
                      {clusters.map((c) => (
                        <SelectItem key={c.clusterId} value={c.clusterId}>
                          {c.name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-1.5">
                  <Label>Namespace</Label>
                  <Select value={ns} onValueChange={(v) => setNamespace(v ?? "")} disabled={!opts?.reachable}>
                    <SelectTrigger className="w-full">
                      <SelectValue placeholder={options.isLoading ? "Asking the cluster…" : "Pick a namespace"} />
                    </SelectTrigger>
                    <SelectContent>
                      {(opts?.namespaces ?? []).map((n) => (
                        <SelectItem key={n} value={n}>
                          {n}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              </div>
              <p className="text-[12px] text-muted-foreground">
                Apps in the same namespace reach it as <code className="font-mono">ibr-db-{name || "name"}</code>. Put it in the namespace of the
                app that uses it.
              </p>
              {opts && !opts.reachable && (
                <Notice tone="warn">
                  <p>{cluster?.name ?? "This cluster"} did not answer, so nothing can be created in it right now. {opts.error}</p>
                </Notice>
              )}
              {noDisk && (
                <Notice tone="warn">
                  <p>
                    {opts && opts.storageClasses.length > 0
                      ? `${cluster?.name} has no default storage class, so a disk would never be made. Pick one under More options.`
                      : `${cluster?.name} has no storage class, so it cannot make a disk for a database. Install one in the cluster first.`}
                  </p>
                </Notice>
              )}
              <Notice tone="info">
                <p>One copy, no replication: if its server in the cluster fails, the database is unavailable until the pod starts elsewhere.</p>
              </Notice>
            </div>
          )}

          {engine && !nothing && (
            <AdvancedSection title="More options" description="Version, memory and the settings of the place it runs. The defaults suit most uses.">
              <div className="space-y-3">
                <div className="grid grid-cols-2 gap-3">
                  <div className="space-y-1.5">
                    <Label>Version</Label>
                    <Select value={version || engine.versions[0]} onValueChange={(v) => setVersion(v ?? "")}>
                      <SelectTrigger className="w-full">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {engine.versions.map((v, i) => (
                          <SelectItem key={v} value={v}>
                            {v}
                            {i === 0 ? " (newest)" : ""}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                  {kind === "node" ? (
                    <div className="space-y-1.5">
                      <Label htmlFor="db-port">Port on the server</Label>
                      <Input id="db-port" inputMode="numeric" placeholder={`${engine.defaultPort} (or the next free one)`} value={port} onChange={(ev) => setPort(ev.target.value)} />
                    </div>
                  ) : (
                    <div className="space-y-1.5">
                      <Label htmlFor="db-storage">Disk (GB)</Label>
                      <Input id="db-storage" inputMode="numeric" placeholder={`${engine.defaultStorageGb}`} value={storage} onChange={(ev) => setStorage(ev.target.value)} />
                    </div>
                  )}
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="db-memory">Memory limit (MB)</Label>
                  <Input
                    id="db-memory"
                    inputMode="numeric"
                    placeholder={engine.defaultMemoryMb ? `${engine.defaultMemoryMb}` : "No limit"}
                    value={memory}
                    onChange={(ev) => setMemory(ev.target.value)}
                  />
                  <p className="text-[12px] text-muted-foreground">
                    {engine.defaultMemoryMb
                      ? `${engine.label} always runs with a limit; half of it is its heap.`
                      : "Without a limit the database can use as much memory as its server has."}
                  </p>
                </div>
                {kind === "cluster" && opts && opts.storageClasses.length > 0 && (
                  <div className="space-y-1.5">
                    <Label>Storage class</Label>
                    <Select value={storageClass || opts.defaultStorageClass || ""} onValueChange={(v) => setStorageClass(v ?? "")}>
                      <SelectTrigger className="w-full">
                        <SelectValue placeholder="Pick a storage class" />
                      </SelectTrigger>
                      <SelectContent>
                        {opts.storageClasses.map((c) => (
                          <SelectItem key={c.name} value={c.name}>
                            {c.name}
                            {c.isDefault ? " (default)" : ""}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                    <p className="text-[12px] text-muted-foreground">The disk size and class cannot be changed after the database is created.</p>
                  </div>
                )}
                {kind === "node" && (
                  <div className="space-y-1.5">
                    <Label>Who can reach it</Label>
                    <ChoiceGrid label="Who can reach it">
                      <ChoiceTile
                        title="This server only"
                        hint="Apps and containers on this server. Nothing outside can connect."
                        selected={access === "local"}
                        onSelect={() => setAccess("local")}
                      />
                      <ChoiceTile
                        title="Every network"
                        hint="Published on all interfaces, past the host firewall, unencrypted."
                        note={isAdmin ? undefined : "Only a workspace admin can choose this."}
                        disabled={!isAdmin}
                        selected={access === "public"}
                        onSelect={() => setAccess("public")}
                      />
                    </ChoiceGrid>
                  </div>
                )}
              </div>
            </AdvancedSection>
          )}
        </div>
        <SheetFooter className="flex-row justify-end gap-2 border-t border-border p-4">
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button className="cta" disabled={!name || Boolean(problem) || placeBlocked || pending} onClick={() => void submit()}>
            {pending && <Loader2 className="size-3.5 animate-spin" />}
            {pending ? "Creating…" : "Create database"}
          </Button>
        </SheetFooter>
      </SheetContent>
    </Sheet>
  );
}
