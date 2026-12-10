"use client";

// docs/APP_STORAGE.md S2 — persistent disks for one environment.
//
// Every row reads as a sentence: what the disk is, where the app sees it, and
// what the cluster says about it right now (the claim is read live, never
// stored). Saving changes the INTENT — the disk is created, grown, mounted and
// unmounted by the next deploy, which the card says every time, because a disk
// that "saved" but is not on the pod yet is the first question anyone asks.
//
// Detaching keeps the data. Deleting it is a separate, admin-only action that
// asks for the disk's name typed back.

import { useState } from "react";
import Link from "next/link";
import { HardDrive, Loader2, Pencil, Plus, RotateCcw, Trash2, TriangleAlert, Unplug } from "lucide-react";
import { EmptyState, Frame, Notice, StatusDot, StatusPill, type Status, confirmAction } from "@/components/ops";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { toast } from "@/components/api/toast";
import { ConfirmEnvironmentDialog, needsConfirmation } from "@/components/apps/ConfirmEnvironmentDialog";
import {
  useAppStorage,
  useDeleteAppVolumeData,
  useDetachAppVolume,
  usePutAppVolume,
} from "@/hooks/api/useApplications";
import { isApiError } from "@/lib/api";
import type {
  AppEnvironment,
  AppStorage,
  AppVolume,
  LiveClaim,
  PutVolumeInput,
  StorageClassInfo,
  VolumeProblem,
  VolumeUsage,
} from "@/lib/api/endpoints/applications";
import { cn } from "@/lib/utils";

const NAME_RE = /^[a-z]([a-z0-9-]{0,18}[a-z0-9])?$/;
const DEFAULT_CLASS = "__default__";

/** The single-node disk that pins an environment to one instance, if any. */
export const singleNodeDisk = (storage: AppStorage | undefined): AppVolume | undefined =>
  storage?.volumes.find((v) => v.accessMode === "ReadWriteOnce");

const gb = (n: number | null): string => (n === null ? "?" : `${Math.round(n * 10) / 10} GB`);

function claimStatus(volume: AppVolume): { tone: Status; label: string } {
  const phase = volume.live?.phase;
  if (volume.problem?.severity === "error") return { tone: "error", label: "problem" };
  if (volume.problem?.code === "waiting_for_pod") return { tone: "info", label: "on start" };
  if (!volume.live) return { tone: "info", label: "on deploy" };
  if (phase === "Bound") return { tone: "ok", label: "ready" };
  if (phase === "Pending") return { tone: "warn", label: "pending" };
  if (phase === "Lost") return { tone: "error", label: "lost" };
  return { tone: "neutral", label: (phase ?? "unknown").toLowerCase() };
}

