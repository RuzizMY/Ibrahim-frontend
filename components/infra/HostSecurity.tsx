"use client";

// docs/BARE_HOST.md H1 — a node's security checklist: what `host-inspect` found, and the
// hardening items an admin can apply (firewall, fail2ban, automatic updates, SSH lockdown).
//
// The page never offers what the host would refuse: whether hardening is possible comes
// from GET /host/support (the agent's reported capabilities, version, distro and the node
// policy), and each reason it is not is shown with the one thing to do about it. Results
// are reported per item — applied · already · skipped · failed — never as "hardened".

import { useMemo, useState } from "react";
import { Loader2, RefreshCw, ShieldCheck, ShieldOff } from "lucide-react";

import { toast } from "@/components/api/toast";
import { EmptyState, Meta, Notice, Panel, Pill, StatusPill, confirmAction, type Status } from "@/components/ops";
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
import { useCanGovernEgress } from "@/hooks/api/useEgress";
import {
  useHardenHost,
  useHardenRun,
  useHostInspect,
  useHostSupport,
  useNodePolicy,
  useUpdateNodePolicy,
} from "@/hooks/api/useInfra";
import { isApiError } from "@/lib/api";
import { API_BASE } from "@/lib/api/config";
import type {
  FindingState,
  HardenItem,
  HardenItemStatus,
  HostFinding,
  InfraNode,
} from "@/lib/api/endpoints/infra";
import { relativeTime } from "@/lib/infra-format";

const FINDING_TONE: Record<FindingState, { tone: Status; label: string }> = {
  ok: { tone: "ok", label: "ok" },
  attention: { tone: "warn", label: "open" },
  blocked: { tone: "error", label: "blocked" },
  unknown: { tone: "neutral", label: "unknown" },
  not_applicable: { tone: "neutral", label: "n/a" },
};

const RESULT_TONE: Record<HardenItemStatus, Status> = {
  applied: "ok",
  already: "info",
  skipped: "warn",
  failed: "error",
};

/** Items that change how people log in get a typed confirmation, like every other root-level change. */
const TYPED_CONFIRM: HardenItem[] = ["ssh-keys-only", "ufw"];

const actionable = (f: HostFinding) => f.state === "attention";

const parsePorts = (raw: string): number[] | null => {
  const parts = raw
    .split(/[\s,]+/)
    .map((s) => s.trim())
    .filter(Boolean);
  const ports = parts.map(Number);
  if (ports.some((p) => !Number.isInteger(p) || p < 1 || p > 65535)) return null;
  return [...new Set(ports)];
};

