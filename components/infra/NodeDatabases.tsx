"use client";

// One-click databases on a server: pick an engine, give it a name, press Create.
// The host runs it as a Docker container with its own volume (agent-go/database.go);
// the plane makes the password and keeps it in the vault. Everything else — version,
// port, who may reach it, memory — has a default and sits under "More options".
//
// Stopping keeps the data. Deleting removes the container AND the data, so it asks for
// the name typed back. Whether a database is running is read from the host's heartbeat.

import { useMemo, useState } from "react";
import { Database, Eye, Loader2, Plus, RefreshCw, ScrollText, Trash2 } from "lucide-react";

import { toast } from "@/components/api/toast";
import { AdvancedSection } from "@/components/apps/AdvancedSection";
import { ChoiceGrid, ChoiceTile, confirmAction, EmptyState, Notice, Panel, Pill, StatusPill, type Status } from "@/components/ops";
import { IntegrationMark } from "@/components/settings/IntegrationMark";
import { CopyBlock } from "@/components/telemetry/CopyBlock";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Sheet, SheetContent, SheetDescription, SheetFooter, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { useCanGovernEgress } from "@/hooks/api/useEgress";
import { useDatabaseMutations, useHostDatabaseLogs, useHostDatabases } from "@/hooks/api/useInfra";
import { isApiError } from "@/lib/api";
import { API_BASE } from "@/lib/api/config";
import type {
  DatabaseCredentials,
  DatabaseEngine,
  DatabaseEngineId,
  DatabaseSupport,
  HostDatabase,
  InfraNode,
} from "@/lib/api/endpoints/infra";

const errText = (err: unknown, fallback: string) => (isApiError(err) ? err.message : fallback);

/** the id IntegrationMark knows each engine by */
const MARK: Record<DatabaseEngineId, string> = {
  postgres: "postgresql",
  mysql: "mysql",
  mariadb: "mariadb",
  mongodb: "mongodb",
  redis: "redis",
  elasticsearch: "elasticsearch",
  clickhouse: "clickhouse",
};

function EngineMark({ engine, label }: { engine: DatabaseEngineId; label: string }) {
  return <IntegrationMark id={MARK[engine]} label={label} className="size-4" fallback={<Database />} />;
}

const STATE: Record<HostDatabase["state"], { tone: Status; label: string }> = {
  creating: { tone: "info", label: "creating" },
  starting: { tone: "info", label: "starting" },
  running: { tone: "ok", label: "running" },
  unhealthy: { tone: "warn", label: "unhealthy" },
  stopped: { tone: "neutral", label: "stopped" },
  failed: { tone: "error", label: "failed" },
  missing: { tone: "error", label: "missing" },
  unknown: { tone: "neutral", label: "unknown" },
};

const NAME_RE = /^[a-z][a-z0-9-]{0,27}$/;