export function StorageCard({
  appId,
  appName,
  environment,
}: {
  appId: string;
  appName: string;
  environment: AppEnvironment;
}) {
  const storageQuery = useAppStorage(appId, environment.id);
  const storage = storageQuery.data;
  const detachM = useDetachAppVolume();

  /** the form: null = closed; `volume` set = change that disk; `reattach` = a detached claim */
  const [editing, setEditing] = useState<{ volume?: AppVolume; reattach?: LiveClaim } | null>(null);
  const [detaching, setDetaching] = useState<AppVolume | null>(null);
  const [deleting, setDeleting] = useState<LiveClaim | null>(null);

  const detach = (volume: AppVolume, confirmEnvironment?: string) =>
    detachM.mutate(
      { id: appId, name: volume.name, query: { environmentId: environment.id, confirmEnvironment } },
      {
        onSuccess: () => {
          setDetaching(null);
          toast.success(`${volume.name} will be unmounted on the next deploy. Its data is kept.`);
        },
        onError: (err) => toast.error(isApiError(err) ? err.message : "Could not detach the disk"),
      },
    );

  return (
    <Frame
      crumbs={[appName, environment.name, "Storage"]}
      bodyClassName="space-y-4"
      right={
        storage?.supported ? (
          <Button variant="outline" size="xs" onClick={() => setEditing({})}>
            <Plus className="size-3.5" />
            Add disk
          </Button>
        ) : undefined
      }
    >
      <div>
        <p className="flex items-center gap-2 text-xs font-medium text-foreground">
          <HardDrive className="size-4 shrink-0 text-fg-subtle" />
          Disks that keep their files
        </p>
        <p className="mt-0.5 text-[13px] text-muted-foreground">
          Anything the app writes outside a disk is lost on every deploy or restart. A disk keeps uploads, SQLite files
          and caches. {environment.name} has its own disks; no other environment can see them.
        </p>
      </div>

      {storageQuery.isLoading ? (
        <div className="flex items-center gap-2 text-xs text-muted-foreground">
          <Loader2 className="size-3.5 animate-spin" />
          Reading the cluster…
        </div>
      ) : storageQuery.isError ? (
        <Notice tone="error" icon={<TriangleAlert />}>
          {isApiError(storageQuery.error) ? storageQuery.error.message : "Could not load storage"}
        </Notice>
      ) : !storage ? null : (
        <>
          {!storage.supported && <Notice tone="info">{storage.reason}</Notice>}
          {storage.clusterError && (
            <Notice tone="warn" icon={<TriangleAlert />}>
              The cluster could not be read, so the disk status below is unknown: {storage.clusterError}
            </Notice>
          )}

          {storage.volumes.length === 0 ? (
            storage.supported && (
              <EmptyState
                icon={<HardDrive />}
                title="No disks"
                description="This environment keeps nothing between deploys."
                action={
                  <Button variant="outline" size="sm" onClick={() => setEditing({})}>
                    <Plus className="size-3.5" />
                    Add disk
                  </Button>
                }
              />
            )
          ) : (
            <div className="divide-y divide-border rounded-md border border-border">
              {storage.volumes.map((volume) => (
                <VolumeRow
                  key={volume.id}
                  volume={volume}
                  claimPrefix={storage.claimPrefix}
                  supported={storage.supported}
                  onEdit={() => setEditing({ volume })}
                  onDetach={() => {
                    if (needsConfirmation(environment)) return setDetaching(volume);
                    void (async () => {
                      if (
                        await confirmAction({
                          title: `Detach ${volume.name} from ${environment.name}?`,
                          description: `The next deploy unmounts ${volume.mountPath}. The data stays in the cluster and can be re-attached.`,
                          confirmLabel: "Detach",
                        })
                      )
                        detach(volume);
                    })();
                  }}
                  detachPending={detachM.isPending && detachM.variables?.name === volume.name}
                />
              ))}
            </div>
          )}

          {storage.volumes.length > 0 && (
            <p className="text-[11px] text-fg-subtle">
              Changes apply on the next{" "}
              <Link href={`/apps/${appId}/deployments`} className="underline-offset-2 hover:underline">
                deploy
              </Link>
              .{" "}
              {singleNodeDisk(storage)
                ? "A single-node disk can only be attached to one copy at a time, so each deploy stops the old copy before starting the new one (a few seconds of downtime)."
                : ""}
            </p>
          )}

          {storage.usageNote && storage.volumes.length > 0 && (
            <p className="text-[11px] text-fg-subtle">{storage.usageNote}</p>
          )}

          {storage.detached.length > 0 && (
            <div className="space-y-2">
              <p className="text-xs font-medium text-foreground">Detached disks</p>
              <p className="text-[11px] text-fg-subtle">
                No longer mounted, but their data is still in the cluster. Re-attach one, or delete its data for good.
              </p>
              <div className="divide-y divide-border rounded-md border border-border">
                {storage.detached.map((claim) => (
                  <div key={claim.claimName} className="flex flex-wrap items-center gap-3 px-3 py-2.5">
                    <div className="min-w-0 flex-1">
                      <p className="text-sm text-foreground">{claim.volume || claim.claimName}</p>
                      <p className="mt-0.5 text-xs text-muted-foreground">
                        <span className="tabular-nums">{gb(claim.capacityGb ?? claim.requestedGb)}</span>
                        {claim.storageClass ? ` · ${claim.storageClass}` : ""} ·{" "}
                        <span className="font-mono">{claim.claimName}</span>
                      </p>
                    </div>
                    <Button variant="outline" size="sm" onClick={() => setEditing({ reattach: claim })}>
                      <RotateCcw className="size-3.5" />
                      Re-attach
                    </Button>
                    <Button
                      variant="outline"
                      size="sm"
                      className="text-error hover:bg-error/12 hover:text-error"
                      onClick={() => setDeleting(claim)}
                    >
                      <Trash2 className="size-3.5" />
                      Delete data
                    </Button>
                  </div>
                ))}
              </div>
            </div>
          )}
        </>
      )}

      {editing && storage && (
        <VolumeDialog
          appId={appId}
          environment={environment}
          classes={storage.classes}
          existingNames={storage.volumes.map((v) => v.name)}
          volume={editing.volume}
          reattach={editing.reattach}
          onClose={() => setEditing(null)}
        />
      )}

      {detaching && (
        <ConfirmEnvironmentDialog
          environment={environment}
          open
          title={`Detach ${detaching.name} from ${environment.name}?`}
          description={`The next deploy unmounts ${detaching.mountPath}. The data stays in the cluster and can be re-attached.`}
          confirmLabel="Detach"
          pending={detachM.isPending}
          onConfirm={(typed) => detach(detaching, typed)}
          onOpenChange={(open) => !open && setDetaching(null)}
        />
      )}

      {deleting && (
        <DeleteDataDialog
          appId={appId}
          environment={environment}
          claim={deleting}
          onClose={() => setDeleting(null)}
        />
      )}
    </Frame>
  );
}

