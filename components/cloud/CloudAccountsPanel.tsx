"use client";

// Inline (non-modal) cloud account management for the Cloud tab of /settings.
// Same list + editor shape as the data-source connectors on that page, so both
// integration kinds are configured the same way. Credentials go to the vault.

import { useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { ChevronRight, Cloud, Plus } from "lucide-react";
import { QueryState } from "@/components/api/QueryState";
import { useCloudAccounts } from "@/hooks/api/useCloudAccounts";
import { CLOUD_PROVIDERS, CLOUD_STATUS_DOT } from "@/components/cloud/shared";
import { CloudAccountRow } from "@/components/cloud/CloudAccountsModal";
import { CloudConnectForm } from "@/components/cloud/CloudConnectForm";

type Mode = { kind: "add" } | { kind: "view"; id: string };

export function CloudAccountsPanel() {
  const query = useCloudAccounts();
  const accounts = query.data?.items ?? [];

  // null = nothing picked yet: show the first account, or the connect form when
  // there are none. A deleted (or unknown) id falls back the same way.
  const [mode, setMode] = useState<Mode | null>(null);
  const picked = mode?.kind === "view" ? accounts.find((a) => a.id === mode.id) ?? null : null;
  const effectiveMode: Mode =
    mode?.kind === "add"
      ? mode
      : picked
        ? { kind: "view", id: picked.id }
        : accounts[0]
          ? { kind: "view", id: accounts[0].id }
          : { kind: "add" };
  const active =
    effectiveMode.kind === "view" ? accounts.find((a) => a.id === effectiveMode.id) ?? null : null;

  return (
    <div className="flex flex-col flex-1 min-h-0">
      <QueryState
        isLoading={query.isLoading}
        isError={query.isError}
        error={query.error}
        onRetry={() => query.refetch()}
        className="flex-1"
      >
        <div className="flex flex-1 min-h-0">
          {/* ── Account list ── */}
          <aside className="w-72 shrink-0 border-r border-border/60 overflow-y-auto py-5 px-4 space-y-2">
            <div className="flex items-center justify-between px-2 mb-3">
              <p className="text-[10px] font-bold tracking-[0.18em] uppercase text-muted-foreground">
                Cloud Accounts
              </p>
              <Button
                variant="ghost"
                size="icon"
                className="h-6 w-6 text-muted-foreground hover:text-foreground"
                title="Connect cloud account"
                onClick={() => setMode({ kind: "add" })}
              >
                <Plus className="h-3.5 w-3.5" />
              </Button>
            </div>

            {accounts.length === 0 && (
              <p className="px-2 text-xs text-muted-foreground">
                No cloud accounts yet. Connect AWS, GCP, Azure, DigitalOcean, Linode or Cloudflare.
              </p>
            )}

            {accounts.map((acc) => {
              const spec = CLOUD_PROVIDERS.find((p) => p.key === acc.provider);
              const isActive = effectiveMode.kind === "view" && effectiveMode.id === acc.id;
              return (
                <button
                  key={acc.id}
                  onClick={() => setMode({ kind: "view", id: acc.id })}
                  className={cn(
                    "w-full text-left flex items-center gap-3 px-3 py-3 rounded-lg border transition-all duration-200 group",
                    isActive
                      ? "border-primary/40 bg-primary/5"
                      : "border-border/50 hover:border-border bg-transparent hover:bg-muted/30",
                  )}
                >
                  <Cloud className={cn("h-4 w-4 shrink-0", isActive ? "text-primary" : "text-muted-foreground")} />
                  <span className="flex-1 min-w-0">
                    <span
                      className={cn(
                        "block text-sm font-semibold truncate",
                        isActive ? "text-foreground" : "text-muted-foreground group-hover:text-foreground",
                      )}
                    >
                      {acc.name}
                    </span>
                    <span className="block mt-0.5">
                      <Badge className={cn("text-[9px] border px-1 py-0", spec?.badge)}>
                        {spec?.label ?? acc.provider}
                      </Badge>
                    </span>
                  </span>
                  <span className="shrink-0 flex items-center gap-1.5">
                    <span
                      className={cn(
                        "h-1.5 w-1.5 rounded-full",
                        CLOUD_STATUS_DOT[acc.status] ?? "bg-amber-500",
                      )}
                    />
                    {isActive && <ChevronRight className="h-3 w-3 text-primary" />}
                  </span>
                </button>
              );
            })}
          </aside>

          {/* ── Connect form / account detail ── */}
          <main className="flex-1 overflow-y-auto">
            <div className="max-w-2xl mx-auto px-8 py-7">
              {effectiveMode.kind === "add" ? (
                <>
                  <h2 className="text-lg font-bold mb-1">Connect Cloud Account</h2>
                  <p className="text-sm text-muted-foreground mb-6">
                    Pick a provider and enter its credentials. Connected accounts drive resource
                    inventory, topology and cloud spend.
                  </p>
                  <CloudConnectForm onCreated={(acc) => setMode({ kind: "view", id: acc.id })} />
                </>
              ) : (
                active && (
                  <>
                    <h2 className="text-lg font-bold mb-1">{active.name}</h2>
                    <p className="text-sm text-muted-foreground mb-6">
                      Validate, reveal or remove the stored credentials for this account.
                    </p>
                    <CloudAccountRow account={active} />
                    {Object.keys(active.config ?? {}).length > 0 && (
                      <div className="mt-4 space-y-1.5">
                        <p className="text-[10px] font-bold tracking-[0.18em] uppercase text-muted-foreground">
                          Configuration
                        </p>
                        <div className="rounded-lg border border-border/60 bg-muted/20 p-3 space-y-1">
                          {Object.entries(active.config).map(([k, v]) => (
                            <div key={k} className="text-[11px] font-mono break-all">
                              <span className="text-muted-foreground">{k}:</span>{" "}
                              <span className="text-foreground">{String(v)}</span>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}
                  </>
                )
              )}
            </div>
          </main>
        </div>
      </QueryState>
    </div>
  );
}
