"use client";

// /settings → Cloudflare (CLOUDFLARE.md C0).
//
// This tab does NOT own a credential store. A Cloudflare connection is a cloud
// account with provider='cloudflare', so the connect form, test, reveal and
// delete are the shipped cloud-account paths — this screen only pins them to one
// provider and adds the thing a generic cloud screen cannot show: what the token
// is actually permitted to do.
//
// That checklist is the point of the tab. Cloudflare API tokens are scoped, and a
// token missing one permission fails silently three screens later; here it fails
// once, by name, with the exact permission to add.

import Link from "next/link";
import { useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { QueryState } from "@/components/api/QueryState";
import { CloudAccountRow } from "@/components/cloud/CloudAccountsModal";
import { CloudConnectForm } from "@/components/cloud/CloudConnectForm";
import { useCloudAccounts } from "@/hooks/api/useCloudAccounts";
import { useCloudflareCapabilities, useRecheckCloudflare } from "@/hooks/api/useCloudflare";
import type { CloudAccount } from "@/lib/api/endpoints/cloud-accounts";
import { cn } from "@/lib/utils";
import {
  CAPABILITY_ORDER,
  CAPABILITY_PHASE,
  CF_ACCENT,
  CF_ACCENT_DIM,
  CapabilityRow,
  CloudflareMark,
} from "@/components/cloudflare/shared";
import {
  ArrowRight,
  ChevronRight,
  ExternalLink,
  Loader2,
  Plus,
  RefreshCw,
  ShieldAlert,
} from "lucide-react";

type Mode = { kind: "add" } | { kind: "view"; id: string };

export function CloudflareConnectPanel() {
  const query = useCloudAccounts({ provider: "cloudflare" });
  const accounts = query.data?.items ?? [];

  // null = nothing picked: show the first account, or the connect form when there
  // are none. A deleted id falls back the same way.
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
                Cloudflare
              </p>
              <Button
                variant="ghost"
                size="icon"
                className="h-6 w-6 text-muted-foreground hover:text-foreground"
                title="Connect a Cloudflare account"
                onClick={() => setMode({ kind: "add" })}
              >
                <Plus className="h-3.5 w-3.5" />
              </Button>
            </div>

            {accounts.length === 0 && (
              <p className="px-2 text-xs text-muted-foreground">
                No Cloudflare account yet. Connect one with an API token to manage zones, DNS, cache
                and firewall rules from here.
              </p>
            )}

            {accounts.map((acc) => {
              const isActive = effectiveMode.kind === "view" && effectiveMode.id === acc.id;
              return (
                <button
                  key={acc.id}
                  onClick={() => setMode({ kind: "view", id: acc.id })}
                  className={cn(
                    "w-full text-left flex items-center gap-3 px-3 py-3 rounded-lg border transition-all duration-200 group",
                    isActive
                      ? "bg-[var(--cf-dim)] border-[var(--cf-accent)]"
                      : "border-border/50 hover:border-border bg-transparent hover:bg-muted/30",
                  )}
                  style={
                    { "--cf-accent": CF_ACCENT, "--cf-dim": CF_ACCENT_DIM } as React.CSSProperties
                  }
                >
                  <CloudflareMark className="h-6 w-6 shrink-0" />
                  <span className="flex-1 min-w-0">
                    <span
                      className={cn(
                        "block text-sm font-semibold truncate",
                        isActive ? "text-foreground" : "text-muted-foreground group-hover:text-foreground",
                      )}
                    >
                      {acc.name}
                    </span>
                    <span className="block text-[11px] text-muted-foreground truncate mt-0.5 font-mono">
                      {String(acc.config.accountId ?? "no account id")}
                    </span>
                  </span>
                  <span className="shrink-0 flex items-center gap-1.5">
                    <span
                      className={cn(
                        "h-1.5 w-1.5 rounded-full",
                        acc.status === "connected"
                          ? "bg-emerald-500 shadow-[0_0_4px_1px_rgba(16,185,129,0.6)]"
                          : acc.status === "error"
                            ? "bg-destructive"
                            : "bg-amber-500",
                      )}
                    />
                    {isActive && <ChevronRight className="h-3 w-3" style={{ color: CF_ACCENT }} />}
                  </span>
                </button>
              );
            })}
          </aside>

          {/* ── Detail / connect ── */}
          <main className="flex-1 overflow-y-auto">
            {effectiveMode.kind === "add" && (
              <ConnectView onCreated={(acc) => setMode({ kind: "view", id: acc.id })} />
            )}
            {effectiveMode.kind === "view" && active && (
              <AccountView key={active.id} account={active} />
            )}
          </main>
        </div>
      </QueryState>
    </div>
  );
}

