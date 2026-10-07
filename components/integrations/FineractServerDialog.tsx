"use client";

// Apache Fineract server install (CORE_BANKING.md). Two paths to the same
// docker compose stack: "Fleet agent" runs it on an enrolled node via
// run-script and creates the connector; "Manual" hands over the files and
// commands to run by hand.

import { useState } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Copy,
  Loader2,
  Rocket,
  Server,
  ShieldAlert,
  XCircle,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { toast } from "@/components/api/toast";
import { isApiError } from "@/lib/api";
import { cn } from "@/lib/utils";
import { Notice, StatusPill } from "@/components/ops";
import { useAuthStore } from "@/lib/auth-store";
import type { FineractDeployResult, FineractStackOptions } from "@/lib/api/endpoints/apps";
import { useDeployFineract, useFineractHealth, useFineractManual } from "@/hooks/api/useApps";
import { useInfraNodes, useNodePolicy } from "@/hooks/api/useInfra";
import { useMembers } from "@/hooks/api/useWorkspaces";

const Label = ({ children }: { children: React.ReactNode }) => (
  <span className="text-[11px] text-fg-subtle">{children}</span>
);

export function CopyBlock({ text, label, className }: { text: string; label?: React.ReactNode; className?: string }) {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      toast.error("Clipboard unavailable — select and copy manually.");
    }
  };
  return (
    <div className="flex min-w-0 flex-col overflow-hidden rounded-lg border border-border bg-elev-2">
      <div className="flex shrink-0 items-center justify-between gap-3 border-b border-border px-3 py-1.5">
        <span className="min-w-0 truncate tabular-nums text-[11px] text-fg-subtle">{label}</span>
        <Button
          variant="ghost"
          size="xs"
          onClick={copy}
          title="Copy"
          className={cn("shrink-0", copied ? "text-ok" : "text-fg-subtle hover:text-foreground")}
        >
          {copied ? <Check className="size-3" /> : <Copy className="size-3" />}
          {copied ? "Copied" : "Copy"}
        </Button>
      </div>
      <pre
        className={cn(
          "overflow-auto whitespace-pre p-3 font-mono text-xs leading-5 text-muted-foreground",
          className,
        )}
      >
        {text}
      </pre>
    </div>
  );
}

function StackOptions({
  value,
  onChange,
  disabled,
}: {
  value: FineractStackOptions;
  onChange: (v: FineractStackOptions) => void;
  disabled?: boolean;
}) {
  return (
    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
      <div className="space-y-1.5">
        <Label>Database</Label>
        <Select
          value={value.dbEngine}
          onValueChange={(v) => onChange({ ...value, dbEngine: (v as FineractStackOptions["dbEngine"]) ?? "mariadb" })}
          disabled={disabled}
        >
          <SelectTrigger className="h-8 text-xs w-full">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="mariadb">MariaDB 11.4</SelectItem>
            <SelectItem value="postgresql">PostgreSQL 16</SelectItem>
          </SelectContent>
        </Select>
      </div>
      <div className="space-y-1.5">
        <Label>Host port</Label>
        <Input
          type="number"
          value={value.port}
          min={1024}
          max={65535}
          onChange={(e) => onChange({ ...value, port: Number(e.target.value) || 8080 })}
          className="h-8 text-xs tabular-nums"
          disabled={disabled}
        />
      </div>
      <div className="space-y-1.5">
        <Label>Image tag (apache/fineract)</Label>
        <Input
          value={value.imageTag}
          onChange={(e) => onChange({ ...value, imageTag: e.target.value.replace(/[^A-Za-z0-9._-]/g, "") })}
          className="h-8 text-xs"
          disabled={disabled}
        />
      </div>
    </div>
  );
}

// ─── Fleet agent (automatic) ────────────────────────────────────────────────

