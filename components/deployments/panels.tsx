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
  Globe,
  KeySquare,
  Layers,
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
  Terminal,
  TrainFront,
  Trash2,
  Triangle,
  Variable,
  type LucideIcon,
} from "lucide-react";
import {
  ChoiceGrid,
  ChoiceTile,
  FilterChips,
  Frame,
  GlowCard,
  LiveIndicator,
  Meta,
  Pill,
  StatusPill,
  type Status,
  confirmAction,
} from "@/components/ops";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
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
import { ClusterSetupChip } from "@/components/k8s/ClusterSetupChip";
import { CopyBlock } from "@/components/telemetry/CopyBlock";
import { bootstrapScript, isValidNamespace, isValidServer, type BootstrapBinding } from "@/lib/k8s-bootstrap";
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
  useDeleteDeployTarget,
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
  useUpdateDeployTarget,
  useUpsertEnvVars,
} from "@/hooks/api/useDeployments";
import { useInfraNodes } from "@/hooks/api/useInfra";
import { useWorkspaceSlug } from "@/lib/auth-store";
import { cn } from "@/lib/utils";

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

type TabKey = "deployments" | "services" | "targets" | "secrets";

const SCOPES = ["workspace", "project", "service"] as const;
type SecretScope = (typeof SCOPES)[number];

const STATUS_TONE: Record<DeploymentStatus, Status> = {
  pending: "warn",
  in_progress: "deploy",
  healthy: "ok",
  unhealthy: "error",
  rolled_back: "warn",
  failed: "error",
};

/** Form label / hint / table-head classes (STYLING.md §3.2, §5.7). */
const lbl = "text-[11px] font-normal text-fg-subtle";

const entryAddressOf = (t: DeployTarget): string => {
  const v = (t.config as Record<string, unknown> | null)?.entryAddress;
  return typeof v === "string" ? v : "";
};
const hint = "text-[11px] text-fg-subtle";
const th = "h-8 px-3 text-[11px] font-normal text-fg-subtle sm:px-4";
const td = "px-3 sm:px-4";

const ENVIRONMENTS: Environment[] = ["dev", "staging", "production"];
const DEPLOYMENT_STATUSES: DeploymentStatus[] = [
  "pending",
  "in_progress",
  "healthy",
  "unhealthy",
  "rolled_back",
  "failed",
];
const TARGET_TYPES: TargetType[] = [
  "kubernetes",
  "docker_swarm",
  "ssh",
  "vercel",
  "railway",
  "agent",
];

/** The type picker: an icon, and in one line what the target is and needs. */
const TARGET_TYPE_CHOICE: Record<TargetType, { icon: LucideIcon; hint: string }> = {
  kubernetes: { icon: Boxes, hint: "A cluster you already run. Needs a kubeconfig." },
  docker_swarm: { icon: Layers, hint: "A Swarm manager. Needs its host and TLS certificates." },
  ssh: { icon: Terminal, hint: "Any Linux server over SSH. Needs a host and a key." },
  vercel: { icon: Triangle, hint: "A Vercel project. Needs an API token." },
  railway: { icon: TrainFront, hint: "A Railway service. Needs an API token." },
  agent: { icon: ServerCog, hint: "A server already running the Ibrahim agent. No credential." },
};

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
/**
 * Where public traffic reaches a target that has no Ingress to report it: the
 * load balancer in front of the hosts (an AWS ALB's DNS name) or a host's own
 * IP. A domain added to an app on this target gets its DNS record — and with a
 * connected zone, its Cloudflare record — pointed here. Kubernetes sets the same
 * key from Cluster setup → Set address.
 */