// ─── Connect ─────────────────────────────────────────────────────────────────

function ConnectView({ onCreated }: { onCreated: (account: CloudAccount) => void }) {
  return (
    <div className="max-w-2xl mx-auto px-8 py-7">
      <div className="flex items-center gap-4 mb-6">
        <div
          className="flex h-12 w-12 items-center justify-center rounded-xl border"
          style={{ borderColor: `${CF_ACCENT}50`, background: CF_ACCENT_DIM }}
        >
          <CloudflareMark className="h-7 w-7" />
        </div>
        <div>
          <h2 className="text-lg font-bold">Connect Cloudflare</h2>
          <p className="text-sm text-muted-foreground">
            One API token unlocks zones, DNS, cache, firewall and traffic analytics.
          </p>
        </div>
      </div>

      <div
        className="h-px mb-6"
        style={{ background: `linear-gradient(to right, ${CF_ACCENT}30, transparent)` }}
      />

      <Card className="mb-6">
        <CardHeader>
          <CardTitle className="text-sm">Creating the token</CardTitle>
          <CardDescription>
            Use a scoped token, not a Global API Key — a global key cannot be narrowed and its blast
            radius is every zone on the account.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-3 text-sm">
          <ol className="space-y-1.5 text-muted-foreground list-decimal pl-4">
            <li>Cloudflare dashboard → My Profile → API Tokens → Create Token → Custom token.</li>
            <li>
              Grant at least <span className="font-mono text-foreground">Zone:Read</span> and{" "}
              <span className="font-mono text-foreground">Account Settings:Read</span>. Add{" "}
              <span className="font-mono text-foreground">DNS</span>,{" "}
              <span className="font-mono text-foreground">Zone Settings</span>,{" "}
              <span className="font-mono text-foreground">Cache Purge</span>,{" "}
              <span className="font-mono text-foreground">Firewall Services</span>,{" "}
              <span className="font-mono text-foreground">Analytics</span> for the rest.
            </li>
            <li>Scope it to the zones you want managed here, then copy the token once.</li>
            <li>
              The Account ID is on any zone&apos;s Overview page, right-hand column.
            </li>
          </ol>
          <a
            href="https://dash.cloudflare.com/profile/api-tokens"
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-1.5 text-xs"
            style={{ color: CF_ACCENT }}
          >
            Open Cloudflare API tokens
            <ExternalLink className="h-3 w-3" />
          </a>
          <p className="text-xs text-muted-foreground">
            Whatever the token can do is measured after saving — you do not have to get the
            permissions right on the first try.
          </p>
        </CardContent>
      </Card>

      <Card>
        <CardContent className="pt-6">
          <CloudConnectForm initialProvider="cloudflare" lockProvider onCreated={onCreated} />
        </CardContent>
      </Card>
    </div>
  );
}

// ─── Connected account ───────────────────────────────────────────────────────

