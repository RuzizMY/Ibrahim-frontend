"use client";

// PLAN_7 T6 — "+ Add data". The front door to the telemetry data plane.
//
// PLAN_7 §56's first milestone is a fresh host going from nothing to searchable logs
// in under five minutes without editing a config file. Everything the wizard needs
// already ships: `POST /infra/nodes` mints the one-time join token (T0/§13), the agent
// binds its platform at enrollment and seeds a starting log source (T5), and the log
// read API answers "has anything arrived" (T2). This is the sequencing, not new
// machinery.
//
// Four paths, because they are four genuinely different installs — not four skins:
//   linux       one file + a token, systemd optional
//   docker      one `docker run`, four mounts, each of which does something
//   kubernetes  a Helm DaemonSet whose cluster name must match a registered cluster
//   otlp        no install at all; the app exports straight to ingest
//
// The waiting state is deliberately two-stage. "The agent connected" and "telemetry
// arrived" fail for different reasons — a wrong token never connects, a wrong mount
// connects and ships nothing — and collapsing them into one spinner throws away the
// only signal that tells the two apart.
//
// The three agent paths each offer TWO credentials, because they answer different
// questions:
//
//   one host    `POST /infra/nodes` — the node row exists first, the single-use join
//               token is bound to it, and you name the host yourself. Right for "add
//               this server", wrong for anything you cannot type a name for.
//   fleet       `POST /infra/fleet-tokens` — one reusable credential that mints a node
//               row per registration, named after the host's own `host.name`. This is
//               what makes a baked AMI, a DaemonSet across N nodes and an autoscaling
//               group possible; the join token cannot do it, because it is consumed by
//               the first agent that uses it.
//
// A fleet token is bounded at creation (max hosts, expiry) and revocable, since a
// credential baked into an image outlives whoever baked it.

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import {
  AlertTriangle,
  ArrowLeft,
  Boxes,
  CheckCircle2,
  ChevronRight,
  Circle,
  Container,
  Loader2,
  Radio,
  Layers,
  Server,
  Share2,
} from "lucide-react";

import { toast } from "@/components/api/toast";
import { CopyBlock } from "@/components/telemetry/CopyBlock";
import { DirectOtlpSetup } from "@/components/telemetry/DirectOtlpSetup";
import { Eyebrow, GlowCard, LiveIndicator, Pill, StatusPill } from "@/components/ops";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Separator } from "@/components/ui/separator";
import {
  useCreateFleetToken,
  useCreateInfraNode,
  useFleetTokens,
  useInfraNode,
} from "@/hooks/api/useInfra";
import { useTelemetryArrival } from "@/hooks/api/useTelemetry";
import { isApiError } from "@/lib/api";
import { API_BASE } from "@/lib/api/config";
import { cn } from "@/lib/utils";

type Path = "linux" | "docker" | "kubernetes" | "otlp";

const PATHS: {
  id: Path;
  label: string;
  icon: typeof Server;
  blurb: string;
  signals: string;
}[] = [
  {
    id: "linux",
    label: "Linux server",
    icon: Server,
    blurb: "A VM or bare metal you can SSH into. One file, no dependencies.",
    signals: "CPU · memory · disk · network · /var/log · journald · OTLP",
  },
  {
    id: "docker",
    label: "Docker host",
    icon: Container,
    blurb: "One `docker run`. Discovers every container on the host.",
    signals: "Host metrics · container stats · container logs · OTLP",
  },
  {
    id: "kubernetes",
    label: "Kubernetes",
    icon: Boxes,
    blurb: "A DaemonSet on every node, with pod and namespace enrichment.",
    signals: "Node metrics · pod logs · k8s metadata · OTLP from apps",
  },
  {
    id: "otlp",
    label: "Direct OTLP",
    icon: Share2,
    blurb: "No agent. Your application's OpenTelemetry SDK exports straight here.",
    signals: "Traces · logs · metrics the app emits itself",
  },
];

/** The three paths that put an agent on a host; `otlp` installs nothing. */
const AGENT_PATHS: Path[] = ["linux", "docker", "kubernetes"];

/**
 * What step 2 produced. `environment` and `clusterName` are NOT node columns — the
 * agent reports them at registration (T5 binds them there), so they travel to the host
 * in the install command rather than in the create-node body.
 */
