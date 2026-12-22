"use client";

// The top of a server's Overview: what the machine IS (read from the agent's last
// heartbeat) and how we reach it (the registry row, editable). Both were already in
// the API — `node.host` carried the OS, kernel and Docker version and nothing drew
// them, and `PATCH /infra/nodes/:id` had no screen at all.

import { useState } from "react";
import { Loader2, Server } from "lucide-react";

import { toast } from "@/components/api/toast";
import { Frame, StatusPill } from "@/components/ops";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useUpdateInfraNode } from "@/hooks/api/useInfra";
import { isApiError } from "@/lib/api";
import type { InfraNode, UpdateNodeInput } from "@/lib/api/endpoints/infra";
import { nodeStatus, relativeTime } from "@/lib/infra-format";

/** One sentence for the state, the way an operator would say it. */
function statusSentence(node: InfraNode): string {
  switch (nodeStatus(node.status)) {
    case "ok":
      return "The agent is connected and reporting. This server is ready to run workloads.";
    case "warn":
      return "The agent is reporting, but something needs attention.";
    case "error":
      return "The agent is not reporting. Commands and deploys to this server will wait until it reconnects.";
    default:
      return node.enrolled
        ? "The agent is enrolled; waiting for its next heartbeat."
        : "The agent has not enrolled yet. Run the install command on the server to connect it.";
  }
}

function formatGb(mb: number): string {
  const gb = mb / 1024;
  return `${gb >= 10 ? Math.round(gb) : gb.toFixed(1)} GB`;
}

