"use client";

// Databases — every database Ibrahim created, across servers (Docker) and Kubernetes
// clusters, in one list. Create one, read its address and password, attach it to an
// application, stop or delete it. Each database also shows on its own server's page.

import { useMemo, useState } from "react";
import Link from "next/link";
import { Database, Link2, Loader2, MoreHorizontal, Plus, RefreshCw, ScrollText, Trash2 } from "lucide-react";

import { QueryState } from "@/components/api/QueryState";
import { toast } from "@/components/api/toast";
import { CreateDatabaseSheet } from "@/components/databases/CreateDatabaseSheet";
import { AttachDialog, confirmControl, ConnectDialog, DeleteDialog, LogsDialog } from "@/components/databases/DatabaseDialogs";
import { DB_STATE, EngineMark, errText, placeHref, placeName, PlaceIcon } from "@/components/databases/shared";
import { EmptyState, LedgerCard, ListSearch, ListSelect, ListToolbar, Notice, PageHeader, Pill, StatusPill } from "@/components/ops";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { useManagedDatabaseMutations, useManagedDatabases } from "@/hooks/api/useDatabases";
import { useCanGovernEgress } from "@/hooks/api/useEgress";
import type { ManagedDatabase } from "@/lib/api/endpoints/databases";
import type { DatabaseEngineId } from "@/lib/api/endpoints/infra";

type StatusFilter = "all" | "running" | "stopped" | "problem";

const bucket = (d: ManagedDatabase): Exclude<StatusFilter, "all"> | "other" =>
  d.state === "running"
    ? "running"
    : d.state === "stopped"
      ? "stopped"
      : d.state === "failed" || d.state === "missing" || d.state === "unhealthy"
        ? "problem"
        : "other";

