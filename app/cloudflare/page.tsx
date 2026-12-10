"use client";

// /cloudflare (CLOUDFLARE.md C0) — the account's zones.
//
// Pick an account, see what it owns, and check what the token may do against a
// specific zone. Each row opens the zone detail screen (DNS, SSL) added by C1.

import Link from "next/link";
import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  EmptyState,
  Eyebrow,
  FilterChips,
  Frame,
  KpiRow,
  KpiTile,
  Meta,
  StatusPill,
} from "@/components/ops";
import { QueryState } from "@/components/api/QueryState";
import {
  useCloudflareAccounts,
  useCloudflareCapabilities,
  useCloudflareWorkers,
  useCloudflareZones,
  useRecheckCloudflare,
} from "@/hooks/api/useCloudflare";
import {
  CAPABILITY_ORDER,
  CapabilityRow,
  CloudflareMark,
  Notice,
  PlanBadge,
  ZoneStatusBadge,
  formatCount,
  useWorkspaceSlug,
} from "@/components/cloudflare/shared";
import { cn } from "@/lib/utils";
import { AlertTriangle, ArrowRight, Globe, Loader2, RefreshCw, Search, Settings2 } from "lucide-react";

const STATUS_FILTERS = [
  { value: "all", label: "All" },
  { value: "active", label: "Active" },
  { value: "pending", label: "Pending" },
  { value: "initializing", label: "Initializing" },
  { value: "deactivated", label: "Deactivated" },
];