function VolumeRow({
  volume,
  claimPrefix,
  supported,
  onEdit,
  onDetach,
  detachPending,
}: {
  volume: AppVolume;
  claimPrefix: string | null;
  supported: boolean;
  onEdit: () => void;
  onDetach: () => void;
  detachPending: boolean;
}) {
  const status = claimStatus(volume);
  const growing =
    volume.live?.capacityGb != null && volume.live.capacityGb + 0.05 < volume.sizeGb ? volume.live.capacityGb : null;
  return (
    <div className="flex flex-wrap items-center gap-3 px-3 py-2.5">
      <div className="min-w-0 flex-1 space-y-0.5">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-sm text-foreground">{volume.name}</span>
          <StatusPill status={status.tone} className="w-[74px] justify-center">
            {status.label}
          </StatusPill>
        </div>
        <p className="text-xs text-muted-foreground">
          <span className="tabular-nums">{volume.sizeGb} GB</span> at{" "}
          <span className="font-mono text-foreground">{volume.mountPath}</span> ·{" "}
          {volume.accessMode === "ReadWriteOnce" ? "single node" : "shared"} ·{" "}
          {volume.storageClass ?? "default class"}
          {volume.fsGroup !== null ? ` · written as group ${volume.fsGroup}` : ""}
        </p>
        {growing !== null && (
          <p className="text-[11px] text-fg-subtle">
            The cluster has {gb(growing)} so far — the disk grows on the next deploy.
          </p>
        )}
        {volume.usage && <UsageBar usage={volume.usage} />}
        {volume.problem ? (
          <ProblemNote problem={volume.problem} />
        ) : (
          volume.live?.phase === "Pending" && (
            <p className="text-[11px] text-warn">
              Waiting for the cluster to provide the disk. If this lasts, the storage class cannot create one here.
            </p>
          )
        )}
        {volume.lastError && (
          <p className="flex items-start gap-1.5 text-[11px] text-error">
            <TriangleAlert className="mt-0.5 size-3 shrink-0" />
            {volume.lastError}
          </p>
        )}
        {claimPrefix && (
          <p className="text-[11px] text-fg-subtle">
            Claim <span className="font-mono">{`${claimPrefix}${volume.name}`}</span>
          </p>
        )}
      </div>
      {supported && (
        <>
          <Button variant="ghost" size="sm" onClick={onEdit}>
            <Pencil className="size-3.5" />
            Change
          </Button>
          <Button variant="ghost" size="sm" disabled={detachPending} onClick={onDetach}>
            {detachPending ? <Loader2 className="size-3.5 animate-spin" /> : <Unplug className="size-3.5" />}
            Detach
          </Button>
        </>
      )}
    </div>
  );
}

/** One plain sentence, what to do, and the cluster's own words behind a disclosure. */
function ProblemNote({ problem }: { problem: VolumeProblem }) {
  const tone = problem.severity === "info" ? "info" : problem.severity === "warn" ? "warn" : "error";
  return (
    <Notice tone={tone} icon={problem.severity === "info" ? undefined : <TriangleAlert />} className="mt-1.5">
      <p className="font-medium">{problem.title}</p>
      <p className="mt-0.5 opacity-90">{problem.fix}</p>
      {problem.detail && (
        <details className="mt-1">
          <summary className="cursor-pointer text-[11px] opacity-80">What the cluster said</summary>
          <pre className="mt-1 whitespace-pre-wrap break-words font-mono text-[11px] opacity-90">{problem.detail}</pre>
        </details>
      )}
    </Notice>
  );
}

