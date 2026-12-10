"use client";

// docs/BARE_HOST.md BK — backups of this host's databases and site files into the
// workspace's own S3-compatible bucket (Settings → Backups), and restores from them.
//
// The host never holds the storage key: the plane hands the agent presigned part URLs.
// Database dumps use local socket auth, so no database password is stored either. A
// database restore overwrites live data, so a second admin approves it with the name typed
// back; a file restore lands BESIDE the live files and is swapped in as a separate step.

import { useMemo, useState } from "react";
import Link from "next/link";
import { Archive, Bell, Download, Loader2, Play, Plus, Trash2 } from "lucide-react";

import { AlertRuleSheetHost } from "@/components/alerts/AlertRuleLauncher";

import { toast } from "@/components/api/toast";
import { EmptyState, Notice, Panel, Pill, StatusPill, confirmAction, type Status } from "@/components/ops";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Sheet, SheetContent, SheetDescription, SheetFooter, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { useBackupDestinations, useBackupMutations, useNodeBackups } from "@/hooks/api/useBackups";
import { useCanGovernEgress } from "@/hooks/api/useEgress";
import { useNodePolicy, useUpdateNodePolicy } from "@/hooks/api/useInfra";
import { isApiError } from "@/lib/api";
import { API_BASE } from "@/lib/api/config";
import type {
  BackupKind,
  BackupPolicy,
  BackupPolicyInput,
  BackupRestore,
  BackupRun,
  BackupSupport,
} from "@/lib/api/endpoints/backups";
import type { InfraNode } from "@/lib/api/endpoints/infra";
import { useAuthStore } from "@/lib/auth-store";
import { relativeTime } from "@/lib/infra-format";

const errText = (err: unknown, fallback: string) => (isApiError(err) ? err.message : fallback);
const BACKUP_ACTIONS = ["host-backup", "host-restore"];

const KIND_LABEL: Record<BackupKind, string> = { mysql: "MySQL / MariaDB", postgres: "PostgreSQL", files: "Files" };

const SCHEDULES = [
  { value: "15 3 * * *", label: "Every day at 03:15 UTC" },
  { value: "15 */6 * * *", label: "Every 6 hours" },
  { value: "15 3 * * 0", label: "Every Sunday at 03:15 UTC" },
  { value: "custom", label: "Custom (cron, UTC)" },
];

function bytes(n: number | null): string {
  if (n == null) return "—";
  if (n < 1024) return `${n} B`;
  const units = ["KB", "MB", "GB", "TB"];
  let v = n / 1024;
  let i = 0;
  while (v >= 1024 && i < units.length - 1) {
    v /= 1024;
    i++;
  }
  return `${v.toFixed(v >= 10 ? 0 : 1)} ${units[i]}`;
}

function duration(ms: number | null): string {
  if (ms == null) return "—";
  const s = Math.round(ms / 1000);
  return s < 60 ? `${s}s` : `${Math.floor(s / 60)}m ${s % 60}s`;
}

const targetText = (p: { kind: BackupKind; target: { database?: string; paths?: string[] } }) =>
  p.kind === "files" ? (p.target.paths ?? []).join(", ") : (p.target.database ?? "");

const RUN_TONE: Record<BackupRun["status"], Status> = { running: "info", succeeded: "ok", failed: "error", deleted: "neutral" };
const RESTORE_TONE: Record<BackupRestore["status"], Status> = {
  pending_approval: "warn",
  running: "info",
  swapping: "info",
  restored: "ok",
  swapped: "ok",
  failed: "error",
  rejected: "neutral",
};

