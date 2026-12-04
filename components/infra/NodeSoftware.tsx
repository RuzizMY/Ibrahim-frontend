"use client";

// docs/BARE_HOST.md W1 + W2 — the closed install catalog on one host: nginx, PHP 8.1–8.4,
// Composer. The agent decides what each id installs, from which repository and with
// which secure defaults; this page only names an id and shows what it will also do.
// Installing is editor+, removing is admin-only and typed back, and the agent refuses a
// remove while a site Ibrahim manages still depends on it.

import { useState } from "react";
import { Loader2, Package, RefreshCw } from "lucide-react";

import { toast } from "@/components/api/toast";
import { EmptyState, Notice, Panel, StatusPill } from "@/components/ops";
import { WebBlockNotice } from "@/components/infra/NodeWeb";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useCanGovernEgress } from "@/hooks/api/useEgress";
import { useHostWeb, useInstallPackage, usePackageRun, useWebStatus } from "@/hooks/api/useInfra";
import { isApiError } from "@/lib/api";
import type { CatalogEntry, InfraNode } from "@/lib/api/endpoints/infra";
import { relativeTime } from "@/lib/infra-format";

const GROUPS: CatalogEntry["group"][] = ["Web servers", "Runtimes", "Tools"];
const errText = (err: unknown, fallback: string) => (isApiError(err) ? err.message : fallback);

