"use client";

// /cloudflare (CLOUDFLARE.md C0) — the account's zones.
//
// Pick an account, see what it owns, and check what the token may do against a
// specific zone. Each row opens the zone detail screen (DNS, SSL) added by C1.

import Link from "next/link";
import { useEffect, useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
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
  CF_ACCENT,
  CF_ACCENT_DIM,
  CapabilityRow,
  CloudflareMark,
  PlanBadge,
  ZoneStatusBadge,
  formatCount,
} from "@/components/cloudflare/shared";
import { cn } from "@/lib/utils";
import { ArrowRight, Globe, Loader2, RefreshCw, Search, Settings2 } from "lucide-react";

export default function CloudflarePage() {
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
      <div className="p-6">
        <div className="mx-auto max-w-md py-24 text-center">
          <CloudflareMark className="mx-auto h-10 w-10" />
          <h2 className="mt-4 text-lg font-bold">No Cloudflare account connected</h2>
          <p className="mt-2 text-sm text-muted-foreground">
            Connect one with a scoped API token to manage zones, DNS, cache and firewall rules, and
            to read edge traffic for your apps.
          </p>
          <Button className="mt-6 gap-2" render={<Link href="/settings?tab=cloud" />}>
            <Settings2 className="h-4 w-4" />
            Connect in Settings
          </Button>
        </div>
      </div>
    );
  }

  const active = accounts.find((a) => a.id === accountId) ?? null;

  return (
    <div className="p-6 space-y-6">
      {/* ── Header ── */}
      <div className="flex items-end justify-between gap-4 flex-wrap">
        <div className="flex items-center gap-3">
          <div
            className="flex h-10 w-10 items-center justify-center rounded-xl border"
            style={{ borderColor: `${CF_ACCENT}50`, background: CF_ACCENT_DIM }}
          >
            <CloudflareMark className="h-6 w-6" />
          </div>
          <div>
            <h1 className="text-2xl font-bold tracking-tight">Cloudflare</h1>
            <p className="text-sm text-muted-foreground">
              {active?.name ?? "—"}
              {caps.data?.accountName ? ` · ${caps.data.accountName}` : ""}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          {accounts.length > 1 && (
            <Select value={accountId} onValueChange={(v) => setAccountId(v ?? "")}>
              <SelectTrigger className="w-52">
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
        <div className="rounded-lg border border-destructive/20 bg-destructive/8 px-4 py-3 text-sm text-destructive">
          {caps.data.tokenError ??
            `Cloudflare reports this token as "${caps.data.tokenStatus ?? "invalid"}". Replace it in Settings.`}
        </div>
      )}

      {/* ── Zones ── */}
      <Card>
        <CardHeader className="flex-row items-start justify-between gap-4 space-y-0">
          <div>
            <CardTitle className="text-base">Zones</CardTitle>
            <CardDescription>
              {zones.data
                ? `${zones.data.total} zone${zones.data.total === 1 ? "" : "s"} on this account`
                : "Domains this account manages"}
            </CardDescription>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <div className="relative">
              <Search className="absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
              <Input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Filter by name"
                className="h-8 w-48 pl-8 text-xs"
              />
            </div>
            <Select value={status} onValueChange={(v) => setStatus(v ?? "all")}>
              <SelectTrigger className="h-8 w-32 text-xs">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All statuses</SelectItem>
                <SelectItem value="active">Active</SelectItem>
                <SelectItem value="pending">Pending</SelectItem>
                <SelectItem value="initializing">Initializing</SelectItem>
                <SelectItem value="deactivated">Deactivated</SelectItem>
              </SelectContent>
            </Select>
          </div>
        </CardHeader>
        <CardContent>
          <QueryState
            isLoading={zones.isLoading}
            isError={zones.isError}
            error={zones.error}
            onRetry={() => zones.refetch()}
          >
            {zones.data && zones.data.items.length === 0 && (
              <div className="py-12 text-center">
                <Globe className="mx-auto h-8 w-8 text-muted-foreground" />
                <p className="mt-3 text-sm font-medium">No zones match</p>
                <p className="mt-1 text-xs text-muted-foreground">
                  Either this account has no domains, or the token is not scoped to them.
                </p>
              </div>
            )}

            {zones.data && zones.data.items.length > 0 && (
              <div className="overflow-x-auto">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Domain</TableHead>
                      <TableHead>Status</TableHead>
                      <TableHead>Plan</TableHead>
                      <TableHead>Name servers</TableHead>
                      <TableHead className="text-right">Actions</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {zones.data.items.map((zone) => (
                      <TableRow key={zone.id}>
                        <TableCell>
                          <Link
                            href={`/cloudflare/${zone.id}`}
                            className="font-medium hover:underline"
                          >
                            {zone.name}
                          </Link>
                          <div className="font-mono text-[11px] text-muted-foreground">{zone.id}</div>
                        </TableCell>
                        <TableCell>
                          <div className="flex items-center gap-1.5">
                            <ZoneStatusBadge zone={zone} />
                            {zone.developmentMode > 0 && (
                              <Badge variant="outline" className="border-amber-500 text-amber-500">
                                dev mode
                              </Badge>
                            )}
                          </div>
                        </TableCell>
                        <TableCell>
                          <PlanBadge plan={zone.plan} />
                        </TableCell>
                        <TableCell className="max-w-[240px]">
                          <span className="font-mono text-[11px] text-muted-foreground line-clamp-2">
                            {zone.nameServers.length > 0 ? zone.nameServers.join(", ") : "—"}
                          </span>
                        </TableCell>
                        <TableCell className="text-right">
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
                  <p className="mt-3 text-xs text-muted-foreground">
                    Showing page {zones.data.page} of {zones.data.totalPages}. Narrow with the filter
                    above — paging arrives with the zone detail screen (C1).
                  </p>
                )}
              </div>
            )}
          </QueryState>
        </CardContent>
      </Card>

      {/* ── Workers (C3) ── Account-wide, so it lives here and not on a zone.
           Hidden when the account has none or the token cannot read them: an
           empty Workers table on an account that runs none teaches nothing. ── */}
      {(workers.data?.items.length ?? 0) > 0 && (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Workers</CardTitle>
            <CardDescription>Invocations across the account, last 24 hours.</CardDescription>
          </CardHeader>
          <CardContent className="p-0">
            <div className="divide-y divide-border/40">
              {workers.data?.items.map((w) => (
                <div key={w.scriptName} className="flex items-center gap-4 px-6 py-2.5">
                  <span className="min-w-0 flex-1 truncate font-mono text-xs">{w.scriptName}</span>
                  <span className="shrink-0 text-xs">{formatCount(w.requests)} req</span>
                  <span
                    className={cn(
                      "w-24 shrink-0 text-right text-xs",
                      w.errorRate > 0.01 ? "text-destructive" : "text-muted-foreground",
                    )}
                  >
                    {(w.errorRate * 100).toFixed(2)}% errors
                  </span>
                  <span className="w-28 shrink-0 text-right text-[11px] text-muted-foreground">
                    {w.cpuTimeP99 !== null ? `p99 ${(w.cpuTimeP99 / 1000).toFixed(1)} ms CPU` : "—"}
                  </span>
                </div>
              ))}
            </div>
          </CardContent>
        </Card>
      )}

      {/* ── Permissions ── */}
      <Card>
        <CardHeader className="flex-row items-start justify-between gap-4 space-y-0">
          <div>
            <CardTitle className="text-base">Token permissions</CardTitle>
            <CardDescription>
              {probeZoneId
                ? `Measured against ${zones.data?.items.find((z) => z.id === probeZoneId)?.name ?? probeZoneId}.`
                : "Account-level only. Press Check on a zone to measure DNS, settings and firewall access."}
            </CardDescription>
          </div>
          <Button
            variant="outline"
            size="sm"
            className="gap-1.5 shrink-0"
            disabled={recheck.isPending || !accountId}
            onClick={() => recheck.mutate({ accountId, zoneId: probeZoneId || undefined })}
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
            {caps.data && (
              <div>
                {CAPABILITY_ORDER.map((key) => {
                  const probe = caps.data.probes[key];
                  return probe ? <CapabilityRow key={key} probe={probe} /> : null;
                })}
              </div>
            )}
          </QueryState>
        </CardContent>
      </Card>
    </div>
  );
}