export function NodeBackups({ node }: { node: InfraNode }) {
  const data = useNodeBackups(node.id);
  const dests = useBackupDestinations();
  const m = useBackupMutations(node.id);
  const isAdmin = useCanGovernEgress();
  const me = useAuthStore((s) => s.user?.id);
  const [editing, setEditing] = useState<BackupPolicy | "new" | null>(null);
  const [deleting, setDeleting] = useState<BackupPolicy | null>(null);
  const [restoring, setRestoring] = useState<BackupRun | null>(null);
  const [deciding, setDeciding] = useState<BackupRestore | null>(null);
  const [swapping, setSwapping] = useState<BackupRestore | null>(null);
  const [alerting, setAlerting] = useState<BackupPolicy | null>(null);

  const support = data.data?.support;
  const policies = data.data?.policies ?? [];
  const runs = data.data?.runs ?? [];
  const restores = data.data?.restores ?? [];
  const destName = useMemo(() => new Map((dests.data?.items ?? []).map((d) => [d.id, d.name])), [dests.data]);
  const policyName = new Map(policies.map((p) => [p.id, p.name]));
  const runById = new Map(runs.map((r) => [r.id, r]));

  async function runNow(p: BackupPolicy) {
    try {
      const run = await m.runNow.mutateAsync(p.id);
      if (run.status === "failed") toast.error(run.error ?? "The backup could not start");
      else toast.success(`${p.name} started`);
    } catch (err) {
      toast.error(errText(err, "Could not start the backup"));
    }
  }

  async function download(run: BackupRun) {
    try {
      const res = await m.download.mutateAsync(run.id);
      window.open(res.url, "_blank", "noopener");
      if (res.encrypted) toast.info("Encrypted with your age key — decrypt with: age -d -i key.txt");
    } catch (err) {
      toast.error(errText(err, "Could not sign a download"));
    }
  }

  if (data.isLoading) {
    return (
      <div className="flex items-center gap-2 text-[13px] text-muted-foreground">
        <Loader2 className="size-4 animate-spin" /> Loading backups…
      </div>
    );
  }
  if (data.isError) return <Notice tone="error">{errText(data.error, "Could not read this node’s backups.")}</Notice>;

  const canManage = Boolean(support?.ok) && isAdmin;
  const noDestinations = (dests.data?.items ?? []).length === 0;

  return (
    <div className="space-y-3">
      {support?.block && <BackupBlockNotice node={node} support={support} />}

      <Panel
        title="Backup policies"
        meta={
          canManage && (
            <Button size="sm" className="cta" onClick={() => setEditing("new")} disabled={noDestinations}>
              <Plus className="size-3.5" /> Add policy
            </Button>
          )
        }
      >
        <p className="mb-3 text-[12px] text-muted-foreground">
          Dumps go straight from this host into your own bucket through short-lived signed URLs — the host never holds the
          storage key, and databases are read with local socket auth, so no database password is stored.
        </p>
        {noDestinations && (
          <Notice tone="info">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <span>Add where backups go first — an S3, R2, Wasabi or MinIO bucket of yours.</span>
              <Button size="sm" variant="outline" render={<Link href="/settings?tab=backups" />}>
                Settings → Backups
              </Button>
            </div>
          </Notice>
        )}
        {policies.length === 0 ? (
          <p className="text-[13px] text-muted-foreground">No backup policies on this host.</p>
        ) : (
          <div className="divide-y divide-border">
            {policies.map((p) => (
              <div key={p.id} className="flex flex-wrap items-start gap-3 py-2.5 first:pt-0 last:pb-0">
                <StatusPill status={p.enabled ? "ok" : "neutral"} className="mt-0.5 w-[74px] shrink-0 justify-center">
                  {p.enabled ? "on" : "paused"}
                </StatusPill>
                <div className="min-w-0 flex-1 space-y-0.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-[13px] font-medium text-foreground">{p.name}</span>
                    <Pill>{KIND_LABEL[p.kind]}</Pill>
                    {p.encryptTo && <Pill>encrypted</Pill>}
                  </div>
                  <p className="truncate font-mono text-[11px] text-foreground">{targetText(p)}</p>
                  <p className="text-[12px] text-muted-foreground">
                    <span className="font-mono">{p.cron}</span> UTC → {destName.get(p.destinationId) ?? "a deleted destination"}
                    {" · "}
                    {p.keepLast || p.keepDays
                      ? `keep ${[p.keepLast ? `last ${p.keepLast}` : null, p.keepDays ? `${p.keepDays} days` : null].filter(Boolean).join(" or ")}`
                      : "keep everything"}
                  </p>
                  <p className="text-[12px] text-muted-foreground tabular-nums">
                    Last good backup {p.lastSuccessAt ? relativeTime(p.lastSuccessAt) : "never"}
                    {p.nextRunAt ? ` · next ${relativeTime(p.nextRunAt)}` : ""}
                  </p>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {support?.ok && (
                    <Button size="sm" variant="outline" disabled={m.runNow.isPending} onClick={() => void runNow(p)}>
                      <Play className="size-3.5" /> Run now
                    </Button>
                  )}
                  <Button size="icon" variant="ghost" aria-label={`Alert when ${p.name} goes stale`} onClick={() => setAlerting(p)}>
                    <Bell className="size-3.5" />
                  </Button>
                  {canManage && (
                    <>
                      <Button size="sm" variant="outline" onClick={() => setEditing(p)}>
                        Edit
                      </Button>
                      <Button size="icon" variant="ghost" aria-label={`Delete ${p.name}`} onClick={() => setDeleting(p)}>
                        <Trash2 className="size-3.5" />
                      </Button>
                    </>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </Panel>

      {restores.some((r) => ["pending_approval", "running", "restored", "swapping", "failed"].includes(r.status)) && (
        <Panel title="Restores">
          <div className="divide-y divide-border">
            {restores.slice(0, 10).map((r) => {
              const run = runById.get(r.runId);
              return (
                <div key={r.id} className="flex flex-wrap items-start gap-3 py-2.5 first:pt-0 last:pb-0">
                  <StatusPill status={RESTORE_TONE[r.status]} className="mt-0.5 w-[74px] shrink-0 justify-center">
                    {r.status === "pending_approval" ? "approval" : r.status}
                  </StatusPill>
                  <div className="min-w-0 flex-1 space-y-0.5 text-[12px]">
                    <p className="text-[13px] text-foreground">
                      {KIND_LABEL[r.kind]} {run ? `· ${targetText(run)}` : ""}
                    </p>
                    <p className="text-muted-foreground tabular-nums">
                      from the backup of {run ? relativeTime(run.startedAt) : "a run no longer listed"} · asked{" "}
                      {relativeTime(r.createdAt)}
                    </p>
                    {r.status === "restored" && r.kind === "files" && r.into && (
                      <p className="text-muted-foreground">
                        Restored beside the live files: <span className="font-mono text-foreground">{r.into.join(", ")}</span>
                      </p>
                    )}
                    {r.error && <pre className="whitespace-pre-wrap text-[11px] text-error">{r.error}</pre>}
                  </div>
                  {isAdmin && (
                    <div className="flex flex-wrap gap-1.5">
                      {r.status === "pending_approval" && r.requestedBy !== me && (
                        <Button size="sm" className="cta" onClick={() => setDeciding(r)}>
                          Review
                        </Button>
                      )}
                      {r.status === "pending_approval" && r.requestedBy === me && (
                        <span className="text-[12px] text-muted-foreground">waiting for another admin</span>
                      )}
                      {r.status === "restored" && r.kind === "files" && (
                        <Button size="sm" variant="outline" onClick={() => setSwapping(r)}>
                          Swap in
                        </Button>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </Panel>
      )}

      <Panel title="Runs">
        {runs.length === 0 ? (
          <p className="text-[13px] text-muted-foreground">No backups have run yet.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-[12px]">
              <thead>
                <tr className="text-left text-muted-foreground">
                  <th className="py-1.5 pr-3 font-normal">Result</th>
                  <th className="py-1.5 pr-3 font-normal">Policy</th>
                  <th className="py-1.5 pr-3 font-normal">Started</th>
                  <th className="py-1.5 pr-3 text-right font-normal">Size</th>
                  <th className="py-1.5 pr-3 text-right font-normal">Took</th>
                  <th className="py-1.5 font-normal" />
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {runs.map((r) => (
                  <tr key={r.id} className="align-top">
                    <td className="py-2 pr-3">
                      <StatusPill status={RUN_TONE[r.status]} className="w-[74px] justify-center">
                        {r.status}
                      </StatusPill>
                    </td>
                    <td className="py-2 pr-3">
                      <span className="text-foreground">{policyName.get(r.policyId) ?? "deleted policy"}</span>
                      {r.trigger === "manual" && <span className="text-muted-foreground"> · by hand</span>}
                      {r.encrypted && <span className="text-muted-foreground"> · encrypted</span>}
                      {r.error && <p className="mt-0.5 max-w-md whitespace-pre-wrap text-[11px] text-error">{r.error}</p>}
                    </td>
                    <td className="py-2 pr-3 tabular-nums text-muted-foreground">{relativeTime(r.startedAt)}</td>
                    <td className="py-2 pr-3 text-right tabular-nums">{bytes(r.sizeBytes)}</td>
                    <td className="py-2 pr-3 text-right tabular-nums">{duration(r.durationMs)}</td>
                    <td className="py-2 text-right">
                      {isAdmin && r.status === "succeeded" && (
                        <div className="flex justify-end gap-1.5">
                          <Button size="sm" variant="ghost" onClick={() => void download(r)} aria-label="Download">
                            <Download className="size-3.5" />
                          </Button>
                          {support?.ok && (
                            <Button size="sm" variant="outline" onClick={() => setRestoring(r)}>
                              Restore
                            </Button>
                          )}
                        </div>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Panel>

      {editing && <PolicySheet node={node} policy={editing === "new" ? null : editing} onClose={() => setEditing(null)} />}
      {deleting && <DeletePolicyDialog node={node} policy={deleting} onClose={() => setDeleting(null)} />}
      {restoring && <RestoreDialog node={node} run={restoring} onClose={() => setRestoring(null)} />}
      {deciding && runById.get(deciding.runId) && (
        <DecideDialog node={node} restore={deciding} run={runById.get(deciding.runId)!} onClose={() => setDeciding(null)} />
      )}
      <AlertRuleSheetHost
        open={!!alerting}
        onOpenChange={(o) => !o && setAlerting(null)}
        target={alerting ? { backup: true, preset: { nodeId: node.id, policyId: alerting.id, policyName: alerting.name } } : null}
      />
      {swapping && <SwapDialog node={node} restore={swapping} onClose={() => setSwapping(null)} />}
    </div>
  );
}

function BackupBlockNotice({ node, support }: { node: InfraNode; support: BackupSupport }) {
  const isAdmin = useCanGovernEgress();
  const policy = useNodePolicy(node.id);
  const update = useUpdateNodePolicy(node.id);
  const block = support.block!;
  async function allow() {
    const current: string[] = policy.data?.allowedActions ?? [];
    const adding = BACKUP_ACTIONS.filter((a) => !current.includes(a));
    if (
      !(await confirmAction({
        title: `Allow backup actions on ${node.name}?`,
        description: `Adds ${(adding.length ? adding : BACKUP_ACTIONS).join(", ")} to this node's command policy, so backups can read data on this host and restores can write it back.`,
        confirmLabel: "Allow",
        tone: "danger",
      }))
    )
      return;
    try {
      await update.mutateAsync({ allowedActions: [...new Set([...current, ...BACKUP_ACTIONS])] as never });
      toast.success("Backup actions allowed on this node");
    } catch (err) {
      toast.error(errText(err, "Could not update the policy"));
    }
  }
  if (block.code === "backup_not_enabled")
    return (
      <Notice tone="info">
        <div className="space-y-2">
          <p>
            Backups need the host owner’s consent on the host itself. Re-run the agent install there with{" "}
            <code className="font-mono">--allow-backup</code>, repeating any other <code className="font-mono">--allow-*</code> flags it
            already has:
          </p>
          <pre className="overflow-x-auto rounded-md bg-muted/60 p-2 font-mono text-[11px] text-foreground">
            {`sudo ibrahim-agent install --url ${API_BASE} --allow-backup`}
          </pre>
        </div>
      </Notice>
    );
  if (block.code === "policy")
    return (
      <Notice tone="info">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <span>The agent allows backups, but this node’s command policy does not list {(block.missingActions ?? BACKUP_ACTIONS).join(", ")} yet.</span>
          {isAdmin && (
            <Button size="sm" variant="outline" disabled={update.isPending || !policy.data} onClick={() => void allow()}>
              {update.isPending && <Loader2 className="size-3.5 animate-spin" />}
              Allow backup actions
            </Button>
          )}
        </div>
      </Notice>
    );
  return <Notice tone="warn">{block.message}</Notice>;
}

function PolicySheet({ node, policy, onClose }: { node: InfraNode; policy: BackupPolicy | null; onClose: () => void }) {
  const m = useBackupMutations(node.id);
  const dests = useBackupDestinations();
  const [name, setName] = useState(policy?.name ?? "");
  const [destinationId, setDestinationId] = useState(policy?.destinationId ?? dests.data?.items[0]?.id ?? "");
  const [kind, setKind] = useState<BackupKind>(policy?.kind ?? "mysql");
  const [database, setDatabase] = useState(policy?.target.database ?? "");
  const [paths, setPaths] = useState((policy?.target.paths ?? []).join("\n"));
  const preset = SCHEDULES.find((s) => s.value === policy?.cron)?.value ?? (policy ? "custom" : SCHEDULES[0]!.value);
  const [schedule, setSchedule] = useState(preset);
  const [cron, setCron] = useState(policy?.cron ?? SCHEDULES[0]!.value);
  const [keepLast, setKeepLast] = useState(policy ? String(policy.keepLast ?? "") : "14");
  const [keepDays, setKeepDays] = useState(policy?.keepDays ? String(policy.keepDays) : "");
  const [encryptTo, setEncryptTo] = useState(policy?.encryptTo ?? "");
  const [enabled, setEnabled] = useState(policy?.enabled ?? true);
  const [error, setError] = useState<string | null>(null);
  const saving = m.createPolicy.isPending || m.updatePolicy.isPending;

  async function save() {
    setError(null);
    const body: BackupPolicyInput = {
      destinationId,
      kind,
      target:
        kind === "files"
          ? { paths: paths.split("\n").map((p) => p.trim()).filter(Boolean) }
          : { database: database.trim() },
      cron: schedule === "custom" ? cron.trim() : schedule,
      keepLast: keepLast.trim() ? Number(keepLast) : null,
      keepDays: keepDays.trim() ? Number(keepDays) : null,
      encryptTo: encryptTo.trim() || null,
      enabled,
    };
    try {
      if (policy) await m.updatePolicy.mutateAsync({ pid: policy.id, body });
      else await m.createPolicy.mutateAsync({ ...body, name: name.trim() });
      toast.success("Backup policy saved");
      onClose();
    } catch (err) {
      setError(errText(err, "Could not save"));
    }
  }

  return (
    <Sheet open onOpenChange={(o) => !o && onClose()}>
      <SheetContent side="right" className="w-full gap-0 p-0 data-[side=right]:sm:max-w-lg">
        <SheetHeader className="border-b border-border py-4 pl-4 pr-12">
          <SheetTitle>{policy ? `Edit ${policy.name}` : "Add a backup policy"}</SheetTitle>
          <SheetDescription>What to copy from {node.name}, when, where to, and how many to keep.</SheetDescription>
        </SheetHeader>
        <div className="flex-1 space-y-4 overflow-y-auto p-4 text-[13px]">
          {!policy && (
            <div className="space-y-1.5">
              <Label className="text-[12px] font-medium">Name</Label>
              <Input value={name} onChange={(e) => setName(e.target.value.toLowerCase())} placeholder="shop-db" />
            </div>
          )}
          <div className="space-y-1.5">
            <Label className="text-[12px] font-medium">What</Label>
            <Select value={kind} onValueChange={(v) => setKind((v ?? "mysql") as BackupKind)}>
              <SelectTrigger className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="mysql">MySQL / MariaDB database</SelectItem>
                <SelectItem value="postgres">PostgreSQL database</SelectItem>
                <SelectItem value="files">Site files</SelectItem>
              </SelectContent>
            </Select>
          </div>
          {kind === "files" ? (
            <div className="space-y-1.5">
              <Label className="text-[12px] font-medium">Paths, one per line</Label>
              <textarea
                className="min-h-[72px] w-full rounded-md border border-border bg-transparent p-2.5 font-mono text-[12px] outline-none focus-visible:border-border-strong"
                spellCheck={false}
                value={paths}
                onChange={(e) => setPaths(e.target.value)}
                placeholder={"/srv/www/shop/storage\n/srv/www/shop/public/uploads"}
              />
              <p className="text-[11px] text-muted-foreground">Under /srv/www or /var/www, up to 20.</p>
            </div>
          ) : (
            <div className="space-y-1.5">
              <Label className="text-[12px] font-medium">Database</Label>
              <Input className="font-mono text-xs" value={database} onChange={(e) => setDatabase(e.target.value)} placeholder="shop" />
              <p className="text-[11px] text-muted-foreground">
                {kind === "mysql"
                  ? "Read as MySQL’s root over its local socket (mysqldump --single-transaction)."
                  : "Read as the postgres system user (pg_dump -Fc)."}
              </p>
            </div>
          )}
          <div className="space-y-1.5">
            <Label className="text-[12px] font-medium">Where to</Label>
            <Select value={destinationId} onValueChange={(v) => setDestinationId(v ?? "")}>
              <SelectTrigger className="w-full">
                <SelectValue placeholder="Pick a destination" />
              </SelectTrigger>
              <SelectContent>
                {(dests.data?.items ?? []).map((d) => (
                  <SelectItem key={d.id} value={d.id}>
                    {d.name} — {d.bucket}
                    {d.prefix ? `/${d.prefix}` : ""}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1.5">
            <Label className="text-[12px] font-medium">When</Label>
            <Select value={schedule} onValueChange={(v) => setSchedule(v ?? SCHEDULES[0]!.value)}>
              <SelectTrigger className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {SCHEDULES.map((s) => (
                  <SelectItem key={s.value} value={s.value}>
                    {s.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            {schedule === "custom" && (
              <Input className="font-mono text-xs" value={cron} onChange={(e) => setCron(e.target.value)} placeholder="15 3 * * *" />
            )}
            <p className="text-[11px] text-muted-foreground">At most once an hour.</p>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label className="text-[12px] font-medium">Keep the last</Label>
              <Input type="number" min={1} value={keepLast} onChange={(e) => setKeepLast(e.target.value)} placeholder="—" />
            </div>
            <div className="space-y-1.5">
              <Label className="text-[12px] font-medium">or younger than (days)</Label>
              <Input type="number" min={1} value={keepDays} onChange={(e) => setKeepDays(e.target.value)} placeholder="—" />
            </div>
          </div>
          <p className="-mt-2 text-[11px] text-muted-foreground">
            Both empty keeps everything. The newest good backup is always kept, and only objects this policy wrote are ever deleted.
          </p>
          <div className="space-y-1.5">
            <Label className="text-[12px] font-medium">Encrypt to (optional)</Label>
            <Input className="font-mono text-xs" value={encryptTo} onChange={(e) => setEncryptTo(e.target.value)} placeholder="age1…" />
            <p className="text-[11px] text-muted-foreground">
              An age public key. Ibrahim never holds the private key, so an encrypted backup can only be restored by you, by hand.
            </p>
          </div>
          <label className="flex items-center gap-2 text-[13px]">
            <input type="checkbox" checked={enabled} onChange={(e) => setEnabled(e.target.checked)} />
            Run on the schedule
          </label>
          {error && <Notice tone="error">{error}</Notice>}
        </div>
        <SheetFooter className="flex-row justify-end gap-2 border-t border-border p-4">
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button onClick={() => void save()} disabled={saving || !destinationId}>
            {saving && <Loader2 className="size-4 animate-spin" />}
            Save
          </Button>
        </SheetFooter>
      </SheetContent>
    </Sheet>
  );
}

function DeletePolicyDialog({ node, policy, onClose }: { node: InfraNode; policy: BackupPolicy; onClose: () => void }) {
  const m = useBackupMutations(node.id);
  const [typed, setTyped] = useState("");
  async function remove() {
    try {
      await m.deletePolicy.mutateAsync(policy.id);
      toast.success(`${policy.name} deleted`);
      onClose();
    } catch (err) {
      toast.error(errText(err, "Could not delete"));
    }
  }
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="text-foreground">Delete {policy.name}</DialogTitle>
        </DialogHeader>
        <div className="space-y-3 text-[13px]">
          <p className="text-muted-foreground">
            The schedule stops. Backups it already made stay in your bucket and in the run list.
          </p>
          <div className="space-y-1.5">
            <Label className="text-[11px] font-normal text-fg-subtle">
              Type <span className="text-foreground">{policy.name}</span> to confirm
            </Label>
            <Input value={typed} onChange={(e) => setTyped(e.target.value)} autoComplete="off" />
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button
            className="bg-error text-background hover:bg-error/90"
            disabled={typed !== policy.name || m.deletePolicy.isPending}
            onClick={() => void remove()}
          >
            Delete
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function RestoreDialog({ node, run, onClose }: { node: InfraNode; run: BackupRun; onClose: () => void }) {
  const m = useBackupMutations(node.id);
  const [typed, setTyped] = useState("");
  const isDb = run.kind !== "files";
  const word = isDb ? run.target.database! : "restore";

  async function go() {
    try {
      const r = await m.restore.mutateAsync({ runId: run.id, confirm: typed });
      if (r.status === "pending_approval") toast.info("Asked — another admin must approve this restore");
      else if (r.status === "restored") toast.success("Restored beside the live files — review, then swap in");
      else if (r.status === "failed") toast.error(r.error ?? "The restore failed");
      else toast.info("Restoring…");
      onClose();
    } catch (err) {
      toast.error(errText(err, "Could not restore"));
    }
  }

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle className="text-foreground">Restore the backup of {relativeTime(run.startedAt)}</DialogTitle>
        </DialogHeader>
        <div className="space-y-3 text-[13px]">
          {run.encrypted ? (
            <Notice tone="warn">
              This backup is encrypted to your age key, and Ibrahim never holds the private key. Download it, decrypt it with{" "}
              <code className="font-mono">age -d -i key.txt</code>, and restore it by hand.
            </Notice>
          ) : isDb ? (
            <Notice tone="warn">
              This <strong>overwrites</strong> the {KIND_LABEL[run.kind]} database <span className="font-mono">{run.target.database}</span> on{" "}
              {node.name} with the backup. A second admin must approve it before anything changes.
            </Notice>
          ) : (
            <p className="text-muted-foreground">
              The files go <strong>beside</strong> the live ones, as <span className="font-mono">&lt;path&gt;.restore-{run.id.slice(0, 8)}</span>.
              Nothing live is touched until you swap them in as a separate step.
            </p>
          )}
          {!run.encrypted && (
            <div className="space-y-1.5">
              <Label className="text-[11px] font-normal text-fg-subtle">
                Type <span className="font-mono text-foreground">{word}</span> to confirm
              </Label>
              <Input value={typed} onChange={(e) => setTyped(e.target.value)} autoComplete="off" />
            </div>
          )}
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          {!run.encrypted && (
            <Button disabled={typed !== word || m.restore.isPending} onClick={() => void go()}>
              {m.restore.isPending && <Loader2 className="size-4 animate-spin" />}
              {isDb ? "Ask for approval" : "Restore beside"}
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function DecideDialog({ node, restore, run, onClose }: { node: InfraNode; restore: BackupRestore; run: BackupRun; onClose: () => void }) {
  const m = useBackupMutations(node.id);
  const [typed, setTyped] = useState("");
  const name = run.target.database ?? "";
  async function decide(decision: "approve" | "reject") {
    try {
      const r = await m.decide.mutateAsync({ rid: restore.id, decision, confirm: typed });
      if (decision === "reject") toast.info("Restore rejected");
      else if (r.status === "restored") toast.success(`${name} restored`);
      else if (r.status === "failed") toast.error(r.error ?? "The restore failed");
      else toast.info("Restoring — this page updates when it finishes");
      onClose();
    } catch (err) {
      toast.error(errText(err, "Could not decide"));
    }
  }
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle className="text-foreground">Approve a database restore</DialogTitle>
        </DialogHeader>
        <div className="space-y-3 text-[13px]">
          <Notice tone="warn">
            Approving overwrites <span className="font-mono">{name}</span> on {node.name} with the backup of{" "}
            {relativeTime(run.startedAt)} ({bytes(run.sizeBytes)}). Writes made since then are lost.
          </Notice>
          <div className="space-y-1.5">
            <Label className="text-[11px] font-normal text-fg-subtle">
              Type <span className="font-mono text-foreground">{name}</span> to approve
            </Label>
            <Input value={typed} onChange={(e) => setTyped(e.target.value)} autoComplete="off" />
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" disabled={m.decide.isPending} onClick={() => void decide("reject")}>
            Reject
          </Button>
          <Button
            className="bg-error text-background hover:bg-error/90"
            disabled={typed !== name || m.decide.isPending}
            onClick={() => void decide("approve")}
          >
            {m.decide.isPending && <Loader2 className="size-4 animate-spin" />}
            Approve and restore
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function SwapDialog({ node, restore, onClose }: { node: InfraNode; restore: BackupRestore; onClose: () => void }) {
  const m = useBackupMutations(node.id);
  const [typed, setTyped] = useState("");
  const suffix = restore.runId.slice(0, 8);
  async function swap() {
    try {
      const r = await m.swap.mutateAsync({ rid: restore.id, confirm: typed });
      if (r.status === "swapped") toast.success("Swapped in");
      else if (r.error) toast.error(r.error);
      else toast.info("Swapping…");
      onClose();
    } catch (err) {
      toast.error(errText(err, "Could not swap"));
    }
  }
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle className="text-foreground">Swap the restored files in</DialogTitle>
        </DialogHeader>
        <div className="space-y-3 text-[13px]">
          <p className="text-muted-foreground">
            Each live path is renamed to <span className="font-mono">&lt;path&gt;.before-{suffix}</span> and the restored copy takes its
            place. Nothing is deleted.
          </p>
          {restore.into && <pre className="rounded-md bg-muted/60 p-2 font-mono text-[11px] text-foreground">{restore.into.join("\n")}</pre>}
          <div className="space-y-1.5">
            <Label className="text-[11px] font-normal text-fg-subtle">
              Type <span className="font-mono text-foreground">swap</span> to confirm
            </Label>
            <Input value={typed} onChange={(e) => setTyped(e.target.value)} autoComplete="off" />
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button disabled={typed !== "swap" || m.swap.isPending} onClick={() => void swap()}>
            {m.swap.isPending && <Loader2 className="size-4 animate-spin" />}
            Swap in
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function NodeBackupsEmpty() {
  return <EmptyState icon={<Archive />} title="No backups" description="Add a backup policy to copy this host’s data to your own storage." />;
}