const ENTRY_ADDRESS_FIELD = {
  key: "entryAddress",
  label: "Public address",
  placeholder: "optional — load balancer DNS name or IP",
};
/** Types whose domains are pointed by us; Vercel and Railway give their own. */
const ENTRY_ADDRESS_TYPES: ReadonlySet<TargetType> = new Set(["ssh", "agent", "docker_swarm"]);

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
      // §28 CS1 — per target, with the deployment-wide env value as the default.
      // Cluster setup fills it when it installs a controller.
      { key: "ingressClass", label: "Ingress class", placeholder: "blank = the cluster's default" },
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
      ENTRY_ADDRESS_FIELD,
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
      ENTRY_ADDRESS_FIELD,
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
      ENTRY_ADDRESS_FIELD,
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
    return <p className={hint}>Loading nodes…</p>;
  }
  if (nodes.length === 0) {
    return (
      <p className="rounded-md bg-warn/12 px-2.5 py-2 text-xs text-warn">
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

export function LogsDialog({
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
            <ScrollText className="h-4 w-4 text-fg-subtle" />
            Deployment logs
            {connected ? (
              <LiveIndicator status="ok" label="live" />
            ) : (
              <StatusPill status="warn">connecting</StatusPill>
            )}
          </DialogTitle>
        </DialogHeader>
        <div
          ref={scrollRef}
          className="h-80 overflow-auto rounded-md border border-border bg-elev-2 p-3 font-mono text-[11px] leading-5 text-muted-foreground"
        >
          {lines.length === 0 ? (
            <p className="text-fg-subtle">Waiting for output…</p>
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
export function AgentScriptApproval({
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
    if (
      !(await confirmAction({
        title: `Approve the deploy script of ${service.name} on ${target.name}?`,
        description:
          "Deploys of this service will run this script on the host as an approved run-script, with no second approver asked. Editing the script revokes the approval.",
        confirmLabel: "Approve script",
        tone: "danger",
        typed: service.name,
      }))
    )
      return;
    try {
      await approve.mutateAsync({ id: target.id, serviceId: service.id });
      toast.success("Deploy script approved");
    } catch (err) {
      toast.error(isApiError(err) ? err.message : "Could not approve the script");
    }
  };

  return (
    <div className="space-y-2 rounded-lg border border-border bg-elev-2 p-3">
      <div className="flex items-center justify-between gap-2 text-xs">
        <span className="text-fg-subtle">Deploy script</span>
        {approval === null ? (
          <StatusPill status="warn">not approved</StatusPill>
        ) : stale ? (
          <StatusPill status="warn">changed since approval</StatusPill>
        ) : (
          <StatusPill status="ok">approved</StatusPill>
        )}
      </div>
      <p className={hint}>
        {approval === null
          ? "Only needed if this node's policy requires a second approver for run-script."
          : `Approved ${new Date(approval.approvedAt).toLocaleString()}${
              hash === null ? " (hash not verified in this browser)" : ""
            }.`}
      </p>
      <Button variant="outline" size="xs" disabled={approve.isPending || !target} onClick={run}>
        {approval === null ? "Approve script" : "Re-approve"}
      </Button>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Targets tab
// ---------------------------------------------------------------------------

/**
 * §28 CS5 — "Generate setup script". Ibrahim cannot reach a cluster it holds no
 * kubeconfig for, so this prints a script to run where kubectl already works.
 * The script carries no secret: it makes a ServiceAccount token on the cluster
 * and prints a kubeconfig to paste into the box below.
 */
function BootstrapScriptSection({
  open,
  onToggle,
  binding,
  onBinding,
  server,
  onServer,
  namespace,
}: {
  open: boolean;
  onToggle: () => void;
  binding: BootstrapBinding;
  onBinding: (b: BootstrapBinding) => void;
  server: string;
  onServer: (s: string) => void;
  namespace: string;
}) {
  const valid = isValidNamespace(namespace) && isValidServer(server.trim());
  return (
    <div className="rounded-lg border border-border bg-elev-2 p-3">
      <div className="flex items-center justify-between gap-3">
        <div className="min-w-0">
          <p className="text-xs text-foreground">No kubeconfig yet?</p>
          <p className="mt-0.5 text-[11px] text-fg-subtle">
            Generate a script that creates a service account on the cluster and prints one.
          </p>
        </div>
        <Button variant="outline" size="xs" onClick={onToggle}>
          {open ? "Hide" : "Generate setup script"}
        </Button>
      </div>
      {open && (
        <div className="mt-3 space-y-3">
          <div className="grid gap-2 sm:grid-cols-2">
            {(
              [
                ["cluster-admin", "Full setup", "Cluster admin. Needed for Ibrahim to install the ingress controller and HTTPS for you."],
                ["namespace", "Deploys only", `Edit rights on the ${namespace} namespace and nothing else. The setup fixes will show as unavailable.`],
              ] as const
            ).map(([value, title, text]) => (
              <button
                key={value}
                type="button"
                aria-pressed={binding === value}
                onClick={() => onBinding(value)}
                className={cn(
                  "rounded-lg border px-3 py-2 text-left transition-colors",
                  binding === value ? "border-border-strong bg-elev-3" : "border-border hover:border-border-strong",
                )}
              >
                <p className="text-xs text-foreground">{title}</p>
                <p className="mt-0.5 text-[11px] text-muted-foreground">{text}</p>
              </button>
            ))}
          </div>
          <div className="space-y-1.5">
            <label className={lbl}>API server address (optional)</label>
            <Input
              value={server}
              onChange={(e) => onServer(e.target.value)}
              placeholder="https://203.0.113.10:6443 — blank uses the address kubectl uses there"
              aria-invalid={!isValidServer(server.trim())}
            />
            <p className="text-[11px] text-fg-subtle">
              Set it when the control plane talks to itself on a private address Ibrahim cannot reach.
            </p>
          </div>
          {valid ? (
            <CopyBlock
              label="Run on the control plane, then paste what it prints below"
              text={bootstrapScript({ binding, namespace, server: server.trim() })}
              className="max-h-64"
            />
          ) : (
            <p className="text-[11px] text-error">
              {isValidNamespace(namespace)
                ? "The server address must start with https://"
                : "Enter a valid namespace above first."}
            </p>
          )}
        </div>
      )}
    </div>
  );
}

export function TargetsTab() {
  const workspace = useWorkspaceSlug();
  const query = useDeployTargets();
  const test = useTestDeployTarget();
  const setDefault = useSetDefaultTarget();
  const createTarget = useCreateDeployTarget();
  const deleteTarget = useDeleteDeployTarget();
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
  // §28 CS5 — the first kubeconfig is the one thing that cannot be a Fix
  const [scriptOpen, setScriptOpen] = useState(false);
  const [scriptBinding, setScriptBinding] = useState<BootstrapBinding>("cluster-admin");
  const [scriptServer, setScriptServer] = useState("");

  // the public address of a target that already exists
  const updateTarget = useUpdateDeployTarget();
  const [addressTarget, setAddressTarget] = useState<DeployTarget | null>(null);
  const [addressValue, setAddressValue] = useState("");

  const fields = TARGET_FIELDS[tType];
  const missingRequired = fields.config.some((f) => f.required && !(tConfig[f.key] ?? "").trim());

  function openAddress(t: DeployTarget) {
    setAddressTarget(t);
    setAddressValue(entryAddressOf(t));
  }

  async function handleSaveAddress() {
    if (!addressTarget) return;
    const value = addressValue.trim().toLowerCase().replace(/\.$/, "");
    // the server replaces config whole, so carry every other key across
    const { entryAddress: _old, ...rest } = (addressTarget.config ?? {}) as Record<string, unknown>;
    try {
      await updateTarget.mutateAsync({ id: addressTarget.id, config: value ? { ...rest, entryAddress: value } : rest });
      toast.success(
        value
          ? `Domains on ${addressTarget.name} now point at ${value}. Existing ones are updated on their next check.`
          : `Cleared the public address of ${addressTarget.name}`,
      );
      setAddressTarget(null);
    } catch (err) {
      toast.error(isApiError(err) ? err.message : "Could not save the address");
    }
  }

  async function handleSetDefault(t: DeployTarget) {
    try {
      await setDefault.mutateAsync(t.id);
      toast.success(`New applications now deploy to ${t.name}`);
    } catch (err) {
      toast.error(isApiError(err) ? err.message : "Could not set the default");
    }
  }

  async function handleDelete(t: DeployTarget) {
    if (
      !(await confirmAction({
        title: `Delete deploy target "${t.name}"?`,
        description: "Its stored credential is removed too. Nothing already running there is touched.",
        confirmLabel: "Delete target",
        tone: "danger",
        typed: t.name,
      }))
    )
      return;
    try {
      await deleteTarget.mutateAsync(t.id);
      toast.success(`Deleted ${t.name}`);
    } catch (err) {
      // 409 target_in_use — the message names what still points at it
      toast.error(isApiError(err) ? err.message : "Could not delete the target");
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
      <Frame
        crumbs={[workspace, "settings", "Deploy targets"]}
        right={
          <>
            {targets.length > 0 && (
              <span className="tabular-nums text-[11px] text-fg-subtle">
                {targets.length} {targets.length === 1 ? "target" : "targets"}
              </span>
            )}
            <Button size="xs" onClick={() => setNewOpen(true)}>
              <Plus className="h-3 w-3" />
              New target
            </Button>
          </>
        }
        bodyClassName="space-y-0 p-0 sm:p-0"
      >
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
          <Table className="text-xs">
            <TableHeader>
              <TableRow className="border-b border-border hover:bg-transparent">
                <TableHead className={th}>name</TableHead>
                <TableHead className={th}>type</TableHead>
                <TableHead className={th}>canary routing</TableHead>
                <TableHead className={cn(th, "text-right")}>created</TableHead>
                <TableHead className={cn(th, "text-right")}>actions</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {targets.map((t: DeployTarget) => (
                <TableRow key={t.id} className="border-b border-border last:border-b-0 hover:bg-elev-3">
                  <TableCell className={cn(td, "text-foreground")}>
                    <span className="flex items-center gap-2">
                      {t.name}
                      {t.isDefault && <StatusPill status="ok">default</StatusPill>}
                      {/* §28 — what still stands between this target and a working deploy */}
                      {t.type === "kubernetes" && <ClusterSetupChip targetId={t.id} targetName={t.name} />}
                    </span>
                    {ENTRY_ADDRESS_TYPES.has(t.type) && entryAddressOf(t) && (
                      <span className="block truncate text-[11px] text-fg-subtle">domains → {entryAddressOf(t)}</span>
                    )}
                  </TableCell>
                  <TableCell className={td}>
                    <Pill className="text-[11px]">{TARGET_TYPE_LABEL[t.type] ?? t.type.replace("_", " ")}</Pill>
                  </TableCell>
                  <TableCell className={cn(td, "text-muted-foreground")}>
                    {/* PLAN_11 R3 §27 — probed on Test, so the canary UI never
                        has to imply a weight this target is not honouring */}
                    {routingLabel(t)}
                  </TableCell>
                  <TableCell className={cn(td, "text-right tabular-nums text-[11px] text-fg-subtle")}>
                    {relativeTime(t.createdAt)}
                  </TableCell>
                  <TableCell className={td}>
                    <div className="flex justify-end gap-1">
                      {/* where an application goes when it named no target —
                          asked once per workspace instead of once per app */}
                      {!t.isDefault && (
                        <Button
                          variant="ghost"
                          size="xs"
                          disabled={setDefault.isPending}
                          onClick={() => handleSetDefault(t)}
                        >
                          <Star className="h-3.5 w-3.5" />
                          Make default
                        </Button>
                      )}
                      {ENTRY_ADDRESS_TYPES.has(t.type) && (
                        <Button variant="ghost" size="xs" onClick={() => openAddress(t)}>
                          <Globe className="h-3.5 w-3.5" />
                          Public address
                        </Button>
                      )}
                      <Button
                        variant="ghost"
                        size="xs"
                        disabled={test.isPending && testingId === t.id}
                        onClick={() => handleTest(t.id)}
                      >
                        <ServerCog className="h-3.5 w-3.5" />
                        Test
                      </Button>
                      <Button
                        variant="ghost"
                        size="icon-xs"
                        aria-label={`Delete ${t.name}`}
                        title="Delete target"
                        className="text-fg-subtle hover:text-error"
                        disabled={deleteTarget.isPending}
                        onClick={() => handleDelete(t)}
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </Button>
                    </div>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </QueryState>
      </Frame>

      {/* New target dialog */}
      <Dialog open={newOpen} onOpenChange={setNewOpen}>
        <DialogContent className="sm:max-w-4xl">
          <DialogHeader>
            <DialogTitle>New deploy target</DialogTitle>
          </DialogHeader>
          <div className="max-h-[70vh] space-y-4 overflow-y-auto pr-1">
            <div className="space-y-1.5">
              <label className={lbl}>Name</label>
              <Input
                value={tName}
                onChange={(e) => setTName(e.target.value)}
                placeholder="prod-cluster"
              />
            </div>
            <div className="space-y-1.5">
              <label className={lbl}>Type</label>
              <ChoiceGrid columns={3} label="Target type">
                {TARGET_TYPES.map((tt) => {
                  const choice = TARGET_TYPE_CHOICE[tt];
                  return (
                    <ChoiceTile
                      key={tt}
                      icon={<choice.icon />}
                      title={<span className="capitalize">{TARGET_TYPE_LABEL[tt] ?? tt.replace("_", " ")}</span>}
                      hint={choice.hint}
                      selected={tType === tt}
                      onSelect={() => {
                        if (tt === tType) return;
                        setTType(tt);
                        // the box below now means something else entirely
                        setTSecret("");
                        setTAltAuth(false);
                      }}
                    />
                  );
                })}
              </ChoiceGrid>
            </div>
            {/* PLAN_11 R4 — what this driver needs to reach anything at all */}
            {fields.config.length > 0 && (
              <div className="grid gap-3 sm:grid-cols-2">
                {fields.config.map((field) => (
                  <div key={field.key} className="space-y-1.5">
                    <label className={lbl}>
                      {field.label}
                      {field.required && <span className="ml-1 text-error">*</span>}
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

            {tType === "kubernetes" && (
              <BootstrapScriptSection
                open={scriptOpen}
                onToggle={() => setScriptOpen(!scriptOpen)}
                binding={scriptBinding}
                onBinding={setScriptBinding}
                server={scriptServer}
                onServer={setScriptServer}
                namespace={(tConfig.namespace ?? "").trim() || "default"}
              />
            )}

            {!fields.noSecret && (
              <div className="space-y-1.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label className={lbl}>
                    {tAltAuth && fields.altSecret ? fields.altSecret.label : fields.secretLabel}
                  </label>
                  {fields.altSecret && (
                    <div className="flex items-center gap-1 rounded-lg border border-border bg-elev-2 p-0.5">
                      {[false, true].map((alt) => (
                        <button
                          key={String(alt)}
                          type="button"
                          onClick={() => {
                            setTAltAuth(alt);
                            setTSecret("");
                          }}
                          className={cn(
                            "rounded-md px-2 py-1 text-xs transition-colors duration-200",
                            tAltAuth === alt ? "bg-elev-3 text-foreground" : "text-fg-subtle hover:text-foreground",
                          )}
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
                  className="max-h-72 field-sizing-fixed overflow-auto font-mono text-xs"
                />
                <p className="flex items-center gap-1 text-[11px] text-fg-subtle">
                  <GitCommitHorizontal className="h-3 w-3" />
                  Stored encrypted; never returned by the API.
                </p>
              </div>
            )}

            {/* swarm's client certificate and key — all three or none */}
            {fields.tls && (
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <label className={lbl}>Client certificate</label>
                  <Textarea
                    value={tTls.cert}
                    rows={4}
                    placeholder="-----BEGIN CERTIFICATE-----"
                    className="field-sizing-fixed font-mono text-xs"
                    onChange={(e) => setTTls({ ...tTls, cert: e.target.value })}
                  />
                </div>
                <div className="space-y-1.5">
                  <label className={lbl}>Client key</label>
                  <Textarea
                    value={tTls.key}
                    rows={4}
                    placeholder="-----BEGIN PRIVATE KEY-----"
                    className="field-sizing-fixed font-mono text-xs"
                    onChange={(e) => setTTls({ ...tTls, key: e.target.value })}
                  />
                </div>
              </div>
            )}

            {fields.hint && <p className={hint}>{fields.hint}</p>}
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

      <Dialog open={addressTarget !== null} onOpenChange={(open) => !open && setAddressTarget(null)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Public address of {addressTarget?.name}</DialogTitle>
          </DialogHeader>
          <div className="space-y-3">
            <p className="text-sm text-muted-foreground">
              Where visitors reach apps on this target: the load balancer in front of it (an AWS ALB&apos;s DNS name)
              or the server&apos;s public IP. Domains added to these apps get their DNS record pointed here, and
              published for you when the zone is in a connected Cloudflare account.
            </p>
            <div className="space-y-1.5">
              <label className={lbl}>Public address</label>
              <Input
                autoFocus
                value={addressValue}
                placeholder="my-alb-123456.ap-southeast-1.elb.amazonaws.com"
                onChange={(e) => setAddressValue(e.target.value)}
                onKeyDown={(e) => e.key === "Enter" && handleSaveAddress()}
              />
            </div>
            <p className={hint}>
              A hostname, or an IP address, without http:// or a port. Routing the hostname to the app (an ALB listener
              rule, an nginx server block) is still done on the load balancer or the host. Leave blank and an environment
              with an AWS load balancer router uses that ALB&apos;s DNS name, read from AWS; otherwise you point DNS
              yourself.
            </p>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setAddressTarget(null)}>
              Cancel
            </Button>
            <Button disabled={updateTarget.isPending} onClick={handleSaveAddress}>
              Save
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
    if (
      !(await confirmAction({
        title: `Delete secret group "${g.name}"?`,
        description: "All of its keys are deleted with it. This cannot be undone.",
        confirmLabel: "Delete group",
        tone: "danger",
        typed: g.name,
      }))
    )
      return;
    try {
      await remove.mutateAsync(g.id);
      toast.success("Group deleted");
    } catch (err) {
      toast.error(isApiError(err) ? err.message : "Failed to delete group");
    }
  }

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between gap-3">
        <span className="tabular-nums text-[11px] text-fg-subtle">
          {groups.length} {groups.length === 1 ? "group" : "groups"}
        </span>
        <Button size="sm" onClick={() => setNewOpen(true)}>
          <Plus className="h-3.5 w-3.5" />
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
        <div className="grid gap-3 sm:grid-cols-2">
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
              <label className={lbl}>Name</label>
              <Input value={gName} onChange={(e) => setGName(e.target.value)} placeholder="shared-db" />
            </div>
            <div className="space-y-1.5">
              <label className={lbl}>Scope</label>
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
                <label className={lbl}>Service</label>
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
                <label className={lbl}>Project ID (optional)</label>
                <Input
                  value={gProjectId}
                  onChange={(e) => setGProjectId(e.target.value)}
                  placeholder="proj_…"
                  className="tabular-nums text-xs"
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
    if (
      !(await confirmAction({
        title: `Delete secret ${key} from "${group.name}"?`,
        description: "The stored value is removed; deploys using this group no longer receive it.",
        confirmLabel: "Delete secret",
        tone: "danger",
      }))
    )
      return;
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
    <GlowCard className="p-4">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0 flex-1">
          {renaming ? (
            <div className="flex items-center gap-1">
              <Input
                value={nameDraft}
                onChange={(e) => setNameDraft(e.target.value)}
                className="h-7 text-xs"
                autoFocus
                onKeyDown={(e) => e.key === "Enter" && handleRename()}
              />
              <Button size="sm" className="h-7" onClick={handleRename} disabled={rename.isPending}>
                Save
              </Button>
            </div>
          ) : (
            <div className="flex items-center gap-1.5">
              <p className="truncate text-[13px] font-medium text-foreground">{group.name}</p>
              <Button
                variant="ghost"
                size="icon"
                className="h-6 w-6 text-fg-subtle"
                onClick={() => {
                  setNameDraft(group.name);
                  setRenaming(true);
                }}
              >
                <Pencil className="h-3 w-3" />
              </Button>
            </div>
          )}
          <Meta parts={[`${group.scope} scope`, `${group.keys.length} ${group.keys.length === 1 ? "key" : "keys"}`]} />
        </div>
        <Button
          variant="ghost"
          size="icon"
          className="h-7 w-7 text-fg-subtle hover:text-error"
          onClick={onDelete}
        >
          <Trash2 className="h-3.5 w-3.5" />
        </Button>
      </div>
      <div className="mt-3 space-y-3">
        {group.keys.length === 0 ? (
          <p className={hint}>No keys yet.</p>
        ) : (
          <div className="divide-y divide-border rounded-lg border border-border bg-elev-2">
            {group.keys.map((k) => (
              <div key={k.key} className="flex h-8 items-center gap-2 px-3 text-xs transition-colors hover:bg-elev-3">
                <Lock className="h-3 w-3 text-fg-subtle" />
                <span className="flex-1 truncate text-foreground">{k.key}</span>
                <Button
                  variant="ghost"
                  size="icon"
                  className="h-6 w-6 text-fg-subtle hover:text-error"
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
      </div>
    </GlowCard>
  );
}
