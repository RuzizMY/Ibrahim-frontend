"use client";

// Container stacks — Debezium + Kafka, PostgreSQL, Redis. One catalog, two
// targets: a registered Kubernetes cluster (the production path, offered first)
// or a single server with Docker (the starter path). The user picks the stack,
// then picks where. Each target has an automatic install and a "Manual" tab that
// hands over the same files. The option form is drawn from the catalog the
// server sends — including which target asks which question — so a new stack
// needs no change here.

import { useState } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  Boxes,
  Database,
  Loader2,
  RefreshCw,
  Settings2,
  Rocket,
  Server,
  ShieldAlert,
  Trash2,
  Workflow,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { QueryState } from "@/components/api/QueryState";
import { toast } from "@/components/api/toast";
import { isApiError } from "@/lib/api";
import { Frame, GlowCard, Meta, Notice, Pill, StatusPill, type Status } from "@/components/ops";
import { useAuthStore } from "@/lib/auth-store";
import type {
  Stack,
  StackDeployResult,
  StackInstall,
  StackOption,
  StackOptionValue,
  StackTarget,
} from "@/lib/api/endpoints/apps";
import {
  useDeployStack,
  useReconfigureStack,
  useRefreshStack,
  useRemoveStack,
  useStackCatalog,
  useStackInstalls,
  useStackManual,
} from "@/hooks/api/useApps";
import { useInfraNodes, useNodePolicy } from "@/hooks/api/useInfra";
import { useClusters } from "@/hooks/api/useK8s";
import { cn } from "@/lib/utils";
import { useMembers } from "@/hooks/api/useWorkspaces";
import { CopyBlock, Step } from "./FineractServerDialog";

type Values = Record<string, StackOptionValue>;

const CATEGORY_ICON: Record<string, React.ElementType> = { streaming: Workflow, database: Database };

const STATUS_TONE: Record<StackInstall["status"], Status> = {
  running: "ok",
  installing: "deploy",
  degraded: "warn",
  failed: "error",
};

const Label = ({ children }: { children: React.ReactNode }) => (
  <span className="text-[11px] text-fg-subtle">{children}</span>
);

const TARGET_COPY: Record<StackTarget, { title: string; hint: string; icon: React.ElementType }> = {
  kubernetes: {
    title: "Kubernetes cluster",
    hint: "Production. The cluster restarts it, moves it when a node dies, and rolls upgrades.",
    icon: Boxes,
  },
  docker: {
    title: "Single server (Docker)",
    hint: "Starter. One host, one compose file — no failover if that host goes down.",
    icon: Server,
  },
};

const optionsFor = (stack: Stack, target: StackTarget): StackOption[] =>
  stack.options.filter((o) => o.targets.includes(target));

// only the questions this target asks: the server refuses the other target's keys
const defaultsOf = (stack: Stack, target: StackTarget): Values =>
  Object.fromEntries(optionsFor(stack, target).map((o) => [o.key, o.default]));

// ─── Option form ────────────────────────────────────────────────────────────

function OptionField({
  option,
  value,
  onChange,
  disabled,
}: {
  option: StackOption;
  value: StackOptionValue;
  onChange: (v: StackOptionValue) => void;
  disabled?: boolean;
}) {
  if (option.type === "boolean") {
    return (
      <label className="flex cursor-pointer items-start gap-2 text-xs sm:col-span-3">
        <input
          type="checkbox"
          checked={value === true}
          onChange={(e) => onChange(e.target.checked)}
          disabled={disabled}
          className="mt-0.5 accent-primary"
        />
        <span>
          <span className="text-foreground">{option.label}</span>
          {option.help && <span className="mt-0.5 block text-[11px] text-fg-subtle">{option.help}</span>}
        </span>
      </label>
    );
  }
  const numeric = option.type === "port" || option.type === "int";
  return (
    <div className="space-y-1.5">
      <Label>{option.label}</Label>
      <Input
        type={numeric ? "number" : "text"}
        value={String(value)}
        min={option.type === "port" ? 1024 : (option.min ?? undefined)}
        max={option.type === "port" ? 65535 : (option.max ?? undefined)}
        placeholder={option.type === "optional-name" ? "cluster default" : undefined}
        onChange={(e) => onChange(numeric ? Number(e.target.value) || Number(option.default) : e.target.value.trim())}
        className="h-8 text-xs tabular-nums"
        disabled={disabled}
      />
      {option.help && <p className="text-[11px] text-fg-subtle">{option.help}</p>}
    </div>
  );
}

