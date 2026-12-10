"use client";

// §22.4 — the workspace's server-side egress allow-list.
//
// The SSRF guard refuses every private, loopback and link-local target before a
// socket opens: that is what stops a user-supplied URL from turning the platform
// into a probe of its own network, and it is right by default. It is wrong in one
// situation — an operator deliberately testing against a service on their own
// machine or LAN — and this is the only lever for it, shared by every server-side
// fetch (the API request tool, the catalog's "Try it", webhook actions,
// `http-test` steps).
//
// Admin-only and audited, because an entry widens what any member of the
// workspace can make the SERVER fetch. Link-local (169.254.0.0/16) and the cloud
// metadata names are refused by the API no matter who asks — that address is a
// credential endpoint, never somebody's dev server.

import { useState } from "react";
import { Globe, Loader2, Plus, ShieldAlert, ShieldCheck, Trash2 } from "lucide-react";
import { EmptyState, Frame, StatusDot, confirmAction } from "@/components/ops";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { QueryState } from "@/components/api/QueryState";
import { toast } from "@/components/api/toast";
import {
  useAllowEgressHost,
  useCanGovernEgress,
  useEgressAllowlist,
  useRevokeEgressHost,
} from "@/hooks/api/useEgress";
import { isApiError } from "@/lib/api";

export function EgressPanel() {
  const listQ = useEgressAllowlist();
  const allow = useAllowEgressHost();
  const revoke = useRevokeEgressHost();
  const canGovern = useCanGovernEgress();
  const [host, setHost] = useState("");

  const entries = listQ.data?.items ?? [];

  const add = () => {
    const value = host.trim();
    if (!value) return;
    allow.mutate(value, {
      onSuccess: () => {
        setHost("");
        toast.success(`${value} is allowed for server-side fetches.`);
      },
      onError: (err) => toast.error(isApiError(err) ? err.message : "Could not add that host"),
    });
  };

  return (
    <div className="@container w-full space-y-3 p-3 sm:p-4">
      <QueryState
        isLoading={listQ.isLoading}
        isError={listQ.isError}
        error={listQ.error}
        onRetry={() => listQ.refetch()}
      >
        <Frame
          crumbs={["workspace", "settings", "Server egress"]}
          right={
            entries.length > 0 ? (
              <span className="tabular-nums text-[11px] text-fg-subtle">
                {entries.length} {entries.length === 1 ? "host" : "hosts"}
              </span>
            ) : undefined
          }
          bodyClassName="space-y-4"
        >
          <div>
            <p className="flex items-center gap-2 text-xs font-medium text-foreground">
              <Globe className="size-4 text-fg-subtle" />
              Server egress allow-list
            </p>
            <p className="mt-0.5 text-[13px] text-muted-foreground">
              Private, loopback and link-local addresses are refused before the server opens a socket. An entry here
              opts one host back in for every server-side fetch this workspace makes — a request sent from the server,
              a webhook action, a pipeline <code className="font-mono text-xs">http-test</code>.
            </p>
          </div>

          <div className="flex items-start gap-2 rounded-md bg-warn/12 px-2.5 py-2 text-xs text-warn">
            <ShieldAlert className="mt-0.5 size-3.5 shrink-0" />
            <p>
              An entry applies to the whole workspace, not to you: any member can then have the server fetch that
              host. It only reaches what the SERVER can reach — the API server&apos;s{" "}
              <code className="font-mono">localhost</code> is its own machine, not yours, so this helps with a local
              service only when the two run on the same box.{" "}
              <span className="font-medium">169.254.0.0/16 and cloud metadata names are never allowed.</span>
            </p>
          </div>

          {canGovern ? (
            <div className="flex items-center gap-2">
              <Input
                value={host}
                onChange={(e) => setHost(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    add();
                  }
                }}
                placeholder="localhost · 192.168.1.40 · 10.0.0.0/8 · db.internal"
                className="h-8 text-xs tabular-nums"
                spellCheck={false}
              />
              <Button size="sm" className="h-8 shrink-0 gap-1.5 text-xs" onClick={add} disabled={allow.isPending}>
                {allow.isPending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Plus className="h-3.5 w-3.5" />}
                Allow
              </Button>
            </div>
          ) : (
            <p className="flex items-center gap-2 text-[13px] text-muted-foreground">
              <ShieldCheck className="size-3.5 text-fg-subtle" />
              Only a workspace admin can change this list.
            </p>
          )}

          {entries.length === 0 ? (
            <EmptyState
              icon={<Globe />}
              title="Nothing is allow-listed"
              description="The guard refuses every private target."
              className="py-10"
            />
          ) : (
            <ul className="divide-y divide-border rounded-lg border border-border bg-elev-2">
              {entries.map((entry) => (
                <li
                  key={entry.id}
                  className="flex h-9 items-center gap-3 px-3 text-xs transition-colors duration-200 hover:bg-elev-3"
                >
                  <StatusDot status="ok" />
                  <span className="flex-1 truncate tabular-nums text-foreground">{entry.host}</span>
                  <span className="shrink-0 tabular-nums text-[11px] text-fg-subtle">
                    {new Date(entry.createdAt).toLocaleDateString()}
                  </span>
                  {canGovern && (
                    <Button
                      variant="ghost"
                      size="icon"
                      className="size-7 text-fg-subtle hover:text-error"
                      aria-label={`Remove ${entry.host}`}
                      onClick={async () => {
                        if (
                          !(await confirmAction({
                            title: `Remove ${entry.host} from the egress allow-list?`,
                            description: `The server refuses requests to ${entry.host} again, so anything sending to it through the platform starts failing.`,
                            confirmLabel: "Remove host",
                          }))
                        )
                          return;
                        revoke.mutate(entry.id, {
                          onSuccess: () => toast.success(`${entry.host} is refused again.`),
                          onError: (err) =>
                            toast.error(isApiError(err) ? err.message : "Could not remove that host"),
                        });
                      }}
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </Button>
                  )}
                </li>
              ))}
            </ul>
          )}
        </Frame>
      </QueryState>
    </div>
  );
}
