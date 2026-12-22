"use client";

// BURPSUITE Phase 7 — scans that start themselves. A schedule is a target, a
// mode and a time; every fire goes through the same gates as a run started by hand.
import { RunsTabs } from "@/components/security/RunsTabs";
import { Suspense, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { CalendarClock, Loader2, Play, Plus, Trash2, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { confirmAction, EmptyState, Frame, Notice, PageHeader, Pill } from "@/components/ops";
import { toast } from "@/components/api/toast";
import {
  useCreateSecuritySchedule,
  useDeleteSecuritySchedule,
  useRunSecurityScheduleNow,
  useSecurityRole,
  useSecuritySchedules,
  useSecuritySettings,
  useSecurityTargets,
  useUpdateSecuritySchedule,
} from "@/hooks/api/useSecurity";
import { isApiError } from "@/lib/api/errors";
import type { SecuritySchedule, SecurityTargetListItem } from "@/lib/api/endpoints/security";
import { useWorkspaceSlug } from "@/lib/auth-store";
import { SCHEDULE_PRESETS, SECURITY_DIALOG_WIDE, scheduleLabel, when } from "@/components/security/shared";

const message = (err: unknown, fallback: string): string => (isApiError(err) ? err.message : fallback);
const CUSTOM = "custom";

function NewScheduleDialog({ targets, initialTargetId, minIntervalMinutes, onClose }: { targets: SecurityTargetListItem[]; initialTargetId: string; minIntervalMinutes: number; onClose: () => void }) {
  const { canApprove } = useSecurityRole();
  const settings = useSecuritySettings();
  const create = useCreateSecuritySchedule();
  const [targetId, setTargetId] = useState(initialTargetId);
  const [name, setName] = useState("");
  const [mode, setMode] = useState<"passive" | "safe_active">("passive");
  const [preset, setPreset] = useState(SCHEDULE_PRESETS[0]!.cron);
  const [custom, setCustom] = useState("0 3 * * *");
  const [confirmed, setConfirmed] = useState(false);
  const [production, setProduction] = useState(false);

  const target = targets.find((t) => t.id === targetId);
  const active = mode === "safe_active";
  const isProduction = target?.environment === "production";
  const productionOff = active && isProduction && settings.data?.allowProductionActive === false;
  const cron = preset === CUSTOM ? custom.trim() : preset;
  const ready = !!target && !!name.trim() && cron.split(/\s+/).length === 5 && (!active || (confirmed && (!isProduction || production))) && !productionOff;

  const submit = () =>
    create.mutate(
      { targetId, name: name.trim(), mode, cron, ...(active ? { confirmActive: true, ...(isProduction ? { confirmProduction: true } : {}) } : {}) },
      {
        onSuccess: () => {
          toast.success("Schedule created");
          onClose();
        },
        onError: (err) => toast.error(message(err, "Could not create the schedule")),
      },
    );

  return (
    <Dialog open onOpenChange={(next) => !next && !create.isPending && onClose()}>
      <DialogContent className={SECURITY_DIALOG_WIDE}>
        <DialogHeader>
          <DialogTitle>Set up a regular check</DialogTitle>
          <DialogDescription>The check starts by itself at each time below. Times are UTC.</DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          <div className="space-y-1.5">
            <Label>App</Label>
            <Select value={targetId} onValueChange={(v) => v && setTargetId(v)}>
              <SelectTrigger>
                <SelectValue placeholder="Choose a target">{(v: string) => targets.find((t) => t.id === v)?.name ?? "Choose a target"}</SelectValue>
              </SelectTrigger>
              <SelectContent>
                {targets.map((t) => (
                  <SelectItem key={t.id} value={t.id}>
                    {t.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            {target && target.approvalStatus !== "approved" && (
              <p className="text-xs text-fg-subtle">This target is {target.approvalStatus}. The schedule is kept, and starts nothing until an admin approves the target.</p>
            )}
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="schedule-name">Name</Label>
            <Input id="schedule-name" value={name} onChange={(e) => setName(e.target.value)} maxLength={200} placeholder="Nightly specification check" />
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label>What kind of check</Label>
              <Select value={mode} onValueChange={(v) => v && setMode(v as "passive" | "safe_active")}>
                <SelectTrigger>
                  <SelectValue>{(v: string) => (v === "passive" ? "Safe review — sends no requests" : "Live check — sends approved test requests")}</SelectValue>
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="passive">Safe review — sends no requests</SelectItem>
                  <SelectItem value="safe_active" disabled={!canApprove}>
                    Live check — sends approved test requests{!canApprove ? " (admin only)" : ""}
                  </SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label>When</Label>
              <Select value={preset} onValueChange={(v) => v && setPreset(v)}>
                <SelectTrigger>
                  <SelectValue>{(v: string) => (v === CUSTOM ? "Custom" : scheduleLabel(v))}</SelectValue>
                </SelectTrigger>
                <SelectContent>
                  {SCHEDULE_PRESETS.map((p) => (
                    <SelectItem key={p.cron} value={p.cron}>
                      {p.label}
                    </SelectItem>
                  ))}
                  <SelectItem value={CUSTOM}>Custom</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>
          {preset === CUSTOM && (
            <div className="space-y-1.5">
              <Label htmlFor="schedule-cron">Cron expression</Label>
              <Input id="schedule-cron" value={custom} onChange={(e) => setCustom(e.target.value)} className="font-mono" spellCheck={false} />
              <p className="text-xs text-fg-subtle">
                Five fields: minute, hour, day of month, month, day of week. At most once every {minIntervalMinutes} minutes.
              </p>
            </div>
          )}

          {productionOff ? (
            <Notice tone="error">This is production, and this workspace does not allow live checks against production.</Notice>
          ) : (
            active && (
              <Notice tone="warn">
                <label className="flex cursor-pointer items-start gap-2">
                  <input type="checkbox" className="mt-0.5 size-3.5 shrink-0 accent-primary" checked={confirmed} onChange={(e) => setConfirmed(e.target.checked)} />
                  <span>
                    I confirm this schedule will send requests to <span className="break-all font-mono">{target?.baseUrl ?? "the app"}</span> every time it fires, without asking again.
                    It stops by itself if the app&apos;s approval is withdrawn.
                  </span>
                </label>
                {isProduction && (
                  <label className="mt-2 flex cursor-pointer items-start gap-2">
                    <input type="checkbox" className="mt-0.5 size-3.5 shrink-0 accent-primary" checked={production} onChange={(e) => setProduction(e.target.checked)} />
                    <span>This is a production target: the requests go to a live system serving real users.</span>
                  </label>
                )}
              </Notice>
            )
          )}
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose} disabled={create.isPending}>
            Cancel
          </Button>
          <Button onClick={submit} disabled={!ready || create.isPending}>
            {create.isPending && <Loader2 className="mr-1.5 size-3.5 animate-spin" />}
            Create schedule
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function Schedules() {
  const slug = useWorkspaceSlug();
  const router = useRouter();
  const targetId = useSearchParams().get("target") ?? undefined;
  const { canWrite, canApprove } = useSecurityRole();
  const targets = useSecurityTargets({ limit: 200 });
  const { data, isLoading, error } = useSecuritySchedules({ targetId, limit: 200 });
  const update = useUpdateSecuritySchedule();
  const remove = useDeleteSecuritySchedule();
  const runNow = useRunSecurityScheduleNow();
  const [creating, setCreating] = useState(false);

  const targetItems = useMemo(() => targets.data?.items ?? [], [targets.data]);
  const targetName = useMemo(() => new Map(targetItems.map((t) => [t.id, t.name])), [targetItems]);
  const items = data?.items ?? [];
  // an active schedule is an admin's to stop or start, as it was an admin's to create
  const mayChange = (s: SecuritySchedule) => (s.mode === "safe_active" ? canApprove : canWrite);

  const toggle = (s: SecuritySchedule) =>
    update.mutate({ id: s.id, body: { enabled: !s.enabled } }, { onError: (err) => toast.error(message(err, "Could not change the schedule")) });

  const start = async (s: SecuritySchedule) => {
    const target = targetName.get(s.targetId) ?? "this target";
    const ok =
      s.mode === "passive"
        ? await confirmAction({
            title: `Run ${s.name} now?`,
            description: `Starts a safe review of ${target} now, outside its schedule. It reads what the target already exposes and sends no active probes.`,
            confirmLabel: "Run now",
          })
        : await confirmAction({
            title: `Run a live check of ${target} now?`,
            description: `Starts ${s.name} now, outside its schedule. It sends active probes at ${target}, which can show up in its logs and alerts.`,
            confirmLabel: "Run live check",
            tone: "danger",
            typed: target,
          });
    if (!ok) return;
    runNow.mutate(s.id, {
      onSuccess: (run) => {
        toast.success(run.status === "completed" ? "Scan completed" : "Scan started");
        router.push(`/security/runs/${run.id}`);
      },
      onError: (err) => toast.error(message(err, "Could not start the scan")),
    });
  };

  const drop = async (s: SecuritySchedule) => {
    if (
      !(await confirmAction({
        title: `Delete the schedule ${s.name}?`,
        description: "Its checks stop starting by themselves.",
        confirmLabel: "Delete schedule",
        tone: "danger",
      }))
    )
      return;
    remove.mutate(s.id, { onError: (err) => toast.error(message(err, "Could not delete the schedule")) });
  };

  return (
    <div className="p-3 sm:p-4 space-y-4">
      <RunsTabs />
      <PageHeader
        title="Regular checks"
        description="Checks that start by themselves — weekly, nightly or every few hours. Each follows the same approval and limits as a check started by hand."
        empty={!isLoading && !error && items.length === 0}
        actions={
          canWrite ? (
            <Button size="sm" onClick={() => setCreating(true)}>
              <Plus className="mr-1.5 size-3.5" />
              Set up a regular check
            </Button>
          ) : undefined
        }
      />
      <Frame
        crumbs={[slug, "security", "Regular checks"]}
        bodyClassName="p-0 space-y-0 sm:p-0"
        right={
          targetId ? (
            <Button variant="ghost" size="sm" className="h-7 gap-1.5 text-xs" onClick={() => router.replace("/security/schedules")}>
              App: {targetName.get(targetId) ?? "…"}
              <X className="size-3" />
            </Button>
          ) : undefined
        }
      >
        {isLoading && <p className="p-4 text-xs text-fg-subtle">Loading…</p>}
        {error && <p className="p-4 text-xs text-error">{message(error, "Could not load regular checks")}</p>}
        {!isLoading && !error && items.length === 0 && (
          <EmptyState
            icon={<CalendarClock />}
            title="No regular checks yet"
            description="A nightly safe review spots a risky API change the day it lands. It reads the API description and sends nothing to the app."
          />
        )}
        {items.length > 0 && (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Check</TableHead>
                <TableHead>App</TableHead>
                <TableHead>Kind</TableHead>
                <TableHead>Next</TableHead>
                <TableHead>Last</TableHead>
                <TableHead className="text-right">&nbsp;</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {items.map((s) => (
                <TableRow key={s.id}>
                  <TableCell>
                    <p className="font-medium text-foreground">{s.name}</p>
                    <p className="text-xs text-fg-subtle" title={s.cron}>
                      {scheduleLabel(s.cron)}
                    </p>
                  </TableCell>
                  <TableCell>
                    <Link href={`/security/targets/${s.targetId}`} className="text-xs text-muted-foreground hover:underline">
                      {targetName.get(s.targetId) ?? "Target"}
                    </Link>
                  </TableCell>
                  <TableCell>{s.mode === "safe_active" ? <Pill className="bg-warn/12 text-warn">live check</Pill> : <Pill>safe review</Pill>}</TableCell>
                  <TableCell className="text-xs tabular-nums text-muted-foreground">{s.enabled ? when(s.nextRunAt) : <span className="text-fg-subtle">off</span>}</TableCell>
                  <TableCell className="max-w-[280px] text-xs tabular-nums text-fg-subtle">
                    {s.lastRunId ? (
                      <Link href={`/security/runs/${s.lastRunId}`} className="hover:underline">
                        {when(s.lastRunAt)}
                      </Link>
                    ) : (
                      "never"
                    )}
                    {s.lastError && (
                      <p className="truncate text-error" title={s.lastError}>
                        {s.lastError}
                      </p>
                    )}
                  </TableCell>
                  <TableCell className="text-right">
                    {mayChange(s) && (
                      <span className="inline-flex items-center gap-1">
                        <Button variant="ghost" size="sm" className="h-7 text-xs" role="switch" aria-checked={s.enabled} onClick={() => toggle(s)} disabled={update.isPending}>
                          {s.enabled ? "Turn off" : "Turn on"}
                        </Button>
                        <Button variant="ghost" size="sm" className="h-7 px-2 text-xs" aria-label="Run now" onClick={() => void start(s)} disabled={runNow.isPending}>
                          {runNow.isPending && runNow.variables === s.id ? <Loader2 className="size-3.5 animate-spin" /> : <Play className="size-3.5" />}
                        </Button>
                        <Button variant="ghost" size="sm" className="h-7 px-2 text-xs" aria-label="Delete schedule" onClick={() => drop(s)} disabled={remove.isPending}>
                          <Trash2 className="size-3.5" />
                        </Button>
                      </span>
                    )}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </Frame>

      {creating && (
        <NewScheduleDialog
          targets={targetItems.filter((t) => t.approvalStatus !== "archived")}
          initialTargetId={targetId ?? ""}
          minIntervalMinutes={data?.minIntervalMinutes ?? 60}
          onClose={() => setCreating(false)}
        />
      )}
    </div>
  );
}

export default function SecuritySchedulesPage() {
  return (
    <Suspense fallback={<p className="p-6 text-xs text-fg-subtle">Loading…</p>}>
      <Schedules />
    </Suspense>
  );
}