interface Enrollment {
  /** null on the fleet path — no node row exists until a host boots and registers */
  nodeId: string | null;
  /** the fleet token id, so the install step can watch `uses` rise */
  fleetTokenId: string | null;
  joinToken: string;
  environment: string;
  clusterName: string;
}

/** Which credential step 2 mints. Only the three agent paths offer the choice. */
type Mode = "one" | "fleet";

export function AddDataWizard({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const [path, setPath] = useState<Path | null>(null);
  const [enrolled, setEnrolled] = useState<Enrollment | null>(null);

  function reset() {
    setPath(null);
    setEnrolled(null);
  }

  function handleOpenChange(next: boolean) {
    // the join token is shown exactly once; wiping it on close is the same guarantee
    // the enrollment API makes, not a UI convenience
    if (!next) reset();
    onOpenChange(next);
  }

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="max-h-[88vh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <Eyebrow>
            telemetry · {path ? (PATHS.find((p) => p.id === path)?.label ?? path).toLowerCase() : "add data"}
          </Eyebrow>
          <DialogTitle className="flex items-center text-base font-semibold tracking-tight">
            {path && (
              <button
                type="button"
                className="mr-2 inline-flex items-center text-fg-subtle transition-colors hover:text-foreground"
                onClick={reset}
                title="Back"
              >
                <ArrowLeft className="size-4" />
              </button>
            )}
            Add data
          </DialogTitle>
        </DialogHeader>

        {!path && <PathPicker onPick={setPath} />}

        {path === "otlp" && <DirectOtlpSetup />}

        {path && AGENT_PATHS.includes(path) && !enrolled && (
          <EnrollForm path={path} onEnrolled={setEnrolled} />
        )}

        {path && AGENT_PATHS.includes(path) && enrolled && (
          <InstallStep
            path={path}
            enrollment={enrolled}
            onDone={() => handleOpenChange(false)}
          />
        )}
      </DialogContent>
    </Dialog>
  );
}

// ---------------------------------------------------------------------------
// Step 1 — where is the data
// ---------------------------------------------------------------------------

