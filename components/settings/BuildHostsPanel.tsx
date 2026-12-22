"use client";

// docs/PLATFORM_SETTINGS.md P1 (ibrahim-service) — machines pipeline runs build on.
//
// With no enabled host here, every run builds on the server's own DOCKER_HOST, as before.
// Once one is enabled, each run is placed on ONE host for its whole life (job containers,
// sidecars, the shared workspace and the image build share a daemon): the host a project
// used last time if it has a free run slot, else the next free one. All full = the run
// waits in the queue. The SSH key goes to the vault and is never shown again.

import { useState } from "react";
import Link from "next/link";
import { CheckCircle2, Loader2, Plus, Server, Trash2, XCircle } from "lucide-react";

import { QueryState } from "@/components/api/QueryState";
import { toast } from "@/components/api/toast";
import { EmptyState, Frame, Notice, Pill, StatusPill, confirmAction, type Status } from "@/components/ops";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Sheet, SheetContent, SheetDescription, SheetFooter, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { Textarea } from "@/components/ui/textarea";
import { useBuildHostMutations, useBuildHosts } from "@/hooks/api/usePlatform";
import { isApiError } from "@/lib/api";
import type { BuildHost, BuildHostCheck, BuildHostInput } from "@/lib/api/endpoints/platform";
import { relativeTime } from "@/lib/infra-format";

const errText = (err: unknown, fallback: string) => (isApiError(err) ? err.message : fallback);

const gb = (bytes?: number) => (bytes ? `${(bytes / 1024 ** 3).toFixed(1)} GB` : null);

function hostState(h: BuildHost): { status: Status; label: string } {
  if (!h.enabled) return { status: "neutral", label: "disabled" };
  if (h.draining) return { status: "warn", label: "draining" };
  if (h.lastCheck && !h.lastCheck.ok) return { status: "error", label: "failing" };
  if (h.runsInUse > 0) return { status: "deploy", label: "building" };
  return { status: h.lastCheck ? "ok" : "neutral", label: h.lastCheck ? "ready" : "untested" };
}

function CheckSummary({ check }: { check: BuildHostCheck }) {
  if (!check.ok) {
    return (
      <p className="flex items-start gap-1.5 text-[12px]">
        <XCircle className="mt-0.5 size-3.5 shrink-0 text-error" />
        <span className="text-muted-foreground">
          Could not connect — <span className="text-foreground">{check.error}</span>
        </span>
      </p>
    );
  }
  const facts = [
    check.serverVersion && `Docker ${check.serverVersion}`,
    check.cpus && `${check.cpus} CPUs`,
    gb(check.memoryBytes),
    check.os,
  ].filter(Boolean);
  return (
    <div className="space-y-0.5 text-[12px]">
      <p className="flex items-start gap-1.5">
        <CheckCircle2 className="mt-0.5 size-3.5 shrink-0 text-ok" />
        <span className="text-muted-foreground">{facts.join(" · ")}</span>
      </p>
      {check.buildkitNetwork === false && (
        <p className="flex items-start gap-1.5">
          <XCircle className="mt-0.5 size-3.5 shrink-0 text-error" />
          <span className="text-muted-foreground">The BuildKit network does not exist on this host — builds will fall back to the classic builder.</span>
        </p>
      )}
      {check.buildkitNetwork === true && !check.buildkitContainer && (
        <p className="flex items-start gap-1.5">
          <XCircle className="mt-0.5 size-3.5 shrink-0 text-warn" />
          <span className="text-muted-foreground">No container with the BuildKit address’s name is on that network yet.</span>
        </p>
      )}
    </div>
  );
}

