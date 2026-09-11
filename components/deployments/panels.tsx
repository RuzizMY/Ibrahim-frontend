"use client";

// The deployment panels — targets, services, the workspace deploy feed and
// secret groups — wired to the real Deployments API with live SSE log streaming
// and rollback / trigger mutations.
//
// PLAN_13 S2: these used to be four tabs on a top-level `/deployments` page that
// sat beside `/apps` as a second noun for the same thing. They are unchanged as
// code and unchanged as APIs; what changed is WHERE each is asked for — the
// machine registry and secret groups are workspace furniture and live in
// Settings, the workspace deploy feed is the Activity tab of the app list, and
// the service editor is an app's own Advanced disclosure. Nothing here is a page
// any more, so there is no default export.

import { useEffect, useRef, useState } from "react";
import {
  Boxes,
  GitCommitHorizontal,
  KeySquare,
  Loader2,
  Lock,
  Pencil,
  Play,
  Plus,
  RotateCcw,
  Rocket,
  ScrollText,
  Server,
  ServerCog,
  Settings2,
  Star,
  Trash2,
  Variable,
} from "lucide-react";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Separator } from "@/components/ui/separator";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { QueryState } from "@/components/api/QueryState";
import { toast } from "@/components/api/toast";
import { isApiError } from "@/lib/api";
import { deploymentLogs, type StreamHandle } from "@/lib/api/realtime";
import type {
  CreateServiceInput,
  CreateTargetInput,
  DeployableService,
  DeployTarget,
  SecretGroup,
  Strategy,
  TargetSecrets,
  TargetType,
} from "@/lib/api/endpoints/deployments";
import type { DeploymentStatus, Environment } from "@/lib/api/types";
import {
  useApproveTargetScript,
  useCreateDeployService,
  useUpdateDeployService,
  useCreateDeployTarget,
  useCreateSecretGroup,
  useDeleteSecretKey,
  useDeployServices,
  useDeployTargets,
  useDeployments,
  useRemoveEnvVar,
  useRemoveSecretGroup,
  useRenameSecretGroup,
  useRollbackDeployment,
  useSecretGroups,
  useServiceEnvVars,
  useSetDefaultTarget,
  useSetSecretKey,
  useTestDeployTarget,
  useTriggerDeploy,
  useUpsertEnvVars,
} from "@/hooks/api/useDeployments";
import { useInfraNodes } from "@/hooks/api/useInfra";

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

type TabKey = "deployments" | "services" | "targets" | "secrets";

const SCOPES = ["workspace", "project", "service"] as const;
type SecretScope = (typeof SCOPES)[number];

const STATUS_BADGE: Record<DeploymentStatus, string> = {
  pending: "border-amber-500 text-amber-500",
  in_progress: "border-amber-500 text-amber-500",
  healthy: "border-emerald-500 text-emerald-500",
  unhealthy: "border-destructive text-destructive",
  rolled_back: "border-amber-500 text-amber-500",
  failed: "border-destructive text-destructive",
};

const ENV_BADGE: Record<Environment, string> = {
  dev: "border-border/60 text-muted-foreground",
  staging: "border-amber-500 text-amber-500",
  production: "border-emerald-500 text-emerald-500",
};

const ENVIRONMENTS: Environment[] = ["dev", "staging", "production"];
const DEPLOYMENT_STATUSES: DeploymentStatus[] = [
  "pending",
  "in_progress",
  "healthy",
  "unhealthy",
  "rolled_back",
  "failed",
];
const STRATEGIES: Strategy[] = ["rolling", "blue_green", "canary"];
const TARGET_TYPES: TargetType[] = [
  "kubernetes",
  "docker_swarm",
  "ssh",
  "vercel",
  "railway",
  "agent",
];

/** The dropdown says "agent"; nobody calls their server that. */
const TARGET_TYPE_LABEL: Partial<Record<TargetType, string>> = {
  agent: "fleet agent",
};

/**
 * PLAN_11 R4 — what each target type needs before it can deploy anything.
 *
 * Every type is implemented now, so the form has to actually ask for what the
 * driver requires. It previously offered one secret box and no config at all,
 * which meant an ssh or swarm target created here could never connect: the
 * server rejects both without `config.host`.
 */
const TARGET_FIELDS: Record<
  TargetType,
  {
    secretLabel: string;
    secretKey: keyof TargetSecrets;
    secretRows: number;
    secretPlaceholder: string;
    /** non-secret target config — the shape `deploy_targets.config` holds */
    config: {
      key: string;
      label: string;
      placeholder?: string;
      required?: boolean;
      numeric?: boolean;
      /** `node` renders the enrolled Fleet Agent picker instead of a text box */
      kind?: "node";
    }[];
    /**
     * A second, mutually exclusive credential shape for the same target type —
     * ssh's password beside its key. The API has always accepted both; offering
     * only one of them made a password-only host uncreatable from the UI.
     */
    altSecret?: {
      key: keyof TargetSecrets;
      label: string;
      placeholder: string;
      rows: number;
      /** what the toggle calls each choice */
      choiceLabel: string;
      primaryChoiceLabel: string;
    };
    /** docker_swarm's client TLS: all three or none */
    tls?: boolean;
    /**
     * A target whose credential is not ours to collect. An agent node already
     * authenticated itself when it enrolled — asking for a second secret here
     * would create a second answer to "may we run this", and the node policy is
     * the only one allowed to answer.
     */
    noSecret?: boolean;
    hint?: string;
  }
> = {
  kubernetes: {
    secretLabel: "Kubeconfig (YAML)",
    secretKey: "kubeconfig",
    secretRows: 6,
    secretPlaceholder: "apiVersion: v1\nkind: Config\n…",
    config: [
      { key: "namespace", label: "Namespace", placeholder: "default" },
      { key: "context", label: "Context", placeholder: "leave blank for the current one" },
    ],
  },
  ssh: {
    secretLabel: "SSH private key",
    secretKey: "sshKey",
    secretRows: 6,
    secretPlaceholder: "-----BEGIN OPENSSH PRIVATE KEY-----",
    altSecret: {
      key: "sshPassword",
      label: "SSH password",
      placeholder: "the user's password",
      rows: 2,
      choiceLabel: "Password",
      primaryChoiceLabel: "Private key",
    },
    config: [
      { key: "host", label: "Host", placeholder: "deploy.example.com", required: true },
      { key: "user", label: "User", placeholder: "deploy", required: true },
      { key: "port", label: "Port", placeholder: "22", numeric: true },
    ],
  },
  docker_swarm: {
    secretLabel: "CA certificate",
    secretKey: "dockerCa",
    secretRows: 4,
    secretPlaceholder: "-----BEGIN CERTIFICATE-----",
    config: [
      { key: "host", label: "Manager host", placeholder: "swarm-manager.example.com", required: true },
      { key: "port", label: "Port", placeholder: "2376 with TLS, 2375 without", numeric: true },
    ],
    tls: true,
    hint: "Leave the three certificates blank for a plain-HTTP daemon. Partial TLS is refused — it fails at connect time with an error that names neither TLS nor the missing file.",
  },
  vercel: {
    secretLabel: "Vercel token",
    secretKey: "token",
    secretRows: 2,
    secretPlaceholder: "Paste API token",
    config: [
      { key: "project", label: "Project", placeholder: "id or name — verified by Test" },
      { key: "teamId", label: "Team ID", placeholder: "blank for a personal account" },
    ],
  },
  railway: {
    secretLabel: "Railway token",
    secretKey: "token",
    secretRows: 2,
    secretPlaceholder: "Paste API token",
    config: [
      { key: "serviceId", label: "Service ID", placeholder: "the Railway service this deploys", required: true },
      { key: "environmentId", label: "Environment ID", placeholder: "that service's environment", required: true },
    ],
    hint:
      "One Railway service is one application, the way one Kubernetes Deployment is. A deployable service may still " +
      "override either id in its own deploy config.",
  },
  agent: {
    // never rendered — `noSecret` hides the box; the enrollment IS the credential
    secretLabel: "",
    secretKey: "token",
    secretRows: 0,
    secretPlaceholder: "",
    config: [
      { key: "nodeId", label: "Fleet Agent node", required: true, kind: "node" },
      { key: "cwd", label: "Working directory", placeholder: "optional — absolute path" },
    ],
    noSecret: true,
    hint:
      "The deploy script runs over the agent's signed command channel — no sshd, no key. The node's policy must allow " +
      '"run-script"; if it also requires a second approver, each service\'s deploy script has to be approved on this target.',
  },
};

