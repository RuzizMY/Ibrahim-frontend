"use client";

// docs/BARE_HOST.md BK — where host backups go: the workspace's OWN S3-compatible
// buckets (AWS S3, Cloudflare R2, Wasabi, MinIO).
//
// The access key goes to the vault and is never returned; hosts never see it either —
// they upload through short-lived presigned URLs the plane signs per run. A private
// endpoint (a MinIO on the LAN) also needs a Server Egress entry, because the plane is
// the one that talks to it.

import { useState } from "react";
import Link from "next/link";
import { Archive, CheckCircle2, Loader2, Plus, Trash2, XCircle } from "lucide-react";

import { QueryState } from "@/components/api/QueryState";
import { toast } from "@/components/api/toast";
import { EmptyState, Frame, Notice, Pill, StatusPill } from "@/components/ops";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Sheet, SheetContent, SheetDescription, SheetFooter, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { useBackupDestinationMutations, useBackupDestinations } from "@/hooks/api/useBackups";
import { useCanGovernEgress } from "@/hooks/api/useEgress";
import { isApiError } from "@/lib/api";
import type { BackupDestination, BackupDestinationInput, BackupProvider } from "@/lib/api/endpoints/backups";
import { relativeTime } from "@/lib/infra-format";

const errText = (err: unknown, fallback: string) => (isApiError(err) ? err.message : fallback);

const PROVIDERS: Record<BackupProvider, { label: string; endpoint: string; region: string; pathStyle: boolean }> = {
  s3: { label: "AWS S3", endpoint: "", region: "us-east-1", pathStyle: false },
  r2: { label: "Cloudflare R2", endpoint: "https://<account-id>.r2.cloudflarestorage.com", region: "auto", pathStyle: false },
  wasabi: { label: "Wasabi", endpoint: "https://s3.us-east-1.wasabisys.com", region: "us-east-1", pathStyle: false },
  minio: { label: "MinIO / other S3", endpoint: "https://minio.example.com", region: "us-east-1", pathStyle: true },
};

