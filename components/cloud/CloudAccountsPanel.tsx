"use client";

// Inline (non-modal) cloud account management for the Cloud tab of /settings.
// Same list + editor shape as the data-source connectors on that page, so both
// integration kinds are configured the same way. Credentials go to the vault.

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { ChevronRight, Plus } from "lucide-react";
import { QueryState } from "@/components/api/QueryState";
import { useCloudAccounts } from "@/hooks/api/useCloudAccounts";
import { CLOUD_PROVIDERS } from "@/components/cloud/shared";
import { Panel, StatusDot, statusTone } from "@/components/ops";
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
        <div className="flex flex-1 min-h-0 flex-col md:flex-row">
          {/* ── Account list ── */}
          <aside className="max-h-64 w-full shrink-0 space-y-1 overflow-y-auto border-b border-border px-3 py-5 md:max-h-none md:w-72 md:border-b-0 md:border-r">
            <div className="mb-3 flex items-center justify-between px-2">
              <p className="text-xs font-medium text-foreground">Cloud accounts</p>
              <Button
                variant="ghost"
                size="icon"
                className="size-6 text-fg-subtle hover:text-foreground"
                title="Connect cloud account"
                onClick={() => setMode({ kind: "add" })}
              >
                <Plus className="size-3.5" />
              </Button>
            </div>

            {accounts.length === 0 && (
              <p className="px-2 text-[13px] text-muted-foreground">
                No cloud accounts yet. Connect AWS, GCP, Azure, DigitalOcean, Linode or Cloudflare.
              </p>
            )}

            {accounts.map((acc) => {
              const spec = CLOUD_PROVIDERS.find((p) => p.key === acc.provider);
              const isActive = effectiveMode.kind === "view" && effectiveMode.id === acc.id;
              return (
                <button
                  key={acc.id}
                  type="button"
                  aria-pressed={isActive}
                  onClick={() => setMode({ kind: "view", id: acc.id })}
                  className={cn(
                    "flex h-[52px] w-full items-center gap-3 rounded-md px-2.5 text-left transition-colors duration-200 hover:bg-elev-3",
                    isActive && "bg-elev-3",
                  )}
                >
                  <StatusDot status={statusTone(acc.status)} />
                  <span className="min-w-0 flex-1">
                    <span
                      className={cn(
                        "block truncate text-[13px]",
                        isActive ? "text-foreground" : "text-muted-foreground",
                      )}
                    >
                      {acc.name}
                    </span>
                    <span className="block truncate text-[11px] text-fg-subtle">
                      {spec?.label ?? acc.provider} · {acc.status}
                    </span>
                  </span>
                  {isActive && <ChevronRight className="size-3.5 shrink-0 text-fg-subtle" />}
                </button>
              );
            })}
          </aside>

          {/* ── Connect form / account detail ── */}
          <main className="flex-1 overflow-y-auto">
            <div className="mx-auto max-w-2xl px-4 py-5 sm:px-8 sm:py-7">
              {effectiveMode.kind === "add" ? (
                <>
                  <h2 className="mb-1 text-base font-semibold">Connect Cloud Account</h2>
                  <p className="mb-6 text-[13px] text-muted-foreground">
                    Pick a provider and enter its credentials. Connected accounts drive resource
                    inventory, topology and cloud spend.
                  </p>
                  <CloudConnectForm onCreated={(acc) => setMode({ kind: "view", id: acc.id })} />
                </>
              ) : (
                active && (
                  <>
                    <h2 className="mb-1 text-base font-semibold">{active.name}</h2>
                    <p className="mb-6 text-[13px] text-muted-foreground">
                      Validate, reveal or remove the stored credentials for this account.
                    </p>
                    <CloudAccountRow account={active} />
                    {Object.keys(active.config ?? {}).length > 0 && (
                      <Panel title="Configuration" className="mt-4">
                        <dl className="space-y-1">
                          {Object.entries(active.config).map(([k, v]) => (
                            <div key={k} className="flex gap-2 break-all text-xs">
                              <dt className="shrink-0 text-fg-subtle">{k}</dt>
                              <dd className="tabular-nums text-foreground">{String(v)}</dd>
                            </div>
                          ))}
                        </dl>
                      </Panel>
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