/**
 * The node an `agent` target deploys onto. Only enrolled nodes are offered: a
 * node with no agent can never answer a command, so listing it would mean
 * creating a target whose first deploy can only time out.
 */
function AgentNodeField({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const query = useInfraNodes({ limit: 100 });
  const nodes = (query.data?.items ?? []).filter((n) => n.enrolled);

  if (query.isLoading) {
    return <p className="text-xs text-muted-foreground">Loading nodes…</p>;
  }
  if (nodes.length === 0) {
    return (
      <p className="text-xs text-amber-500">
        No node has an agent enrolled yet. Install one from Fleet Agents → Add data, then come back.
      </p>
    );
  }
  return (
    // `null`, never `undefined`: base-ui reads undefined as "uncontrolled", so an
    // empty picker that later gets a node would flip control mid-life and warn
    <Select value={value || null} onValueChange={(v) => onChange(v ?? "")}>
      <SelectTrigger className="w-full">
        <SelectValue placeholder="Pick a node" />
      </SelectTrigger>
      <SelectContent>
        {nodes.map((n) => (
          <SelectItem key={n.id} value={n.id}>
            {n.name} · {n.status}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

function buildSecrets(
  type: TargetType,
  raw: string,
  tls: { cert: string; key: string },
  useAlt = false,
): TargetSecrets | undefined {
  const field = TARGET_FIELDS[type];
  if (field.noSecret) return undefined;
  const value = raw.trim();
  const out: TargetSecrets = {};
  // exactly one credential is sent: a target holding both a key and a password
  // would leave "which one authenticated" unanswerable
  if (value) out[useAlt && field.altSecret ? field.altSecret.key : field.secretKey] = value;
  if (field.tls) {
    if (tls.cert.trim()) out.dockerCert = tls.cert.trim();
    if (tls.key.trim()) out.dockerKey = tls.key.trim();
  }
  return Object.keys(out).length > 0 ? out : undefined;
}

/** PLAN_11 R3 §27 — how this target carries a canary weight, once probed. */
function routingLabel(target: DeployTarget): string {
  const routing = (target.config as Record<string, unknown> | null)?.trafficRouting;
  if (routing === "ingress-nginx") return "weighted (nginx-ingress)";
  if (routing === "traefik") return "weighted (traefik)";
  if (routing === "aws-alb") return "weighted (AWS ALB)";
  if (routing === "replicas") return "approximated by instances";
  if (routing === "none") return "cannot split traffic";
  return "not probed — press Test";
}

function relativeTime(iso: string | null): string {
  if (!iso) return "—";
  const then = new Date(iso).getTime();
  if (Number.isNaN(then)) return "—";
  const diff = Date.now() - then;
  const abs = Math.abs(diff);
  const suffix = diff >= 0 ? "ago" : "from now";
  const units: [number, string][] = [
    [1000 * 60 * 60 * 24 * 365, "y"],
    [1000 * 60 * 60 * 24 * 30, "mo"],
    [1000 * 60 * 60 * 24, "d"],
    [1000 * 60 * 60, "h"],
    [1000 * 60, "m"],
    [1000, "s"],
  ];
  for (const [ms, label] of units) {
    if (abs >= ms) return `${Math.floor(abs / ms)}${label} ${suffix}`;
  }
  return "just now";
}

function shortSha(sha: string): string {
  return sha ? sha.slice(0, 7) : "—";
}

// ---------------------------------------------------------------------------
// Live logs dialog
// ---------------------------------------------------------------------------

function LogsDialog({
  deploymentId,
  onClose,
}: {
  deploymentId: string | null;
  onClose: () => void;
}) {
  const [lines, setLines] = useState<string[]>([]);
  const [connected, setConnected] = useState(false);
  const scrollRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!deploymentId) return;
    setLines([]);
    setConnected(false);
    let handle: StreamHandle | undefined;
    let cancelled = false;

    deploymentLogs(deploymentId, {
      onOpen: () => {
        if (!cancelled) setConnected(true);
      },
      onEvent: (e) => {
        if (!cancelled) setLines((prev) => [...prev, String(e.data)]);
      },
      onError: () => {
        if (!cancelled) setConnected(false);
      },
    })
      .then((h) => {
        if (cancelled) h.close();
        else handle = h;
      })
      .catch((err) => {
        if (!cancelled) {
          toast.error(isApiError(err) ? err.message : "Could not open log stream");
        }
      });

    return () => {
      cancelled = true;
      handle?.close();
    };
  }, [deploymentId]);

  useEffect(() => {
    scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight });
  }, [lines]);

  return (
    <Dialog open={deploymentId !== null} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <ScrollText className="h-4 w-4" />
            Deployment logs
            <Badge
              variant="outline"
              className={
                connected
                  ? "border-emerald-500 text-emerald-500"
                  : "border-amber-500 text-amber-500"
              }
            >
              {connected ? "live" : "connecting"}
            </Badge>
          </DialogTitle>
        </DialogHeader>
        <div
          ref={scrollRef}
          className="h-80 overflow-auto rounded-md border border-border/60 bg-muted/50 p-3 font-mono text-xs leading-relaxed text-muted-foreground"
        >
          {lines.length === 0 ? (
            <p className="text-muted-foreground/70">Waiting for output…</p>
          ) : (
            lines.map((line, i) => (
              <div key={i} className="whitespace-pre-wrap break-words">
                {line}
              </div>
            ))
          )}
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            Close
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// ---------------------------------------------------------------------------
// Deployments tab
// ---------------------------------------------------------------------------

export function DeploymentsTab() {
  const [envFilter, setEnvFilter] = useState<Environment | "all">("all");
  const [statusFilter, setStatusFilter] = useState<DeploymentStatus | "all">("all");
  const [logsFor, setLogsFor] = useState<string | null>(null);

  const query = useDeployments({
    environment: envFilter === "all" ? undefined : envFilter,
    status: statusFilter === "all" ? undefined : statusFilter,
  });
  const rollback = useRollbackDeployment();
  const items = query.data?.items ?? [];

  async function handleRollback(id: string) {
    if (!window.confirm("Roll back this deployment? This reverts to the previous version.")) {
      return;
    }
    try {
      await rollback.mutateAsync(id);
      toast.success("Rollback triggered");
    } catch (err) {
      toast.error(isApiError(err) ? err.message : "Rollback failed");
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <Select
          value={envFilter}
          onValueChange={(v) => setEnvFilter((v as Environment | "all") ?? "all")}
        >
          <SelectTrigger className="h-8 w-40 text-sm">
            <SelectValue placeholder="Environment" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All environments</SelectItem>
            {ENVIRONMENTS.map((e) => (
              <SelectItem key={e} value={e}>
                {e}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Select
          value={statusFilter}
          onValueChange={(v) => setStatusFilter((v as DeploymentStatus | "all") ?? "all")}
        >
          <SelectTrigger className="h-8 w-44 text-sm">
            <SelectValue placeholder="Status" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All statuses</SelectItem>
            {DEPLOYMENT_STATUSES.map((s) => (
              <SelectItem key={s} value={s}>
                {s.replace("_", " ")}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      <Card className="bg-card">
        <CardContent className="p-0">
          <QueryState
            isLoading={query.isLoading}
            isError={query.isError}
            error={query.error}
            isEmpty={items.length === 0}
            emptyIcon={Rocket}
            emptyTitle="No deployments"
            emptyText="Trigger a deploy from the Services tab to see it here."
            onRetry={() => query.refetch()}
          >
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Service</TableHead>
                  <TableHead>Environment</TableHead>
                  <TableHead>Version</TableHead>
                  <TableHead>Commit</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead>Started</TableHead>
                  <TableHead>Finished</TableHead>
                  <TableHead className="text-right">Actions</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {items.map((d) => (
                  <TableRow key={d.id}>
                    <TableCell className="font-mono text-xs text-muted-foreground">
                      {d.serviceId}
                    </TableCell>
                    <TableCell>
                      <Badge variant="outline" className={ENV_BADGE[d.environment]}>
                        {d.environment}
                      </Badge>
                    </TableCell>
                    <TableCell className="font-mono text-xs">{d.version}</TableCell>
                    <TableCell className="font-mono text-xs text-muted-foreground">
                      {shortSha(d.commitSha)}
                    </TableCell>
                    <TableCell>
                      <Badge variant="outline" className={STATUS_BADGE[d.status]}>
                        {d.status.replace("_", " ")}
                      </Badge>
                    </TableCell>
                    <TableCell className="text-xs text-muted-foreground">
                      {relativeTime(d.startedAt)}
                    </TableCell>
                    <TableCell className="text-xs text-muted-foreground">
                      {relativeTime(d.finishedAt)}
                    </TableCell>
                    <TableCell>
                      <div className="flex justify-end gap-1">
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() => setLogsFor(d.id)}
                        >
                          <ScrollText className="h-3.5 w-3.5" />
                          Logs
                        </Button>
                        <Button
                          variant="ghost"
                          size="sm"
                          className="text-destructive hover:text-destructive"
                          disabled={rollback.isPending}
                          onClick={() => handleRollback(d.id)}
                        >
                          <RotateCcw className="h-3.5 w-3.5" />
                          Rollback
                        </Button>
                      </div>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </QueryState>
        </CardContent>
      </Card>

      <LogsDialog deploymentId={logsFor} onClose={() => setLogsFor(null)} />
    </div>
  );
}

// ---------------------------------------------------------------------------
// Services tab
// ---------------------------------------------------------------------------

/**
 * What each driver reads out of a deployable service's `deployConfig`.
 *
 * The column is free-form jsonb and provisioning fills it in for an Application,
 * but a hand-made service had no editor at all — which is why a Railway service
 * could only ever be configured with curl. These are the keys the drivers
 * actually read; anything else already in the object is preserved on save, so
 * this is an editor for the known shape and not a replacement of it.
 */
const DEPLOY_CONFIG_FIELDS: Record<
  TargetType,
  { key: string; label: string; hint?: string; numeric?: boolean; rows?: number }[]
> = {
  kubernetes: [
    { key: "namespace", label: "Namespace", hint: "falls back to the target's" },
    { key: "deployment", label: "Deployment name", hint: "created on the first deploy if missing" },
    { key: "container", label: "Container", hint: "blank = the first container" },
    { key: "image", label: "Image", hint: "{version} is replaced per deploy" },
    { key: "manifest", label: "Manifest (YAML)", hint: "applied instead of patching an image", rows: 6 },
  ],
  ssh: [
    { key: "deployScript", label: "Deploy script", rows: 6 },
    { key: "promoteScript", label: "Promote script", hint: "blue/green cutover; optional", rows: 4 },
  ],
  agent: [
    { key: "deployScript", label: "Deploy script", rows: 6 },
    { key: "promoteScript", label: "Promote script", hint: "blue/green cutover; optional", rows: 4 },
  ],
  docker_swarm: [
    { key: "service", label: "Service name", hint: "created on the first deploy if missing" },
    { key: "image", label: "Image", hint: "{version} is replaced per deploy" },
    { key: "port", label: "Container port", numeric: true },
    { key: "publishPort", label: "Published port", numeric: true },
    { key: "replicas", label: "Replicas", numeric: true },
  ],
  vercel: [
    { key: "project", label: "Project", hint: "falls back to the target's" },
    { key: "teamId", label: "Team ID" },
    { key: "vercelTarget", label: "Vercel target", hint: "blank = production for the production environment" },
  ],
  railway: [
    { key: "serviceId", label: "Service ID", hint: "falls back to the target's" },
    { key: "environmentId", label: "Environment ID", hint: "falls back to the target's" },
    { key: "image", label: "Image", hint: "{version} is replaced per deploy" },
  ],
};

function DeployConfigDialog({
  service,
  targetType,
  onClose,
}: {
  service: DeployableService;
  targetType: TargetType;
  onClose: () => void;
}) {
  const update = useUpdateDeployService();
  const fields = DEPLOY_CONFIG_FIELDS[targetType] ?? [];
  const [draft, setDraft] = useState<Record<string, string>>(() => {
    const out: Record<string, string> = {};
    for (const field of fields) {
      const value = service.deployConfig?.[field.key];
      out[field.key] = value === undefined || value === null ? "" : String(value);
    }
    return out;
  });

  const known = new Set(fields.map((f) => f.key));
  const untouched = Object.keys(service.deployConfig ?? {}).filter((k) => !known.has(k));
  // editing what runs on a host revokes the approval pinned to its hash
  const scriptChanged =
    (targetType === "agent" || targetType === "ssh") &&
    fields.some((f) => f.key.endsWith("Script") && draft[f.key] !== String(service.deployConfig?.[f.key] ?? ""));

  const save = async () => {
    const next: Record<string, unknown> = {};
    for (const key of untouched) next[key] = service.deployConfig[key];
    for (const field of fields) {
      const raw = (draft[field.key] ?? "").trim();
      if (!raw) continue;
      if (field.numeric) {
        const num = Number(raw);
        if (!Number.isFinite(num)) continue;
        next[field.key] = num;
      } else {
        next[field.key] = raw;
      }
    }
    try {
      await update.mutateAsync({ id: service.id, body: { deployConfig: next } });
      toast.success("Deploy config saved");
      onClose();
    } catch (err) {
      toast.error(isApiError(err) ? err.message : "Could not save the deploy config");
    }
  };

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-w-xl">
        <DialogHeader>
          <DialogTitle>
            Deploy config — <span className="font-normal text-muted-foreground">{service.name}</span>
          </DialogTitle>
        </DialogHeader>
        <div className="max-h-[60vh] space-y-4 overflow-y-auto pr-1">
          <p className="text-xs text-muted-foreground">
            What the <span className="font-mono">{targetType.replace("_", " ")}</span> driver reads when this
            service deploys. Blank fields are removed; keys this form does not know are kept.
          </p>
          {fields.map((field) => (
            <div key={field.key} className="space-y-1.5">
              <label className="text-sm text-muted-foreground">{field.label}</label>
              {field.rows ? (
                <Textarea
                  value={draft[field.key] ?? ""}
                  rows={field.rows}
                  className="font-mono text-xs"
                  onChange={(e) => setDraft({ ...draft, [field.key]: e.target.value })}
                />
              ) : (
                <Input
                  value={draft[field.key] ?? ""}
                  inputMode={field.numeric ? "numeric" : undefined}
                  className="font-mono text-xs"
                  onChange={(e) => setDraft({ ...draft, [field.key]: e.target.value })}
                />
              )}
              {field.hint && <p className="text-xs text-muted-foreground">{field.hint}</p>}
            </div>
          ))}
          {untouched.length > 0 && (
            <p className="text-xs text-muted-foreground">
              Kept as they are: <span className="font-mono">{untouched.join(", ")}</span>
            </p>
          )}
          {scriptChanged && (
            <p className="rounded-lg border border-amber-500/30 bg-amber-500/5 p-2.5 text-xs text-muted-foreground">
              Changing the script revokes any approval pinned to its hash — it has to be approved again before
              the next deploy.
            </p>
          )}
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button onClick={save} disabled={update.isPending}>
            {update.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : "Save"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function ServicesTab({ onDeployed }: { onDeployed?: () => void }) {
  const query = useDeployServices();
  const targetsQuery = useDeployTargets();
  const trigger = useTriggerDeploy();
  const createService = useCreateDeployService();

  const services = query.data?.items ?? [];
  const targets = targetsQuery.data?.items ?? [];

  // Deploy dialog state.
  const [deployId, setDeployId] = useState<string | null>(null);
  const [deployEnv, setDeployEnv] = useState<Environment>("staging");
  const [deployVersion, setDeployVersion] = useState("");
  const [deployCommit, setDeployCommit] = useState("");

  // New service dialog state.
  const [newOpen, setNewOpen] = useState(false);
  const [svcName, setSvcName] = useState("");
  const [svcTarget, setSvcTarget] = useState("");
  const [svcStrategy, setSvcStrategy] = useState<Strategy>("rolling");

  // Env-vars dialog state.
  const [envVarsFor, setEnvVarsFor] = useState<{ id: string; name: string } | null>(null);

  // Deploy-config dialog state — the service row, so the dialog can seed itself.
  const [configFor, setConfigFor] = useState<DeployableService | null>(null);

  function resetDeploy() {
    setDeployId(null);
    setDeployVersion("");
    setDeployCommit("");
    setDeployEnv("staging");
  }

  async function handleDeploy() {
    if (!deployId || !deployVersion.trim()) return;
    try {
      await trigger.mutateAsync({
        id: deployId,
        environment: deployEnv,
        version: deployVersion.trim(),
        commitSha: deployCommit.trim() || undefined,
      });
      toast.success(`Deploy to ${deployEnv} triggered`);
      resetDeploy();
      onDeployed?.();
    } catch (err) {
      toast.error(isApiError(err) ? err.message : "Failed to trigger deploy");
    }
  }

  async function handleCreateService() {
    if (!svcName.trim() || !svcTarget) return;
    const body: CreateServiceInput = {
      name: svcName.trim(),
      targetId: svcTarget,
      strategy: svcStrategy,
    };
    try {
      await createService.mutateAsync(body);
      toast.success("Service created");
      setNewOpen(false);
      setSvcName("");
      setSvcTarget("");
      setSvcStrategy("rolling");
    } catch (err) {
      toast.error(isApiError(err) ? err.message : "Failed to create service");
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex justify-end">
        <Button onClick={() => setNewOpen(true)}>
          <Plus className="h-4 w-4" />
          New service
        </Button>
      </div>

      <QueryState
        isLoading={query.isLoading}
        isError={query.isError}
        error={query.error}
        isEmpty={services.length === 0}
        emptyIcon={Boxes}
        emptyTitle="No services"
        emptyText="Create a deployable service to start shipping."
        onRetry={() => query.refetch()}
      >
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {services.map((s) => (
            <Card key={s.id} className="bg-card">
              <CardHeader>
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <CardTitle className="truncate">{s.name}</CardTitle>
                    <CardDescription className="font-mono text-xs">{s.slug}</CardDescription>
                  </div>
                  <Badge variant="outline" className="border-border/60 text-muted-foreground">
                    {s.strategy.replace("_", " ")}
                  </Badge>
                </div>
              </CardHeader>
              <CardContent className="space-y-3">
                <div className="space-y-1 text-sm">
                  <div className="flex items-center justify-between">
                    <span className="text-muted-foreground">Target</span>
                    <span className="text-foreground">{s.target?.name ?? "—"}</span>
                  </div>
                  <div className="flex items-center justify-between">
                    <span className="text-muted-foreground">Auto-rollback</span>
                    <Badge
                      variant="outline"
                      className={
                        s.autoRollback
                          ? "border-emerald-500 text-emerald-500"
                          : "border-border/60 text-muted-foreground"
                      }
                    >
                      {s.autoRollback ? "on" : "off"}
                    </Badge>
                  </div>
                </div>
                {s.target?.type === "agent" && (
                  <AgentScriptApproval service={s} target={targets.find((t) => t.id === s.targetId)} />
                )}
                <Separator />
                <div className="flex gap-2">
                  <Button
                    variant="outline"
                    className="flex-1"
                    onClick={() => {
                      setDeployId(s.id);
                      setDeployVersion("");
                      setDeployCommit("");
                      setDeployEnv("staging");
                    }}
                  >
                    <Rocket className="h-4 w-4" />
                    Deploy
                  </Button>
                  <Button
                    variant="outline"
                    onClick={() => setEnvVarsFor({ id: s.id, name: s.name })}
                    title="Environment variables"
                  >
                    <Variable className="h-4 w-4" />
                    Env
                  </Button>
                  <Button
                    variant="outline"
                    onClick={() => setConfigFor(s)}
                    title="What the driver reads when this service deploys"
                  >
                    <Settings2 className="h-4 w-4" />
                    Config
                  </Button>
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      </QueryState>

      {/* Deploy dialog */}
      <Dialog open={deployId !== null} onOpenChange={(open) => !open && resetDeploy()}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Trigger deployment</DialogTitle>
          </DialogHeader>
          <div className="space-y-4">
            <div className="space-y-1.5">
              <label className="text-sm text-muted-foreground">Environment</label>
              <Select
                value={deployEnv}
                onValueChange={(v) => setDeployEnv((v as Environment) ?? "staging")}
              >
                <SelectTrigger className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {ENVIRONMENTS.map((e) => (
                    <SelectItem key={e} value={e}>
                      {e}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <label className="text-sm text-muted-foreground">Version</label>
              <Input
                value={deployVersion}
                onChange={(e) => setDeployVersion(e.target.value)}
                placeholder="v1.4.2"
              />
            </div>
            <div className="space-y-1.5">
              <label className="text-sm text-muted-foreground">Commit SHA (optional)</label>
              <Input
                value={deployCommit}
                onChange={(e) => setDeployCommit(e.target.value)}
                placeholder="a1b2c3d"
                className="font-mono"
              />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={resetDeploy}>
              Cancel
            </Button>
            <Button
              disabled={!deployVersion.trim() || trigger.isPending}
              onClick={handleDeploy}
            >
              <Play className="h-4 w-4" />
              Deploy
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* New service dialog */}
      <Dialog open={newOpen} onOpenChange={setNewOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>New service</DialogTitle>
          </DialogHeader>
          <div className="space-y-4">
            <div className="space-y-1.5">
              <label className="text-sm text-muted-foreground">Name</label>
              <Input
                value={svcName}
                onChange={(e) => setSvcName(e.target.value)}
                placeholder="api-gateway"
              />
            </div>
            <div className="space-y-1.5">
              <label className="text-sm text-muted-foreground">Target</label>
              <Select value={svcTarget} onValueChange={(v) => setSvcTarget(v ?? "")}>
                <SelectTrigger className="w-full">
                  <SelectValue placeholder="Select a deploy target" />
                </SelectTrigger>
                <SelectContent>
                  {targets.map((t) => (
                    <SelectItem key={t.id} value={t.id}>
                      {t.name} ({t.type})
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              {targets.length === 0 && (
                <p className="text-xs text-muted-foreground">
                  Create a target in the Targets tab first.
                </p>
              )}
            </div>
            <div className="space-y-1.5">
              <label className="text-sm text-muted-foreground">Strategy</label>
              <Select
                value={svcStrategy}
                onValueChange={(v) => setSvcStrategy((v as Strategy) ?? "rolling")}
              >
                <SelectTrigger className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {STRATEGIES.map((s) => (
                    <SelectItem key={s} value={s}>
                      {s.replace("_", " ")}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setNewOpen(false)}>
              Cancel
            </Button>
            <Button
              disabled={!svcName.trim() || !svcTarget || createService.isPending}
              onClick={handleCreateService}
            >
              Create service
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Deploy-config dialog — the keys this service's driver reads */}
      {configFor && (
        <DeployConfigDialog
          service={configFor}
          targetType={
            configFor.target?.type ??
            targets.find((t) => t.id === configFor.targetId)?.type ??
            "kubernetes"
          }
          onClose={() => setConfigFor(null)}
        />
      )}

      {/* Env-vars dialog */}
      {envVarsFor && (
        <EnvVarsDialog
          serviceId={envVarsFor.id}
          serviceName={envVarsFor.name}
          onClose={() => setEnvVarsFor(null)}
        />
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Env-vars dialog (per service + environment)
// ---------------------------------------------------------------------------

function EnvVarsDialog({
  serviceId,
  serviceName,
  onClose,
}: {
  serviceId: string;
  serviceName: string;
  onClose: () => void;
}) {
  const [environment, setEnvironment] = useState<Environment>("production");
  const query = useServiceEnvVars(serviceId, environment);
  const upsert = useUpsertEnvVars();
  const removeVar = useRemoveEnvVar();

  const [newKey, setNewKey] = useState("");
  const [newValue, setNewValue] = useState("");
  const [isSecret, setIsSecret] = useState(false);

  const items = query.data?.items ?? [];

  async function handleAdd() {
    const key = newKey.trim();
    if (!key) return;
    try {
      await upsert.mutateAsync({
        id: serviceId,
        environment,
        vars: [{ key, value: newValue, isSecret }],
      });
      toast.success(`Set ${key}`);
      setNewKey("");
      setNewValue("");
      setIsSecret(false);
    } catch (err) {
      toast.error(isApiError(err) ? err.message : "Could not set variable");
    }
  }

  async function handleRemove(key: string) {
    try {
      await removeVar.mutateAsync({ id: serviceId, environment, key });
      toast.success(`Removed ${key}`);
    } catch (err) {
      toast.error(isApiError(err) ? err.message : "Could not remove variable");
    }
  }

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Variable className="h-4 w-4" />
            Env vars — <span className="font-normal text-muted-foreground">{serviceName}</span>
          </DialogTitle>
        </DialogHeader>

        <div className="flex items-center gap-2">
          <span className="text-sm text-muted-foreground">Environment</span>
          <Select
            value={environment}
            onValueChange={(v) => setEnvironment((v as Environment) ?? "production")}
          >
            <SelectTrigger className="h-8 w-40 text-sm">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {ENVIRONMENTS.map((e) => (
                <SelectItem key={e} value={e}>
                  {e}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        <div className="rounded-md border border-border/60">
          <QueryState
            isLoading={query.isLoading}
            isError={query.isError}
            error={query.error}
            isEmpty={items.length === 0}
            emptyIcon={Variable}
            emptyTitle="No variables"
            emptyText={`No env vars set for ${environment} yet.`}
            onRetry={() => query.refetch()}
          >
            <div className="max-h-64 overflow-auto divide-y divide-border/60">
              {items.map((v) => (
                <div key={v.key} className="flex items-center gap-3 px-3 py-2 text-sm">
                  <span className="font-mono text-xs">{v.key}</span>
                  <span className="flex-1 truncate font-mono text-xs text-muted-foreground">
                    {v.isSecret ? "••••••••" : (v.value ?? "")}
                  </span>
                  {v.isSecret && (
                    <Badge variant="outline" className="border-amber-500 text-amber-500">
                      <Lock className="h-3 w-3" />
                      secret
                    </Badge>
                  )}
                  <Button
                    variant="ghost"
                    size="icon"
                    className="h-7 w-7 text-muted-foreground hover:text-destructive"
                    disabled={removeVar.isPending}
                    onClick={() => handleRemove(v.key)}
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </Button>
                </div>
              ))}
            </div>
          </QueryState>
        </div>

        <div className="grid grid-cols-[1fr_1fr_auto] items-end gap-2">
          <div className="space-y-1.5">
            <label className="text-xs text-muted-foreground">Key</label>
            <Input
              value={newKey}
              onChange={(e) => setNewKey(e.target.value)}
              placeholder="DATABASE_URL"
              className="h-8 font-mono text-xs"
            />
          </div>
          <div className="space-y-1.5">
            <label className="text-xs text-muted-foreground">Value</label>
            <Input
              value={newValue}
              onChange={(e) => setNewValue(e.target.value)}
              type={isSecret ? "password" : "text"}
              placeholder="value"
              className="h-8 font-mono text-xs"
            />
          </div>
          <Button
            variant={isSecret ? "default" : "outline"}
            size="sm"
            className="h-8"
            onClick={() => setIsSecret((p) => !p)}
            title="Store as secret"
          >
            <Lock className="h-3.5 w-3.5" />
            {isSecret ? "secret" : "plain"}
          </Button>
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            Close
          </Button>
          <Button disabled={!newKey.trim() || upsert.isPending} onClick={handleAdd}>
            {upsert.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plus className="h-4 w-4" />}
            Set variable
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/**
 * Dual control for a Fleet Agent target. `run-script` needs a second approver and
 * a rollout has nobody to ask, so an admin approves the script in advance and the
 * approval is pinned to its hash. The hash is recomputed here from the script the
 * API returned, which is how the card can say "the script changed since it was
 * approved" instead of showing a green tick over a stale decision.
 *
 * `crypto.subtle` needs a secure context. Served over plain HTTP on a LAN address
 * it is simply absent — the card then reports the approval without claiming to
 * have verified it, rather than reporting nothing.
 */
function AgentScriptApproval({
  service,
  target,
}: {
  service: DeployableService;
  target: DeployTarget | undefined;
}) {
  const approve = useApproveTargetScript();
  const script = typeof service.deployConfig?.deployScript === "string" ? service.deployConfig.deployScript : "";
  const approvals = target?.config?.scriptApprovals as
    | Record<string, { approvedBy: string; approvedAt: string; scriptHash: string }>
    | undefined;
  const approval = approvals?.[service.id] ?? null;
  const [hash, setHash] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    if (!script || !globalThis.crypto?.subtle) {
      setHash(null);
      return;
    }
    void crypto.subtle.digest("SHA-256", new TextEncoder().encode(script)).then((buf) => {
      if (!alive) return;
      setHash(
        Array.from(new Uint8Array(buf))
          .map((b) => b.toString(16).padStart(2, "0"))
          .join(""),
      );
    });
    return () => {
      alive = false;
    };
  }, [script]);

  if (!script) return null;
  const stale = approval !== null && hash !== null && approval.scriptHash !== hash;

  const run = async () => {
    if (!target) return;
    try {
      await approve.mutateAsync({ id: target.id, serviceId: service.id });
      toast.success("Deploy script approved");
    } catch (err) {
      toast.error(isApiError(err) ? err.message : "Could not approve the script");
    }
  };

  return (
    <div className="space-y-1.5 rounded-lg border border-border/60 p-2.5">
      <div className="flex items-center justify-between gap-2 text-xs">
        <span className="text-muted-foreground">Deploy script</span>
        {approval === null ? (
          <Badge variant="outline" className="border-amber-500 text-amber-500">
            not approved
          </Badge>
        ) : stale ? (
          <Badge variant="outline" className="border-amber-500 text-amber-500">
            changed since approval
          </Badge>
        ) : (
          <Badge variant="outline" className="border-emerald-500 text-emerald-500">
            approved
          </Badge>
        )}
      </div>
      <p className="text-xs text-muted-foreground">
        {approval === null
          ? "Only needed if this node's policy requires a second approver for run-script."
          : `Approved ${new Date(approval.approvedAt).toLocaleString()}${
              hash === null ? " (hash not verified in this browser)" : ""
            }.`}
      </p>
      <Button variant="outline" size="sm" disabled={approve.isPending || !target} onClick={run}>
        {approval === null ? "Approve script" : "Re-approve"}
      </Button>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Targets tab
// ---------------------------------------------------------------------------

export function TargetsTab() {
  const query = useDeployTargets();
  const test = useTestDeployTarget();
  const setDefault = useSetDefaultTarget();
  const createTarget = useCreateDeployTarget();
  const targets = query.data?.items ?? [];

  const [testingId, setTestingId] = useState<string | null>(null);

  const [newOpen, setNewOpen] = useState(false);
  const [tName, setTName] = useState("");
  const [tType, setTType] = useState<TargetType>("kubernetes");
  const [tSecret, setTSecret] = useState("");
  // PLAN_11 R4 — the non-secret fields the driver needs, and swarm's client TLS
  const [tConfig, setTConfig] = useState<Record<string, string>>({});
  const [tTls, setTTls] = useState({ cert: "", key: "" });
  // ssh: key or password. One or the other, never both.
  const [tAltAuth, setTAltAuth] = useState(false);

  const fields = TARGET_FIELDS[tType];
  const missingRequired = fields.config.some((f) => f.required && !(tConfig[f.key] ?? "").trim());

  async function handleSetDefault(t: DeployTarget) {
    try {
      await setDefault.mutateAsync(t.id);
      toast.success(`New applications now deploy to ${t.name}`);
    } catch (err) {
      toast.error(isApiError(err) ? err.message : "Could not set the default");
    }
  }

  async function handleTest(id: string) {
    setTestingId(id);
    try {
      const res = await test.mutateAsync(id);
      // PLAN_11 R3/R4 — the same call probes the weighted-routing capability, so
      // say what it found rather than leaving the canary UI to guess later
      const routing = res.trafficRouting
        ? res.trafficRouting === "replicas"
          ? " · canary weight is approximated by instance count here"
          : res.trafficRouting === "none"
            ? " · this target cannot split traffic"
            : ` · weighted canary via ${res.trafficRouting}`
        : "";
      if (res.ok) toast.success(`${res.message ?? "Connection OK"}${routing}`);
      else toast.error(res.message ?? "Connection failed");
    } catch (err) {
      toast.error(isApiError(err) ? err.message : "Test failed");
    } finally {
      setTestingId(null);
    }
  }

  async function handleCreate() {
    if (!tName.trim()) return;
    const config: Record<string, unknown> = {};
    for (const field of fields.config) {
      const value = (tConfig[field.key] ?? "").trim();
      if (!value) continue;
      config[field.key] = field.numeric ? Number(value) : value;
    }
    const body: CreateTargetInput = {
      name: tName.trim(),
      type: tType,
      config,
      secrets: buildSecrets(tType, tSecret, tTls, tAltAuth),
    };
    try {
      await createTarget.mutateAsync(body);
      toast.success("Target created");
      setNewOpen(false);
      setTName("");
      setTType("kubernetes");
      setTSecret("");
      setTConfig({});
      setTTls({ cert: "", key: "" });
      setTAltAuth(false);
    } catch (err) {
      toast.error(isApiError(err) ? err.message : "Failed to create target");
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex justify-end">
        <Button onClick={() => setNewOpen(true)}>
          <Plus className="h-4 w-4" />
          New target
        </Button>
      </div>

      <Card className="bg-card">
        <CardContent className="p-0">
          <QueryState
            isLoading={query.isLoading}
            isError={query.isError}
            error={query.error}
            isEmpty={targets.length === 0}
            emptyIcon={Server}
            emptyTitle="No deploy targets"
            emptyText="Add a Kubernetes cluster, SSH host, or platform token to deploy to."
            onRetry={() => query.refetch()}
          >
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Name</TableHead>
                  <TableHead>Type</TableHead>
                  <TableHead>Canary routing</TableHead>
                  <TableHead>Created</TableHead>
                  <TableHead className="text-right">Actions</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {targets.map((t: DeployTarget) => (
                  <TableRow key={t.id}>
                    <TableCell className="font-medium">
                      <span className="flex items-center gap-2">
                        {t.name}
                        {t.isDefault && (
                          <Badge variant="outline" className="border-emerald-500 text-[10px] text-emerald-500">
                            default
                          </Badge>
                        )}
                      </span>
                    </TableCell>
                    <TableCell>
                      <Badge variant="outline" className="border-border/60 text-muted-foreground">
                        {TARGET_TYPE_LABEL[t.type] ?? t.type.replace("_", " ")}
                      </Badge>
                    </TableCell>
                    <TableCell className="text-xs text-muted-foreground">
                      {/* PLAN_11 R3 §27 — probed on Test, so the canary UI never
                          has to imply a weight this target is not honouring */}
                      {routingLabel(t)}
                    </TableCell>
                    <TableCell className="text-xs text-muted-foreground">
                      {relativeTime(t.createdAt)}
                    </TableCell>
                    <TableCell>
                      <div className="flex justify-end gap-1">
                        {/* where an application goes when it named no target —
                            asked once per workspace instead of once per app */}
                        {!t.isDefault && (
                          <Button
                            variant="ghost"
                            size="sm"
                            disabled={setDefault.isPending}
                            onClick={() => handleSetDefault(t)}
                          >
                            <Star className="h-3.5 w-3.5" />
                            Make default
                          </Button>
                        )}
                        <Button
                          variant="ghost"
                          size="sm"
                          disabled={test.isPending && testingId === t.id}
                          onClick={() => handleTest(t.id)}
                        >
                          <ServerCog className="h-3.5 w-3.5" />
                          Test
                        </Button>
                      </div>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </QueryState>
        </CardContent>
      </Card>

      {/* New target dialog */}
      <Dialog open={newOpen} onOpenChange={setNewOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>New deploy target</DialogTitle>
          </DialogHeader>
          <div className="space-y-4">
            <div className="space-y-1.5">
              <label className="text-sm text-muted-foreground">Name</label>
              <Input
                value={tName}
                onChange={(e) => setTName(e.target.value)}
                placeholder="prod-cluster"
              />
            </div>
            <div className="space-y-1.5">
              <label className="text-sm text-muted-foreground">Type</label>
              <Select
                value={tType}
                onValueChange={(v) => {
                  setTType((v as TargetType) ?? "kubernetes");
                  // the box below now means something else entirely
                  setTSecret("");
                  setTAltAuth(false);
                }}
              >
                <SelectTrigger className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {TARGET_TYPES.map((tt) => (
                    <SelectItem key={tt} value={tt}>
                      {TARGET_TYPE_LABEL[tt] ?? tt.replace("_", " ")}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            {/* PLAN_11 R4 — what this driver needs to reach anything at all */}
            {fields.config.length > 0 && (
              <div className="grid gap-3 sm:grid-cols-2">
                {fields.config.map((field) => (
                  <div key={field.key} className="space-y-1.5">
                    <label className="text-sm text-muted-foreground">
                      {field.label}
                      {field.required && <span className="ml-1 text-destructive">*</span>}
                    </label>
                    {field.kind === "node" ? (
                      <AgentNodeField
                        value={tConfig[field.key] ?? ""}
                        onChange={(v) => setTConfig({ ...tConfig, [field.key]: v })}
                      />
                    ) : (
                      <Input
                        value={tConfig[field.key] ?? ""}
                        placeholder={field.placeholder}
                        inputMode={field.numeric ? "numeric" : undefined}
                        onChange={(e) => setTConfig({ ...tConfig, [field.key]: e.target.value })}
                      />
                    )}
                  </div>
                ))}
              </div>
            )}

            {!fields.noSecret && (
              <div className="space-y-1.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label className="text-sm text-muted-foreground">
                    {tAltAuth && fields.altSecret ? fields.altSecret.label : fields.secretLabel}
                  </label>
                  {fields.altSecret && (
                    <div className="flex items-center gap-1 rounded-lg border border-border/60 p-0.5">
                      {[false, true].map((alt) => (
                        <button
                          key={String(alt)}
                          type="button"
                          onClick={() => {
                            setTAltAuth(alt);
                            setTSecret("");
                          }}
                          className={
                            "rounded-md px-2 py-1 text-xs transition-colors " +
                            (tAltAuth === alt
                              ? "bg-primary/15 text-primary"
                              : "text-muted-foreground hover:bg-accent hover:text-accent-foreground")
                          }
                        >
                          {alt ? fields.altSecret!.choiceLabel : fields.altSecret!.primaryChoiceLabel}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
                <Textarea
                  value={tSecret}
                  onChange={(e) => setTSecret(e.target.value)}
                  rows={tAltAuth && fields.altSecret ? fields.altSecret.rows : fields.secretRows}
                  placeholder={
                    tAltAuth && fields.altSecret ? fields.altSecret.placeholder : fields.secretPlaceholder
                  }
                  className="font-mono text-xs"
                />
                <p className="flex items-center gap-1 text-xs text-muted-foreground">
                  <GitCommitHorizontal className="h-3 w-3" />
                  Stored encrypted; never returned by the API.
                </p>
              </div>
            )}

            {/* swarm's client certificate and key — all three or none */}
            {fields.tls && (
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <label className="text-sm text-muted-foreground">Client certificate</label>
                  <Textarea
                    value={tTls.cert}
                    rows={4}
                    placeholder="-----BEGIN CERTIFICATE-----"
                    className="font-mono text-xs"
                    onChange={(e) => setTTls({ ...tTls, cert: e.target.value })}
                  />
                </div>
                <div className="space-y-1.5">
                  <label className="text-sm text-muted-foreground">Client key</label>
                  <Textarea
                    value={tTls.key}
                    rows={4}
                    placeholder="-----BEGIN PRIVATE KEY-----"
                    className="font-mono text-xs"
                    onChange={(e) => setTTls({ ...tTls, key: e.target.value })}
                  />
                </div>
              </div>
            )}

            {fields.hint && <p className="text-xs text-muted-foreground">{fields.hint}</p>}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setNewOpen(false)}>
              Cancel
            </Button>
            <Button
              disabled={!tName.trim() || missingRequired || createTarget.isPending}
              onClick={handleCreate}
            >
              Create target
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Secrets tab (secret groups + keys)
// ---------------------------------------------------------------------------

export function SecretsTab() {
  const query = useSecretGroups();
  const servicesQuery = useDeployServices();
  const create = useCreateSecretGroup();
  const remove = useRemoveSecretGroup();
  const groups = query.data?.items ?? [];
  const services = servicesQuery.data?.items ?? [];

  const [newOpen, setNewOpen] = useState(false);
  const [gName, setGName] = useState("");
  const [gScope, setGScope] = useState<SecretScope>("workspace");
  const [gServiceId, setGServiceId] = useState("");
  const [gProjectId, setGProjectId] = useState("");

  function resetCreate() {
    setNewOpen(false);
    setGName("");
    setGScope("workspace");
    setGServiceId("");
    setGProjectId("");
  }

  async function handleCreate() {
    if (!gName.trim()) return;
    if (gScope === "service" && !gServiceId) {
      toast.error("Pick a service for a service-scoped group");
      return;
    }
    try {
      await create.mutateAsync({
        name: gName.trim(),
        scope: gScope,
        serviceId: gScope === "service" ? gServiceId : undefined,
        projectId: gScope === "project" ? gProjectId.trim() || undefined : undefined,
      });
      toast.success("Secret group created");
      resetCreate();
    } catch (err) {
      toast.error(isApiError(err) ? err.message : "Failed to create group");
    }
  }

  async function handleRemoveGroup(g: SecretGroup) {
    if (!window.confirm(`Delete secret group "${g.name}" and all its keys?`)) return;
    try {
      await remove.mutateAsync(g.id);
      toast.success("Group deleted");
    } catch (err) {
      toast.error(isApiError(err) ? err.message : "Failed to delete group");
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex justify-end">
        <Button onClick={() => setNewOpen(true)}>
          <Plus className="h-4 w-4" />
          New secret group
        </Button>
      </div>

      <QueryState
        isLoading={query.isLoading}
        isError={query.isError}
        error={query.error}
        isEmpty={groups.length === 0}
        emptyIcon={KeySquare}
        emptyTitle="No secret groups"
        emptyText="Group secrets by workspace, project, or service and inject them into deployments."
        onRetry={() => query.refetch()}
      >
        <div className="grid gap-4 sm:grid-cols-2">
          {groups.map((g) => (
            <SecretGroupCard key={g.id} group={g} onDelete={() => handleRemoveGroup(g)} />
          ))}
        </div>
      </QueryState>

      {/* New group dialog */}
      <Dialog open={newOpen} onOpenChange={(open) => !open && resetCreate()}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>New secret group</DialogTitle>
          </DialogHeader>
          <div className="space-y-4">
            <div className="space-y-1.5">
              <label className="text-sm text-muted-foreground">Name</label>
              <Input value={gName} onChange={(e) => setGName(e.target.value)} placeholder="shared-db" />
            </div>
            <div className="space-y-1.5">
              <label className="text-sm text-muted-foreground">Scope</label>
              <Select value={gScope} onValueChange={(v) => setGScope((v as SecretScope) ?? "workspace")}>
                <SelectTrigger className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {SCOPES.map((s) => (
                    <SelectItem key={s} value={s}>
                      {s}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            {gScope === "service" && (
              <div className="space-y-1.5">
                <label className="text-sm text-muted-foreground">Service</label>
                <Select value={gServiceId} onValueChange={(v) => setGServiceId(v ?? "")}>
                  <SelectTrigger className="w-full">
                    <SelectValue placeholder="Select a service" />
                  </SelectTrigger>
                  <SelectContent>
                    {services.map((s) => (
                      <SelectItem key={s.id} value={s.id}>
                        {s.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            )}
            {gScope === "project" && (
              <div className="space-y-1.5">
                <label className="text-sm text-muted-foreground">Project ID (optional)</label>
                <Input
                  value={gProjectId}
                  onChange={(e) => setGProjectId(e.target.value)}
                  placeholder="proj_…"
                  className="font-mono text-xs"
                />
              </div>
            )}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={resetCreate}>
              Cancel
            </Button>
            <Button disabled={!gName.trim() || create.isPending} onClick={handleCreate}>
              Create group
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

function SecretGroupCard({ group, onDelete }: { group: SecretGroup; onDelete: () => void }) {
  const setKey = useSetSecretKey();
  const deleteKey = useDeleteSecretKey();
  const rename = useRenameSecretGroup();

  const [keyName, setKeyName] = useState("");
  const [keyValue, setKeyValue] = useState("");
  const [renaming, setRenaming] = useState(false);
  const [nameDraft, setNameDraft] = useState(group.name);

  async function handleSetKey() {
    const key = keyName.trim();
    if (!key || !keyValue) return;
    try {
      await setKey.mutateAsync({ id: group.id, key, value: keyValue });
      toast.success(`Set ${key}`);
      setKeyName("");
      setKeyValue("");
    } catch (err) {
      toast.error(isApiError(err) ? err.message : "Could not set key");
    }
  }

  async function handleDeleteKey(key: string) {
    try {
      await deleteKey.mutateAsync({ id: group.id, key });
      toast.success(`Removed ${key}`);
    } catch (err) {
      toast.error(isApiError(err) ? err.message : "Could not remove key");
    }
  }

  async function handleRename() {
    const name = nameDraft.trim();
    if (!name || name === group.name) {
      setRenaming(false);
      return;
    }
    try {
      await rename.mutateAsync({ id: group.id, name });
      toast.success("Renamed");
      setRenaming(false);
    } catch (err) {
      toast.error(isApiError(err) ? err.message : "Could not rename");
    }
  }

  return (
    <Card className="bg-card">
      <CardHeader>
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0 flex-1">
            {renaming ? (
              <div className="flex items-center gap-1">
                <Input
                  value={nameDraft}
                  onChange={(e) => setNameDraft(e.target.value)}
                  className="h-7 text-sm"
                  autoFocus
                  onKeyDown={(e) => e.key === "Enter" && handleRename()}
                />
                <Button size="sm" className="h-7" onClick={handleRename} disabled={rename.isPending}>
                  Save
                </Button>
              </div>
            ) : (
              <div className="flex items-center gap-1.5">
                <CardTitle className="truncate">{group.name}</CardTitle>
                <Button
                  variant="ghost"
                  size="icon"
                  className="h-6 w-6 text-muted-foreground"
                  onClick={() => {
                    setNameDraft(group.name);
                    setRenaming(true);
                  }}
                >
                  <Pencil className="h-3 w-3" />
                </Button>
              </div>
            )}
            <CardDescription>{group.scope} scope</CardDescription>
          </div>
          <Button
            variant="ghost"
            size="icon"
            className="h-7 w-7 text-muted-foreground hover:text-destructive"
            onClick={onDelete}
          >
            <Trash2 className="h-3.5 w-3.5" />
          </Button>
        </div>
      </CardHeader>
      <CardContent className="space-y-3">
        {group.keys.length === 0 ? (
          <p className="text-xs text-muted-foreground">No keys yet.</p>
        ) : (
          <div className="divide-y divide-border/60 rounded-md border border-border/60">
            {group.keys.map((k) => (
              <div key={k.key} className="flex items-center gap-2 px-3 py-1.5 text-sm">
                <Lock className="h-3 w-3 text-amber-500" />
                <span className="flex-1 truncate font-mono text-xs">{k.key}</span>
                <Button
                  variant="ghost"
                  size="icon"
                  className="h-6 w-6 text-muted-foreground hover:text-destructive"
                  disabled={deleteKey.isPending}
                  onClick={() => handleDeleteKey(k.key)}
                >
                  <Trash2 className="h-3 w-3" />
                </Button>
              </div>
            ))}
          </div>
        )}

        <div className="grid grid-cols-[1fr_1fr_auto] items-end gap-2">
          <Input
            value={keyName}
            onChange={(e) => setKeyName(e.target.value)}
            placeholder="KEY"
            className="h-8 font-mono text-xs"
          />
          <Input
            value={keyValue}
            onChange={(e) => setKeyValue(e.target.value)}
            type="password"
            placeholder="value"
            className="h-8 font-mono text-xs"
          />
          <Button
            size="sm"
            className="h-8"
            disabled={!keyName.trim() || !keyValue || setKey.isPending}
            onClick={handleSetKey}
          >
            {setKey.isPending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Plus className="h-3.5 w-3.5" />}
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}
