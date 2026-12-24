"use client";

// The dialogs of one database, wherever it runs: Connect (password + addresses),
// Logs, Delete (workload AND data, name typed back) and Attach to an application.
// `db.place` picks the routes; nothing here asks which kind of place it is except
// to word a sentence.

import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Eye, Loader2, RefreshCw } from "lucide-react";

import { toast } from "@/components/api/toast";
import { confirmAction, confirmEnvironmentAction, Notice } from "@/components/ops";
import { CopyBlock } from "@/components/telemetry/CopyBlock";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useApplicationEnvironments, useApplications } from "@/hooks/api/useApplications";
import { useManagedDatabaseLogs, useManagedDatabaseMutations } from "@/hooks/api/useDatabases";
import { queryKeys } from "@/hooks/api/queryKeys";
import { api } from "@/lib/api";
import type { ManagedDatabase, ManagedDatabaseCredentials, ManagedEngine } from "@/lib/api/endpoints/databases";

import { errText, placeName, placeNoun } from "./shared";

// ---- connect -------------------------------------------------------------------------------

export function ConnectDialog({ db, onClose }: { db: ManagedDatabase; onClose: () => void }) {
  const m = useManagedDatabaseMutations();
  const [creds, setCreds] = useState<ManagedDatabaseCredentials | null>(null);

  async function reveal() {
    try {
      setCreds(await m.reveal.mutateAsync(db));
    } catch (err) {
      toast.error(errText(err, "Could not read the credentials"));
    }
  }

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>Connect to {db.name}</DialogTitle>
        </DialogHeader>
        <div className="space-y-3">
          <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-[13px]">
            <dt className="text-muted-foreground">Engine</dt>
            <dd className="text-foreground">
              {db.engineLabel} {db.version}
            </dd>
            <dt className="text-muted-foreground">Runs on</dt>
            <dd className="text-foreground">{placeName(db.place)}</dd>
            <dt className="text-muted-foreground">User</dt>
            <dd className="text-foreground">{db.username}</dd>
            {db.database && (
              <>
                <dt className="text-muted-foreground">Database</dt>
                <dd className="text-foreground">{db.database}</dd>
              </>
            )}
            <dt className="text-muted-foreground">Port</dt>
            <dd className="tabular-nums text-foreground">
              {db.port}
              {db.secondaryPort ? ` (HTTP) · ${db.secondaryPort} (native)` : ""}
            </dd>
          </dl>
          {!creds ? (
            <Notice tone="info">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p>The password and connection strings are shown on request. Each time is recorded in the audit log.</p>
                <Button size="sm" disabled={m.reveal.isPending} onClick={() => void reveal()}>
                  {m.reveal.isPending ? <Loader2 className="size-3.5 animate-spin" /> : <Eye className="size-3.5" />} Show password
                </Button>
              </div>
            </Notice>
          ) : (
            <div className="show-scrollbar max-h-[55vh] space-y-3 overflow-y-auto">
              <CopyBlock label="Password" text={creds.password} />
              {creds.connections.map((c) => (
                <div key={c.from} className="space-y-1.5">
                  <p className="text-[13px] font-medium text-foreground">{c.title}</p>
                  <p className="text-[12px] text-muted-foreground">{c.detail}</p>
                  {c.urls.map((u) => (
                    <CopyBlock key={u.label} label={u.label} text={u.url} />
                  ))}
                </div>
              ))}
              {db.place.kind === "node" && db.access === "local" && (
                <p className="text-[12px] text-muted-foreground">
                  From your own computer, open an SSH tunnel to the server first, for example{" "}
                  <code className="font-mono">
                    ssh -L {db.port}:127.0.0.1:{db.port} user@server
                  </code>
                  , then use the first connection string.
                </p>
              )}
            </div>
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

// ---- logs ----------------------------------------------------------------------------------

export function LogsDialog({ db, onClose }: { db: ManagedDatabase; onClose: () => void }) {
  const logs = useManagedDatabaseLogs(db);
  const lines = logs.data?.lines ?? [];
  const where = placeNoun(db.place);
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle>Logs of {db.name}</DialogTitle>
        </DialogHeader>
        {logs.data?.detail && (
          <Notice tone="warn">
            <p>{logs.data.detail}</p>
          </Notice>
        )}
        {logs.isFetching && !logs.data ? (
          <p className="flex items-center gap-2 text-[13px] text-muted-foreground">
            <Loader2 className="size-3.5 animate-spin" /> Asking the {where}…
          </p>
        ) : logs.error ? (
          <Notice tone="error">
            <p>{errText(logs.error, `The ${where} did not answer.`)}</p>
          </Notice>
        ) : lines.length === 0 ? (
          <p className="text-[13px] text-muted-foreground">The database has printed nothing yet.</p>
        ) : (
          <pre className="show-scrollbar max-h-[60vh] overflow-auto rounded-md bg-muted/60 p-3 font-mono text-[11px] leading-relaxed text-foreground">
            {lines.join("\n")}
          </pre>
        )}
        <DialogFooter>
          <Button variant="outline" disabled={logs.isFetching} onClick={() => void logs.refetch()}>
            <RefreshCw className={logs.isFetching ? "size-3.5 animate-spin" : "size-3.5"} /> Refresh
          </Button>
          <Button variant="outline" onClick={onClose}>
            Close
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// ---- delete --------------------------------------------------------------------------------

export function DeleteDialog({ db, canReach, onClose }: { db: ManagedDatabase; canReach: boolean; onClose: () => void }) {
  const m = useManagedDatabaseMutations();
  const [typed, setTyped] = useState("");
  // a place that cannot be reached can only have the record dropped
  const [forget, setForget] = useState(!canReach);
  const where = placeNoun(db.place);

  async function submit() {
    try {
      const res = await m.remove.mutateAsync({ db, confirm: typed, forget });
      toast.success(res.removedOnHost ? `${db.name} and its data were deleted` : `${db.name} was removed from Ibrahim. Nothing was changed on the ${where}.`);
      onClose();
    } catch (err) {
      toast.error(errText(err, "Could not delete the database"));
    }
  }

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>
            Delete {db.name} on {placeName(db.place)}?
          </DialogTitle>
        </DialogHeader>
        <div className="space-y-3 text-[13px]">
          {forget ? (
            <p className="text-muted-foreground">
              Only Ibrahim’s record and the stored password are removed. <code className="font-mono">{db.container}</code> and its data stay on
              the {where}, and Ibrahim will no longer manage them.
            </p>
          ) : (
            <p className="text-muted-foreground">
              The database and <span className="text-foreground">all of its data</span> are deleted from the {where}
              {db.place.kind === "cluster" ? ", including its disk" : ""}. This cannot be undone. To keep the data, stop the database instead.
              Applications that were given its address keep that setting and will fail to connect.
            </p>
          )}
          {!canReach ? (
            <Notice tone="warn">
              <p>This {where} cannot be reached for databases right now, so only the record can be removed.</p>
            </Notice>
          ) : (
            <label className="flex items-start gap-2 text-[12px] text-muted-foreground">
              <input type="checkbox" className="mt-0.5" checked={forget} onChange={(ev) => setForget(ev.target.checked)} />
              Only remove it from Ibrahim; leave the database and its data on the {where}
            </label>
          )}
          <div className="space-y-1.5">
            <Label htmlFor="db-delete-name">
              Type <span className="font-medium text-foreground">{db.name}</span> to confirm
            </Label>
            <Input id="db-delete-name" autoFocus value={typed} onChange={(ev) => setTyped(ev.target.value)} />
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="destructive" disabled={typed !== db.name || m.remove.isPending} onClick={() => void submit()}>
            {m.remove.isPending && <Loader2 className="size-3.5 animate-spin" />}
            {forget ? "Remove record" : "Delete database"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// ---- attach to an application ----------------------------------------------------------------

const KEY_RE = /^[A-Za-z_][A-Za-z0-9_]*$/;

/**
 * Give an application's environment this database's connection string as a secret
 * setting. The server says first whether the two can reach each other and at which
 * address (a dry run); nothing is written until the button is pressed.
 */
export function AttachDialog({ db, engine, onClose }: { db: ManagedDatabase; engine: ManagedEngine | undefined; onClose: () => void }) {
  const m = useManagedDatabaseMutations();
  const apps = useApplications({ limit: 100 });
  const [appId, setAppId] = useState("");
  const [envId, setEnvId] = useState("");
  const [key, setKey] = useState(engine?.defaultEnvKey ?? "DATABASE_URL");
  const envs = useApplicationEnvironments(appId || null);

  const appItems = apps.data?.items ?? [];
  const envItems = envs.data?.items ?? [];
  const app = appItems.find((a) => a.id === appId);
  const env = envItems.find((e) => e.id === envId);
  const keyOk = KEY_RE.test(key);

  // the server's answer to "would this work, and under which name" — a read, so a query
  const preview = useQuery({
    queryKey: [...queryKeys.managedDatabases(), "attach-preview", db.id, appId, envId, key],
    queryFn: () => api.managedDatabases.attach(db.id, { applicationId: appId, environmentId: envId, key, dryRun: true }),
    enabled: !!appId && !!envId && keyOk,
    retry: false,
    staleTime: 0,
  });
  const plan = preview.data;

  async function submit() {
    if (!app || !env || !plan?.reachable) return;
    const confirmEnvironment = await confirmEnvironmentAction(env, {
      title: plan.exists ? `Replace ${key} on ${app.name} (${env.name})?` : `Give ${app.name} (${env.name}) the address of ${db.name}?`,
      description: plan.exists
        ? `${env.name} already has a setting named ${key}. Its value is replaced with the connection string of ${db.name}, password included, stored as a secret. It takes effect on the next deploy.`
        : `Adds ${key} to ${env.name} as a secret: the connection string of ${db.name}, password included. It takes effect on the next deploy.`,
      confirmLabel: plan.exists ? "Replace setting" : "Add setting",
      tone: plan.exists ? "danger" : "default",
    });
    if (confirmEnvironment === null) return;
    try {
      await m.attach.mutateAsync({ db, body: { applicationId: app.id, environmentId: env.id, key, overwrite: plan.exists, confirmEnvironment } });
      toast.success(`${key} added to ${app.name} (${env.name}). Deploy it to start using the database.`);
      onClose();
    } catch (err) {
      toast.error(errText(err, "Could not add the setting"));
    }
  }

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Attach {db.name} to an application</DialogTitle>
        </DialogHeader>
        <div className="space-y-3 text-[13px]">
          <p className="text-muted-foreground">
            The application gets this database’s connection string as a secret setting. Nothing about the database changes.
          </p>
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label>Application</Label>
              <Select
                value={appId}
                onValueChange={(v) => {
                  setAppId(v ?? "");
                  setEnvId("");
                }}
              >
                <SelectTrigger className="w-full">
                  <SelectValue placeholder={apps.isLoading ? "Loading…" : "Pick an application"} />
                </SelectTrigger>
                <SelectContent>
                  {appItems.map((a) => (
                    <SelectItem key={a.id} value={a.id}>
                      {a.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label>Environment</Label>
              <Select value={envId} onValueChange={(v) => setEnvId(v ?? "")} disabled={!appId}>
                <SelectTrigger className="w-full">
                  <SelectValue placeholder={!appId ? "Pick an application first" : envs.isLoading ? "Loading…" : "Pick an environment"} />
                </SelectTrigger>
                <SelectContent>
                  {envItems.map((e) => (
                    <SelectItem key={e.id} value={e.id}>
                      {e.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="db-attach-key">Setting name</Label>
            <Input id="db-attach-key" value={key} onChange={(ev) => setKey(ev.target.value.trim())} className="font-mono" />
            {!keyOk && <p className="text-[12px] text-error">Letters, digits and _, not starting with a digit.</p>}
          </div>

          {preview.isFetching && (
            <p className="flex items-center gap-2 text-[12px] text-muted-foreground">
              <Loader2 className="size-3.5 animate-spin" /> Checking that the two can reach each other…
            </p>
          )}
          {preview.error && !preview.isFetching && (
            <Notice tone="error">
              <p>{errText(preview.error, "Could not check this environment.")}</p>
            </Notice>
          )}
          {plan && !preview.isFetching && !plan.reachable && (
            <Notice tone="warn">
              <p>{plan.reason}</p>
            </Notice>
          )}
          {plan && !preview.isFetching && plan.reachable && (
            <Notice tone="info">
              <div className="space-y-1">
                <p>
                  {env?.name} will connect to{" "}
                  <code className="font-mono text-foreground">
                    {plan.host}:{plan.port}
                  </code>
                  .
                </p>
                {plan.note && <p>{plan.note}</p>}
                {plan.exists && <p>{env?.name} already has a setting named {key}; attaching replaces it.</p>}
              </div>
            </Notice>
          )}
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button className="cta" disabled={!plan?.reachable || preview.isFetching || m.attach.isPending} onClick={() => void submit()}>
            {m.attach.isPending && <Loader2 className="size-3.5 animate-spin" />}
            Attach
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** Stop and restart interrupt whatever is connected, so both ask first. */
export async function confirmControl(db: ManagedDatabase, op: "start" | "stop" | "restart"): Promise<boolean> {
  if (op === "start") return true;
  return confirmAction(
    op === "stop"
      ? {
          title: `Stop ${db.name} on ${placeName(db.place)}?`,
          description: "The database stops and stays stopped until someone starts it. Its data is kept. Anything connected to it loses its connection.",
          confirmLabel: "Stop",
          tone: "danger",
          typed: db.name,
        }
      : {
          title: `Restart ${db.name} on ${placeName(db.place)}?`,
          description: "The database is stopped and started again. Open connections are dropped and it is unavailable for a short while.",
          confirmLabel: "Restart",
          tone: "danger",
        },
  );
}