const GIB = 1024 ** 3;

/** Used vs what the filesystem really holds — the kubelet's numbers, not the request. */
function UsageBar({ usage }: { usage: VolumeUsage }) {
  const pct = usage.capacityBytes > 0 ? Math.min(100, Math.round((usage.usedBytes / usage.capacityBytes) * 100)) : 0;
  const tone = pct >= 95 ? "bg-error/70" : pct >= 85 ? "bg-warn/70" : "bg-ok/70";
  return (
    <div className="mt-1 flex max-w-sm items-center gap-2">
      <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-muted">
        <div className={cn("h-full rounded-full", tone)} style={{ width: `${pct}%` }} />
      </div>
      <span className={cn("text-[11px] tabular-nums", pct >= 85 ? "text-warn" : "text-muted-foreground")}>
        {(usage.usedBytes / GIB).toFixed(1)} of {(usage.capacityBytes / GIB).toFixed(1)} GB · {pct}%
      </span>
    </div>
  );
}

function ToggleRow({
  label,
  hint,
  on,
  disabled,
  onChange,
}: {
  label: string;
  hint: string;
  on: boolean;
  disabled?: boolean;
  onChange: (on: boolean) => void;
}) {
  return (
    <div className="flex items-start justify-between gap-3 rounded-lg border border-border bg-elev-2 p-3">
      <div className="space-y-0.5">
        <p className="text-[13px] text-foreground">{label}</p>
        <p className="text-[11px] text-fg-subtle">{hint}</p>
      </div>
      <Button
        variant="outline"
        size="sm"
        disabled={disabled}
        className={cn("w-16 shrink-0", on ? "text-ok" : "text-muted-foreground")}
        onClick={() => onChange(!on)}
      >
        <StatusDot status={on ? "ok" : "neutral"} />
        {on ? "on" : "off"}
      </Button>
    </div>
  );
}