function PathPicker({ onPick }: { onPick: (path: Path) => void }) {
  return (
    <div className="space-y-3">
      <p className="text-[13px] text-muted-foreground">
        Where does the telemetry come from? Every path below ends with logs on{" "}
        <span className="tabular-nums">/logs</span> and metrics on the charts already built for
        them — nothing here creates a second monitoring surface.
      </p>
      <div className="grid gap-3 sm:grid-cols-2">
        {PATHS.map((p) => (
          <GlowCard key={p.id} className="p-0">
            <button
              type="button"
              onClick={() => onPick(p.id)}
              className="group flex w-full flex-col gap-2 p-4 text-left"
            >
              <div className="flex items-center gap-2">
                <p.icon className="size-4 text-fg-subtle transition-colors group-hover:text-primary" />
                <span className="text-[13px] font-medium text-foreground">{p.label}</span>
                <ChevronRight className="ml-auto size-4 text-fg-subtle opacity-0 transition-opacity group-hover:opacity-100" />
              </div>
              <p className="text-xs text-muted-foreground">{p.blurb}</p>
              <p className="tabular-nums text-[11px] text-fg-subtle">{p.signals}</p>
            </button>
          </GlowCard>
        ))}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Step 2 — name the host
// ---------------------------------------------------------------------------

function EnrollForm({
  path,
  onEnrolled,
}: {
  path: Path;
  onEnrolled: (enrollment: Enrollment) => void;
}) {
  const createNode = useCreateInfraNode();
  const createFleet = useCreateFleetToken();
  // Kubernetes defaults to fleet: a DaemonSet is N hosts by definition, and the
  // single-use join token is exactly the thing that made `helm install` a per-node
  // chore. The other two default to one host, which is what most people mean.
  const [mode, setMode] = useState<Mode>(path === "kubernetes" ? "fleet" : "one");
  const [name, setName] = useState("");
  const [environment, setEnvironment] = useState("production");
  const [clusterName, setClusterName] = useState("");
  const [rolesRaw, setRolesRaw] = useState("");
  const [maxHosts, setMaxHosts] = useState("25");
  const [expiresDays, setExpiresDays] = useState("30");
  const pending = createNode.isPending || createFleet.isPending;

  async function submit() {
    const trimmed = name.trim();
    if (!trimmed) {
      toast.error(mode === "fleet" ? "Give the token a name" : "Give the host a name");
      return;
    }
    if (path === "kubernetes" && !clusterName.trim()) {
      toast.error("The cluster name must match the cluster registered under Kubernetes");
      return;
    }
    const roleTags = rolesRaw
      .split(",")
      .map((r) => r.trim())
      .filter(Boolean);
    const env = environment.trim() || "production";
    try {
      if (mode === "fleet") {
        // Blank means unlimited/never, which the API accepts. It is a deliberate
        // choice here rather than the default, because a token with neither bound is
        // a standing enrollment key to the workspace.
        const created = await createFleet.mutateAsync({
          name: trimmed,
          environment: env,
          ...(roleTags.length ? { roleTags } : {}),
          maxUses: maxHosts.trim() ? Number(maxHosts) : null,
          expiresInDays: expiresDays.trim() ? Number(expiresDays) : null,
        });
        onEnrolled({
          nodeId: null,
          fleetTokenId: created.id,
          joinToken: created.token,
          environment: env,
          clusterName: clusterName.trim(),
        });
        return;
      }
      const created = await createNode.mutateAsync({
        name: trimmed,
        ...(roleTags.length ? { roleTags } : {}),
      });
      onEnrolled({
        nodeId: created.id,
        fleetTokenId: null,
        joinToken: created.joinToken,
        environment: env,
        clusterName: clusterName.trim(),
      });
    } catch (err) {
      toast.error(
        isApiError(err)
          ? err.message
          : mode === "fleet"
            ? "Could not create the fleet token"
            : "Could not register the host",
      );
    }
  }

  return (
    <div className="space-y-4">
      <div className="grid gap-3 sm:grid-cols-2">
        <ModeCard
          selected={mode === "one"}
          onSelect={() => setMode("one")}
          icon={Server}
          title="One host"
          detail="You name it. Single-use token, bound to that node row."
        />
        <ModeCard
          selected={mode === "fleet"}
          onSelect={() => setMode("fleet")}
          icon={Layers}
          title="Fleet of hosts"
          detail="One reusable token. Each host arrives as its own node, named after itself."
        />
      </div>

      <div className="space-y-1.5">
        <Label className="text-xs">
          {mode === "fleet"
            ? "Token name"
            : path === "kubernetes"
              ? "Node name in Ibrahim"
              : "Host name"}
        </Label>
        <Input
          value={name}
          placeholder={
            mode === "fleet"
              ? "prod web tier"
              : path === "kubernetes"
                ? "prod-eu-1-node-1"
                : "web-01"
          }
          onChange={(e) => setName(e.target.value)}
        />
        {mode === "fleet" && (
          <p className="text-[11px] text-fg-subtle">
            Labels the credential, not a machine. Each host names itself from its own{" "}
            <span className="tabular-nums">hostname</span>, and a host that loses its state file
            reclaims the row it already had instead of adding a second.
          </p>
        )}
      </div>

      <div className="grid gap-3 sm:grid-cols-2">
        <div className="space-y-1.5">
          <Label className="text-xs">Environment</Label>
          <Input
            value={environment}
            placeholder="production"
            onChange={(e) => setEnvironment(e.target.value)}
          />
          <p className="text-[11px] text-fg-subtle">
            Stamped on every log line and span this host ships.
          </p>
        </div>
        <div className="space-y-1.5">
          <Label className="text-xs">
            Role tags <span className="font-normal text-fg-subtle">(optional)</span>
          </Label>
          <Input
            value={rolesRaw}
            placeholder="web, gpu"
            onChange={(e) => setRolesRaw(e.target.value)}
          />
        </div>
      </div>

      {path === "kubernetes" && (
        <div className="space-y-1.5">
          <Label className="text-xs">Cluster name</Label>
          <Input
            value={clusterName}
            placeholder="prod-eu-1"
            onChange={(e) => setClusterName(e.target.value)}
          />
          <p className="text-[11px] text-fg-subtle">
            Must equal the cluster&apos;s name under Kubernetes → Clusters. It is stamped on
            every record as <span className="tabular-nums">k8s.cluster.name</span>; if it matches no
            registered cluster the telemetry still arrives, it just never joins to a cluster page.
          </p>
        </div>
      )}

      {mode === "fleet" && (
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label className="text-xs">Max hosts</Label>
            <Input
              value={maxHosts}
              inputMode="numeric"
              placeholder="25"
              onChange={(e) => setMaxHosts(e.target.value.replace(/[^0-9]/g, ""))}
            />
          </div>
          <div className="space-y-1.5">
            <Label className="text-xs">Expires in (days)</Label>
            <Input
              value={expiresDays}
              inputMode="numeric"
              placeholder="30"
              onChange={(e) => setExpiresDays(e.target.value.replace(/[^0-9]/g, ""))}
            />
          </div>
        </div>
      )}

      {mode === "fleet" && (!maxHosts.trim() || !expiresDays.trim()) && (
        <p className="flex items-start gap-2 rounded-md bg-warn/12 px-2.5 py-2 text-xs text-warn">
          <AlertTriangle className="mt-px size-3.5 shrink-0" />
          <span>
            Leaving a bound empty is allowed and creates a token with no cap or no expiry. A
            fleet token lives inside an image or a chart values file, so it outlives the person
            who created it — revoke it from Infrastructure when the rollout is done.
          </span>
        </p>
      )}

      {path === "kubernetes" && mode === "one" && (
        <p className="flex items-start gap-2 rounded-md bg-warn/12 px-2.5 py-2 text-xs text-warn">
          <AlertTriangle className="mt-px size-3.5 shrink-0" />
          <span>
            A join token is consumed by the first agent that uses it, so a DaemonSet across{" "}
            <span className="font-medium">N</span> nodes needs N of them. Pick{" "}
            <span className="font-medium">Fleet of hosts</span> above unless this cluster has
            exactly one node.
          </span>
        </p>
      )}

      <DialogFooter>
        <Button onClick={submit} disabled={pending}>
          {pending && <Loader2 className="size-4 animate-spin" />}
          Generate install command
        </Button>
      </DialogFooter>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Step 3 — install, then watch
// ---------------------------------------------------------------------------

function installCommand(path: Path, e: Enrollment): { text: string; copy: string } {
  const { joinToken } = e;
  if (path === "docker") {
    const text = [
      "docker run -d --name ibrahim-agent --restart unless-stopped \\",
      "  --pid host \\",
      `  -e IBRAHIM_URL="${API_BASE}" \\`,
      `  -e IBRAHIM_JOIN_TOKEN="${joinToken}" \\`,
      `  -e IBRAHIM_ENVIRONMENT="${e.environment}" \\`,
      "  -p 127.0.0.1:4317:4317 -p 127.0.0.1:4318:4318 \\",
      "  -v /var/run/docker.sock:/var/run/docker.sock:ro \\",
      "  -v /var/lib/docker/containers:/var/lib/docker/containers:ro \\",
      "  -v /proc:/host/proc:ro \\",
      "  -v ibrahim-agent-state:/var/lib/ibrahim \\",
      "  ghcr.io/ibrahim/agent:latest",
    ].join("\n");
    return { text, copy: text.replace(/ \\\n\s*/g, " ") };
  }
  if (path === "kubernetes") {
    const text = [
      "helm install ibrahim ./deploy/helm/ibrahim-agent \\",
      "  --namespace ibrahim --create-namespace \\",
      `  --set ibrahim.url="${API_BASE}" \\`,
      `  --set ibrahim.joinToken="${joinToken}" \\`,
      `  --set ibrahim.environment="${e.environment}" \\`,
      `  --set ibrahim.clusterName="${e.clusterName}"`,
    ].join("\n");
    return { text, copy: text.replace(/ \\\n\s*/g, " ") };
  }
  const text = [
    "sudo ./ibrahim-agent-linux-amd64 install \\",
    `  --url ${API_BASE} \\`,
    `  --join-token ${joinToken} \\`,
    `  --environment ${e.environment}`,
  ].join("\n");
  return { text, copy: text.replace(/ \\\n\s*/g, " ") };
}

const INSTALL_NOTES: Record<string, string> = {
  linux:
    "Copy the ibrahim-agent binary for the host's architecture to the server (one static file — log collection and OTLP receive are compiled in, so there is no Fluent Bit or OpenTelemetry Collector to install) and run install as root — it enrolls, then registers a systemd service so /proc, the journal and the docker socket are readable. Apps on the host can export OTLP to 127.0.0.1:4318 once it connects. Only outbound HTTPS and WSS are needed — no inbound ports.",
  docker:
    "Each flag earns its place: the two ports publish OTLP receive on this host's loopback only, the socket is for container discovery, /var/lib/docker/containers holds the json-file logs the agent tails, /proc gives real host metrics rather than this container's cgroup, and the named volume keeps the agent's identity — lose it and the host re-enrolls as a new node.",
  kubernetes:
    "The chart owns where the agent runs and what it may read; the plane owns what is collected. A collector change is therefore a version bump the agent picks up on its next heartbeat, not a helm upgrade and a rolling restart.",
};

function InstallStep({
  path,
  enrollment,
  onDone,
}: {
  path: Path;
  enrollment: Enrollment;
  onDone: () => void;
}) {
  const router = useRouter();
  const { nodeId, fleetTokenId, joinToken } = enrollment;
  const fleet = !!fleetTokenId;
  const command = useMemo(() => installCommand(path, enrollment), [path, enrollment]);

  // stage 1: did an agent connect at all.
  //
  // Two different questions, because on the fleet path there is no node row to poll
  // until a host boots. `uses` rising is the exact statement "a host enrolled through
  // this token" — more precise than watching the node list, which a host enrolled some
  // other way would also move.
  const node = useInfraNode(nodeId ?? "", { pollMs: 5_000, enabled: !fleet && !!nodeId });
  const tokens = useFleetTokens({ pollMs: 5_000, enabled: fleet });
  const enrolledCount = fleet
    ? (tokens.data?.items.find((t) => t.id === fleetTokenId)?.uses ?? 0)
    : 0;
  const connected = fleet ? enrolledCount > 0 : !!node.data?.enrolled;

  // stage 2: did anything actually ship. The one-host path scopes to that node, so a
  // busy workspace's other hosts cannot make a broken install look like a working one.
  // The fleet path cannot: the node ids do not exist until the hosts boot. It asks the
  // workspace-wide question instead and says so, rather than inventing a filter that
  // would silently answer about the wrong hosts.
  const arrival = useTelemetryArrival(
    fleet ? [] : [{ field: "nodeId", op: "eq", value: nodeId ?? "" }],
    connected,
  );
  const receiving = arrival.data?.received === true;

  return (
    <div className="space-y-4">
      <p className="text-[13px] text-muted-foreground">
        {fleet ? (
          <>
            Fleet token created. It is shown{" "}
            <span className="font-medium text-foreground">once</span> — put it in the image, the
            chart values or the launch template now. Revoke it from Infrastructure when the
            rollout is done.
          </>
        ) : (
          <>
            Host registered. The{" "}
            <span className="font-medium text-foreground">one-time join token</span> below is shown
            once — it can be rotated from the node&apos;s detail page if it is lost.
          </>
        )}
      </p>

      <CopyBlock text={command.text} copyText={command.copy} label="Run on the host" />
      <p className="text-xs text-muted-foreground">{INSTALL_NOTES[path]}</p>

      <Separator />

      <div className="flex items-center justify-between gap-3 text-xs">
        <span className="font-medium text-foreground">Install progress</span>
        {receiving ? (
          <LiveIndicator label="receiving" />
        ) : connected ? (
          <LiveIndicator status="warn" label="waiting for records" />
        ) : (
          <LiveIndicator status="neutral" label="waiting for agent" />
        )}
      </div>

      <div className="space-y-2">
        <Stage
          done={connected}
          active
          title={
            fleet
              ? connected
                ? `${enrolledCount} host${enrolledCount === 1 ? "" : "s"} enrolled`
                : "Waiting for the first host"
              : connected
                ? "Agent connected"
                : "Waiting for the agent"
          }
          detail={
            connected
              ? fleet
                ? "Each one arrived as its own node, named after its own hostname. The count keeps rising as the rest boot."
                : "It exchanged the join token for a long-lived credential and opened its channel."
              : "On first run the agent generates a keypair, trades this token for a long-lived credential, and connects outbound over WSS."
          }
        />
        <Stage
          done={receiving}
          active={connected}
          title={receiving ? "Receiving telemetry" : "Waiting for the first records"}
          detail={
            receiving
              ? fleet
                ? "Logs are searchable now. This check is workspace-wide, so confirm the host count above matches what you rolled out."
                : "Logs are searchable now. Host metrics are already on the node's charts."
              : connected
                ? "The plane sends a collector config on the next heartbeat; the agent's built-in pipeline starts from it. If this stays empty, the node drawer's Collectors tab reports why."
                : "Starts once the agent is connected."
          }
        />
      </div>

      <DialogFooter>
        <Button variant="outline" onClick={onDone}>
          Close
        </Button>
        <Button
          onClick={() => {
            onDone();
            router.push(
              receiving ? "/logs" : nodeId ? `/infrastructure?node=${nodeId}` : "/infrastructure",
            );
          }}
        >
          {receiving ? "Open Logs" : fleet ? "Open Infrastructure" : "Open the host"}
        </Button>
      </DialogFooter>
    </div>
  );
}

function ModeCard({
  selected,
  onSelect,
  icon: Icon,
  title,
  detail,
}: {
  selected: boolean;
  onSelect: () => void;
  icon: typeof Server;
  title: string;
  detail: string;
}) {
  return (
    <button
      type="button"
      onClick={onSelect}
      aria-pressed={selected}
      className={cn(
        "space-y-1 rounded-lg border p-3.5 text-left transition-colors duration-200",
        selected
          ? "border-border-strong bg-elev-3"
          : "border-border bg-elev-2 hover:border-border-strong",
      )}
    >
      <div className="flex items-center gap-2">
        <Icon className={cn("size-4", selected ? "text-primary" : "text-fg-subtle")} />
        <span className={cn("text-[13px] font-medium", selected ? "text-foreground" : "text-muted-foreground")}>
          {title}
        </span>
      </div>
      <p className="text-xs text-muted-foreground">{detail}</p>
    </button>
  );
}

function Stage({
  done,
  active,
  title,
  detail,
}: {
  done: boolean;
  active: boolean;
  title: string;
  detail: string;
}) {
  return (
    <div className="flex items-start gap-3 rounded-lg border border-border bg-elev-2 p-3.5">
      {done ? (
        <CheckCircle2 className="mt-px size-4 shrink-0 text-ok" />
      ) : active ? (
        <Radio className="mt-px size-4 shrink-0 animate-pulse-dot text-warn" />
      ) : (
        <Circle className="mt-px size-4 shrink-0 text-fg-subtle" />
      )}
      <div className="min-w-0 flex-1 space-y-0.5">
        <p className="text-[13px] font-medium text-foreground">{title}</p>
        <p className="text-xs text-muted-foreground">{detail}</p>
      </div>
      <StatusPill
        status={done ? "ok" : active ? "warn" : "neutral"}
        className="w-[74px] shrink-0 justify-center"
      >
        {done ? "done" : active ? "waiting" : "queued"}
      </StatusPill>
    </div>
  );
}

/** The empty-state hero `/logs` shows when this workspace has never collected anything. */
export function AddDataEmptyState() {
  const [open, setOpen] = useState(false);
  return (
    <div className="relative flex h-full flex-col items-center justify-center overflow-hidden p-4 text-center sm:p-6">
      <div aria-hidden className="grid-backdrop pointer-events-none absolute inset-0" />
      <div className="relative flex flex-col items-center gap-4">
        <Radio className="size-6 text-fg-subtle" />
        <div className="flex flex-col items-center gap-2">
          <Eyebrow>Telemetry</Eyebrow>
          <h2 className="text-2xl font-semibold tracking-tight text-foreground">No telemetry yet</h2>
          <p className="max-w-lg text-[13px] text-muted-foreground">
            This workspace has no collectors. Install one on a Linux host, a Docker host or a
            Kubernetes cluster — or point an application&apos;s OpenTelemetry exporter straight
            here — and its logs become searchable on this page.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button className="cta" onClick={() => setOpen(true)}>Add data</Button>
          <Pill className="tabular-nums text-[11px] text-fg-subtle">under five minutes</Pill>
        </div>
      </div>
      <AddDataWizard open={open} onOpenChange={setOpen} />
    </div>
  );
}