export function BuildHostsPanel() {
  const q = useBuildHosts();
  const m = useBuildHostMutations();
  const [editing, setEditing] = useState<BuildHost | "new" | null>(null);
  const hosts = q.data?.hosts ?? [];
  const short = q.data && q.data.totalRunSlots > q.data.workerConcurrency;

  async function test(h: BuildHost) {
    try {
      const r = await m.test.mutateAsync(h.id);
      if (r.check.ok) toast.success(`${h.name}: connected`);
      else toast.error(`${h.name}: ${r.check.error ?? "could not connect"}`);
    } catch (err) {
      toast.error(errText(err, "Could not test"));
    }
  }

  async function setDraining(h: BuildHost, draining: boolean) {
    if (
      draining &&
      !(await confirmAction({
        title: `Drain ${h.name}?`,
        description: "No new runs start there. Runs already building finish. You can resume it any time.",
        confirmLabel: "Drain",
      }))
    )
      return;
    try {
      await m.update.mutateAsync({ id: h.id, body: { draining } });
      toast.success(draining ? `${h.name} is draining` : `${h.name} takes runs again`);
    } catch (err) {
      toast.error(errText(err, "Could not change it"));
    }
  }

  async function remove(h: BuildHost) {
    if (
      !(await confirmAction({
        title: `Remove ${h.name}?`,
        description: "Ibrahim forgets this host and its SSH key. Nothing on the machine is touched — buildkitd, images and caches stay.",
        confirmLabel: "Remove host",
        tone: "danger",
      }))
    )
      return;
    try {
      await m.remove.mutateAsync(h.id);
      toast.success(`${h.name} removed`);
    } catch (err) {
      toast.error(errText(err, "Could not remove"));
    }
  }

  return (
    <div className="@container w-full space-y-3 p-3 sm:p-4">
      <QueryState isLoading={q.isLoading} isError={q.isError} error={q.error} onRetry={() => q.refetch()}>
        {q.data?.ignoreDb && (
          <Notice tone="warn">
            Break-glass is on (<span className="font-mono">IBRAHIM_IGNORE_DB_SETTINGS</span>): every run builds on the server’s
            DOCKER_HOST and the hosts below are ignored.
          </Notice>
        )}
        {q.data?.fallback.inUse && (
          <Notice tone="info">
            No build host is enabled, so every run builds on this server’s own Docker host
            {q.data.fallback.configured ? ` (${q.data.fallback.machine})` : ""}. Add one here to move builds off it, or to build on
            several machines at once.
          </Notice>
        )}
        {short && q.data && (
          <Notice tone="warn">
            Your hosts can take {q.data.totalRunSlots} runs at once, but each worker drives {q.data.workerConcurrency}. Raise{" "}
            <Link href="/settings?tab=platform-settings" className="underline">
              Runs per worker
            </Link>{" "}
            to {q.data.totalRunSlots} to use them all.
          </Notice>
        )}
        <Frame
          crumbs={["Build hosts"]}
          description="Machines with Docker that pipeline runs build on. Each run stays on one host; a project goes back to the host it used last while that host has a free slot."
          right={
            hosts.length > 0 ? (
              <Button size="sm" className="cta" onClick={() => setEditing("new")}>
                <Plus className="size-3.5" /> Add build host
              </Button>
            ) : undefined
          }
          bodyClassName="space-y-4"
        >
          {hosts.length === 0 ? (
            <EmptyState
              icon={<Server />}
              title="No build hosts yet"
              description="Add a machine with Docker. Ibrahim connects over SSH with a key you give it, and the key stays in the vault."
              action={
                <Button size="sm" className="cta" onClick={() => setEditing("new")}>
                  <Plus className="size-3.5" /> Add build host
                </Button>
              }
            />
          ) : (
            <div className="divide-y divide-border">
              {hosts.map((h) => {
                const state = hostState(h);
                return (
                  <div key={h.id} className="flex flex-wrap items-start gap-3 py-3 first:pt-0 last:pb-0">
                    <StatusPill status={state.status} className="mt-0.5 w-[74px] shrink-0 justify-center">
                      {state.label}
                    </StatusPill>
                    <div className="min-w-0 flex-1 space-y-0.5">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-[13px] font-medium text-foreground">{h.name}</span>
                        <span className="text-[12px] text-muted-foreground tabular-nums">
                          {h.runsInUse} of {h.maxRuns} runs building
                        </span>
                        {h.buildkitAddr ? <Pill>BuildKit</Pill> : <Pill>classic builder</Pill>}
                        {h.dockerHost.startsWith("ssh://") && !h.sshKeySet && <Pill>no key</Pill>}
                      </div>
                      <p className="truncate font-mono text-[11px] text-foreground">
                        {h.dockerHost}
                        {h.buildkitAddr && <span className="text-muted-foreground"> · {h.buildkitAddr}{h.buildkitNetwork ? ` on ${h.buildkitNetwork}` : ""}</span>}
                      </p>
                      {h.lastCheck ? (
                        <>
                          <CheckSummary check={h.lastCheck} />
                          <p className="text-[11px] text-fg-subtle">tested {relativeTime(h.lastCheck.at)}</p>
                        </>
                      ) : (
                        <p className="text-[12px] text-muted-foreground">Not tested yet.</p>
                      )}
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      <Button size="sm" variant="outline" disabled={m.test.isPending} onClick={() => void test(h)}>
                        {m.test.isPending && m.test.variables === h.id && <Loader2 className="size-3.5 animate-spin" />}
                        Test
                      </Button>
                      {h.enabled && (
                        <Button size="sm" variant="outline" onClick={() => void setDraining(h, !h.draining)}>
                          {h.draining ? "Resume" : "Drain"}
                        </Button>
                      )}
                      <Button size="sm" variant="outline" onClick={() => setEditing(h)}>
                        Edit
                      </Button>
                      <Button size="icon" variant="ghost" aria-label={`Remove ${h.name}`} onClick={() => void remove(h)}>
                        <Trash2 className="size-3.5" />
                      </Button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </Frame>
      </QueryState>
      {editing && <BuildHostSheet host={editing === "new" ? null : editing} onClose={() => setEditing(null)} />}
    </div>
  );
}

function BuildHostSheet({ host, onClose }: { host: BuildHost | null; onClose: () => void }) {
  const m = useBuildHostMutations();
  const [name, setName] = useState(host?.name ?? "");
  const [dockerHost, setDockerHost] = useState(host?.dockerHost ?? "ssh://ibrahim-build@");
  const [sshKey, setSshKey] = useState("");
  const [passphrase, setPassphrase] = useState("");
  const [maxRuns, setMaxRuns] = useState(String(host?.maxRuns ?? 3));
  const [buildSlots, setBuildSlots] = useState(String(host?.buildSlots ?? 1));
  const [buildkitAddr, setBuildkitAddr] = useState(host?.buildkitAddr ?? "tcp://buildkitd:1234");
  const [buildkitNetwork, setBuildkitNetwork] = useState(host?.buildkitNetwork ?? "ibrahim-build");
  const [buildkitConcurrency, setBuildkitConcurrency] = useState(host?.buildkitConcurrency != null ? String(host.buildkitConcurrency) : "");
  const [enabled, setEnabled] = useState(host?.enabled ?? true);
  const [check, setCheck] = useState<BuildHostCheck | null>(null);
  const [error, setError] = useState<string | null>(null);
  const saving = m.create.isPending || m.update.isPending;
  const isSsh = dockerHost.trim().startsWith("ssh://");

  function body(): BuildHostInput {
    const b: BuildHostInput = {
      name: name.trim(),
      dockerHost: dockerHost.trim(),
      maxRuns: Number(maxRuns) || 1,
      buildSlots: Number(buildSlots) || 0,
      buildkitAddr: buildkitAddr.trim(),
      buildkitNetwork: buildkitNetwork.trim(),
      buildkitConcurrency: buildkitConcurrency.trim() ? Number(buildkitConcurrency) : null,
      enabled,
    };
    if (sshKey.trim()) b.sshPrivateKey = sshKey.trim() + "\n";
    if (passphrase) b.sshPassphrase = passphrase;
    return b;
  }

  async function testDraft() {
    setError(null);
    setCheck(null);
    try {
      const r = await m.testDraft.mutateAsync({ ...body(), ...(host ? { id: host.id } : {}) });
      setCheck(r.check);
    } catch (err) {
      setError(errText(err, "Could not test"));
    }
  }

  async function save() {
    setError(null);
    try {
      if (host) await m.update.mutateAsync({ id: host.id, body: body() });
      else {
        const created = await m.create.mutateAsync(body());
        // a host nobody tested is a build nobody can trust — test it straight away
        void m.test.mutateAsync(created.host.id).catch(() => undefined);
      }
      toast.success(host ? "Build host saved" : "Build host added — testing it now");
      onClose();
    } catch (err) {
      setError(errText(err, "Could not save"));
    }
  }

  const keyMissing = isSsh && !sshKey.trim() && !host?.sshKeySet;

  return (
    <Sheet open onOpenChange={(o) => !o && onClose()}>
      <SheetContent side="right" className="w-full gap-0 p-0 data-[side=right]:sm:max-w-lg">
        <SheetHeader className="border-b border-border py-4 pl-4 pr-12">
          <SheetTitle>{host ? `Edit ${host.name}` : "Add a build host"}</SheetTitle>
          <SheetDescription>A machine with Docker that pipeline runs build on. The SSH key goes to the vault and is never shown again.</SheetDescription>
        </SheetHeader>
        <div className="flex-1 space-y-4 overflow-y-auto p-4 text-[13px]">
          <div className="space-y-1.5">
            <Label className="text-[12px] font-medium">Name</Label>
            <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="build-b" />
          </div>
          <div className="space-y-1.5">
            <Label className="text-[12px] font-medium">Docker address</Label>
            <Input className="font-mono text-xs" value={dockerHost} onChange={(e) => setDockerHost(e.target.value)} placeholder="ssh://ibrahim-build@10.0.1.20" />
            <p className="text-[11px] text-muted-foreground">
              <span className="font-mono">ssh://user@host[:port]</span> — a user in the host’s <span className="font-mono">docker</span> group.
              Plain <span className="font-mono">tcp://</span> has no authentication: use it only on a private network.
            </p>
          </div>
          {isSsh && (
            <>
              <div className="space-y-1.5">
                <Label className="text-[12px] font-medium">SSH private key</Label>
                <Textarea
                  className="min-h-28 font-mono text-[11px]"
                  value={sshKey}
                  onChange={(e) => setSshKey(e.target.value)}
                  placeholder={host?.sshKeySet ? "stored — leave empty to keep" : "-----BEGIN OPENSSH PRIVATE KEY-----"}
                  spellCheck={false}
                  autoComplete="off"
                />
                <p className="text-[11px] text-muted-foreground">Its public half goes in that user’s ~/.ssh/authorized_keys on the host.</p>
              </div>
              <div className="space-y-1.5">
                <Label className="text-[12px] font-medium">Key passphrase (optional)</Label>
                <Input
                  type="password"
                  value={passphrase}
                  onChange={(e) => setPassphrase(e.target.value)}
                  placeholder={host?.sshKeySet ? "stored — leave empty to keep" : ""}
                  autoComplete="new-password"
                />
              </div>
            </>
          )}
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label className="text-[12px] font-medium">Runs at once</Label>
              <Input type="number" min={1} max={50} className="tabular-nums" value={maxRuns} onChange={(e) => setMaxRuns(e.target.value)} />
              <p className="text-[11px] text-muted-foreground">Pipeline runs placed here at the same time. Start near CPUs ÷ 2.</p>
            </div>
            <div className="space-y-1.5">
              <Label className="text-[12px] font-medium">Classic build slots</Label>
              <Input type="number" min={0} max={10} className="tabular-nums" value={buildSlots} onChange={(e) => setBuildSlots(e.target.value)} />
              <p className="text-[11px] text-muted-foreground">Only for builds without BuildKit. Keep 1.</p>
            </div>
          </div>
          <div className="space-y-3 rounded-lg border border-border p-3">
            <p className="text-[12px] font-medium text-foreground">BuildKit on this host</p>
            <div className="space-y-1.5">
              <Label className="text-[12px] font-medium">buildkitd address</Label>
              <Input className="font-mono text-xs" value={buildkitAddr} onChange={(e) => setBuildkitAddr(e.target.value)} placeholder="tcp://buildkitd:1234" />
              <p className="text-[11px] text-muted-foreground">
                As a container on this host reaches it — its container name, not the host’s IP. Empty = classic builder only.
              </p>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label className="text-[12px] font-medium">Docker network</Label>
                <Input className="font-mono text-xs" value={buildkitNetwork} onChange={(e) => setBuildkitNetwork(e.target.value)} placeholder="ibrahim-build" />
              </div>
              <div className="space-y-1.5">
                <Label className="text-[12px] font-medium">Builds at once</Label>
                <Input
                  type="number"
                  min={1}
                  max={50}
                  className="tabular-nums"
                  value={buildkitConcurrency}
                  onChange={(e) => setBuildkitConcurrency(e.target.value)}
                  placeholder="server default"
                />
              </div>
            </div>
          </div>
          <label className="flex items-center gap-2 text-[13px]">
            <input type="checkbox" checked={enabled} onChange={(e) => setEnabled(e.target.checked)} />
            Take pipeline runs
          </label>
          {check && (
            <div className="rounded-lg border border-border p-3">
              <CheckSummary check={check} />
            </div>
          )}
          {error && <Notice tone="error">{error}</Notice>}
        </div>
        <SheetFooter className="flex-row justify-end gap-2 border-t border-border p-4">
          <Button variant="outline" onClick={() => void testDraft()} disabled={m.testDraft.isPending || !name.trim() || !dockerHost.trim() || keyMissing}>
            {m.testDraft.isPending && <Loader2 className="size-4 animate-spin" />}
            Test connection
          </Button>
          <Button onClick={() => void save()} disabled={saving || !name.trim() || !dockerHost.trim() || keyMissing}>
            {saving && <Loader2 className="size-4 animate-spin" />}
            Save
          </Button>
        </SheetFooter>
      </SheetContent>
    </Sheet>
  );
}
