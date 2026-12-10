"use client";

// docs/BARE_HOST.md W4 — processes on a host without a pipeline: a command run as a
// systemd unit, as a non-root user (web-<name> unless another is named), restarted if
// it exits. A start command is arbitrary code, so it is DUAL CONTROL: saving writes a
// draft, and a different admin approves exactly what they read — which is what sends it.
// An edit leaves the host on the approved version until it is approved again.
//
// For an app with a pipeline, releases and rollback, deploy it as an Application instead
// (the `script` runtime); this page is for the things that have none.

import { useState } from "react";
import { Cpu, Loader2, Plus, Trash2 } from "lucide-react";

import { toast } from "@/components/api/toast";
import { confirmAction, EmptyState, Notice, Panel, Pill, StatusPill, type Status } from "@/components/ops";
import { WebBlockNotice } from "@/components/infra/NodeWeb";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Sheet, SheetContent, SheetDescription, SheetFooter, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { useCanGovernEgress } from "@/hooks/api/useEgress";
import { useHostProcesses, useHostWeb, useProcessMutations, useWebStatus } from "@/hooks/api/useInfra";
import { isApiError } from "@/lib/api";
import type { HostProcess, InfraNode, ProcessInput } from "@/lib/api/endpoints/infra";
import { useAuthStore } from "@/lib/auth-store";

const errText = (err: unknown, fallback: string) => (isApiError(err) ? err.message : fallback);

function liveTone(active: string | undefined): { tone: Status; label: string } {
  switch (active) {
    case "active":
      return { tone: "ok", label: "running" };
    case "activating":
    case "reloading":
      return { tone: "info", label: "starting" };
    case "failed":
      return { tone: "error", label: "failed" };
    case "inactive":
      return { tone: "neutral", label: "stopped" };
    default:
      return { tone: "neutral", label: "unknown" };
  }
}