export function NodeDatabases({ node }: { node: InfraNode }) {
  const list = useHostDatabases(node.id);
  const m = useDatabaseMutations(node.id);
  const isAdmin = useCanGovernEgress();
  const [creating, setCreating] = useState(false);
  const [connecting, setConnecting] = useState<HostDatabase | null>(null);
  const [logsOf, setLogsOf] = useState<HostDatabase | null>(null);
  const [deleting, setDeleting] = useState<HostDatabase | null>(null);

  const data = list.data;
  const support = data?.support;
  const items = data?.items ?? [];
  const canManage = Boolean(support?.supported);

  async function control(d: HostDatabase, op: "start" | "stop" | "restart") {
    const ok =
      op === "stop"
        ? await confirmAction({
            title: `Stop ${d.name} on ${node.name}?`,
            description: "The database stops and stays stopped until someone starts it. Its data is kept. Anything connected to it loses its connection.",
            confirmLabel: "Stop",
            tone: "danger",
            typed: d.name,
          })
        : op === "restart"
          ? await confirmAction({
              title: `Restart ${d.name} on ${node.name}?`,
              description: "The database is stopped and started again. Open connections are dropped and it is unavailable for a few seconds.",
              confirmLabel: "Restart",
              tone: "danger",
            })
          : true;
    if (!ok) return;
    try {
      await m.control.mutateAsync({ dbId: d.id, op });
      toast.success(`${d.name} ${op === "stop" ? "stopped" : op === "start" ? "started" : "restarted"}`);
    } catch (err) {
      toast.error(errText(err, `Could not ${op} ${d.name}`));
    }
  }

  async function retry(d: HostDatabase) {
    try {
      const res = await m.retry.mutateAsync(d.id);
      if (res.state === "failed") toast.error(res.lastError ?? `${d.name} could not be created`);
      else toast.success(res.state === "creating" ? `Creating ${d.name}…` : `${d.name} is running`);
    } catch (err) {
      toast.error(errText(err, "Could not try again"));
    }
  }

  if (list.isLoading) {
    return (
      <Panel title="Databases">
        <p className="flex items-center gap-2 text-[13px] text-muted-foreground">
          <Loader2 className="size-3.5 animate-spin" /> Loading…
        </p>
      </Panel>
    );
  }
  if (list.error || !data) {
    return <EmptyState icon={<Database />} title="Databases could not be loaded" description={errText(list.error, "The server did not answer.")} />;
  }

  return (
    <div className="space-y-3">
      {support?.block && <DatabaseBlockNotice node={node} support={support} hasItems={items.length > 0} />}
      <Panel
        title="Databases"
        description="Databases Ibrahim created on this server, each a Docker container with its own data volume."
        meta={
          canManage && (
            <Button size="sm" className="cta" onClick={() => setCreating(true)}>
              <Plus className="size-3.5" /> New database
            </Button>
          )
        }
      >
        {items.length === 0 ? (
          <EmptyState
            icon={<Database />}
            title="No databases on this server"
            description="Pick an engine and a name; the server pulls the image, creates a volume for the data and starts it with a generated password."
            action={
              canManage ? (
                <Button size="sm" onClick={() => setCreating(true)}>
                  <Plus className="size-3.5" /> New database
                </Button>
              ) : undefined
            }
          />
        ) : (
          <div className="divide-y divide-border">
            {items.map((d) => {
              const st = STATE[d.state] ?? STATE.unknown;
              const settled = d.state !== "creating" && d.state !== "failed";
              const up = d.state === "running" || d.state === "starting" || d.state === "unhealthy";
              return (
                <div key={d.id} className="flex flex-wrap items-start gap-3 py-2.5 first:pt-0 last:pb-0">
                  <StatusPill status={st.tone} className="mt-0.5 w-[74px] shrink-0 justify-center">
                    {st.label}
                  </StatusPill>
                  <div className="min-w-0 flex-1 space-y-0.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <EngineMark engine={d.engine} label={d.engineLabel} />
                      <span className="text-[13px] font-medium text-foreground">{d.name}</span>
                      <Pill>
                        {d.engineLabel} {d.version}
                      </Pill>
                      {d.access === "public" && <Pill>open to every network</Pill>}
                      {d.stale && <Pill>last known — server offline</Pill>}
                    </div>
                    <p className="text-[12px] tabular-nums text-muted-foreground">
                      port {d.port}
                      {d.secondaryPort ? ` · native ${d.secondaryPort}` : ""}
                      {d.access === "local" ? " · this server only" : ""}
                      {d.memoryMb ? ` · ${d.memoryMb} MB` : ""}
                    </p>
                    {d.state === "creating" && (
                      <p className="flex items-center gap-1.5 text-[12px] text-muted-foreground">
                        <Loader2 className="size-3 animate-spin" /> Pulling the image and starting it. A first pull can take a few minutes.
                      </p>
                    )}
                    {d.state === "missing" && (
                      <p className="text-[12px] text-error">
                        The server no longer lists this container. It may have been removed on the host by hand.
                      </p>
                    )}
                    {d.lastError && <pre className="whitespace-pre-wrap font-mono text-[11px] text-error">{d.lastError}</pre>}
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {settled && (
                      <Button size="sm" variant="outline" onClick={() => setConnecting(d)}>
                        <Eye className="size-3.5" /> Connect
                      </Button>
                    )}
                    {canManage && settled && (
                      <>
                        <Button size="sm" variant="ghost" onClick={() => setLogsOf(d)}>
                          <ScrollText className="size-3.5" /> Logs
                        </Button>
                        {up ? (
                          <>
                            <Button size="sm" variant="ghost" disabled={m.control.isPending} onClick={() => void control(d, "restart")}>
                              Restart
                            </Button>
                            <Button size="sm" variant="ghost" disabled={m.control.isPending} onClick={() => void control(d, "stop")}>
                              Stop
                            </Button>
                          </>
                        ) : (
                          <Button size="sm" variant="outline" disabled={m.control.isPending} onClick={() => void control(d, "start")}>
                            Start
                          </Button>
                        )}
                      </>
                    )}
                    {canManage && d.state === "failed" && (
                      <Button size="sm" variant="outline" disabled={m.retry.isPending} onClick={() => void retry(d)}>
                        Try again
                      </Button>
                    )}
                    {isAdmin && d.state !== "creating" && (
                      <Button size="icon" variant="ghost" aria-label={`Delete ${d.name}`} onClick={() => setDeleting(d)}>
                        <Trash2 className="size-3.5" />
                      </Button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </Panel>

      {creating && (
        <CreateSheet
          node={node}
          engines={data.engines}
          hostMemMb={data.host.memTotalMb}
          taken={items.map((d) => d.name)}
          isAdmin={isAdmin}
          onClose={() => setCreating(false)}
        />
      )}
      {connecting && <ConnectDialog node={node} db={connecting} onClose={() => setConnecting(null)} />}
      {logsOf && <LogsDialog node={node} db={logsOf} onClose={() => setLogsOf(null)} />}
      {deleting && <DeleteDialog node={node} db={deleting} canReach={canManage} onClose={() => setDeleting(null)} />}
    </div>
  );
}

// ---- why it cannot be used here ------------------------------------------------------------

function DatabaseBlockNotice({ node, support, hasItems }: { node: InfraNode; support: DatabaseSupport; hasItems: boolean }) {
  const isAdmin = useCanGovernEgress();
  const m = useDatabaseMutations(node.id);
  const block = support.block;
  if (!block) return null;

  async function allow() {
    if (
      !(await confirmAction({
        title: `Allow databases on ${node.name}?`,
        description: `Adds ${(block?.missingActions ?? []).join(", ")} to this server's command policy, so members who can edit servers can create, stop and start databases on it.`,
        confirmLabel: "Allow",
        tone: "danger",
      }))
    )
      return;
    try {
      await m.enable.mutateAsync();
      toast.success("Databases allowed on this server");
    } catch (err) {
      toast.error(errText(err, "Could not update the policy"));
    }
  }

  if (block.code === "not_enabled") {
    return (
      <Notice tone="info">
        <div className="space-y-2">
          <p>
            Creating databases needs the server owner’s consent on the server itself. Re-run the agent install there with{" "}
            <code className="font-mono">--allow-database</code>, repeating any other <code className="font-mono">--allow-*</code> flags it
            already has:
          </p>
          <pre className="overflow-x-auto rounded-md bg-muted/60 p-2 font-mono text-[11px] text-foreground">
            {`sudo ibrahim-agent install --url ${API_BASE} --allow-database`}
          </pre>
          <p className="text-[12px] text-muted-foreground">The server keeps its enrollment; no join token is needed.</p>
        </div>
      </Notice>
    );
  }
  if (block.code === "policy") {
    return (
      <Notice tone="info">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p>
            {isAdmin
              ? "This server is ready for databases; its command policy does not allow them yet."
              : "This server’s command policy does not allow databases yet. Ask a workspace admin to allow them."}
          </p>
          {isAdmin && (
            <Button size="sm" disabled={m.enable.isPending} onClick={() => void allow()}>
              Allow databases
            </Button>
          )}
        </div>
      </Notice>
    );
  }
  return (
    <Notice tone={block.code === "offline" && hasItems ? "warn" : "info"}>
      <p>{block.message}</p>
    </Notice>
  );
}

// ---- create --------------------------------------------------------------------------------

function CreateSheet({
  node,
  engines,
  hostMemMb,
  taken,
  isAdmin,
  onClose,
}: {
  node: InfraNode;
  engines: DatabaseEngine[];
  hostMemMb: number | null;
  taken: string[];
  isAdmin: boolean;
  onClose: () => void;
}) {
  const m = useDatabaseMutations(node.id);
  const [engineId, setEngineId] = useState<DatabaseEngineId>(engines[0]?.id ?? "postgres");
  const [name, setName] = useState("");
  const [version, setVersion] = useState("");
  const [port, setPort] = useState("");
  const [memory, setMemory] = useState("");
  const [access, setAccess] = useState<"local" | "public">("local");

  const engine = engines.find((e) => e.id === engineId) ?? engines[0];
  // an engine's version, port and memory are its own: picking another engine starts them over
  function pickEngine(id: DatabaseEngineId) {
    if (id === engineId) return;
    setEngineId(id);
    setVersion("");
    setPort("");
    setMemory("");
  }

  const memoryMb = memory.trim() ? Number(memory) : undefined;
  const portNum = port.trim() ? Number(port) : undefined;
  const problem = useMemo(() => {
    if (!engine) return "No engines are offered.";
    if (!name) return null;
    if (!NAME_RE.test(name)) return "Lowercase letters, digits and -, starting with a letter, up to 28 characters.";
    if (taken.includes(name)) return `A database named ${name} already exists on this server.`;
    if (portNum !== undefined && (!Number.isInteger(portNum) || portNum < 1024 || portNum > 65535)) return "The port must be between 1024 and 65535.";
    if (memoryMb !== undefined && (!Number.isInteger(memoryMb) || memoryMb < 128)) return "Memory must be at least 128 MB.";
    if (memoryMb !== undefined && engine.minMemoryMb && memoryMb < engine.minMemoryMb) return `${engine.label} needs at least ${engine.minMemoryMb} MB.`;
    return null;
  }, [engine, name, taken, portNum, memoryMb]);

  const needs = engine?.defaultMemoryMb ?? null;
  const tight = needs != null && hostMemMb != null && needs > hostMemMb * 0.6;

  async function submit() {
    if (!engine || !name || problem) return;
    if (
      access === "public" &&
      !(await confirmAction({
        title: `Open ${name} to every network?`,
        description:
          "The port is published on every network interface of this server, and Docker does that past the host firewall (UFW). Anyone who can reach the server can try the password, and the connection is not encrypted. Restrict it with your cloud firewall.",
        confirmLabel: "Create and open it",
        tone: "danger",
        typed: name,
      }))
    )
      return;
    try {
      const res = await m.create.mutateAsync({
        name,
        engine: engine.id,
        ...(version ? { version } : {}),
        ...(portNum !== undefined ? { port: portNum } : {}),
        ...(memoryMb !== undefined ? { memoryMb } : {}),
        access,
      });
      if (res.state === "failed") toast.error(res.lastError ?? `${name} could not be created`);
      else if (res.state === "creating") toast.info(`Creating ${name}. The server is pulling the image.`);
      else toast.success(`${name} is running`);
      onClose();
    } catch (err) {
      toast.error(errText(err, "Could not create the database"));
    }
  }

  return (
    <Sheet open onOpenChange={(o) => !o && onClose()}>
      <SheetContent side="right" className="w-full gap-0 p-0 data-[side=right]:sm:max-w-lg">
        <SheetHeader className="border-b border-border p-4">
          <SheetTitle>New database on {node.name}</SheetTitle>
          <SheetDescription>Pick an engine and a name. The password is generated and kept for you.</SheetDescription>
        </SheetHeader>
        <div className="flex-1 space-y-4 overflow-y-auto p-4">
          <div className="space-y-1.5">
            <Label>Engine</Label>
            <ChoiceGrid label="Engine">
              {engines.map((e) => (
                <ChoiceTile
                  key={e.id}
                  icon={<EngineMark engine={e.id} label={e.label} />}
                  title={e.label}
                  hint={e.blurb}
                  selected={e.id === engineId}
                  onSelect={() => pickEngine(e.id)}
                />
              ))}
            </ChoiceGrid>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="db-name">Name</Label>
            <Input
              id="db-name"
              autoFocus
              placeholder="orders"
              value={name}
              onChange={(ev) => setName(ev.target.value.toLowerCase())}
              onKeyDown={(ev) => ev.key === "Enter" && void submit()}
            />
            <p className="text-[12px] text-muted-foreground">
              Containers on this server reach it by this name. {problem && <span className="text-error">{problem}</span>}
            </p>
          </div>

          {tight && engine && (
            <Notice tone="warn">
              <p>
                {engine.label} is given {needs} MB by default and this server has {Math.round(hostMemMb ?? 0)} MB in total. It will run, but it
                leaves little for anything else here.
              </p>
            </Notice>
          )}

          {engine && (
            <AdvancedSection title="More options" description="Version, port, memory and who can reach it. The defaults suit most uses.">
              <div className="space-y-3">
                <div className="grid grid-cols-2 gap-3">
                  <div className="space-y-1.5">
                    <Label>Version</Label>
                    <Select value={version || engine.versions[0]} onValueChange={(v) => setVersion(v ?? "")}>
                      <SelectTrigger className="w-full">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {engine.versions.map((v, i) => (
                          <SelectItem key={v} value={v}>
                            {v}
                            {i === 0 ? " (newest)" : ""}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="db-port">Port on the server</Label>
                    <Input id="db-port" inputMode="numeric" placeholder={`${engine.defaultPort} (or the next free one)`} value={port} onChange={(ev) => setPort(ev.target.value)} />
                  </div>
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="db-memory">Memory limit (MB)</Label>
                  <Input
                    id="db-memory"
                    inputMode="numeric"
                    placeholder={engine.defaultMemoryMb ? `${engine.defaultMemoryMb}` : "No limit"}
                    value={memory}
                    onChange={(ev) => setMemory(ev.target.value)}
                  />
                  <p className="text-[12px] text-muted-foreground">
                    {engine.defaultMemoryMb
                      ? `${engine.label} always runs with a limit; half of it is its heap.`
                      : "Without a limit the database can use as much memory as the server has."}
                  </p>
                </div>
                <div className="space-y-1.5">
                  <Label>Who can reach it</Label>
                  <ChoiceGrid label="Who can reach it">
                    <ChoiceTile
                      title="This server only"
                      hint="Apps and containers on this server. Nothing outside can connect."
                      selected={access === "local"}
                      onSelect={() => setAccess("local")}
                    />
                    <ChoiceTile
                      title="Every network"
                      hint="Published on all interfaces, past the host firewall, unencrypted."
                      note={isAdmin ? undefined : "Only a workspace admin can choose this."}
                      disabled={!isAdmin}
                      selected={access === "public"}
                      onSelect={() => setAccess("public")}
                    />
                  </ChoiceGrid>
                </div>
              </div>
            </AdvancedSection>
          )}
        </div>
        <SheetFooter className="flex-row justify-end gap-2 border-t border-border p-4">
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button className="cta" disabled={!name || Boolean(problem) || m.create.isPending} onClick={() => void submit()}>
            {m.create.isPending && <Loader2 className="size-3.5 animate-spin" />}
            {m.create.isPending ? "Creating…" : "Create database"}
          </Button>
        </SheetFooter>
      </SheetContent>
    </Sheet>
  );
}

// ---- connect -------------------------------------------------------------------------------

function ConnectDialog({ node, db, onClose }: { node: InfraNode; db: HostDatabase; onClose: () => void }) {
  const m = useDatabaseMutations(node.id);
  const [creds, setCreds] = useState<DatabaseCredentials | null>(null);

  async function reveal() {
    try {
      setCreds(await m.reveal.mutateAsync(db.id));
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
            <div className="space-y-3">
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
              {db.access === "local" && (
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

function LogsDialog({ node, db, onClose }: { node: InfraNode; db: HostDatabase; onClose: () => void }) {
  const logs = useHostDatabaseLogs(node.id, db.id);
  const lines = logs.data?.lines ?? [];
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle>Logs of {db.name}</DialogTitle>
        </DialogHeader>
        {logs.isFetching && !logs.data ? (
          <p className="flex items-center gap-2 text-[13px] text-muted-foreground">
            <Loader2 className="size-3.5 animate-spin" /> Asking the server…
          </p>
        ) : logs.error ? (
          <Notice tone="error">
            <p>{errText(logs.error, "The server did not answer.")}</p>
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

function DeleteDialog({ node, db, canReach, onClose }: { node: InfraNode; db: HostDatabase; canReach: boolean; onClose: () => void }) {
  const m = useDatabaseMutations(node.id);
  const [typed, setTyped] = useState("");
  // a server that cannot be reached can only have the record dropped
  const [forget, setForget] = useState(!canReach);

  async function submit() {
    try {
      const res = await m.remove.mutateAsync({ dbId: db.id, confirm: typed, forget });
      toast.success(res.removedOnHost ? `${db.name} and its data were deleted` : `${db.name} was removed from Ibrahim. Nothing was changed on the server.`);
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
            Delete {db.name} on {node.name}?
          </DialogTitle>
        </DialogHeader>
        <div className="space-y-3 text-[13px]">
          {forget ? (
            <p className="text-muted-foreground">
              Only Ibrahim’s record and the stored password are removed. The container <code className="font-mono">{db.container}</code> and
              its data stay on the server, and Ibrahim will no longer manage them.
            </p>
          ) : (
            <p className="text-muted-foreground">
              The container and <span className="text-foreground">all of its data</span> are deleted from the server. This cannot be undone.
              To keep the data, stop the database instead.
            </p>
          )}
          {!canReach ? (
            <Notice tone="warn">
              <p>This server cannot be reached for databases right now, so only the record can be removed.</p>
            </Notice>
          ) : (
            <label className="flex items-start gap-2 text-[12px] text-muted-foreground">
              <input type="checkbox" className="mt-0.5" checked={forget} onChange={(ev) => setForget(ev.target.checked)} />
              Only remove it from Ibrahim; leave the container and data on the server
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