export default function CloudflarePage() {
  const workspaceSlug = useWorkspaceSlug();
  const accountsQuery = useCloudflareAccounts();
  const accounts = accountsQuery.data?.items ?? [];

  const [accountId, setAccountId] = useState<string>("");
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState<string>("all");
  // The zone whose permissions are being measured — zone-level probes need a subject.
  const [probeZoneId, setProbeZoneId] = useState<string>("");

  // Default to the first account once the list resolves.
  useEffect(() => {
    if (!accountId && accounts[0]) setAccountId(accounts[0].id);
  }, [accountId, accounts]);

  const zones = useCloudflareZones(
    accountId,
    { search: search.trim() || undefined, status: status === "all" ? undefined : status },
    !!accountId,
  );
  const caps = useCloudflareCapabilities(
    accountId,
    probeZoneId ? { zoneId: probeZoneId } : undefined,
    !!accountId,
  );
  const recheck = useRecheckCloudflare();
  const workers = useCloudflareWorkers(accountId, { range: "24h" }, !!accountId);

  // ── Not connected ──
  if (accountsQuery.isSuccess && accounts.length === 0) {
    return (
      <div className="space-y-3 p-3 sm:p-4">
        <div className="pb-3">
          <Eyebrow>edge · cloudflare</Eyebrow>
          <h1 className="mt-1.5 text-2xl font-semibold tracking-tight">Cloudflare</h1>
        </div>
        <Frame crumbs={[workspaceSlug, "cloudflare"]}>
          <EmptyState
            icon={<CloudflareMark className="size-8" />}
            title="No Cloudflare account connected"
            description="Connect one with a scoped API token to manage zones, DNS, cache and firewall rules, and to read edge traffic for your apps."
            action={
              <Button className="cta gap-2" render={<Link href="/settings?tab=cloud" />}>
                <Settings2 className="h-4 w-4" />
                Connect in Settings
              </Button>
            }
          />
        </Frame>
      </div>
    );
  }

  const active = accounts.find((a) => a.id === accountId) ?? null;
  const zoneItems = zones.data?.items ?? [];
  const activeZones = zoneItems.filter((z) => z.status === "active" && !z.paused).length;
  const attentionZones = zoneItems.length - activeZones;
  const probes = caps.data ? CAPABILITY_ORDER.map((k) => caps.data.probes[k]).filter(Boolean) : [];
  const allowed = probes.filter((p) => p?.state === "ok").length;
  const denied = probes.filter((p) => p?.state === "denied").length;
  const workerItems = workers.data?.items ?? [];
  const workerRequests = workerItems.reduce((n, w) => n + w.requests, 0);

  return (
    <div className="@container w-full space-y-5 p-3 sm:p-4">
      {/* ── Header ── */}
      <div className="flex flex-wrap items-end justify-between gap-3 pb-3">
        <div className="min-w-0">
          <Eyebrow>
            <CloudflareMark className="size-3.5" />
            edge · cloudflare
          </Eyebrow>
          <h1 className="mt-1.5 text-2xl font-semibold tracking-tight">Cloudflare</h1>
          <p className="mt-1 text-[13px] text-muted-foreground">
            {active?.name ?? "—"}
            {caps.data?.accountName ? ` · ${caps.data.accountName}` : ""}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {accounts.length > 1 && (
            <Select value={accountId} onValueChange={(v) => setAccountId(v ?? "")}>
              <SelectTrigger className="w-full sm:w-52">
                <SelectValue placeholder="Account" />
              </SelectTrigger>
              <SelectContent>
                {accounts.map((a) => (
                  <SelectItem key={a.id} value={a.id}>
                    {a.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          )}
          <Button
            variant="outline"
            size="sm"
            className="gap-1.5"
            render={<Link href="/settings?tab=cloud" />}
          >
            <Settings2 className="h-3.5 w-3.5" />
            Credentials
          </Button>
        </div>
      </div>

      {/* ── Token health ── */}
      {caps.data && !caps.data.tokenValid && (
        <Notice tone="error" icon={<AlertTriangle />}>
          {caps.data.tokenError ??
            `Cloudflare reports this token as "${caps.data.tokenStatus ?? "invalid"}". Replace it in Settings.`}
        </Notice>
      )}

      <KpiRow>
        <KpiTile
          label="Zones"
          status={zones.data && zones.data.total > 0 ? "ok" : "neutral"}
          value={zones.isLoading ? "…" : (zones.data?.total ?? 0)}
          hint={status === "all" ? "on this account" : `filtered to ${status}`}
        />
        <KpiTile
          label="Active"
          status={activeZones > 0 ? "ok" : "neutral"}
          value={zones.isLoading ? "…" : activeZones}
          hint={attentionZones > 0 ? `${attentionZones} pending, paused or off` : "all serving"}
        />
        <KpiTile
          label="Token permissions"
          status={denied > 0 ? "error" : allowed > 0 ? "ok" : "neutral"}
          value={caps.isLoading ? "…" : allowed}
          unit={`/ ${probes.length}`}
          hint={denied > 0 ? `${denied} not permitted` : "allowed"}
        />
        <KpiTile
          label="Worker requests"
          status={workerItems.length > 0 ? "info" : "neutral"}
          value={workers.isLoading ? "…" : formatCount(workerRequests)}
          hint={`${workerItems.length} script${workerItems.length === 1 ? "" : "s"} · 24h`}
        />
      </KpiRow>

      {/* ── Zones ── */}
      <Frame
        crumbs={[workspaceSlug, "cloudflare", "zones"]}
        description="Domains on this account. Open one for DNS, cache, firewall and traffic."
        right={
          zones.data ? (
            <Meta parts={[`${zones.data.total} zone${zones.data.total === 1 ? "" : "s"}`]} />
          ) : undefined
        }
        bodyClassName="space-y-0 p-0 sm:p-0"
      >
        <FilterChips
          options={STATUS_FILTERS}
          value={status}
          onChange={setStatus}
          className="flex-wrap"
          right={
            <div className="relative">
              <Search className="absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-fg-subtle" />
              <Input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Filter by name"
                className="h-7 w-48 pl-8 text-xs"
              />
            </div>
          }
        />
        <QueryState
          isLoading={zones.isLoading}
          isError={zones.isError}
          error={zones.error}
          isEmpty={zones.data?.items.length === 0}
          emptyIcon={Globe}
          emptyTitle="No zones match"
          emptyText="Either this account has no domains, or the token is not scoped to them."
          onRetry={() => zones.refetch()}
          className="py-10"
        >
          {zones.data && zones.data.items.length > 0 && (
            <div className="overflow-x-auto">
              <Table className="table-roomy">
                <TableHeader>
                  <TableRow>
                    <TableHead className="pl-4">domain</TableHead>
                    <TableHead>status</TableHead>
                    <TableHead>plan</TableHead>
                    <TableHead>name servers</TableHead>
                    <TableHead className="pr-4 text-right">actions</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {zones.data.items.map((zone) => (
                    <TableRow key={zone.id} className={cn(probeZoneId === zone.id && "bg-elev-3")}>
                      <TableCell className="pl-4">
                        <Link
                          href={`/cloudflare/${zone.id}`}
                          className="text-sm font-medium text-foreground hover:text-primary"
                        >
                          {zone.name}
                        </Link>
                        <div className="tabular-nums text-xs text-muted-foreground">{zone.id}</div>
                      </TableCell>
                      <TableCell>
                        <div className="flex items-center gap-1.5">
                          <ZoneStatusBadge zone={zone} className="w-[74px] justify-center" />
                          {zone.developmentMode > 0 && <StatusPill status="warn">dev mode</StatusPill>}
                        </div>
                      </TableCell>
                      <TableCell>
                        <PlanBadge plan={zone.plan} />
                      </TableCell>
                      <TableCell className="max-w-[240px]">
                        <span className="line-clamp-2 text-[11px] text-muted-foreground">
                          {zone.nameServers.length > 0 ? zone.nameServers.join(", ") : "—"}
                        </span>
                      </TableCell>
                      <TableCell className="pr-4 text-right">
                        <div className="flex items-center justify-end gap-1">
                          <Button
                            variant="ghost"
                            size="sm"
                            className="h-7 text-xs"
                            title="Measure this token's permissions against this zone"
                            onClick={() => setProbeZoneId(zone.id)}
                          >
                            Check
                          </Button>
                          <Button
                            variant="ghost"
                            size="sm"
                            className="h-7 gap-1.5 text-xs"
                            render={<Link href={`/cloudflare/${zone.id}`} />}
                          >
                            Manage
                            <ArrowRight className="h-3 w-3" />
                          </Button>
                        </div>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
              {zones.data.totalPages > 1 && (
                <p className="border-t border-border px-3 py-2 tabular-nums text-[11px] text-fg-subtle sm:px-4">
                  Showing page {zones.data.page} of {zones.data.totalPages}. Narrow with the filter
                  above — paging arrives with the zone detail screen (C1).
                </p>
              )}
            </div>
          )}
        </QueryState>
      </Frame>

      {/* ── Workers (C3) ── Account-wide, so it lives here and not on a zone.
           Hidden when the account has none or the token cannot read them: an
           empty Workers table on an account that runs none teaches nothing. ── */}
      {workerItems.length > 0 && (
        <Frame
          crumbs={[workspaceSlug, "cloudflare", "workers"]}
          description="Scripts running at the edge on this account."
          right={<Meta parts={["invocations", "24h"]} />}
        >
          <ul className="-mx-1 divide-y divide-border">
            {workerItems.map((w) => (
              <li key={w.scriptName} className="flex h-9 items-center gap-3 px-1 text-xs">
                <span className="min-w-0 flex-1 truncate text-foreground">{w.scriptName}</span>
                <span className="shrink-0 tabular-nums text-muted-foreground">
                  {formatCount(w.requests)} req
                </span>
                <span
                  className={cn(
                    "w-24 shrink-0 text-right tabular-nums",
                    w.errorRate > 0.01 ? "text-error" : "text-muted-foreground",
                  )}
                >
                  {(w.errorRate * 100).toFixed(2)}% errors
                </span>
                <span className="hidden w-28 shrink-0 text-right tabular-nums text-[11px] text-fg-subtle sm:inline">
                  {w.cpuTimeP99 !== null ? `p99 ${(w.cpuTimeP99 / 1000).toFixed(1)} ms CPU` : "—"}
                </span>
              </li>
            ))}
          </ul>
        </Frame>
      )}

      {/* ── Permissions ── */}
      <Frame
        crumbs={[workspaceSlug, "cloudflare", "token permissions"]}
        description="What the connected token can and cannot do."
        right={
          <Button
            variant="outline"
            size="xs"
            className="gap-1.5"
            disabled={recheck.isPending || !accountId}
            onClick={() => recheck.mutate({ accountId, zoneId: probeZoneId || undefined })}
          >
            {recheck.isPending ? (
              <Loader2 className="h-3 w-3 animate-spin" />
            ) : (
              <RefreshCw className="h-3 w-3" />
            )}
            Re-check
          </Button>
        }
      >
        <p className="text-[13px] text-muted-foreground">
          {probeZoneId
            ? `Measured against ${zones.data?.items.find((z) => z.id === probeZoneId)?.name ?? probeZoneId}.`
            : "Account-level only. Press Check on a zone to measure DNS, settings and firewall access."}
        </p>
        <QueryState
          isLoading={caps.isLoading}
          isError={caps.isError}
          error={caps.error}
          onRetry={() => caps.refetch()}
        >
          {caps.data && (
            <div>
              {CAPABILITY_ORDER.map((key) => {
                const probe = caps.data.probes[key];
                return probe ? <CapabilityRow key={key} probe={probe} /> : null;
              })}
            </div>
          )}
        </QueryState>
      </Frame>
    </div>
  );
}