export default function DatabasesPage() {
  const list = useManagedDatabases();
  const m = useManagedDatabaseMutations();
  const isAdmin = useCanGovernEgress();
  const [status, setStatus] = useState<StatusFilter>("all");
  const [q, setQ] = useState("");
  const [where, setWhere] = useState<"node" | "cluster" | "all">("all");
  const [engine, setEngine] = useState<DatabaseEngineId | "all">("all");
  const [creating, setCreating] = useState(false);
  const [connecting, setConnecting] = useState<ManagedDatabase | null>(null);
  const [attaching, setAttaching] = useState<ManagedDatabase | null>(null);
  const [logsOf, setLogsOf] = useState<ManagedDatabase | null>(null);
  const [deleting, setDeleting] = useState<ManagedDatabase | null>(null);

  const data = list.data;
  const items = useMemo(() => data?.items ?? [], [data]);

  const rows = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return items.filter(
      (d) =>
        (status === "all" || bucket(d) === status) &&
        (where === "all" || d.place.kind === where) &&
        (engine === "all" || d.engine === engine) &&
        (!needle || `${d.name} ${d.engineLabel} ${placeName(d.place)}`.toLowerCase().includes(needle)),
    );
  }, [items, status, where, engine, q]);

  const count = (b: StatusFilter) => (b === "all" ? items.length : items.filter((d) => bucket(d) === b).length);
  const narrowed = status !== "all" || where !== "all" || engine !== "all" || q.trim() !== "";
  const enginesInUse = useMemo(() => (data?.engines ?? []).filter((e) => items.some((d) => d.engine === e.id)), [data, items]);

  // whether a database's place can be asked to do something right now
  const reachable = (d: ManagedDatabase) =>
    d.place.kind === "cluster" ? !d.stale : Boolean(data?.places.hosts.find((h) => d.place.kind === "node" && h.nodeId === d.place.nodeId)?.supported);

  async function control(d: ManagedDatabase, op: "start" | "stop" | "restart") {
    if (!(await confirmControl(d, op))) return;
    try {
      await m.control.mutateAsync({ db: d, op });
      toast.success(`${d.name} ${op === "stop" ? "stopped" : op === "start" ? "started" : "restarted"}`);
    } catch (err) {
      toast.error(errText(err, `Could not ${op} ${d.name}`));
    }
  }

  async function retry(d: ManagedDatabase) {
    try {
      const res = await m.retry.mutateAsync(d);
      if (res.state === "failed") toast.error(res.lastError ?? `${d.name} could not be created`);
      else toast.success(res.state === "creating" ? `Creating ${d.name}…` : `${d.name} is running`);
    } catch (err) {
      toast.error(errText(err, "Could not try again"));
    }
  }

  const empty = !list.isLoading && items.length === 0;
  const newButton = (
    <Button size="sm" className="cta" onClick={() => setCreating(true)} disabled={!data}>
      <Plus className="size-3.5" /> New database
    </Button>
  );

  return (
    <div className="@container w-full space-y-5 p-3 sm:p-4">
      <PageHeader
        title="Databases"
        description="Databases Ibrahim created for you: PostgreSQL, MySQL, MariaDB, MongoDB, Redis, Elasticsearch and ClickHouse, on a server or in a Kubernetes cluster."
        empty={empty}
        actions={newButton}
      />

      {data && (!data.allowed.hosts || !data.allowed.clusters) && (
        <Notice tone="info">
          <p>
            {!data.allowed.hosts && !data.allowed.clusters
              ? "You do not have access to servers or Kubernetes, so no databases are listed."
              : !data.allowed.hosts
                ? "Databases on servers are left out: you do not have access to servers."
                : "Databases in Kubernetes are left out: you do not have access to Kubernetes."}
          </p>
        </Notice>
      )}

      <QueryState isLoading={list.isLoading} isError={list.isError} error={list.error} onRetry={() => void list.refetch()}>
        {empty ? (
          <EmptyState
            icon={<Database />}
            title="No databases yet"
            description="Pick an engine, a name and where it runs. Ibrahim starts it with a generated password and its own storage, and gives you the address."
            action={
              <Button size="sm" onClick={() => setCreating(true)}>
                <Plus className="size-3.5" /> New database
              </Button>
            }
          />
        ) : (
          <LedgerCard
            title="All databases"
            description="Every database Ibrahim created in this workspace, with where it runs and whether it is running now."
            toolbar={
              <ListToolbar<StatusFilter>
                status={{
                  value: status,
                  onChange: setStatus,
                  options: [
                    { value: "all", label: "All", count: count("all") },
                    { value: "running", label: "Running", count: count("running") },
                    { value: "stopped", label: "Stopped", count: count("stopped") },
                    { value: "problem", label: "Needs attention", count: count("problem") },
                  ],
                }}
                narrowed={narrowed}
                onClear={() => {
                  setStatus("all");
                  setWhere("all");
                  setEngine("all");
                  setQ("");
                }}
              >
                <ListSearch value={q} onChange={setQ} placeholder="Search databases…" />
                <ListSelect<"node" | "cluster">
                  value={where}
                  onChange={setWhere}
                  allLabel="Anywhere"
                  label="Where it runs"
                  options={[
                    { value: "node", label: "On a server" },
                    { value: "cluster", label: "In Kubernetes" },
                  ]}
                />
                {enginesInUse.length > 1 && (
                  <ListSelect<DatabaseEngineId>
                    value={engine}
                    onChange={setEngine}
                    allLabel="All engines"
                    label="Engine"
                    options={enginesInUse.map((e) => ({ value: e.id, label: e.label }))}
                  />
                )}
              </ListToolbar>
            }
            footer={`${rows.length} of ${items.length} · state read from each server and cluster`}
          >
            <Table className="table-roomy">
              <TableHeader>
                <TableRow>
                  <TableHead className="w-[94px]">State</TableHead>
                  <TableHead>Name</TableHead>
                  <TableHead>Runs on</TableHead>
                  <TableHead>Address</TableHead>
                  <TableHead className="w-[1%]" />
                </TableRow>
              </TableHeader>
              <TableBody>
                {rows.length === 0 && (
                  <TableRow>
                    <TableCell colSpan={5} className="py-8 text-center text-[13px] text-muted-foreground">
                      No database matches these filters.
                    </TableCell>
                  </TableRow>
                )}
                {rows.map((d) => {
                  const st = DB_STATE[d.state] ?? DB_STATE.unknown;
                  const settled = d.state !== "creating" && d.state !== "failed";
                  const up = d.state === "running" || d.state === "starting" || d.state === "unhealthy";
                  const can = reachable(d);
                  return (
                    <TableRow key={d.id}>
                      <TableCell className="align-top">
                        <StatusPill status={st.tone} className="w-[74px] justify-center">
                          {st.label}
                        </StatusPill>
                      </TableCell>
                      <TableCell className="align-top">
                        <div className="flex flex-wrap items-center gap-2">
                          <EngineMark engine={d.engine} label={d.engineLabel} />
                          <span className="text-sm font-medium text-foreground">{d.name}</span>
                          <Pill>
                            {d.engineLabel} {d.version}
                          </Pill>
                          {d.access === "public" && <Pill>open to every network</Pill>}
                        </div>
                        {d.state === "creating" && (
                          <p className="mt-1 flex items-center gap-1.5 text-[12px] text-muted-foreground">
                            <Loader2 className="size-3 animate-spin" /> {d.detail ?? "Downloading the image and starting it. A first download can take a few minutes."}
                          </p>
                        )}
                        {d.state !== "creating" && d.detail && <p className="mt-1 text-[12px] text-warn">{d.detail}</p>}
                        {d.state === "missing" && (
                          <p className="mt-1 text-[12px] text-error">It is no longer where Ibrahim created it. It may have been removed by hand.</p>
                        )}
                        {d.stale && <p className="mt-1 text-[12px] text-muted-foreground">Its {d.place.kind === "node" ? "server" : "cluster"} is not answering; this is the last known state.</p>}
                        {d.lastError && <pre className="mt-1 whitespace-pre-wrap font-mono text-[11px] text-error">{d.lastError}</pre>}
                      </TableCell>
                      <TableCell className="align-top">
                        <Link href={placeHref(d.place)} className="inline-flex items-center gap-1.5 text-[13px] text-foreground hover:underline">
                          <PlaceIcon place={d.place} className="size-3.5 text-muted-foreground" />
                          {placeName(d.place)}
                        </Link>
                        <p className="text-[12px] text-muted-foreground">{d.place.kind === "node" ? "Docker container" : "Kubernetes"}</p>
                      </TableCell>
                      <TableCell className="align-top text-[12px] tabular-nums text-muted-foreground">
                        {d.place.kind === "cluster" ? (
                          <>
                            <span className="font-mono text-foreground">{d.container}</span>:{d.port}
                            <p>inside the cluster{d.storageGb ? ` · ${d.storageGb} GB disk` : ""}{d.memoryMb ? ` · ${d.memoryMb} MB` : ""}</p>
                          </>
                        ) : (
                          <>
                            port <span className="text-foreground">{d.port}</span>
                            {d.secondaryPort ? ` · native ${d.secondaryPort}` : ""}
                            <p>{d.access === "local" ? "this server only" : "every network"}{d.memoryMb ? ` · ${d.memoryMb} MB` : ""}</p>
                          </>
                        )}
                      </TableCell>
                      <TableCell className="align-top">
                        <div className="flex items-center justify-end gap-1.5">
                          {settled && (
                            <>
                              <Button size="sm" variant="outline" onClick={() => setConnecting(d)}>
                                Connect
                              </Button>
                              <Button size="sm" variant="ghost" onClick={() => setAttaching(d)}>
                                <Link2 className="size-3.5" /> Attach
                              </Button>
                            </>
                          )}
                          {d.state === "failed" && (
                            <Button size="sm" variant="outline" disabled={m.retry.isPending || !can} onClick={() => void retry(d)}>
                              Try again
                            </Button>
                          )}
                          <DropdownMenu>
                            <DropdownMenuTrigger render={<Button variant="ghost" size="icon" className="size-7" aria-label={`More actions for ${d.name}`} />}>
                              <MoreHorizontal className="size-4" />
                            </DropdownMenuTrigger>
                            <DropdownMenuContent align="end" className="w-44">
                              <DropdownMenuItem disabled={!can || d.state === "failed"} onClick={() => setLogsOf(d)}>
                                <ScrollText className="size-3.5" /> Logs
                              </DropdownMenuItem>
                              {settled && up && (
                                <>
                                  <DropdownMenuItem disabled={!can} onClick={() => void control(d, "restart")}>
                                    <RefreshCw className="size-3.5" /> Restart
                                  </DropdownMenuItem>
                                  <DropdownMenuItem disabled={!can} onClick={() => void control(d, "stop")}>
                                    Stop
                                  </DropdownMenuItem>
                                </>
                              )}
                              {settled && !up && (
                                <DropdownMenuItem disabled={!can} onClick={() => void control(d, "start")}>
                                  Start
                                </DropdownMenuItem>
                              )}
                              {isAdmin && (d.state !== "creating" || d.place.kind === "cluster") && (
                                <>
                                  <DropdownMenuSeparator />
                                  <DropdownMenuItem variant="destructive" onClick={() => setDeleting(d)}>
                                    <Trash2 className="size-3.5" /> Delete
                                  </DropdownMenuItem>
                                </>
                              )}
                            </DropdownMenuContent>
                          </DropdownMenu>
                        </div>
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </LedgerCard>
        )}
      </QueryState>

      {creating && data && <CreateDatabaseSheet overview={data} onClose={() => setCreating(false)} />}
      {connecting && <ConnectDialog db={connecting} onClose={() => setConnecting(null)} />}
      {attaching && <AttachDialog db={attaching} engine={data?.engines.find((e) => e.id === attaching.engine)} onClose={() => setAttaching(null)} />}
      {logsOf && <LogsDialog db={logsOf} onClose={() => setLogsOf(null)} />}
      {deleting && <DeleteDialog db={deleting} canReach={reachable(deleting)} onClose={() => setDeleting(null)} />}
    </div>
  );
}