function OptionForm({
  stack,
  target,
  value,
  onChange,
  disabled,
  lockInitOnly,
}: {
  stack: Stack;
  target: StackTarget;
  value: Values;
  onChange: (v: Values) => void;
  disabled?: boolean;
  /** editing a running install: what was read once at first start cannot change */
  lockInitOnly?: boolean;
}) {
  return (
    <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
      {optionsFor(stack, target).map((option) => (
        <OptionField
          key={option.key}
          option={option}
          value={value[option.key] ?? option.default}
          onChange={(v) => onChange({ ...value, [option.key]: v })}
          disabled={disabled || (lockInitOnly && option.initOnly)}
        />
      ))}
    </div>
  );
}

const PLACEHOLDER = "CHANGE_ME";

type Files = Record<string, string>;

const filesReady = (stack: Stack, files: Files): boolean =>
  stack.files.every((f) => (files[f.key] ?? "").trim() && !(files[f.key] ?? "").includes(PLACEHOLDER));

/** The stack's own configuration, written by the operator and sent only to the target. */
function FilesForm({
  stack,
  value,
  onChange,
  disabled,
  keepWhenEmpty,
}: {
  stack: Stack;
  value: Files;
  onChange: (v: Files) => void;
  disabled?: boolean;
  /** editing a running install: an empty box leaves the file on the host alone */
  keepWhenEmpty?: boolean;
}) {
  if (stack.files.length === 0) return null;
  return (
    <div className="space-y-3">
      {stack.files.map((file) => {
        const content = value[file.key] ?? "";
        const left = content.split(PLACEHOLDER).length - 1;
        return (
          <div key={file.key} className="space-y-1.5">
            <div className="flex items-center justify-between gap-3">
              <Label>{file.label}</Label>
              {left > 0 && (
                <span className="text-[11px] text-warn">
                  {left} {PLACEHOLDER} left to replace
                </span>
              )}
              {keepWhenEmpty && !content.trim() && (
                <Button
                  variant="ghost"
                  size="xs"
                  onClick={() => onChange({ ...value, [file.key]: file.template })}
                  disabled={disabled}
                >
                  Start from the template
                </Button>
              )}
            </div>
            <textarea
              value={content}
              onChange={(e) => onChange({ ...value, [file.key]: e.target.value })}
              disabled={disabled}
              spellCheck={false}
              placeholder={keepWhenEmpty ? "Empty keeps the file that is on the host. Paste the whole new file to replace it." : undefined}
              rows={keepWhenEmpty && !content.trim() ? 4 : 14}
              className="w-full rounded-lg border border-border bg-elev-2 p-3 font-mono text-xs leading-5 text-foreground outline-none focus:border-primary/60"
            />
            <p className="text-[11px] text-fg-subtle">
              {keepWhenEmpty
                ? "This file holds credentials, so the platform never kept a copy and cannot show the current one. What you paste replaces the whole file."
                : file.help}
            </p>
          </div>
        );
      })}
    </div>
  );
}

function Warnings({ items }: { items: string[] }) {
  if (items.length === 0) return null;
  return (
    <ul className="space-y-1 rounded-md bg-warn/12 px-2.5 py-2 text-xs text-warn">
      {items.map((w) => (
        <li key={w} className="flex gap-2">
          <AlertTriangle className="mt-0.5 size-3.5 shrink-0" />
          <span>{w}</span>
        </li>
      ))}
    </ul>
  );
}

function NextSteps({ items }: { items: string[] }) {
  if (items.length === 0) return null;
  return (
    <div className="space-y-1.5 rounded-lg border border-border bg-elev-2 p-3 text-xs text-muted-foreground">
      <p className="font-medium text-foreground">What is left for you</p>
      <ul className="list-disc space-y-1 pl-4 marker:text-fg-subtle">
        {items.map((s) => (
          <li key={s}>{s}</li>
        ))}
      </ul>
    </div>
  );
}

function Endpoints({ install }: { install: StackInstall }) {
  return (
    <ul className="space-y-1 text-xs">
      {install.endpoints.map((e) => (
        <li key={e.label} className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
          <span className="text-fg-subtle">{e.label}</span>
          <code className="font-mono text-muted-foreground">{e.url ?? e.localUrl}</code>
          {!e.url && <Pill className="px-1.5 py-0 text-[10px]">host only</Pill>}
        </li>
      ))}
    </ul>
  );
}

// ─── Kubernetes cluster (automatic) ─────────────────────────────────────────