export function HostSecurity({ node }: { node: InfraNode }) {
  const supportQuery = useHostSupport(node.id);
  const support = supportQuery.data;
  const inspect = useHostInspect(node.id, Boolean(support?.inspect));
  const isAdmin = useCanGovernEgress();

  const [selected, setSelected] = useState<HardenItem[]>([]);
  const [extraPorts, setExtraPorts] = useState("");
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [typed, setTyped] = useState("");
  const [commandId, setCommandId] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);

  const harden = useHardenHost(node.id);
  const run = useHardenRun(node.id, commandId);
  const running = Boolean(commandId) && !run.data?.done;

  const findings = useMemo(() => inspect.data?.findings ?? [], [inspect.data]);
  const canHarden = Boolean(support?.harden) && isAdmin;
  const recommended = useMemo(
    () => findings.filter((f) => f.recommended && actionable(f)).map((f) => f.item),
    [findings],
  );
  const ports = parsePorts(extraPorts);
  const needsTyping = selected.some((i) => TYPED_CONFIRM.includes(i));

  async function refresh() {
    setRefreshing(true);
    try {
      await inspect.refresh();
    } catch (err) {
      toast.error(isApiError(err) ? err.message : "Could not inspect the host");
    } finally {
      setRefreshing(false);
    }
  }

  function openConfirm(items: HardenItem[]) {
    setSelected(items);
    setTyped("");
    setConfirmOpen(true);
  }

  async function apply() {
    if (ports === null) return;
    try {
      const res = await harden.mutateAsync({
        items: selected,
        ...(selected.includes("ufw") && ports.length ? { extraPorts: ports } : {}),
      });
      setCommandId(res.commandId);
      setConfirmOpen(false);
      toast.success("Hardening sent to the agent");
    } catch (err) {
      toast.error(isApiError(err) ? err.message : "Could not start hardening");
    }
  }

  if (supportQuery.isLoading) {
    return (
      <div className="flex items-center gap-2 p-6 text-[13px] text-muted-foreground">
        <Loader2 className="size-4 animate-spin" /> Checking what this agent can do…
      </div>
    );
  }
  if (support && !support.inspect) {
    return (
      <EmptyState
        icon={<ShieldOff />}
        title="Host security is not available on this node"
        description={support.inspectReason}
      />
    );
  }

  const report = inspect.data?.report;

  return (
    <div className="space-y-3">
      {support?.hardenBlock && <HardenBlockNotice node={node} block={support.hardenBlock} isAdmin={isAdmin} />}
      {support?.harden && !isAdmin && (
        <Notice tone="info">Only a workspace admin can apply hardening. You can read the checklist.</Notice>
      )}

      {commandId && <RunPanel run={run.data} running={running} onDismiss={() => setCommandId(null)} />}

      <Panel
        title="Security checklist"
        icon={<ShieldCheck className="size-4" />}
        meta={
          <div className="flex items-center gap-2">
            {inspect.data && (
              <span className="tabular-nums">read {relativeTime(inspect.data.observedAt)}</span>
            )}
            <Button size="sm" variant="ghost" onClick={() => void refresh()} disabled={refreshing || inspect.isFetching}>
              <RefreshCw className={refreshing || inspect.isFetching ? "size-3.5 animate-spin" : "size-3.5"} />
              Refresh
            </Button>
          </div>
        }
      >
        {inspect.isLoading && (
          <div className="flex items-center gap-2 text-[13px] text-muted-foreground">
            <Loader2 className="size-4 animate-spin" /> Asking the agent to inspect the host…
          </div>
        )}
        {inspect.isError && (
          <Notice tone="error">
            {isApiError(inspect.error) ? inspect.error.message : "Could not inspect the host."}
          </Notice>
        )}
        {report && !report.root && (
          <Notice tone="warn" className="mb-3">
            The agent is not running as root, so UFW and sshd could not be read. Hardening needs root as well.
          </Notice>
        )}
        {findings.length > 0 && (
          <div className="divide-y divide-border">
            {findings.map((f) => (
              <FindingRow
                key={f.item}
                finding={f}
                canApply={canHarden && actionable(f) && !running}
                onApply={() => openConfirm([f.item])}
              />
            ))}
          </div>
        )}
        {findings.length > 0 && canHarden && (
          <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-border pt-3">
            <p className="text-[12px] text-muted-foreground">
              Recommended leaves SSH keys-only out: it changes how people log in, so it is chosen on its own.
            </p>
            <Button
              className="cta"
              size="sm"
              disabled={recommended.length === 0 || running}
              onClick={() => openConfirm(recommended)}
            >
              Apply recommended{recommended.length ? ` (${recommended.length})` : ""}
            </Button>
          </div>
        )}
      </Panel>

      {report && <HostFacts report={report} />}

      <Dialog open={confirmOpen} onOpenChange={setConfirmOpen}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle className="text-foreground">Harden {node.name}</DialogTitle>
          </DialogHeader>
          <div className="space-y-3 text-[13px]">
            <ul className="space-y-2">
              {selected.map((item) => {
                const f = findings.find((x) => x.item === item);
                return (
                  <li key={item} className="rounded-md border border-border bg-muted/40 p-2.5">
                    <p className="font-medium text-foreground">{f?.title ?? item}</p>
                    <p className="text-muted-foreground">{f?.effect}</p>
                  </li>
                );
              })}
            </ul>
            {selected.includes("ufw") && (
              <div className="space-y-1.5">
                <Label htmlFor="extra-ports" className="text-[11px] font-normal text-fg-subtle">
                  Also allow these inbound TCP ports (optional, comma separated)
                </Label>
                <Input
                  id="extra-ports"
                  className="tabular-nums text-xs"
                  placeholder="e.g. 8443, 5432"
                  value={extraPorts}
                  onChange={(e) => setExtraPorts(e.target.value)}
                />
                {ports === null && <p className="text-[11px] text-error">Ports are numbers from 1 to 65535.</p>}
              </div>
            )}
            <p className="text-[12px] text-muted-foreground">
              Runs as root through the agent. Every change goes into a file of Ibrahim’s own and is checked
              before it is loaded; an item that fails is put back and reported.
            </p>
            {needsTyping && (
              <div className="space-y-1.5">
                <Label htmlFor="harden-confirm" className="text-[11px] font-normal text-fg-subtle">
                  Type <span className="tabular-nums text-foreground">{node.name}</span> to confirm
                </Label>
                <Input
                  id="harden-confirm"
                  className="tabular-nums text-xs"
                  value={typed}
                  onChange={(e) => setTyped(e.target.value)}
                  autoComplete="off"
                />
              </div>
            )}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setConfirmOpen(false)}>
              Cancel
            </Button>
            <Button
              disabled={harden.isPending || ports === null || (needsTyping && typed !== node.name)}
              onClick={() => void apply()}
            >
              {harden.isPending && <Loader2 className="size-4 animate-spin" />}
              Apply {selected.length} item{selected.length === 1 ? "" : "s"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

function FindingRow({
  finding,
  canApply,
  onApply,
}: {
  finding: HostFinding;
  canApply: boolean;
  onApply: () => void;
}) {
  const tone = FINDING_TONE[finding.state];
  return (
    <div className="flex items-start gap-3 py-2.5 first:pt-0 last:pb-0">
      <StatusPill status={tone.tone} className="mt-0.5 w-[74px] shrink-0 justify-center">
        {tone.label}
      </StatusPill>
      <div className="min-w-0 flex-1 space-y-0.5">
        <p className="text-[13px] font-medium text-foreground">{finding.title}</p>
        <p className="text-[12px] text-muted-foreground">{finding.detail}</p>
      </div>
      {canApply && (
        <Button size="sm" variant="outline" onClick={onApply}>
          Apply
        </Button>
      )}
    </div>
  );
}

function RunPanel({
  run,
  running,
  onDismiss,
}: {
  run: ReturnType<typeof useHardenRun>["data"];
  running: boolean;
  onDismiss: () => void;
}) {
  return (
    <Panel
      title="Hardening run"
      meta={
        !running && (
          <Button size="sm" variant="ghost" onClick={onDismiss}>
            Dismiss
          </Button>
        )
      }
    >
      {running && (
        <div className="flex items-center gap-2 text-[13px] text-muted-foreground">
          <Loader2 className="size-4 animate-spin" />
          {run?.status === "pending" ? "Waiting for the agent to pick it up…" : "Applying — installing packages can take a few minutes."}
        </div>
      )}
      {run?.done && run.error && (
        <Notice tone="error">
          {run.status === "rejected" ? "The agent refused: " : "The run did not finish: "}
          {run.error}
        </Notice>
      )}
      {run?.report && (
        <div className="space-y-3">
          <div className="divide-y divide-border">
            {run.report.items.map((r) => (
              <div key={r.item} className="flex items-start gap-3 py-2 first:pt-0 last:pb-0">
                <StatusPill status={RESULT_TONE[r.status]} className="mt-0.5 w-[74px] shrink-0 justify-center">
                  {r.status}
                </StatusPill>
                <div className="min-w-0 flex-1">
                  <p className="tabular-nums text-[12px] text-foreground">{r.item}</p>
                  <p className="text-[12px] text-muted-foreground">{r.detail}</p>
                </div>
              </div>
            ))}
          </div>
          {run.report.notes.map((n) => (
            <Notice key={n} tone="info">
              {n}
            </Notice>
          ))}
        </div>
      )}
    </Panel>
  );
}

function HostFacts({ report }: { report: NonNullable<ReturnType<typeof useHostInspect>["data"]>["report"] }) {
  return (
    <div className="grid gap-3 @3xl:grid-cols-2">
      <Panel title="This host">
        <dl className="grid grid-cols-[9rem_1fr] gap-x-3 gap-y-1.5 text-[12px]">
          <dt className="text-muted-foreground">System</dt>
          <dd className="text-foreground">
            {report.distro} {report.distroVersion}{" "}
            {!report.supported && <Pill className="ml-1">not supported for hardening</Pill>}
          </dd>
          <dt className="text-muted-foreground">Listening TCP</dt>
          <dd className="tabular-nums text-foreground">{report.listening.length ? report.listening.join(", ") : "none"}</dd>
          <dt className="text-muted-foreground">SSH port</dt>
          <dd className="tabular-nums text-foreground">
            {report.sshd.installed ? report.sshd.ports.join(", ") || "unknown" : "no SSH server"}
          </dd>
          <dt className="text-muted-foreground">Login users</dt>
          <dd className="text-foreground">{report.loginUsers.join(", ") || "none"}</dd>
          <dt className="text-muted-foreground">Users with an SSH key</dt>
          <dd className="text-foreground">{report.keyUsers.join(", ") || "none"}</dd>
          {report.managed.length > 0 && (
            <>
              <dt className="text-muted-foreground">Files Ibrahim wrote</dt>
              <dd className="space-y-0.5">
                {report.managed.map((m) => (
                  <code key={m} className="block font-mono text-[11px] text-foreground">
                    {m}
                  </code>
                ))}
              </dd>
            </>
          )}
        </dl>
        {!report.supported && report.unsupportedReason && (
          <p className="mt-3 text-[12px] text-muted-foreground">{report.unsupportedReason}</p>
        )}
      </Panel>

      <Panel
        title="Firewall rules (UFW)"
        meta={<Meta parts={[report.ufw.active ? "on" : report.ufw.installed ? "off" : "not installed"]} />}
      >
        {report.ufw.rules.length === 0 ? (
          <p className="text-[12px] text-muted-foreground">
            {report.ufw.active ? "No rules." : "UFW is not filtering anything."}
          </p>
        ) : (
          <pre className="max-h-64 overflow-auto font-mono text-[11px] leading-5 text-foreground">
            {report.ufw.rules.join("\n")}
          </pre>
        )}
        {report.docker && (
          <p className="mt-3 text-[12px] text-muted-foreground">
            Docker is on this host. Ports a container publishes go through Docker’s own iptables rules, which UFW
            does not filter.
          </p>
        )}
        <p className="mt-3 text-[12px] text-muted-foreground">
          The Ibrahim agent connects out to the platform, so a firewall here cannot cut its control channel.
        </p>
      </Panel>
    </div>
  );
}

function HardenBlockNotice({
  node,
  block,
  isAdmin,
}: {
  node: InfraNode;
  block: { code: string; message: string };
  isAdmin: boolean;
}) {
  const policy = useNodePolicy(node.id);
  const update = useUpdateNodePolicy(node.id);

  async function allow() {
    const current = policy.data?.allowedActions ?? [];
    if (
      !(await confirmAction({
        title: `Allow host-harden on ${node.name}?`,
        description:
          "Adds host-harden to this node's command policy, so admins can change this host's firewall, SSH and update settings from here.",
        confirmLabel: "Allow",
        tone: "danger",
      }))
    )
      return;
    try {
      await update.mutateAsync({ allowedActions: [...new Set([...current, "host-harden" as const])] });
      toast.success("host-harden allowed on this node");
    } catch (err) {
      toast.error(isApiError(err) ? err.message : "Could not update the policy");
    }
  }

  if (block.code === "harden_not_enabled") {
    return (
      <Notice tone="info">
        <div className="space-y-2">
          <p>
            You can read this checklist, but applying it needs the host owner’s consent on the host itself.
            Re-run the agent install there with <code className="font-mono">--allow-harden</code>, repeating any other{" "}
            <code className="font-mono">--allow-*</code> flags it already has:
          </p>
          <pre className="overflow-x-auto rounded-md bg-muted/60 p-2 font-mono text-[11px] text-foreground">
            {`sudo ibrahim-agent install --url ${API_BASE} --allow-harden`}
          </pre>
          <p className="text-[12px] text-muted-foreground">
            The host keeps its enrollment; no join token is needed.
          </p>
        </div>
      </Notice>
    );
  }
  if (block.code === "policy") {
    return (
      <Notice tone="info">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <span>The agent allows hardening, but this node’s command policy does not list host-harden yet.</span>
          {isAdmin && (
            <Button size="sm" variant="outline" disabled={update.isPending || !policy.data} onClick={() => void allow()}>
              {update.isPending && <Loader2 className="size-3.5 animate-spin" />}
              Allow host-harden
            </Button>
          )}
        </div>
      </Notice>
    );
  }
  return <Notice tone="warn">{block.message}</Notice>;
}