function VolumeDialog({
  appId,
  environment,
  classes,
  existingNames,
  volume,
  reattach,
  onClose,
}: {
  appId: string;
  environment: AppEnvironment;
  classes: StorageClassInfo[] | null;
  existingNames: string[];
  volume?: AppVolume;
  reattach?: LiveClaim;
  onClose: () => void;
}) {
  const putM = usePutAppVolume();
  const editing = !!volume;
  // a claim's class and access mode are fixed once it exists — in the cluster, not just here
  const fixedShape = editing || !!reattach;
  const reattachMode = reattach?.accessModes.includes("ReadWriteMany") ? "ReadWriteMany" : "ReadWriteOnce";

  const [name, setName] = useState(volume?.name ?? reattach?.volume ?? "");
  const [mountPath, setMountPath] = useState(volume?.mountPath ?? "/app/data");
  const minSize = volume?.sizeGb ?? (reattach ? Math.ceil(reattach.requestedGb ?? 1) : 1);
  const [sizeGb, setSizeGb] = useState(String(volume?.sizeGb ?? minSize ?? 10));
  const [storageClass, setStorageClass] = useState<string>(
    volume?.storageClass ?? reattach?.storageClass ?? DEFAULT_CLASS,
  );
  const [shared, setShared] = useState(volume ? volume.accessMode === "ReadWriteMany" : reattachMode === "ReadWriteMany");
  const [nonRoot, setNonRoot] = useState(volume ? volume.fsGroup !== null : true);
  const [fsGroup, setFsGroup] = useState(String(volume?.fsGroup ?? 1000));
  const [confirming, setConfirming] = useState(false);

  const defaultClass = classes?.find((c) => c.isDefault);
  const size = Number(sizeGb);
  const chosenClass = storageClass === DEFAULT_CLASS ? defaultClass : classes?.find((c) => c.name === storageClass);
  const nameError = !NAME_RE.test(name)
    ? "1–20 lowercase letters, digits or dashes, starting with a letter"
    : !editing && existingNames.includes(name)
      ? "This environment already has a disk with that name"
      : null;
  const sizeError =
    !Number.isInteger(size) || size < 1 || size > 1024
      ? "A whole number from 1 to 1024"
      : size < minSize
        ? `A disk can only grow — it is ${minSize} GB now`
        : editing && size > minSize && chosenClass && !chosenClass.allowVolumeExpansion
          ? `${chosenClass.name} does not allow disks to grow`
          : null;
  const pathError = mountPath.startsWith("/") ? null : "An absolute path, like /app/data";
  const groupError = nonRoot && !(Number(fsGroup) >= 1) ? "A group id, usually 1000" : null;
  const noDefault = classes !== null && storageClass === DEFAULT_CLASS && !defaultClass;
  const invalid = !!(nameError || sizeError || pathError || groupError || noDefault);

  const body = (confirmEnvironment?: string): PutVolumeInput => ({
    environmentId: environment.id,
    confirmEnvironment,
    mountPath: mountPath.trim(),
    sizeGb: size,
    storageClass: storageClass === DEFAULT_CLASS ? null : storageClass,
    accessMode: shared ? "ReadWriteMany" : "ReadWriteOnce",
    fsGroup: nonRoot ? Number(fsGroup) : null,
  });

  const save = (confirmEnvironment?: string) =>
    putM.mutate(
      { id: appId, name, body: body(confirmEnvironment) },
      {
        onSuccess: (res) => {
          setConfirming(false);
          toast.success(
            `${res.volume.name} ${res.created ? "added" : "saved"} — it is ${res.created ? "created and mounted" : "updated"} on the next deploy.`,
          );
          for (const warning of res.warnings) toast.info(warning);
          onClose();
        },
        onError: (err) => toast.error(isApiError(err) ? err.message : "Could not save the disk"),
      },
    );

  const submit = () => (needsConfirmation(environment) ? setConfirming(true) : save());

  return (
    <>
      <Dialog open={!confirming} onOpenChange={(open) => !open && onClose()}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>
              {editing ? `Change ${volume.name}` : reattach ? `Re-attach ${reattach.volume}` : "Add a disk"}
            </DialogTitle>
            <DialogDescription>
              For {environment.name}. The disk is {editing ? "updated" : "created and mounted"} on the next deploy.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4">
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="vol-name">Name</Label>
                <Input
                  id="vol-name"
                  value={name}
                  disabled={editing || !!reattach}
                  placeholder="data"
                  onChange={(e) => setName(e.target.value.toLowerCase())}
                />
                {nameError && name && <p className="text-[11px] text-error">{nameError}</p>}
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="vol-size">Size (GB)</Label>
                <Input
                  id="vol-size"
                  type="number"
                  min={minSize}
                  max={1024}
                  className="tabular-nums"
                  value={sizeGb}
                  onChange={(e) => setSizeGb(e.target.value)}
                />
                {sizeError && <p className="text-[11px] text-error">{sizeError}</p>}
              </div>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="vol-path">Folder inside the app</Label>
              <Input
                id="vol-path"
                className="font-mono"
                value={mountPath}
                placeholder="/app/data"
                onChange={(e) => setMountPath(e.target.value)}
              />
              <p className="text-[11px] text-fg-subtle">
                {pathError ?? "Where the app reads and writes the files. Anything the image put in this folder is hidden by the disk."}
              </p>
            </div>

            <div className="space-y-1.5">
              <Label>Storage class</Label>
              {classes === null ? (
                <p className="text-[11px] text-fg-subtle">
                  The cluster could not be read — the cluster default is used, and the next deploy checks it.
                </p>
              ) : (
                <Select value={storageClass} disabled={fixedShape} onValueChange={(v) => setStorageClass(v ?? DEFAULT_CLASS)}>
                  <SelectTrigger className="h-8 w-full text-[13px]">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value={DEFAULT_CLASS}>
                      {defaultClass ? `Cluster default (${defaultClass.name})` : "Cluster default (none set)"}
                    </SelectItem>
                    {classes.map((c) => (
                      <SelectItem key={c.name} value={c.name}>
                        {c.name}
                        {c.isDefault ? " · default" : ""}
                        {c.allowVolumeExpansion ? "" : " · cannot grow"}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              )}
              {noDefault && (
                <p className="text-[11px] text-error">
                  The cluster has no default storage class.{" "}
                  {classes?.length ? "Pick one above." : "Install a storage provisioner on the cluster first."}
                </p>
              )}
              {fixedShape && (
                <p className="text-[11px] text-fg-subtle">A disk keeps its class once created.</p>
              )}
            </div>

            <ToggleRow
              label="Shared by several copies"
              hint={
                fixedShape
                  ? "Fixed once the disk exists. Add a new disk to change it."
                  : shared
                    ? "Several copies can mount it at once. Needs a class that supports it (NFS, EFS, CephFS, Azure Files…)."
                    : "Single node: the environment runs exactly one copy, and each deploy has a few seconds of downtime."
              }
              on={shared}
              disabled={fixedShape}
              onChange={setShared}
            />

            <div className="space-y-2">
              <ToggleRow
                label="The app runs as a non-root user"
                hint="A new disk belongs to root. Without this, an app running as e.g. node (uid 1000) cannot write to it."
                on={nonRoot}
                onChange={setNonRoot}
              />
              {nonRoot && (
                <div className="flex items-center gap-2 pl-1">
                  <Label htmlFor="vol-group" className="text-[11px] font-normal text-fg-subtle">
                    Group id
                  </Label>
                  <Input
                    id="vol-group"
                    type="number"
                    className="h-7 w-24 tabular-nums"
                    value={fsGroup}
                    onChange={(e) => setFsGroup(e.target.value)}
                  />
                  {groupError && <span className="text-[11px] text-error">{groupError}</span>}
                </div>
              )}
            </div>
          </div>

          <DialogFooter>
            <Button variant="outline" onClick={onClose}>
              Cancel
            </Button>
            <Button disabled={invalid || putM.isPending} onClick={submit}>
              {putM.isPending && <Loader2 className="size-3.5 animate-spin" />}
              {editing ? "Save" : reattach ? "Re-attach" : "Add disk"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <ConfirmEnvironmentDialog
        environment={environment}
        open={confirming}
        title={`Change ${environment.name}'s disks?`}
        description={`${name}: ${size} GB at ${mountPath}. Applied on the next deploy.`}
        confirmLabel="Save"
        pending={putM.isPending}
        onConfirm={(typed) => save(typed)}
        onOpenChange={(open) => !open && setConfirming(false)}
      />
    </>
  );
}

function DeleteDataDialog({
  appId,
  environment,
  claim,
  onClose,
}: {
  appId: string;
  environment: AppEnvironment;
  claim: LiveClaim;
  onClose: () => void;
}) {
  const deleteM = useDeleteAppVolumeData();
  const name = claim.volume;
  const [typedName, setTypedName] = useState("");
  const [typedEnv, setTypedEnv] = useState("");
  const production = needsConfirmation(environment);
  const ready =
    typedName.trim() === name &&
    (!production || typedEnv.trim().toLowerCase() === environment.name.trim().toLowerCase());

  const run = () =>
    deleteM.mutate(
      {
        id: appId,
        name,
        body: {
          environmentId: environment.id,
          confirmName: typedName.trim(),
          ...(production ? { confirmEnvironment: typedEnv.trim() } : {}),
        },
      },
      {
        onSuccess: (res) => {
          toast.success(`Deleted ${res.claimName} and its data.`);
          onClose();
        },
        onError: (err) => toast.error(isApiError(err) ? err.message : "Could not delete the data"),
      },
    );

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Delete {name}&apos;s data?</DialogTitle>
          <DialogDescription>
            This deletes the claim <span className="font-mono">{claim.claimName}</span> from {environment.name}. Whether
            the files themselves are erased depends on the storage class&apos;s reclaim policy — on most clusters they
            are, and this cannot be undone. Only admins can do this.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          <div className="space-y-1.5">
            <Label htmlFor="del-name">
              Type <span className="font-mono">{name}</span> to confirm
            </Label>
            <Input id="del-name" value={typedName} autoComplete="off" onChange={(e) => setTypedName(e.target.value)} />
          </div>
          {production && (
            <div className="space-y-1.5">
              <Label htmlFor="del-env">Type the environment name, {environment.name}</Label>
              <Input id="del-env" value={typedEnv} autoComplete="off" onChange={(e) => setTypedEnv(e.target.value)} />
            </div>
          )}
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="destructive" disabled={!ready || deleteM.isPending} onClick={run}>
            {deleteM.isPending && <Loader2 className="size-3.5 animate-spin" />}
            Delete data
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