function ClusterDeploy({
  stack,
  opts,
  setOpts,
  files,
  setFiles,
}: {
  stack: Stack;
  opts: Values;
  setOpts: (o: Values) => void;
  files: Files;
  setFiles: (f: Files) => void;
}) {
  const clustersQuery = useClusters();
  const clusters = clustersQuery.data?.items ?? [];
  const [clusterId, setClusterId] = useState("");
  const cluster = clusters.find((c) => c.id === clusterId);
  const operator = stack.kubernetes?.operator ?? null;

  const deploy = useDeployStack();
  const refresh = useRefreshStack();
  const [result, setResult] = useState<StackDeployResult | null>(null);
  const [install, setInstall] = useState<StackInstall | null>(null);

  const handleDeploy = async () => {
    if (!cluster) return;
    try {
      const res = await deploy.mutateAsync({
        stackId: stack.id,
        body: { clusterId: cluster.id, options: opts, ...(stack.files.length ? { files } : {}) },
      });
      setResult(res);
      setInstall(res.install);
      toast.success(`${stack.name} is starting on ${cluster.name}`);
    } catch (err) {
      toast.error(isApiError(err) ? err.message : "Install failed.");
    }
  };

  const check = async () => {
    if (!install) return;
    try {
      setInstall(await refresh.mutateAsync({ id: install.id }));
    } catch (err) {
      toast.error(isApiError(err) ? err.message : "Could not read the cluster.");
    }
  };

  if (result && install) {
    const secrets = Object.entries(result.secrets);
    return (
      <div className="space-y-3 text-[13px]">
        <Step done label={`Applied to ${cluster?.name ?? "the cluster"}, in namespace ${install.namespace}`} />
        <Step
          done={install.status === "running"}
          failed={install.status === "failed"}
          pending={install.status === "installing"}
          label={
            install.status === "running"
              ? "Every pod is ready"
              : install.status === "degraded"
                ? "A pod is failing"
                : "Pulling images and starting pods — the first run takes a few minutes"
          }
        />
        {install.services.length > 0 && (
          <div className="flex flex-wrap gap-1.5 pl-6">
            {install.services.map((s) => (
              <Pill key={s.service} className="px-2 py-0 text-[11px]">
                {s.service} · {s.health || s.state}
              </Pill>
            ))}
          </div>
        )}
        {install.error && <p className="break-all pl-6 text-[11px] text-warn">{install.error}</p>}
        <div className="flex items-center gap-2 pl-6">
          <Button variant="outline" size="xs" onClick={check} disabled={refresh.isPending}>
            {refresh.isPending ? <Loader2 className="size-3 animate-spin" /> : <RefreshCw className="size-3" />}
            Check the cluster
          </Button>
          <span className="text-[11px] text-fg-subtle">Reads the pods in the stack&apos;s namespace.</span>
        </div>

        {secrets.length > 0 && (
          <Notice tone="warn">
            Shown once. These passwords are not stored by the platform — copy them now. They also live in a Secret
            in the <code className="font-mono">{install.namespace}</code> namespace.
          </Notice>
        )}
        {secrets.map(([key, value]) => (
          <CopyBlock key={key} label={key} text={value} />
        ))}

        <div className="rounded-lg border border-border bg-elev-2 p-3">
          <Endpoints install={install} />
          <p className="mt-2 text-[11px] text-fg-subtle">In-cluster addresses. Nothing is exposed outside the cluster.</p>
        </div>
        <Warnings items={result.warnings} />
        <NextSteps items={result.nextSteps} />
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="space-y-1.5">
        <Label>Cluster</Label>
        <Select value={clusterId} onValueChange={(v) => setClusterId(v ?? "")}>
          <SelectTrigger className="h-8 w-full text-xs">
            <SelectValue
              placeholder={
                clustersQuery.isLoading ? "Loading…" : clusters.length ? "Select a cluster…" : "No clusters registered"
              }
            />
          </SelectTrigger>
          <SelectContent>
            {clusters.map((c) => (
              <SelectItem key={c.id} value={c.id}>
                {c.name} ({c.status})
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      <OptionForm stack={stack} target="kubernetes" value={opts} onChange={setOpts} disabled={deploy.isPending} />
      <FilesForm stack={stack} value={files} onChange={setFiles} disabled={deploy.isPending} />

      {clustersQuery.isSuccess && clusters.length === 0 && (
        <Notice tone="warn">
          No cluster registered. Add one under{" "}
          <Link href="/kubernetes" className="underline underline-offset-2">
            Kubernetes
          </Link>
          , or install on a single server instead.
        </Notice>
      )}

      <div className="space-y-1 rounded-lg border border-border bg-elev-2 p-3 text-xs text-muted-foreground">
        <p>
          Installs into a namespace of its own, through the same Helm and apply engine as the cluster&apos;s other
          add-ons — so it is previewed, permission-checked and recorded the same way.
        </p>
        {operator && (
          <p>
            Needs <span className="text-foreground">{operator.title}</span> {operator.version} on the cluster. If it
            is not there, it is installed once into <code>{operator.namespace}</code> (admin only), shared by every
            stack that uses it, and left in place when a stack is removed.
          </p>
        )}
        <p>The cluster needs a default StorageClass, or name one above.</p>
      </div>

      <div className="flex justify-end">
        <Button size="sm" onClick={handleDeploy} disabled={!cluster || deploy.isPending || !filesReady(stack, files)}>
          {deploy.isPending ? <Loader2 className="size-3.5 animate-spin" /> : <Rocket className="size-3.5" />}
          Install{cluster ? ` on ${cluster.name}` : ""}
        </Button>
      </div>
    </div>
  );
}

// ─── Fleet agent (automatic) ────────────────────────────────────────────────

function FleetDeploy({
  stack,
  opts,
  setOpts,
  files,
  setFiles,
}: {
  stack: Stack;
  opts: Values;
  setOpts: (o: Values) => void;
  files: Files;
  setFiles: (f: Files) => void;
}) {
  const nodesQuery = useInfraNodes({ limit: 100 });
  const nodes = (nodesQuery.data?.items ?? []).filter((n) => n.enrolled && n.status !== "offline");
  const [nodeId, setNodeId] = useState("");
  const node = nodes.find((n) => n.id === nodeId);
  const policy = useNodePolicy(nodeId).data;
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

  const deploy = useDeployStack();
  const refresh = useRefreshStack();
  const [result, setResult] = useState<StackDeployResult | null>(null);
  const [install, setInstall] = useState<StackInstall | null>(null);

  const canDeploy =
    !!node &&
    scriptAllowed &&
    (!needsApproval || !!approvedBy) &&
    !deploy.isPending &&
    !result &&
    filesReady(stack, files);

  const handleDeploy = async () => {
    if (!node) return;
    try {
      const res = await deploy.mutateAsync({
        stackId: stack.id,
        body: {
          nodeId: node.id,
          options: opts,
          ...(stack.files.length ? { files } : {}),
          publicHost: publicHost.trim() || undefined,
          approvedBy: needsApproval ? approvedBy : undefined,
        },
      });
      setResult(res);
      setInstall(res.install);
      toast.success(`${stack.name} is starting on ${node.name}`);
    } catch (err) {
      toast.error(isApiError(err) ? err.message : "Deploy failed.");
    }
  };

  const check = async () => {
    if (!install) return;
    try {
      setInstall(await refresh.mutateAsync({ id: install.id, approvedBy: needsApproval ? approvedBy : undefined }));
    } catch (err) {
      toast.error(isApiError(err) ? err.message : "Could not ask the host.");
    }
  };

  if (result && install) {
    const secrets = Object.entries(result.secrets);
    return (
      <div className="space-y-3 text-[13px]">
        <Step done label={`Bundle written and started on ${node?.name ?? "node"} (docker compose, detached)`} />
        <Step
          done={install.status === "running"}
          failed={install.status === "failed"}
          pending={install.status === "installing"}
          label={
            install.status === "running"
              ? "Every service is up"
              : install.status === "failed"
                ? "The install failed on the host"
                : install.status === "degraded"
                  ? "Some services are not healthy"
                  : "Pulling images and starting — the first run takes a few minutes"
          }
        />
        {install.error && <p className="break-all pl-6 text-[11px] text-fg-subtle">{install.error}</p>}
        <div className="flex items-center gap-2 pl-6">
          <Button variant="outline" size="xs" onClick={check} disabled={refresh.isPending}>
            {refresh.isPending ? <Loader2 className="size-3 animate-spin" /> : <RefreshCw className="size-3" />}
            Check the host
          </Button>
          <span className="text-[11px] text-fg-subtle">Asks the agent what compose is running.</span>
        </div>

        {secrets.length > 0 && (
          <Notice tone="warn">
            Shown once. These passwords are not stored by the platform — copy them now. They also live in{" "}
            <code className="font-mono">/opt/ibrahim/stacks/{install.name}/.env</code> on the host.
          </Notice>
        )}
        {secrets.map(([key, value]) => (
          <CopyBlock key={key} label={key} text={value} />
        ))}

        <div className="rounded-lg border border-border bg-elev-2 p-3">
          <Endpoints install={install} />
        </div>
        <Warnings items={result.warnings} />
        <NextSteps items={result.nextSteps} />
        <p className="text-xs text-muted-foreground">
          Install log on the host: <code>/opt/ibrahim/stacks/{install.name}/deploy.log</code>.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <div className="space-y-1.5">
          <Label>Target server (fleet agent)</Label>
          <Select value={nodeId} onValueChange={(v) => setNodeId(v ?? "")}>
            <SelectTrigger className="h-8 w-full text-xs">
              <SelectValue
                placeholder={nodesQuery.isLoading ? "Loading…" : nodes.length ? "Select a node…" : "No online nodes"}
              />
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
          <Label>Address other machines reach it on (optional)</Label>
          <Input
            value={publicHost}
            onChange={(e) => setPublicHost(e.target.value.trim())}
            placeholder={node?.ssh?.host ?? "defaults to the node's IP"}
            className="h-8 text-xs"
          />
        </div>
      </div>

      <OptionForm stack={stack} target="docker" value={opts} onChange={setOpts} disabled={deploy.isPending} />
      <FilesForm stack={stack} value={files} onChange={setFiles} disabled={deploy.isPending} />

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
              <SelectTrigger className="h-8 w-full text-xs">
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

      {opts.expose === true && (
        <Notice tone="warn">
          Every port of this stack will be published on all of the host&apos;s interfaces.
          {stack.secrets.length === 0 && " These services have no authentication — put a firewall in front."}
        </Notice>
      )}

      <div className="rounded-lg border border-border bg-elev-2 p-3 text-xs text-muted-foreground">
        Runs <code>docker compose</code> in its own directory under <code>/opt/ibrahim/stacks</code> on the node. The
        host needs Docker with the compose plugin, {stack.minMemoryMb} MB+ RAM and an agent started with{" "}
        <code>IBRAHIM_ALLOW_SCRIPT=1</code>.
      </div>

      <div className="flex justify-end">
        <Button size="sm" onClick={handleDeploy} disabled={!canDeploy}>
          {deploy.isPending ? <Loader2 className="size-3.5 animate-spin" /> : <Rocket className="size-3.5" />}
          Install{node ? ` on ${node.name}` : ""}
        </Button>
      </div>
    </div>
  );
}

// ─── Manual ─────────────────────────────────────────────────────────────────

function ManualInstall({
  stack,
  target,
  opts,
  setOpts,
}: {
  stack: Stack;
  target: StackTarget;
  opts: Values;
  setOpts: (o: Values) => void;
}) {
  const bundle = useStackManual(stack.id, target, opts);
  const b = bundle.data;
  return (
    <div className="space-y-4">
      <OptionForm stack={stack} target={target} value={opts} onChange={setOpts} />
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
          <Warnings items={b.warnings} />
          <NextSteps items={b.nextSteps} />
        </>
      )}
    </div>
  );
}

function StackDialog({ stack, onClose }: { stack: Stack; onClose: () => void }) {
  const [tab, setTab] = useState("auto");
  // the server lists targets production-first, so the first is the default
  const [target, setTarget] = useState<StackTarget>(stack.targets[0] ?? "docker");
  // each target keeps its own answers: they are different questions
  const [optsByTarget, setOptsByTarget] = useState<Record<StackTarget, Values>>(() => ({
    kubernetes: defaultsOf(stack, "kubernetes"),
    docker: defaultsOf(stack, "docker"),
  }));
  const opts = optsByTarget[target];
  const setOpts = (next: Values) => setOptsByTarget((all) => ({ ...all, [target]: next }));
  // one copy for both targets: it is the same configuration wherever it runs
  const [files, setFiles] = useState<Files>(() => Object.fromEntries(stack.files.map((f) => [f.key, f.template])));
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-h-[90vh] grid-cols-[minmax(0,1fr)] overflow-y-auto sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle>Install {stack.name}</DialogTitle>
        </DialogHeader>
        <p className="text-[13px] text-muted-foreground">{stack.description}</p>

        <div className="space-y-1.5">
          <Label>Where should it run?</Label>
          <div className="grid gap-2 sm:grid-cols-2">
            {stack.targets.map((t) => {
              const copy = TARGET_COPY[t];
              return (
                <button
                  key={t}
                  type="button"
                  onClick={() => setTarget(t)}
                  className={cn(
                    "flex items-start gap-2.5 rounded-lg border p-3 text-left transition-colors duration-200",
                    target === t
                      ? "border-primary/60 bg-elev-3"
                      : "border-border bg-elev-2 hover:border-border-strong hover:bg-elev-3",
                  )}
                >
                  <copy.icon className="mt-0.5 size-3.5 shrink-0 text-fg-subtle" />
                  <span>
                    <span className="block text-xs font-medium text-foreground">{copy.title}</span>
                    <span className="mt-0.5 block text-[11px] text-fg-subtle">{copy.hint}</span>
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        <Tabs value={tab} onValueChange={(v) => setTab(v ?? "auto")}>
          <TabsList>
            <TabsTrigger value="auto">{target === "kubernetes" ? "Install on a cluster" : "Fleet agent (automatic)"}</TabsTrigger>
            <TabsTrigger value="manual">Manual</TabsTrigger>
          </TabsList>
          {/* keyed by target: a half-finished install on one must not show under the other */}
          <TabsContent value="auto" className="mt-4 min-w-0">
            {target === "kubernetes" ? (
              <ClusterDeploy
                key="kubernetes"
                stack={stack}
                opts={opts}
                setOpts={setOpts}
                files={files}
                setFiles={setFiles}
              />
            ) : (
              <FleetDeploy key="docker" stack={stack} opts={opts} setOpts={setOpts} files={files} setFiles={setFiles} />
            )}
          </TabsContent>
          <TabsContent value="manual" className="mt-4 min-w-0">
            <ManualInstall key={target} stack={stack} target={target} opts={opts} setOpts={setOpts} />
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

// ─── Installed ──────────────────────────────────────────────────────────────

function RemoveDialog({ install, onClose }: { install: StackInstall; onClose: () => void }) {
  const remove = useRemoveStack();
  const [removeVolumes, setRemoveVolumes] = useState(false);
  const [forget, setForget] = useState(false);
  const onCluster = install.target === "kubernetes";

  const submit = async () => {
    try {
      await remove.mutateAsync({ id: install.id, removeVolumes: forget ? false : removeVolumes, forget });
      toast.success(forget ? "Record removed — nothing it was running on was touched" : `${install.stackName} removed`);
      onClose();
    } catch (err) {
      toast.error(isApiError(err) ? err.message : "Could not remove the stack.");
    }
  };

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Remove {install.stackName}</DialogTitle>
        </DialogHeader>
        <p className="text-[13px] text-muted-foreground">
          {onCluster ? (
            <>
              Deletes the workloads in namespace <code className="font-mono">{install.name}</code>. A shared operator
              stays on the cluster.
            </>
          ) : (
            <>
              Stops the containers of <code className="font-mono">{install.name}</code> and deletes its directory on
              the host.
            </>
          )}
        </p>
        <label className="flex cursor-pointer items-start gap-2 text-xs">
          <input
            type="checkbox"
            checked={removeVolumes}
            disabled={forget}
            onChange={(e) => setRemoveVolumes(e.target.checked)}
            className="mt-0.5 accent-primary"
          />
          <span>
            <span className="text-foreground">Also delete the data volumes</span>
            <span className="mt-0.5 block text-[11px] text-fg-subtle">
              Everything this stack stored is erased and cannot be recovered.{" "}
              {onCluster
                ? "On deletes the whole namespace; off keeps its volume claims there."
                : "Off keeps the volumes on the host."}
            </span>
          </span>
        </label>
        <label className="flex cursor-pointer items-start gap-2 text-xs">
          <input
            type="checkbox"
            checked={forget}
            onChange={(e) => setForget(e.target.checked)}
            className="mt-0.5 accent-primary"
          />
          <span>
            <span className="text-foreground">
              Only forget it — the {onCluster ? "cluster" : "server"} is gone
            </span>
            <span className="mt-0.5 block text-[11px] text-fg-subtle">
              Drops the record without touching the {onCluster ? "cluster" : "host"}. Anything still running there
              keeps running.
            </span>
          </span>
        </label>
        <DialogFooter>
          <Button variant="outline" size="sm" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="destructive" size="sm" onClick={submit} disabled={remove.isPending}>
            {remove.isPending ? <Loader2 className="size-3.5 animate-spin" /> : <Trash2 className="size-3.5" />}
            {forget ? "Forget" : removeVolumes ? "Remove and erase data" : "Remove"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/**
 * Change a running install where it stands. Same directory and compose project,
 * so the volumes are kept — which is the difference from removing and
 * installing again, where a new name means a new, empty volume.
 */
function ReconfigureDialog({ install, stack, onClose }: { install: StackInstall; stack: Stack; onClose: () => void }) {
  const reconfigure = useReconfigureStack();
  const asked = optionsFor(stack, "docker");
  const current: Values = Object.fromEntries(asked.map((o) => [o.key, install.options[o.key] ?? o.default]));
  const [opts, setOpts] = useState<Values>(current);
  const [files, setFiles] = useState<Files>({});
  const [warnings, setWarnings] = useState<string[] | null>(null);

  const policy = useNodePolicy(install.nodeId ?? "").data;
  const needsApproval = !!policy?.requiresApproval.includes("run-script");
  const workspaceId = useAuthStore((s) => s.activeWorkspaceId);
  const currentUserId = useAuthStore((s) => s.user?.id);
  const membersQuery = useMembers(workspaceId ?? "");
  // the server rejects self-approval and non-admins — do not offer them
  const approvers = (membersQuery.data?.items ?? []).filter(
    (m) => (m.role === "admin" || m.role === "owner") && m.userId !== currentUserId,
  );
  const [approvedBy, setApprovedBy] = useState("");

  const changed = Object.fromEntries(asked.filter((o) => opts[o.key] !== current[o.key]).map((o) => [o.key, opts[o.key]]));
  const replaced = Object.fromEntries(Object.entries(files).filter(([, content]) => content.trim()));
  const unfilled = Object.values(replaced).some((content) => content.includes(PLACEHOLDER));
  const nothing = Object.keys(changed).length === 0 && Object.keys(replaced).length === 0;
  const restarts = Object.keys(replaced).length > 0;

  const submit = async () => {
    try {
      const res = await reconfigure.mutateAsync({
        id: install.id,
        options: changed,
        files: replaced,
        ...(approvedBy ? { approvedBy } : {}),
      });
      toast.success("Applied — the containers are coming back up. Check it in a moment.");
      if (res.warnings.length > 0) setWarnings(res.warnings);
      else onClose();
    } catch (err) {
      toast.error(isApiError(err) ? err.message : "Could not change the stack.");
    }
  };

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>Edit {install.stackName}</DialogTitle>
        </DialogHeader>
        {warnings ? (
          <Warnings items={warnings} />
        ) : (
          <div className="space-y-4">
            <p className="text-[13px] text-muted-foreground">
              Changes <code className="font-mono">{install.name}</code> in place. Its data volumes are kept, so nothing
              it stored is lost.
            </p>
            <OptionForm
              stack={stack}
              target="docker"
              value={opts}
              onChange={setOpts}
              disabled={reconfigure.isPending}
              lockInitOnly
            />
            <FilesForm stack={stack} value={files} onChange={setFiles} disabled={reconfigure.isPending} keepWhenEmpty />
            {restarts && (
              <Notice tone="warn">
                Replacing the file restarts the containers. A file with a mistake in it does not fail here — the
                container starts and exits, so check it afterwards.
              </Notice>
            )}
            {needsApproval && (
              <div className="space-y-1.5">
                <Label>Second approver (this node requires one for scripts)</Label>
                <Select value={approvedBy} onValueChange={(v) => setApprovedBy(v ?? "")}>
                  <SelectTrigger className="h-8 w-full text-xs">
                    <SelectValue placeholder={approvers.length ? "Select an admin…" : "No other admin in this workspace"} />
                  </SelectTrigger>
                  <SelectContent>
                    {approvers.map((m) => (
                      <SelectItem key={m.userId} value={m.userId}>
                        {m.name || m.email} · {m.role}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            )}
          </div>
        )}
        <DialogFooter>
          <Button variant="outline" size="sm" onClick={onClose}>
            {warnings ? "Close" : "Cancel"}
          </Button>
          {!warnings && (
            <Button
              size="sm"
              onClick={submit}
              disabled={nothing || unfilled || reconfigure.isPending || (needsApproval && !approvedBy)}
            >
              {reconfigure.isPending ? <Loader2 className="size-3.5 animate-spin" /> : <Settings2 className="size-3.5" />}
              Apply
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function InstalledStack({ install, where, stack }: { install: StackInstall; where: string; stack?: Stack }) {
  const refresh = useRefreshStack();
  const [removing, setRemoving] = useState(false);
  const [editing, setEditing] = useState(false);
  const check = async () => {
    try {
      await refresh.mutateAsync({ id: install.id });
    } catch (err) {
      toast.error(isApiError(err) ? err.message : "Could not check it.");
    }
  };
  return (
    <div className="space-y-3 rounded-lg border border-border bg-elev-2 p-3.5">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="truncate text-sm font-medium text-foreground">{install.stackName}</p>
          <p className="truncate text-[11px] tabular-nums text-fg-subtle">
            {install.target === "kubernetes" ? "cluster" : "server"} {where} · {install.name}
          </p>
        </div>
        <StatusPill status={STATUS_TONE[install.status]}>{install.status}</StatusPill>
      </div>
      <Endpoints install={install} />
      {install.services.length > 0 && (
        <div className="flex flex-wrap gap-1.5">
          {install.services.map((s) => (
            <Pill key={s.service} className="px-2 py-0 text-[11px]">
              {s.service} · {s.health || s.state}
            </Pill>
          ))}
        </div>
      )}
      {install.error && <p className="break-all text-[11px] text-warn">{install.error}</p>}
      <div className="flex items-center justify-between gap-2">
        <span className="text-[11px] text-fg-subtle">
          {install.checkedAt
            ? `Last checked ${new Date(install.checkedAt).toLocaleString()}`
            : "Not checked since install"}
        </span>
        <div className="flex gap-2">
          <Button variant="outline" size="xs" onClick={check} disabled={refresh.isPending}>
            {refresh.isPending ? <Loader2 className="size-3 animate-spin" /> : <RefreshCw className="size-3" />}
            Check
          </Button>
          {stack && install.target === "docker" && (
            <Button variant="outline" size="xs" onClick={() => setEditing(true)}>
              <Settings2 className="size-3" />
              Edit
            </Button>
          )}
          <Button variant="outline" size="xs" onClick={() => setRemoving(true)}>
            <Trash2 className="size-3" />
            Remove
          </Button>
        </div>
      </div>
      {editing && stack && <ReconfigureDialog install={install} stack={stack} onClose={() => setEditing(false)} />}
      {removing && <RemoveDialog install={install} onClose={() => setRemoving(false)} />}
    </div>
  );
}

// ─── Panel ──────────────────────────────────────────────────────────────────

export function StacksPanel({ crumbs, search }: { crumbs: string[]; search: string }) {
  const catalog = useStackCatalog();
  const installsQuery = useStackInstalls();
  const nodesQuery = useInfraNodes({ limit: 100 });
  const [open, setOpen] = useState<Stack | null>(null);

  const stacks = catalog.data?.stacks ?? [];
  const q = search.toLowerCase();
  const shown = stacks.filter(
    (s) => s.name.toLowerCase().includes(q) || s.category.includes(q) || s.tags.some((t) => t.includes(q)),
  );
  const installs = installsQuery.data?.items ?? [];
  const clustersQuery = useClusters();
  const whereOf = (install: StackInstall): string =>
    install.target === "kubernetes"
      ? (clustersQuery.data?.items.find((c) => c.id === install.clusterId)?.name ?? "unknown")
      : (nodesQuery.data?.items.find((n) => n.id === install.nodeId)?.name ?? "unknown");

  return (
    <div className="space-y-4">
      <Frame crumbs={crumbs} right={<Meta parts={[`${shown.length} stacks`]} />}>
        <QueryState
          isLoading={catalog.isLoading}
          isError={catalog.isError}
          error={catalog.error}
          isEmpty={shown.length === 0}
          onRetry={() => catalog.refetch()}
          emptyIcon={Boxes}
          emptyTitle="No stacks match"
        >
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
            {shown.map((stack) => {
              const Icon = CATEGORY_ICON[stack.category] ?? Boxes;
              const count = installs.filter((i) => i.stackId === stack.id).length;
              return (
                <GlowCard
                  key={stack.id}
                  className="flex h-full flex-col p-4 [&>div.relative]:flex [&>div.relative]:flex-1 [&>div.relative]:flex-col [&>div.relative]:gap-3.5"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex min-w-0 items-center gap-3">
                      <Icon className="size-4 shrink-0 text-fg-subtle" />
                      <div className="min-w-0">
                        <p className="truncate text-sm font-medium text-foreground">{stack.name}</p>
                        <p className="truncate text-[11px] text-fg-subtle">{stack.category}</p>
                      </div>
                    </div>
                    {count > 0 && <StatusPill status="ok">{count} installed</StatusPill>}
                  </div>
                  <p className="flex-1 text-[13px] text-muted-foreground">{stack.description}</p>
                  <div className="flex items-center gap-3 text-[11px] tabular-nums text-fg-subtle">
                    <span>{stack.targets.map((t) => (t === "kubernetes" ? "Kubernetes" : "Docker")).join(" · ")}</span>
                    <a
                      href={stack.docsUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="underline underline-offset-2 hover:text-foreground"
                    >
                      docs
                    </a>
                  </div>
                  <Button size="sm" onClick={() => setOpen(stack)}>
                    <Rocket className="size-3.5" />
                    Install
                  </Button>
                </GlowCard>
              );
            })}
          </div>
        </QueryState>
      </Frame>

      {installs.length > 0 && (
        <Frame crumbs={[...crumbs, "installed"]} right={<Meta parts={[`${installs.length} installed`]} />}>
          <div className="grid gap-3 lg:grid-cols-2">
            {installs.map((install) => (
              <InstalledStack
                key={install.id}
                install={install}
                where={whereOf(install)}
                stack={stacks.find((s) => s.id === install.stackId)}
              />
            ))}
          </div>
        </Frame>
      )}

      {open && <StackDialog stack={open} onClose={() => setOpen(null)} />}
    </div>
  );
}