function FleetDeploy({ opts, setOpts }: { opts: FineractStackOptions; setOpts: (o: FineractStackOptions) => void }) {
  const nodesQuery = useInfraNodes({ limit: 100 });
  const nodes = (nodesQuery.data?.items ?? []).filter((n) => n.enrolled && n.status !== "offline");
  const [nodeId, setNodeId] = useState("");
  const node = nodes.find((n) => n.id === nodeId);
  const policyQuery = useNodePolicy(nodeId);
  const policy = policyQuery.data;
  const scriptAllowed = !!policy?.allowedActions.includes("run-script");
  const needsApproval = !!policy?.requiresApproval.includes("run-script");

  const workspaceId = useAuthStore((s) => s.activeWorkspaceId);
  const currentUserId = useAuthStore((s) => s.user?.id);
  const membersQuery = useMembers(workspaceId ?? "");
  // the server rejects self-approval and non-admins — do not offer them
  const approvers = (membersQuery.data?.items ?? []).filter(
    (m) => (m.role === "admin" || m.role === "owner") && m.userId !== currentUserId,
  );
  const [approvedBy, setApprovedBy] = useState("");
  const [publicHost, setPublicHost] = useState("");

  const deploy = useDeployFineract();
  const [result, setResult] = useState<FineractDeployResult | null>(null);
  const health = useFineractHealth(result?.dataSource.id ?? null);

  const canDeploy =
    !!node && scriptAllowed && (!needsApproval || !!approvedBy) && !deploy.isPending && !result;

  const handleDeploy = async () => {
    if (!node) return;
    try {
      const res = await deploy.mutateAsync({
        ...opts,
        nodeId: node.id,
        publicHost: publicHost.trim() || undefined,
        approvedBy: needsApproval ? approvedBy : undefined,
      });
      setResult(res);
      toast.success(`Fineract is starting on ${node.name}`);
    } catch (err) {
      toast.error(isApiError(err) ? err.message : "Deploy failed.");
    }
  };

  if (result) {
    const h = health.data;
    return (
      <div className="space-y-3 text-[13px]">
        <Step done label={`Stack started on ${node?.name ?? "node"} (docker compose, detached)`} />
        <Step done label={`Connector "${result.dataSource.name}" created → ${result.baseUrl}`} />
        <Step
          done={!!h?.ready}
          failed={h?.status === "blocked"}
          pending={!h?.ready && h?.status !== "blocked"}
          label={
            h?.ready
              ? "Fineract is UP — the stream worker can deliver"
              : h?.status === "blocked"
                ? "Platform egress blocks this host"
                : "Waiting for Fineract (first boot pulls images and runs migrations — a few minutes)…"
          }
        />
        {h?.status === "blocked" && (
          <Notice tone="warn" className="ml-6">
            {result.baseUrl} is a private address. Add it under{" "}
            <Link href="/settings?tab=egress" className="underline underline-offset-2">
              Settings → Server Egress
            </Link>
            , or redeploy with a public host.
          </Notice>
        )}
        {h && !h.ready && h.status !== "blocked" && h.error && (
          <p className="pl-6 text-[11px] text-fg-subtle break-all">Last probe: {h.error}</p>
        )}
        {result.warnings.length > 0 && (
          <ul className="space-y-1 rounded-md bg-warn/12 px-2.5 py-2 text-xs text-warn">
            {result.warnings.map((w) => (
              <li key={w} className="flex gap-2">
                <AlertTriangle className="mt-0.5 size-3.5 shrink-0" />
                <span>{w}</span>
              </li>
            ))}
          </ul>
        )}
        <p className="text-xs text-muted-foreground">
          Install log on the host: <code>/opt/ibrahim/fineract/deploy.log</code>. Command history is under Fleet Agents →{" "}
          {node?.name ?? "node"}.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <div className="space-y-1.5">
          <Label>Target server (fleet agent)</Label>
          <Select value={nodeId} onValueChange={(v) => setNodeId(v ?? "")}>
            <SelectTrigger className="h-8 text-xs w-full">
              <SelectValue placeholder={nodesQuery.isLoading ? "Loading…" : nodes.length ? "Select a node…" : "No online nodes"} />
            </SelectTrigger>
            <SelectContent>
              {nodes.map((n) => (
                <SelectItem key={n.id} value={n.id}>
                  {n.name} ({n.status})
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div className="space-y-1.5">
          <Label>Address the platform reaches it on (optional)</Label>
          <Input
            value={publicHost}
            onChange={(e) => setPublicHost(e.target.value.trim())}
            placeholder={node?.ssh?.host ?? "defaults to the node's IP"}
            className="h-8 text-xs"
          />
        </div>
      </div>

      <StackOptions value={opts} onChange={setOpts} disabled={deploy.isPending} />

      {nodesQuery.isSuccess && nodes.length === 0 && (
        <Notice tone="warn">
          No enrolled, online server. Onboard one under{" "}
          <Link href="/infrastructure" className="underline underline-offset-2">
            Fleet Agents
          </Link>{" "}
          or use the Manual tab.
        </Notice>
      )}

      {node && policy && !scriptAllowed && (
        <Notice tone="warn">
          {node.name}&apos;s command policy does not allow <code className="font-mono">run-script</code>. Allow it in
          the node&apos;s policy (Admin), or use the Manual tab.
        </Notice>
      )}

      {node && scriptAllowed && needsApproval && (
        <div className="space-y-2.5 rounded-lg border border-border bg-elev-2 p-3.5">
          <div className="flex items-center justify-between gap-3">
            <span className="flex items-center gap-2 text-xs font-medium text-foreground">
              <ShieldAlert className="size-4 text-fg-subtle" />
              Dual control — run-script needs a second admin
            </span>
            <StatusPill status="warn">approval</StatusPill>
          </div>
          {approvers.length === 0 ? (
            <Notice tone="warn">No other admin in this workspace — add one, or use the Manual tab.</Notice>
          ) : (
            <Select value={approvedBy} onValueChange={(v) => setApprovedBy(v ?? "")}>
              <SelectTrigger className="h-8 text-xs w-full">
                <SelectValue placeholder="Select approver" />
              </SelectTrigger>
              <SelectContent>
                {approvers.map((m) => (
                  <SelectItem key={m.userId} value={m.userId}>
                    {m.name || m.email} · {m.role}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          )}
        </div>
      )}

      <div className="space-y-1 rounded-lg border border-border bg-elev-2 p-3 text-xs text-muted-foreground">
        <p>
          Runs <code>docker compose</code> in <code>/opt/ibrahim/fineract</code> on the node and creates an{" "}
          <code>apache_fineract</code> connector. The host needs Docker with the compose plugin, 2 GB+ RAM, an agent
          started with <code>IBRAHIM_ALLOW_SCRIPT=1</code>, and inbound TCP {opts.port} from the platform.
        </p>
        <p>
          Fineract is served over plain HTTP. Keep it on a private network or put TLS in front before using real
          data.
        </p>
      </div>

      <div className="flex justify-end">
        <Button size="sm" onClick={handleDeploy} disabled={!canDeploy}>
          {deploy.isPending ? (
            <Loader2 className="size-3.5 animate-spin" />
          ) : (
            <Rocket className="size-3.5" />
          )}
          Deploy{node ? ` to ${node.name}` : ""}
        </Button>
      </div>
    </div>
  );
}

export function Step({ label, done, failed, pending }: { label: string; done?: boolean; failed?: boolean; pending?: boolean }) {
  return (
    <div className="flex items-start gap-2">
      {failed ? (
        <XCircle className="mt-0.5 size-4 shrink-0 text-error" />
      ) : done ? (
        <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-ok" />
      ) : pending ? (
        <Loader2 className="mt-0.5 size-4 shrink-0 animate-spin text-deploy" />
      ) : (
        <Server className="mt-0.5 size-4 shrink-0 text-fg-subtle" />
      )}
      <span className={cn("min-w-0 break-words", done ? "text-foreground" : "text-muted-foreground")}>{label}</span>
    </div>
  );
}

// ─── Manual ─────────────────────────────────────────────────────────────────

function ManualInstall({ opts, setOpts }: { opts: FineractStackOptions; setOpts: (o: FineractStackOptions) => void }) {
  const bundle = useFineractManual(opts);
  const b = bundle.data;
  return (
    <div className="space-y-4">
      <StackOptions value={opts} onChange={setOpts} />
      {bundle.isLoading && (
        <p className="flex items-center gap-2 text-xs text-fg-subtle">
          <Loader2 className="size-3.5 animate-spin" />
          Generating…
        </p>
      )}
      {bundle.isError && (
        <Notice tone="error">
          {isApiError(bundle.error) ? bundle.error.message : "Could not generate the stack."}
        </Notice>
      )}
      {b && (
        <>
          <ul className="list-disc space-y-0.5 pl-5 text-xs text-muted-foreground marker:text-fg-subtle">
            {b.requirements.map((r) => (
              <li key={r}>{r}</li>
            ))}
          </ul>
          {b.files.map((f) => (
            <CopyBlock
              key={f.path}
              label={
                <>
                  {b.installDir}/{f.path} <span className="text-fg-subtle/70">· mode {f.mode}</span>
                </>
              }
              text={f.content}
              className="max-h-56"
            />
          ))}
          <CopyBlock label="Then run" text={b.commands.join("\n")} />
          <p className="text-xs text-muted-foreground">
            When it answers, add an Apache Fineract connector in{" "}
            <Link href="/settings?tab=sources" className="underline underline-offset-2">
              Settings → Data Sources
            </Link>{" "}
            with base URL <code>http://&lt;host&gt;:{opts.port}</code>, API path <code>{b.apiBasePath}</code> and{" "}
            <code>
              {b.defaultCredentials.username}/{b.defaultCredentials.password}
            </code>{" "}
            (change that password in Fineract first).
          </p>
        </>
      )}
    </div>
  );
}

// ─── Dialog ─────────────────────────────────────────────────────────────────

export function FineractServerDialog({ onClose }: { onClose: () => void }) {
  const [tab, setTab] = useState("fleet");
  const [opts, setOpts] = useState<FineractStackOptions>({ dbEngine: "mariadb", port: 8080, imageTag: "latest" });
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-3xl grid-cols-[minmax(0,1fr)] max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Deploy Apache Fineract server</DialogTitle>
        </DialogHeader>
        <p className="text-[13px] text-muted-foreground">
          Runs Fineract with its own database. The staging schema (<em>View &amp; Install</em>) is a separate step that
          queues events for it.
        </p>
        <Tabs value={tab} onValueChange={(v) => setTab(v ?? "fleet")}>
          <TabsList>
            <TabsTrigger value="fleet">Fleet agent (automatic)</TabsTrigger>
            <TabsTrigger value="manual">Manual</TabsTrigger>
          </TabsList>
          <TabsContent value="fleet" className="mt-4 min-w-0">
            <FleetDeploy opts={opts} setOpts={setOpts} />
          </TabsContent>
          <TabsContent value="manual" className="mt-4 min-w-0">
            <ManualInstall opts={opts} setOpts={setOpts} />
          </TabsContent>
        </Tabs>
        <DialogFooter>
          <Button variant="outline" size="sm" onClick={onClose}>
            Close
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