function AccountView({ account }: { account: CloudAccount }) {
  const caps = useCloudflareCapabilities(account.id);
  const recheck = useRecheckCloudflare();
  const data = caps.data;

  const denied = data
    ? CAPABILITY_ORDER.filter((k) => data.probes[k]?.state === "denied").length
    : 0;

  return (
    <div className="max-w-2xl mx-auto px-8 py-7 space-y-6">
      {/* Header */}
      <div className="flex items-center gap-4">
        <div
          className="flex h-12 w-12 items-center justify-center rounded-xl border"
          style={{ borderColor: `${CF_ACCENT}50`, background: CF_ACCENT_DIM }}
        >
          <CloudflareMark className="h-7 w-7" />
        </div>
        <div className="min-w-0">
          <h2 className="text-lg font-bold truncate">{account.name}</h2>
          <p className="text-sm text-muted-foreground font-mono truncate">
            {data?.accountName ?? String(account.config.accountId ?? "")}
          </p>
        </div>
        <div className="ml-auto flex items-center gap-2">
          {data?.tokenValid && (
            <Badge variant="outline" className="border-emerald-500 text-emerald-500">
              token active
            </Badge>
          )}
          {data && !data.tokenValid && (
            <Badge variant="outline" className="border-destructive text-destructive">
              token {data.tokenStatus ?? "rejected"}
            </Badge>
          )}
        </div>
      </div>

      <div
        className="h-px"
        style={{ background: `linear-gradient(to right, ${CF_ACCENT}30, transparent)` }}
      />

      {/* Credential actions — the shipped cloud-account row (test / reveal / delete) */}
      <CloudAccountRow account={account} />

      {/* Capability checklist */}
      <Card>
        <CardHeader className="flex-row items-start justify-between gap-4 space-y-0">
          <div>
            <CardTitle className="text-sm">What this token can do</CardTitle>
            <CardDescription>
              Cloudflare cannot be asked what a scoped token is allowed to do, so each line is
              measured with a real call.
            </CardDescription>
          </div>
          <Button
            variant="outline"
            size="sm"
            className="gap-1.5 shrink-0"
            disabled={recheck.isPending}
            onClick={() => recheck.mutate({ accountId: account.id })}
          >
            {recheck.isPending ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <RefreshCw className="h-3.5 w-3.5" />
            )}
            Re-check
          </Button>
        </CardHeader>
        <CardContent>
          <QueryState
            isLoading={caps.isLoading}
            isError={caps.isError}
            error={caps.error}
            onRetry={() => caps.refetch()}
          >
            {data && (
              <>
                {!data.tokenValid && (
                  <div className="mb-4 flex items-start gap-2.5 rounded-lg border border-destructive/20 bg-destructive/8 px-4 py-3 text-sm text-destructive">
                    <ShieldAlert className="h-4 w-4 shrink-0 mt-0.5" />
                    <span>
                      {data.tokenError ??
                        `Cloudflare reports this token as "${data.tokenStatus ?? "invalid"}". Replace it above.`}
                    </span>
                  </div>
                )}

                <div>
                  {CAPABILITY_ORDER.map((key) => {
                    const probe = data.probes[key];
                    if (!probe) return null;
                    return (
                      <div key={key}>
                        <CapabilityRow probe={probe} />
                        {probe.state === "unknown" && (
                          <p className="text-[10px] text-muted-foreground -mt-2 mb-2">
                            Checked when {CAPABILITY_PHASE[key]} needs it — or on a zone, from the
                            Cloudflare page.
                          </p>
                        )}
                      </div>
                    );
                  })}
                </div>

                <div className="mt-4 flex items-center justify-between gap-4 text-xs text-muted-foreground">
                  <span>
                    {data.zoneCount === null
                      ? "Zone count unavailable"
                      : `${data.zoneCount} zone${data.zoneCount === 1 ? "" : "s"} on this account`}
                    {denied > 0 && ` · ${denied} permission${denied === 1 ? "" : "s"} missing`}
                  </span>
                  <span>checked {new Date(data.checkedAt).toLocaleTimeString()}</span>
                </div>
              </>
            )}
          </QueryState>
        </CardContent>
      </Card>

      {account.status === "connected" && (
        <Link
          href="/cloudflare"
          className="flex items-center justify-between rounded-lg border border-border/60 px-4 py-3 hover:bg-muted/30 transition-colors"
        >
          <div>
            <p className="text-sm font-medium">Open Cloudflare</p>
            <p className="text-xs text-muted-foreground">Zones, DNS, cache, firewall and traffic.</p>
          </div>
          <ArrowRight className="h-4 w-4 text-muted-foreground" />
        </Link>
      )}
    </div>
  );
}