function formatSince(uptimeSeconds: number, seenAt: string | null): string {
  // uptime is as of the last heartbeat, so anchor on that, not on now
  const anchor = seenAt ? Date.parse(seenAt) : Date.now();
  const boot = new Date(anchor - uptimeSeconds * 1000);
  return boot.toLocaleString(undefined, {
    year: "numeric",
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function Fact({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="min-w-0 space-y-1">
      <p className="text-xs text-muted-foreground">{label}</p>
      <div className="truncate tabular-nums text-sm font-medium text-foreground">{value}</div>
    </div>
  );
}

export function ServerOverviewPanel({ node }: { node: InfraNode }) {
  const h = node.host;
  const os = h?.distro
    ? [h.distro, h.distroVersion].filter(Boolean).join(" ")
    : h?.os;
  const notReported = <span className="font-normal text-muted-foreground">not reported</span>;

  return (
    <Frame
      crumbs={["Server overview"]}
      description="Read from the agent's last heartbeat."
      right={<StatusPill status={nodeStatus(node.status)}>{node.status}</StatusPill>}
    >
      <div className="flex items-start gap-3 border-b border-border pb-4">
        <div className="flex size-9 shrink-0 items-center justify-center rounded-md border border-border bg-elev-2">
          <Server className="size-4 text-muted-foreground" />
        </div>
        <div className="min-w-0">
          <p className="truncate text-sm font-medium">{node.name}</p>
          <p className="text-[13px] text-muted-foreground">{statusSentence(node)}</p>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-x-6 gap-y-5 pt-1 sm:grid-cols-2 lg:grid-cols-3">
        {h && (
          <>
          <Fact label="Operating system" value={os ?? notReported} />
          <Fact label="Architecture" value={h.arch ?? notReported} />
          <Fact label="Kernel" value={h.kernel ?? notReported} />
          <Fact label="CPU cores" value={h.cpuCores ?? notReported} />
          <Fact label="Memory" value={h.memTotalMb ? formatGb(h.memTotalMb) : notReported} />
          <Fact
            label="Disk"
            value={
              h.diskTotalGb
                ? `${h.diskFreeGb != null ? `${Math.round(h.diskFreeGb)} GB free of ` : ""}${Math.round(h.diskTotalGb)} GB`
                : notReported
            }
          />
          <Fact
            label="Docker version"
            value={
              h.docker
                ? h.docker.ok
                  ? (h.docker.version ?? "running")
                  : <span className="font-normal text-warn">{h.docker.error ?? "not running"}</span>
                : notReported
            }
          />
          <Fact label="Agent version" value={node.agentVersion ?? notReported} />
          <Fact
            label="Up since"
            value={h.uptimeSeconds != null ? formatSince(h.uptimeSeconds, node.lastSeenAt) : notReported}
          />
          </>
        )}
        <Fact
          label="Containers"
          value={
            <>
              {node.runningContainerCount} running
              {node.containerCount > node.runningContainerCount && (
                <span className="font-normal text-muted-foreground"> of {node.containerCount}</span>
              )}
            </>
          }
        />
        <Fact
          label="Cloud"
          value={
            node.cloud
              ? [node.cloud.provider, node.cloud.region, node.cloud.instanceType].filter(Boolean).join(" · ")
              : notReported
          }
        />
        <Fact label="Last seen" value={relativeTime(node.lastSeenAt)} />
      </div>
      {!h && (
        <p className="text-[13px] text-muted-foreground">
          This agent reports no machine details. Agents from 2.4.0 on send the OS, kernel, CPU,
          memory and Docker version with every heartbeat — upgrade it from Servers → Updates.
        </p>
      )}
    </Frame>
  );
}

interface ConnectionForm {
  name: string;
  tags: string;
  sshHost: string;
  sshUser: string;
  sshPort: string;
}

function formFrom(node: InfraNode): ConnectionForm {
  return {
    name: node.name,
    tags: node.roleTags.join(", "),
    sshHost: node.ssh?.host ?? "",
    sshUser: node.ssh?.user ?? "",
    sshPort: node.ssh?.port ? String(node.ssh.port) : "",
  };
}

export function ServerConnectionPanel({ node }: { node: InfraNode }) {
  const update = useUpdateInfraNode();
  // null = nothing typed: the form follows the row, so a save (or another tab's
  // edit) shows through; the first keystroke takes a copy to edit
  const [draft, setDraft] = useState<ConnectionForm | null>(null);
  const form = draft ?? formFrom(node);
  const dirty = draft !== null;

  function set<K extends keyof ConnectionForm>(key: K, value: string) {
    setDraft({ ...form, [key]: value });
  }

  const name = form.name.trim();
  const sshHost = form.sshHost.trim();
  const sshUser = form.sshUser.trim();
  const port = form.sshPort.trim() === "" ? undefined : Number(form.sshPort);
  const portBad = port !== undefined && (!Number.isInteger(port) || port < 1 || port > 65535);
  // SSH is optional (the agent is the channel), but half an SSH address is useless
  const sshHalf = (sshHost === "") !== (sshUser === "");
  const invalid = name === "" || portBad || sshHalf;

  async function save() {
    if (invalid) return;
    const body: UpdateNodeInput = {
      name,
      roleTags: form.tags
        .split(",")
        .map((t) => t.trim())
        .filter(Boolean),
      ssh: sshHost ? { host: sshHost, user: sshUser, ...(port ? { port } : {}) } : null,
    };
    try {
      await update.mutateAsync({ id: node.id, body });
      setDraft(null);
      toast.success("Server saved");
    } catch (err) {
      toast.error(isApiError(err) ? err.message : "Failed to save server");
    }
  }

  return (
    <Frame
      crumbs={["Connection"]}
      description="How this server is named and reached. Commands go over the agent; SSH is optional."
      right={
        <div className="flex items-center gap-1.5">
          {dirty && (
            <Button
              variant="ghost"
              size="sm"
              onClick={() => setDraft(null)}
            >
              Discard
            </Button>
          )}
          <Button size="sm" disabled={!dirty || invalid || update.isPending} onClick={() => void save()}>
            {update.isPending && <Loader2 className="size-3.5 animate-spin" />}
            Save
          </Button>
        </div>
      }
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="space-y-1.5">
          <Label htmlFor="srv-name">Name</Label>
          <Input id="srv-name" value={form.name} onChange={(e) => set("name", e.target.value)} />
          {name === "" && <p className="text-xs text-error">A server needs a name.</p>}
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="srv-tags">Tags</Label>
          <Input
            id="srv-tags"
            value={form.tags}
            placeholder="web, production"
            onChange={(e) => set("tags", e.target.value)}
          />
        </div>
      </div>

      <div className="grid gap-4 sm:grid-cols-3">
        <div className="space-y-1.5">
          <Label htmlFor="srv-host">IP address or domain</Label>
          <Input
            id="srv-host"
            value={form.sshHost}
            placeholder="203.0.113.10"
            onChange={(e) => set("sshHost", e.target.value)}
          />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="srv-user">SSH user</Label>
          <Input
            id="srv-user"
            value={form.sshUser}
            placeholder="root"
            onChange={(e) => set("sshUser", e.target.value)}
          />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="srv-port">SSH port</Label>
          <Input
            id="srv-port"
            inputMode="numeric"
            value={form.sshPort}
            placeholder="22"
            onChange={(e) => set("sshPort", e.target.value)}
          />
        </div>
      </div>
      {(sshHalf || portBad) && (
        <p className="text-xs text-error">
          {portBad ? "SSH port must be between 1 and 65535." : "Give both the address and the SSH user, or neither."}
        </p>
      )}
    </Frame>
  );
}