export function NodeSoftware({ node }: { node: InfraNode }) {
  const web = useHostWeb(node.id);
  const support = web.data?.support;
  const status = useWebStatus(node.id, Boolean(support?.status));
  const install = useInstallPackage(node.id);
  const isAdmin = useCanGovernEgress();
  const [confirm, setConfirm] = useState<{ entry: CatalogEntry; remove: boolean } | null>(null);
  const [typed, setTyped] = useState("");
  const [commandId, setCommandId] = useState<string | null>(null);
  const run = usePackageRun(node.id, commandId);
  const running = Boolean(commandId) && !run.data?.done;
  const [refreshing, setRefreshing] = useState(false);

  const packages = new Map((status.data?.report.packages ?? []).map((p) => [p.id, p]));
  const canManage = Boolean(support?.manage);

  async function start() {
    if (!confirm) return;
    try {
      const res = await install.mutateAsync({ id: confirm.entry.id, ...(confirm.remove ? { remove: true } : {}) });
      setCommandId(res.commandId);
      setConfirm(null);
    } catch (err) {
      toast.error(errText(err, "Could not start"));
    }
  }

  async function refresh() {
    setRefreshing(true);
    try {
      await status.refresh();
    } catch (err) {
      toast.error(errText(err, "Could not read the host"));
    } finally {
      setRefreshing(false);
    }
  }

  if (support && !support.status) {
    return <EmptyState icon={<Package />} title="Software is not available on this node" description={support.statusReason} />;
  }
  const catalog = web.data?.catalog ?? [];
  const runningId = run.data?.params.id ?? null;

  return (
    <div className="space-y-3">
      {support?.manageBlock && <WebBlockNotice node={node} support={support} />}

      {commandId && (
        <Panel
          title={run.data ? `${run.data.params.remove ? "Removing" : "Installing"} ${run.data.params.id}` : "Starting…"}
          meta={
            !running && (
              <Button size="sm" variant="ghost" onClick={() => setCommandId(null)}>
                Dismiss
              </Button>
            )
          }
        >
          {running && (
            <div className="flex items-center gap-2 text-[13px] text-muted-foreground">
              <Loader2 className="size-4 animate-spin" />
              {run.data?.status === "pending"
                ? "Waiting for the agent to pick it up…"
                : "Working — package installs take a minute or two."}
            </div>
          )}
          {run.data?.done && run.data.error && (
            <Notice tone="error">
              {run.data.status === "rejected" ? "The agent refused: " : "It did not finish: "}
              {run.data.error}
            </Notice>
          )}
          {run.data?.result && (
            <div className="space-y-1.5 text-[13px]">
              <div className="flex items-center gap-2">
                <StatusPill status="ok">{run.data.result.status}</StatusPill>
                {run.data.result.version && <span className="tabular-nums text-muted-foreground">{run.data.result.version}</span>}
              </div>
              <ul className="list-disc space-y-0.5 pl-5 text-[12px] text-muted-foreground">
                {run.data.result.detail.map((d) => (
                  <li key={d}>{d}</li>
                ))}
              </ul>
            </div>
          )}
        </Panel>
      )}

      <Panel
        title="Software"
        meta={
          <div className="flex items-center gap-2">
            {status.data && <span className="tabular-nums">read {relativeTime(status.data.observedAt)}</span>}
            <Button size="sm" variant="ghost" onClick={() => void refresh()} disabled={refreshing || status.isFetching}>
              <RefreshCw className={refreshing || status.isFetching ? "size-3.5 animate-spin" : "size-3.5"} />
              Refresh
            </Button>
          </div>
        }
      >
        {status.isError && <Notice tone="error">{errText(status.error, "Could not read what is installed.")}</Notice>}
        <p className="mb-3 text-[12px] text-muted-foreground">
          A fixed list. Each item comes from a repository whose signing key the agent checks (or, for Traefik, a
          release whose checksum is pinned), with secure defaults applied after the install. One web server per host.
          Anything else stays a script, which needs a second approver.
        </p>
        <div className="space-y-4">
          {GROUPS.map((group) => {
            const items = catalog.filter((c) => c.group === group);
            if (!items.length) return null;
            return (
              <div key={group} className="space-y-1">
                <h3 className="text-[12px] font-medium text-muted-foreground">{group}</h3>
                <div className="divide-y divide-border">
                  {items.map((c) => {
                    const p = packages.get(c.id);
                    const known = Boolean(status.data);
                    const busy = running && runningId === c.id;
                    return (
                      <div key={c.id} className="flex flex-wrap items-center gap-3 py-2">
                        <StatusPill
                          status={!known ? "neutral" : p?.installed ? (p.active === false ? "warn" : "ok") : "neutral"}
                          className="w-[74px] shrink-0 justify-center"
                        >
                          {!known ? "…" : p?.installed ? (p.active === false ? "stopped" : "installed") : "absent"}
                        </StatusPill>
                        <div className="min-w-0 flex-1">
                          <p className="text-[13px] font-medium text-foreground">{c.label}</p>
                          <p className="text-[12px] text-muted-foreground">
                            {p?.installed && p.version ? <span className="tabular-nums">{p.version} · </span> : null}
                            {c.effects[0]}
                          </p>
                        </div>
                        {canManage && known && (
                          <div className="flex gap-1.5">
                            {!p?.installed && (
                              <Button size="sm" variant="outline" disabled={running} onClick={() => setConfirm({ entry: c, remove: false })}>
                                {busy && <Loader2 className="size-3.5 animate-spin" />}
                                Install
                              </Button>
                            )}
                            {p?.installed && isAdmin && (
                              <Button
                                size="sm"
                                variant="ghost"
                                disabled={running}
                                onClick={() => {
                                  setTyped("");
                                  setConfirm({ entry: c, remove: true });
                                }}
                              >
                                Remove
                              </Button>
                            )}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </div>
      </Panel>

      <Dialog open={!!confirm} onOpenChange={(o) => !o && setConfirm(null)}>
        <DialogContent className="sm:max-w-md">
          {confirm && (
            <>
              <DialogHeader>
                <DialogTitle className="text-foreground">
                  {confirm.remove ? "Remove" : "Install"} {confirm.entry.label} on {node.name}
                </DialogTitle>
              </DialogHeader>
              <div className="space-y-3 text-[13px]">
                {confirm.remove ? (
                  <p className="text-muted-foreground">
                    The packages are removed and their configuration kept, so a reinstall picks up where it was. The
                    agent refuses while a site Ibrahim manages depends on it.
                  </p>
                ) : (
                  <ul className="list-disc space-y-1 pl-5 text-muted-foreground">
                    {confirm.entry.effects.map((e) => (
                      <li key={e}>{e}</li>
                    ))}
                  </ul>
                )}
                {confirm.remove && (
                  <div className="space-y-1.5">
                    <Label htmlFor="pkg-confirm" className="text-[11px] font-normal text-fg-subtle">
                      Type <span className="tabular-nums text-foreground">{confirm.entry.id}</span> to confirm
                    </Label>
                    <Input id="pkg-confirm" value={typed} onChange={(e) => setTyped(e.target.value)} autoComplete="off" />
                  </div>
                )}
              </div>
              <DialogFooter>
                <Button variant="outline" onClick={() => setConfirm(null)}>
                  Cancel
                </Button>
                <Button
                  className={confirm.remove ? "bg-error text-background hover:bg-error/90" : undefined}
                  disabled={install.isPending || (confirm.remove && typed !== confirm.entry.id)}
                  onClick={() => void start()}
                >
                  {install.isPending && <Loader2 className="size-4 animate-spin" />}
                  {confirm.remove ? "Remove" : "Install"}
                </Button>
              </DialogFooter>
            </>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