export function BackupDestinationsPanel() {
  const q = useBackupDestinations();
  const m = useBackupDestinationMutations();
  const isAdmin = useCanGovernEgress();
  const [editing, setEditing] = useState<BackupDestination | "new" | null>(null);
  const [deleting, setDeleting] = useState<BackupDestination | null>(null);
  const items = q.data?.items ?? [];

  async function test(d: BackupDestination) {
    try {
      const r = await m.test.mutateAsync(d.id);
      if (r.ok) toast.success(`${d.name}: connect, write, read and delete all worked`);
      else toast.error(r.steps.find((s) => !s.ok)?.detail ?? "The test failed");
    } catch (err) {
      toast.error(errText(err, "Could not test"));
    }
  }

  return (
    <div className="@container w-full space-y-3 p-3 sm:p-4">
      <QueryState isLoading={q.isLoading} isError={q.isError} error={q.error} onRetry={() => q.refetch()}>
        <Frame
          crumbs={["workspace", "settings", "backups"]}
          right={
            isAdmin && items.length > 0 ? (
              <Button size="sm" className="cta" onClick={() => setEditing("new")}>
                <Plus className="size-3.5" /> Add destination
              </Button>
            ) : undefined
          }
          bodyClassName="space-y-4"
        >
          <p className="text-[13px] text-muted-foreground">
            Backups of your hosts&apos; databases and site files go to a bucket you own. The key is stored in the vault and
            never sent to a host — each upload uses short-lived signed URLs. Policies are set per host, under{" "}
            <span className="text-foreground">Fleet Agents → a node → Backups</span>.
          </p>
          {items.length === 0 ? (
            <EmptyState
              icon={<Archive />}
              title="No backup destinations"
              description="Add an S3, R2, Wasabi or MinIO bucket of yours."
              action={
                isAdmin ? (
                  <Button size="sm" className="cta" onClick={() => setEditing("new")}>
                    <Plus className="size-3.5" /> Add destination
                  </Button>
                ) : undefined
              }
            />
          ) : (
            <div className="divide-y divide-border">
              {items.map((d) => (
                <div key={d.id} className="flex flex-wrap items-start gap-3 py-3 first:pt-0 last:pb-0">
                  <StatusPill
                    status={!d.lastTest ? "neutral" : d.lastTest.ok ? "ok" : "error"}
                    className="mt-0.5 w-[74px] shrink-0 justify-center"
                  >
                    {!d.lastTest ? "untested" : d.lastTest.ok ? "works" : "failing"}
                  </StatusPill>
                  <div className="min-w-0 flex-1 space-y-0.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-[13px] font-medium text-foreground">{d.name}</span>
                      <Pill>{PROVIDERS[d.provider].label}</Pill>
                      {!d.hasKey && <Pill>no key</Pill>}
                    </div>
                    <p className="truncate font-mono text-[11px] text-foreground">
                      {d.bucket}
                      {d.prefix ? `/${d.prefix}` : ""}
                      <span className="text-muted-foreground"> · {d.endpoint ?? `s3.${d.region}.amazonaws.com`}</span>
                    </p>
                    <p className="text-[12px] text-muted-foreground">
                      {(d.usedBy ?? []).length === 0
                        ? "No policy uses it yet"
                        : `Used by ${(d.usedBy ?? []).map((u) => `${u.name} on ${u.nodeName ?? "a removed node"}`).join(", ")}`}
                      {d.lastTest ? ` · tested ${relativeTime(d.lastTest.at)}` : ""}
                    </p>
                    {d.lastTest && !d.lastTest.ok && (
                      <ul className="mt-1 space-y-0.5 text-[12px]">
                        {d.lastTest.steps.map((s) => (
                          <li key={s.step} className="flex items-start gap-1.5">
                            {s.ok ? (
                              <CheckCircle2 className="mt-0.5 size-3.5 shrink-0 text-ok" />
                            ) : (
                              <XCircle className="mt-0.5 size-3.5 shrink-0 text-error" />
                            )}
                            <span className="text-muted-foreground">
                              <span className="text-foreground">{s.step}</span> — {s.detail}
                            </span>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                  {isAdmin && (
                    <div className="flex flex-wrap gap-1.5">
                      <Button size="sm" variant="outline" disabled={m.test.isPending} onClick={() => void test(d)}>
                        {m.test.isPending && m.test.variables === d.id && <Loader2 className="size-3.5 animate-spin" />}
                        Test
                      </Button>
                      <Button size="sm" variant="outline" onClick={() => setEditing(d)}>
                        Edit
                      </Button>
                      <Button size="icon" variant="ghost" aria-label={`Delete ${d.name}`} onClick={() => setDeleting(d)}>
                        <Trash2 className="size-3.5" />
                      </Button>
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
          {!isAdmin && <p className="text-[12px] text-muted-foreground">Only a workspace admin can add or change destinations.</p>}
        </Frame>
      </QueryState>
      {editing && <DestinationSheet dest={editing === "new" ? null : editing} onClose={() => setEditing(null)} />}
      {deleting && <DeleteDestinationDialog dest={deleting} onClose={() => setDeleting(null)} />}
    </div>
  );
}

function DestinationSheet({ dest, onClose }: { dest: BackupDestination | null; onClose: () => void }) {
  const m = useBackupDestinationMutations();
  const [name, setName] = useState(dest?.name ?? "");
  const [provider, setProvider] = useState<BackupProvider>(dest?.provider ?? "s3");
  const [endpoint, setEndpoint] = useState(dest?.endpoint ?? "");
  const [bucket, setBucket] = useState(dest?.bucket ?? "");
  const [prefix, setPrefix] = useState(dest?.prefix ?? "");
  const [region, setRegion] = useState(dest?.region ?? "us-east-1");
  const [pathStyle, setPathStyle] = useState(dest?.forcePathStyle ?? false);
  const [accessKeyId, setAccessKeyId] = useState("");
  const [secretAccessKey, setSecretAccessKey] = useState("");
  const [error, setError] = useState<string | null>(null);
  const saving = m.create.isPending || m.update.isPending;
  const preset = PROVIDERS[provider];

  function pickProvider(p: BackupProvider) {
    setProvider(p);
    if (!dest) {
      setRegion(PROVIDERS[p].region);
      setPathStyle(PROVIDERS[p].pathStyle);
    }
  }

  async function save() {
    setError(null);
    const body: BackupDestinationInput = {
      provider,
      endpoint: provider === "s3" && !endpoint.trim() ? null : endpoint.trim() || null,
      bucket: bucket.trim(),
      prefix: prefix.trim().replace(/^\/+|\/+$/g, ""),
      region: region.trim() || "us-east-1",
      forcePathStyle: pathStyle,
    };
    if (accessKeyId.trim()) body.accessKeyId = accessKeyId.trim();
    if (secretAccessKey) body.secretAccessKey = secretAccessKey;
    try {
      if (dest) await m.update.mutateAsync({ id: dest.id, body });
      else {
        const created = await m.create.mutateAsync({ ...body, name: name.trim() });
        // A destination nobody tested is a backup nobody can trust — test it straight away.
        void m.test.mutateAsync(created.id).catch(() => undefined);
      }
      toast.success(dest ? "Destination saved" : "Destination added — testing it now");
      onClose();
    } catch (err) {
      setError(errText(err, "Could not save"));
    }
  }

  return (
    <Sheet open onOpenChange={(o) => !o && onClose()}>
      <SheetContent side="right" className="w-full gap-0 p-0 data-[side=right]:sm:max-w-lg">
        <SheetHeader className="border-b border-border py-4 pl-4 pr-12">
          <SheetTitle>{dest ? `Edit ${dest.name}` : "Add a backup destination"}</SheetTitle>
          <SheetDescription>A bucket of yours. The key goes to the vault and is never shown again.</SheetDescription>
        </SheetHeader>
        <div className="flex-1 space-y-4 overflow-y-auto p-4 text-[13px]">
          {!dest && (
            <div className="space-y-1.5">
              <Label className="text-[12px] font-medium">Name</Label>
              <Input value={name} onChange={(e) => setName(e.target.value.toLowerCase())} placeholder="offsite" />
            </div>
          )}
          <div className="space-y-1.5">
            <Label className="text-[12px] font-medium">Provider</Label>
            <Select value={provider} onValueChange={(v) => pickProvider((v ?? "s3") as BackupProvider)}>
              <SelectTrigger className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {(Object.keys(PROVIDERS) as BackupProvider[]).map((p) => (
                  <SelectItem key={p} value={p}>
                    {PROVIDERS[p].label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1.5">
            <Label className="text-[12px] font-medium">Endpoint{provider === "s3" ? " (optional)" : ""}</Label>
            <Input
              className="font-mono text-xs"
              value={endpoint}
              onChange={(e) => setEndpoint(e.target.value)}
              placeholder={preset.endpoint || "AWS’s own endpoint for the region"}
            />
            {provider === "minio" && (
              <p className="text-[11px] text-muted-foreground">
                A private address (LAN, localhost) also needs a{" "}
                <Link href="/settings?tab=egress" className="underline">
                  Server Egress
                </Link>{" "}
                entry — the server is what talks to it.
              </p>
            )}
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label className="text-[12px] font-medium">Bucket</Label>
              <Input className="font-mono text-xs" value={bucket} onChange={(e) => setBucket(e.target.value)} />
            </div>
            <div className="space-y-1.5">
              <Label className="text-[12px] font-medium">Folder (optional)</Label>
              <Input className="font-mono text-xs" value={prefix} onChange={(e) => setPrefix(e.target.value)} placeholder="backups" />
            </div>
          </div>
          <div className="space-y-1.5">
            <Label className="text-[12px] font-medium">Region</Label>
            <Input className="font-mono text-xs" value={region} onChange={(e) => setRegion(e.target.value)} />
          </div>
          <label className="flex items-center gap-2 text-[13px]">
            <input type="checkbox" checked={pathStyle} onChange={(e) => setPathStyle(e.target.checked)} />
            Path-style addresses (MinIO and most self-hosted stores)
          </label>
          <div className="space-y-1.5">
            <Label className="text-[12px] font-medium">Access key ID</Label>
            <Input
              className="font-mono text-xs"
              value={accessKeyId}
              onChange={(e) => setAccessKeyId(e.target.value)}
              placeholder={dest?.hasKey ? "stored — leave empty to keep" : ""}
              autoComplete="off"
            />
          </div>
          <div className="space-y-1.5">
            <Label className="text-[12px] font-medium">Secret access key</Label>
            <Input
              type="password"
              className="font-mono text-xs"
              value={secretAccessKey}
              onChange={(e) => setSecretAccessKey(e.target.value)}
              placeholder={dest?.hasKey ? "stored — leave empty to keep" : ""}
              autoComplete="new-password"
            />
            <p className="text-[11px] text-muted-foreground">
              Give the key only this bucket: put, get, delete and multipart upload. It does not need to list other buckets.
            </p>
          </div>
          {error && <Notice tone="error">{error}</Notice>}
        </div>
        <SheetFooter className="flex-row justify-end gap-2 border-t border-border p-4">
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button onClick={() => void save()} disabled={saving || !bucket.trim() || (!dest && !name.trim())}>
            {saving && <Loader2 className="size-4 animate-spin" />}
            Save
          </Button>
        </SheetFooter>
      </SheetContent>
    </Sheet>
  );
}

function DeleteDestinationDialog({ dest, onClose }: { dest: BackupDestination; onClose: () => void }) {
  const m = useBackupDestinationMutations();
  const [typed, setTyped] = useState("");
  const inUse = (dest.usedBy ?? []).length > 0;
  async function remove() {
    try {
      await m.remove.mutateAsync(dest.id);
      toast.success(`${dest.name} removed`);
      onClose();
    } catch (err) {
      toast.error(errText(err, "Could not delete"));
    }
  }
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="text-foreground">Remove {dest.name}</DialogTitle>
        </DialogHeader>
        <div className="space-y-3 text-[13px]">
          {inUse ? (
            <Notice tone="warn">
              Policies still write here: {(dest.usedBy ?? []).map((u) => u.name).join(", ")}. Move or delete them first.
            </Notice>
          ) : (
            <p className="text-muted-foreground">
              Ibrahim forgets the bucket and its key. Backups already in the bucket are not touched.
            </p>
          )}
          {!inUse && (
            <div className="space-y-1.5">
              <Label className="text-[11px] font-normal text-fg-subtle">
                Type <span className="text-foreground">{dest.name}</span> to confirm
              </Label>
              <Input value={typed} onChange={(e) => setTyped(e.target.value)} autoComplete="off" />
            </div>
          )}
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          {!inUse && (
            <Button
              className="bg-error text-background hover:bg-error/90"
              disabled={typed !== dest.name || m.remove.isPending}
              onClick={() => void remove()}
            >
              Remove
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
