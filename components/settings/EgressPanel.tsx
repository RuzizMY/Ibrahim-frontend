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
import { Globe, Loader2, Plus, ShieldAlert, Trash2 } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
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
    <div className="p-8">
      <QueryState
        isLoading={listQ.isLoading}
        isError={listQ.isError}
        error={listQ.error}
        onRetry={() => listQ.refetch()}
      >
        <Card className="max-w-2xl">
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-sm">
              <Globe className="h-4 w-4" />
              Server egress allow-list
            </CardTitle>
            <CardDescription className="text-xs">
              Private, loopback and link-local addresses are refused before the server opens a socket. An entry here
              opts one host back in for every server-side fetch this workspace makes — a request sent from the server,
              a webhook action, a pipeline <code className="font-mono">http-test</code>.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="flex items-start gap-2 rounded-md border border-amber-500/30 bg-amber-500/5 px-3 py-2.5">
              <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-amber-500" />
              <p className="text-[11px] text-muted-foreground">
                An entry applies to the whole workspace, not to you: any member can then have the server fetch that
                host. It only reaches what the SERVER can reach — the API server&apos;s{" "}
                <code className="font-mono">localhost</code> is its own machine, not yours, so this helps with a local
                service only when the two run on the same box.{" "}
                <span className="text-foreground/70">169.254.0.0/16 and cloud metadata names are never allowed.</span>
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
                  className="h-8 font-mono text-xs"
                  spellCheck={false}
                />
                <Button size="sm" className="h-8 shrink-0 gap-1.5 text-xs" onClick={add} disabled={allow.isPending}>
                  {allow.isPending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Plus className="h-3.5 w-3.5" />}
                  Allow
                </Button>
              </div>
            ) : (
              <p className="text-xs text-muted-foreground">
                Only a workspace admin can change this list.
              </p>
            )}

            {entries.length === 0 ? (
              <p className="rounded-md border border-dashed border-border/60 px-3 py-6 text-center text-xs text-muted-foreground">
                Nothing is allow-listed — the guard refuses every private target.
              </p>
            ) : (
              <div className="divide-y divide-border/40 rounded-md border border-border/60">
                {entries.map((entry) => (
                  <div key={entry.id} className="flex items-center gap-3 px-3 py-2">
                    <code className="flex-1 truncate font-mono text-xs text-foreground">{entry.host}</code>
                    <Badge variant="outline" className="border-border/60 text-[10px] text-muted-foreground">
                      {new Date(entry.createdAt).toLocaleDateString()}
                    </Badge>
                    {canGovern && (
                      <Button
                        variant="ghost"
                        size="icon"
                        aria-label={`Remove ${entry.host}`}
                        onClick={() =>
                          revoke.mutate(entry.id, {
                            onSuccess: () => toast.success(`${entry.host} is refused again.`),
                            onError: (err) =>
                              toast.error(isApiError(err) ? err.message : "Could not remove that host"),
                          })
                        }
                      >
                        <Trash2 className="h-3.5 w-3.5 text-muted-foreground" />
                      </Button>
                    )}
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>
      </QueryState>
    </div>
  );
}