export function NodeProcesses({ node }: { node: InfraNode }) {
  const web = useHostWeb(node.id);
  const support = web.data?.support;
  const status = useWebStatus(node.id, Boolean(support?.status));
  const list = useHostProcesses(node.id);
  const m = useProcessMutations(node.id);
  const isAdmin = useCanGovernEgress();
  const me = useAuthStore((st) => st.user?.id);
  const [editing, setEditing] = useState<HostProcess | "new" | null>(null);
  const [reviewing, setReviewing] = useState<HostProcess | null>(null);
  const [deleting, setDeleting] = useState<HostProcess | null>(null);

  const live = new Map((status.data?.report.processes ?? []).map((p) => [p.name, p]));
  const canManage = Boolean(support?.manage);

  async function control(p: HostProcess, op: "start" | "stop" | "restart") {
    const host = node.name;
    const ok =
      op === "stop"
        ? await confirmAction({
            title: `Stop ${p.name} on ${host}?`,
            description: "The process stops and stays stopped until someone starts it again. Anything it serves is unavailable until then.",
            confirmLabel: "Stop",
            tone: "danger",
            typed: p.name,
          })
        : op === "restart"
          ? await confirmAction({
              title: `Restart ${p.name} on ${host}?`,
              description: "The process is stopped and started again, so it is briefly unavailable and in-flight work is interrupted.",
              confirmLabel: "Restart",
              tone: "danger",
            })
          : await confirmAction({
              title: `Start ${p.name} on ${host}?`,
              description: "Runs the approved command as a systemd unit on this host.",
              confirmLabel: "Start",
            });
    if (!ok) return;
    try {
      const res = await m.control.mutateAsync({ pid: p.id, op });
      if (op !== "stop" && res.state?.active !== "active") toast.error(`${p.name} did not stay running${res.log.length ? `: ${res.log.at(-1)}` : ""}`);
      else toast.success(`${p.name} ${op === "stop" ? "stopped" : op === "start" ? "started" : "restarted"}`);
    } catch (err) {
      toast.error(errText(err, `Could not ${op} ${p.name}`));
    }
  }

  async function apply(p: HostProcess) {
    if (
      !(await confirmAction({
        title: `Apply ${p.name} on ${node.name}?`,
        description: "Sends the approved definition to the host as its systemd unit, replacing the one the host has now.",
        confirmLabel: "Apply",
      }))
    )
      return;
    try {
      const res = await m.apply.mutateAsync(p.id);
      if (res.status === "applied") toast.success(`${p.name} applied`);
      else toast.info(res.lastError ?? "Sent");
    } catch (err) {
      toast.error(errText(err, "Could not apply"));
    }
  }

  if (support && !support.status) {
    return <EmptyState icon={<Cpu />} title="Processes are not available on this node" description={support.statusReason} />;
  }
  const items = list.data?.items ?? [];

  return (
    <div className="space-y-3">
      {support?.manageBlock && <WebBlockNotice node={node} support={support} />}
      <Panel
        title="Processes"
        meta={
          canManage && (
            <Button size="sm" className="cta" onClick={() => setEditing("new")}>
              <Plus className="size-3.5" /> Add process
            </Button>
          )
        }
      >
        <p className="mb-3 text-[12px] text-muted-foreground">
          Long-running commands kept up by systemd, each as its own non-root user. A command is code, so a second admin
          approves exactly what was written before it reaches the host. Apps with a pipeline belong in Applications.
        </p>
        {items.length === 0 ? (
          <p className="text-[13px] text-muted-foreground">No processes.</p>
        ) : (
          <div className="divide-y divide-border">
            {items.map((p) => {
              const l = live.get(p.name);
              const t = p.status === "draft" ? { tone: "neutral" as Status, label: "draft" } : liveTone(l?.active);
              const waiting = !p.approved;
              return (
                <div key={p.id} className="flex flex-wrap items-start gap-3 py-2.5 first:pt-0 last:pb-0">
                  <StatusPill status={t.tone} className="mt-0.5 w-[74px] shrink-0 justify-center">
                    {t.label}
                  </StatusPill>
                  <div className="min-w-0 flex-1 space-y-0.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-[13px] font-medium text-foreground">{p.name}</span>
                      <Pill>{p.user}</Pill>
                      {waiting && <Pill>{p.appliedAt ? "edited — needs approval" : "needs approval"}</Pill>}
                    </div>
                    <code className="block truncate font-mono text-[11px] text-foreground">{p.command}</code>
                    <p className="text-[12px] text-muted-foreground">
                      in {p.cwd}
                      {Object.keys(p.env).length ? ` · ${Object.keys(p.env).length} variable${Object.keys(p.env).length === 1 ? "" : "s"}` : ""}
                    </p>
                    {p.lastError && <pre className="whitespace-pre-wrap text-[11px] text-error">{p.lastError}</pre>}
                  </div>
                  {canManage && (
                    <div className="flex flex-wrap gap-1.5">
                      {waiting && isAdmin && p.editedBy !== me && (
                        <Button size="sm" className="cta" onClick={() => setReviewing(p)}>
                          Review
                        </Button>
                      )}
                      {p.approved && p.status !== "applied" && (
                        <Button size="sm" variant="outline" disabled={m.apply.isPending} onClick={() => void apply(p)}>
                          Apply again
                        </Button>
                      )}
                      {p.appliedAt && (
                        <>
                          {l?.active === "active" ? (
                            <>
                              <Button size="sm" variant="outline" disabled={m.control.isPending} onClick={() => void control(p, "restart")}>
                                Restart
                              </Button>
                              <Button size="sm" variant="ghost" disabled={m.control.isPending} onClick={() => void control(p, "stop")}>
                                Stop
                              </Button>
                            </>
                          ) : (
                            <Button size="sm" variant="outline" disabled={m.control.isPending} onClick={() => void control(p, "start")}>
                              Start
                            </Button>
                          )}
                        </>
                      )}
                      <Button size="sm" variant="outline" onClick={() => setEditing(p)}>
                        Edit
                      </Button>
                      <Button size="icon" variant="ghost" aria-label={`Remove ${p.name}`} onClick={() => setDeleting(p)}>
                        <Trash2 className="size-3.5" />
                      </Button>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </Panel>

      {editing && <ProcessSheet node={node} proc={editing === "new" ? null : editing} onClose={() => setEditing(null)} />}
      {reviewing && <ReviewDialog node={node} proc={reviewing} onClose={() => setReviewing(null)} />}
      {deleting && <DeleteDialog node={node} proc={deleting} onClose={() => setDeleting(null)} />}
    </div>
  );
}

function ProcessSheet({ node, proc, onClose }: { node: InfraNode; proc: HostProcess | null; onClose: () => void }) {
  const m = useProcessMutations(node.id);
  const [name, setName] = useState(proc?.name ?? "");
  const [user, setUser] = useState(proc?.userSet ? proc.user : "");
  const [cwd, setCwd] = useState(proc?.cwd ?? "");
  const [command, setCommand] = useState(proc?.command ?? "");
  const [env, setEnv] = useState(
    Object.entries(proc?.env ?? {})
      .map(([k, v]) => `${k}=${v}`)
      .join("\n"),
  );
  const [error, setError] = useState<string | null>(null);
  const saving = m.create.isPending || m.update.isPending;

  function parseEnv(): Record<string, string> | null {
    const out: Record<string, string> = {};
    for (const line of env.split("\n").map((l) => l.trim()).filter(Boolean)) {
      const i = line.indexOf("=");
      if (i < 1) return null;
      out[line.slice(0, i).trim()] = line.slice(i + 1);
    }
    return out;
  }

  async function save() {
    setError(null);
    const parsed = parseEnv();
    if (!parsed) {
      setError("Environment lines are KEY=value.");
      return;
    }
    const body: ProcessInput = { cwd: cwd.trim(), command, env: parsed, ...(user.trim() ? { user: user.trim() } : {}) };
    try {
      if (proc) await m.update.mutateAsync({ pid: proc.id, body });
      else await m.create.mutateAsync({ ...body, name: name.trim() });
      toast.success("Saved — a second admin must approve it before it reaches the host");
      onClose();
    } catch (err) {
      setError(errText(err, "Could not save"));
    }
  }

  return (
    <Sheet open onOpenChange={(o) => !o && onClose()}>
      <SheetContent side="right" className="w-full gap-0 p-0 data-[side=right]:sm:max-w-lg">
        <SheetHeader className="border-b border-border py-4 pl-4 pr-12">
          <SheetTitle>{proc ? `Edit ${proc.name}` : "Add a process"}</SheetTitle>
          <SheetDescription>
            Saving does not change the host. A different admin reviews exactly this and approves it; that is what
            applies it{proc?.appliedAt ? ", and until then the approved version keeps running" : ""}.
          </SheetDescription>
        </SheetHeader>
        <div className="flex-1 space-y-4 overflow-y-auto p-4 text-[13px]">
          {!proc && (
            <div className="space-y-1.5">
              <Label className="text-[12px] font-medium">Name</Label>
              <Input value={name} onChange={(e) => setName(e.target.value.toLowerCase())} placeholder="api" />
              <p className="text-[11px] text-muted-foreground">Lowercase, digits and -, up to 28. The unit is ibrahim-proc-&lt;name&gt;.</p>
            </div>
          )}
          <div className="space-y-1.5">
            <Label className="text-[12px] font-medium">Folder</Label>
            <Input className="font-mono text-xs" value={cwd} onChange={(e) => setCwd(e.target.value)} placeholder="/srv/www/api" />
            <p className="text-[11px] text-muted-foreground">Under /srv/www, /var/www or /srv/ibrahim. Created if missing.</p>
          </div>
          <div className="space-y-1.5">
            <Label className="text-[12px] font-medium">Command</Label>
            <textarea
              className="min-h-[96px] w-full rounded-md border border-border bg-transparent p-2.5 font-mono text-[12px] outline-none focus-visible:border-border-strong"
              spellCheck={false}
              value={command}
              onChange={(e) => setCommand(e.target.value)}
              placeholder={"node server.js\n# or: java -jar app.jar"}
            />
          </div>
          <div className="space-y-1.5">
            <Label className="text-[12px] font-medium">Run as (optional)</Label>
            <Input value={user} onChange={(e) => setUser(e.target.value)} placeholder={`web-${name || proc?.name || "<name>"}`} />
            <p className="text-[11px] text-muted-foreground">Empty creates web-&lt;name&gt;. Never root.</p>
          </div>
          <div className="space-y-1.5">
            <Label className="text-[12px] font-medium">Environment</Label>
            <textarea
              className="min-h-[72px] w-full rounded-md border border-border bg-transparent p-2.5 font-mono text-[12px] outline-none focus-visible:border-border-strong"
              spellCheck={false}
              value={env}
              onChange={(e) => setEnv(e.target.value)}
              placeholder={"PORT=4100\nNODE_ENV=production"}
            />
            <Notice tone="warn">Values are stored and shown in the clear — do not put secrets here.</Notice>
          </div>
          {error && <Notice tone="error">{error}</Notice>}
        </div>
        <SheetFooter className="flex-row justify-end gap-2 border-t border-border p-4">
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button onClick={() => void save()} disabled={saving}>
            {saving && <Loader2 className="size-4 animate-spin" />}
            Save for approval
          </Button>
        </SheetFooter>
      </SheetContent>
    </Sheet>
  );
}

function ReviewDialog({ node, proc, onClose }: { node: InfraNode; proc: HostProcess; onClose: () => void }) {
  const m = useProcessMutations(node.id);
  const [error, setError] = useState<string | null>(null);
  async function approve() {
    setError(null);
    try {
      const res = await m.approve.mutateAsync({ pid: proc.id, hash: proc.hash });
      if (res.status === "applied") toast.success(`${proc.name} approved and running`);
      else toast.info(res.lastError ?? "Approved");
      onClose();
    } catch (err) {
      setError(errText(err, "Could not approve"));
    }
  }
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle className="text-foreground">Approve {proc.name}</DialogTitle>
        </DialogHeader>
        <div className="space-y-3 text-[13px]">
          <p className="text-muted-foreground">
            This runs on {node.name} as <span className="text-foreground">{proc.user}</span> in{" "}
            <code className="font-mono text-[12px] text-foreground">{proc.cwd}</code>, and is restarted if it exits.
            Approving applies exactly this.
          </p>
          <pre className="max-h-64 overflow-auto rounded-md bg-muted/60 p-2.5 font-mono text-[12px] text-foreground">{proc.command}</pre>
          {Object.keys(proc.env).length > 0 && (
            <pre className="max-h-40 overflow-auto rounded-md bg-muted/60 p-2.5 font-mono text-[12px] text-foreground">
              {Object.entries(proc.env)
                .map(([k, v]) => `${k}=${v}`)
                .join("\n")}
            </pre>
          )}
          {error && <Notice tone="error">{error}</Notice>}
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button disabled={m.approve.isPending} onClick={() => void approve()}>
            {m.approve.isPending && <Loader2 className="size-4 animate-spin" />}
            Approve and apply
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function DeleteDialog({ node, proc, onClose }: { node: InfraNode; proc: HostProcess; onClose: () => void }) {
  const m = useProcessMutations(node.id);
  const [typed, setTyped] = useState("");
  async function remove() {
    try {
      await m.remove.mutateAsync(proc.id);
      toast.success(`${proc.name} removed`);
      onClose();
    } catch (err) {
      toast.error(errText(err, "Could not remove"));
    }
  }
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="text-foreground">Remove {proc.name}</DialogTitle>
        </DialogHeader>
        <div className="space-y-3 text-[13px]">
          <p className="text-muted-foreground">The process is stopped and its unit deleted. Its folder and user are kept.</p>
          <div className="space-y-1.5">
            <Label htmlFor="proc-confirm" className="text-[11px] font-normal text-fg-subtle">
              Type <span className="tabular-nums text-foreground">{proc.name}</span> to confirm
            </Label>
            <Input id="proc-confirm" value={typed} onChange={(e) => setTyped(e.target.value)} autoComplete="off" />
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button
            className="bg-error text-background hover:bg-error/90"
            disabled={typed !== proc.name || m.remove.isPending}
            onClick={() => void remove()}
          >
            Remove
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
