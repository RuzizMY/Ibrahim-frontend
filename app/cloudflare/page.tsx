"use client";

// /cloudflare (CLOUDFLARE.md C0) — the account's zones.
//
// Pick an account, see what it owns, and check what the token may do against a
// specific zone. Each row opens the zone detail screen (DNS, SSL) added by C1.

import Link from "next/link";
import { useState } from "react";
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
  FilterChips,
  Frame,
  Legend,
  Meta,
  SegmentBar,
  StatCard,
  StatDetail,
  StatusPill,
  TickStrip,
  ValueSkeleton,
  type Status,
  PageHeader,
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
import {
  AlertTriangle,
  ArrowRight,
  CircleCheck,
  Code2,
  Globe,
  KeyRound,
  Loader2,
  RefreshCw,
  Search,
  Settings2,
} from "lucide-react";
import type { CfZone, ProbeState } from "@/lib/api/endpoints/cloudflare";

const STATUS_FILTERS = [
  { value: "all", label: "All" },
  { value: "active", label: "Active" },
  { value: "pending", label: "Pending" },
  { value: "initializing", label: "Initializing" },
  { value: "deactivated", label: "Deactivated" },
];

/** A zone serves (ok), is on its way (warn), or is switched off (neutral). */
function zoneTone(z: CfZone): Status {
  if (z.status === "active" && !z.paused) return "ok";
  if (z.status === "pending" || z.status === "initializing") return "warn";
  return "neutral";
}

const PROBE_TONE: Record<ProbeState, Status> = { ok: "ok", denied: "error", error: "warn", unknown: "neutral" };

/** Cloudflare's error-rate threshold this page already colours a Worker by. */
const workerTone = (errorRate: number): Status => (errorRate > 0.01 ? "error" : "ok");

export default function CloudflarePage() {
  const workspaceSlug = useWorkspaceSlug();
  const accountsQuery = useCloudflareAccounts();
  const accounts = accountsQuery.data?.items ?? [];

  // Default to the first account once the list resolves — derived, not copied into state.
  const [pickedAccountId, setAccountId] = useState<string>("");
  const accountId = pickedAccountId || accounts[0]?.id || "";
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState<string>("all");
  // The zone whose permissions are being measured — zone-level probes need a subject.
  const [probeZoneId, setProbeZoneId] = useState<string>("");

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
        <PageHeader className="pb-3" title="Cloudflare" />
        <Frame crumbs={[workspaceSlug, "Cloudflare"]}>
          <EmptyState
            icon={<CloudflareMark className="size-8" />}
            title="No Cloudflare account connected"
            description="Sign in to Cloudflare or add a scoped API token to manage zones, DNS, cache and firewall rules, and to read edge traffic for your apps."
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

  // card evidence — every count reads the same rows the tables below render
  const zoneTones = zoneItems.map(zoneTone);
  const pendingZones = zoneTones.filter((t) => t === "warn").length;
  const offZones = zoneTones.filter((t) => t === "neutral").length;
  const firstNotServing =
    zoneItems.find((z) => zoneTone(z) === "warn") ?? zoneItems.find((z) => zoneTone(z) === "neutral") ?? null;
  const newestZone =
    [...zoneItems].filter((z) => z.createdOn).sort((a, b) => (b.createdOn ?? "").localeCompare(a.createdOn ?? ""))[0] ??
    null;
  const planMix = Object.entries(
    zoneItems.reduce<Record<string, number>>((acc, z) => {
      acc[z.plan] = (acc[z.plan] ?? 0) + 1;
      return acc;
    }, {}),
  ).sort((a, b) => b[1] - a[1]);
  const probeTones = probes.map((p) => PROBE_TONE[p!.state]);
  const firstDenied = probes.find((p) => p?.state === "denied") ?? null;
  const erroringWorkers = workerItems.filter((w) => workerTone(w.errorRate) === "error").length;
  const worstWorker =
    erroringWorkers > 0
      ? [...workerItems].sort((a, b) => b.errorRate - a.errorRate)[0]
      : [...workerItems].sort((a, b) => b.requests - a.requests)[0];

  return (
    <div className="@container w-full space-y-5 p-3 sm:p-4">
      {/* ── Header ── */}
      <div className="flex flex-wrap items-end justify-between gap-3 pb-3">
        <div className="min-w-0">
          <h1 className="text-lg font-semibold tracking-tight">Cloudflare</h1>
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

      <div className="grid gap-3 sm:grid-cols-2 @5xl:grid-cols-4">
        <StatCard
          icon={<Globe />}
          title="Zones"
          subtitle={status === "all" ? "on this account" : `filtered to ${status}`}
          value={zones.isLoading ? <ValueSkeleton /> : (zones.data?.total ?? "—")}
          context={zones.isError ? "could not be read" : zones.data && zones.data.totalPages > 1 ? `${zoneItems.length} on this page` : undefined}
          detail={
            newestZone ? (
              <StatDetail
                label="Newest"
                aside={newestZone.createdOn ? new Date(newestZone.createdOn).toLocaleDateString() : undefined}
              >
                {newestZone.name}
              </StatDetail>
            ) : undefined
          }
          chart={<TickStrip items={zoneTones} />}
          footer={
            planMix.length > 0 ? (
              planMix.map(([plan, n]) => (
                <span key={plan} className="tabular-nums">
                  {n} {plan}
                </span>
              ))
            ) : (
              <span>{zones.isLoading ? "loading…" : "No zones listed"}</span>
            )
          }
        />
        <StatCard
          icon={<CircleCheck />}
          title="Active"
          subtitle="serving traffic"
          value={zones.isLoading ? <ValueSkeleton /> : zones.data ? activeZones : "—"}
          context={zones.data ? `of ${zoneItems.length}` : undefined}
          badge={
            !zones.data || zoneItems.length === 0
              ? null
              : attentionZones > 0
                ? { status: pendingZones > 0 ? "warn" : "neutral", label: `${attentionZones} not serving` }
                : { status: "ok", label: "all serving" }
          }
          detail={
            firstNotServing ? (
              <StatDetail label="Check" aside={firstNotServing.paused ? "paused" : firstNotServing.status}>
                {firstNotServing.name}
              </StatDetail>
            ) : undefined
          }
          chart={
            <SegmentBar
              parts={[
                { status: "ok", value: activeZones },
                { status: "warn", value: pendingZones },
                { status: "neutral", value: offZones },
              ]}
            />
          }
          footer={
            zoneItems.length > 0 ? (
              <Legend
                keepZero
                items={[
                  { status: "ok", label: "active", value: activeZones },
                  { status: "warn", label: "pending", value: pendingZones },
                  { status: "neutral", label: "paused or off", value: offZones },
                ]}
              />
            ) : (
              <span>{attentionZones > 0 ? `${attentionZones} pending, paused or off` : "Nothing to serve yet"}</span>
            )
          }
        />
        <StatCard
          icon={<KeyRound />}
          title="Token permissions"
          subtitle={probeZoneId ? "measured against one zone" : "account level"}
          value={caps.isLoading ? <ValueSkeleton /> : caps.data ? allowed : "—"}
          context={caps.data ? `of ${probes.length} allowed` : caps.isError ? "could not be checked" : undefined}
          badge={
            !caps.data
              ? null
              : !caps.data.tokenValid
                ? { status: "error", label: "token invalid" }
                : denied > 0
                  ? { status: "error", label: `${denied} not permitted` }
                  : allowed === probes.length
                    ? { status: "ok", label: "all allowed" }
                    : { status: "neutral", label: "partly checked" }
          }
          detail={
            firstDenied ? (
              <StatDetail label="Grant" aside={firstDenied.label}>
                {firstDenied.permission}
              </StatDetail>
            ) : caps.data ? (
              <StatDetail label="Checked">{new Date(caps.data.checkedAt).toLocaleString()}</StatDetail>
            ) : undefined
          }
          chart={<TickStrip items={probeTones} />}
          footer={
            caps.data ? (
              <Legend
                keepZero
                items={[
                  { status: "ok", label: "allowed", value: allowed },
                  { status: "error", label: "not permitted", value: denied },
                  { status: "warn", label: "failed to check", value: probeTones.filter((t) => t === "warn").length },
                  { status: "neutral", label: "not checked", value: probeTones.filter((t) => t === "neutral").length },
                ]}
              />
            ) : (
              <span>{caps.isLoading ? "checking…" : "Not checked"}</span>
            )
          }
        />
        <StatCard
          icon={<Code2 />}
          title="Worker requests"
          subtitle="last 24 hours"
          value={workers.isLoading ? <ValueSkeleton /> : workers.data ? formatCount(workerRequests) : "—"}
          context={
            workers.data
              ? `${workerItems.length} script${workerItems.length === 1 ? "" : "s"}`
              : workers.isError
                ? "not readable with this token"
                : undefined
          }
          badge={
            workerItems.length === 0
              ? null
              : erroringWorkers > 0
                ? { status: "error", label: `${erroringWorkers} erroring` }
                : { status: "ok", label: "healthy" }
          }
          detail={
            worstWorker ? (
              <StatDetail label={erroringWorkers > 0 ? "Worst" : "Busiest"} aside={`${(worstWorker.errorRate * 100).toFixed(2)}% errors`}>
                {worstWorker.scriptName}
              </StatDetail>
            ) : undefined
          }
          chart={<TickStrip items={workerItems.map((w) => workerTone(w.errorRate))} />}
          footer={
            workerItems.length > 0 ? (
              <Legend
                keepZero
                items={[
                  { status: "ok", label: "under 1% errors", value: workerItems.length - erroringWorkers },
                  { status: "error", label: "over 1% errors", value: erroringWorkers },
                ]}
              />
            ) : (
              <span>{workers.isLoading ? "loading…" : "No Workers on this account"}</span>
            )
          }
        />
      </div>

      {/* ── Zones ── */}
      <Frame
        crumbs={[workspaceSlug, "cloudflare", "Zones"]}
        description="Domains on this account. Open one for DNS, cache, firewall and traffic."
        empty={!zones.isLoading && !zones.isError && zones.data?.items.length === 0}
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
          crumbs={[workspaceSlug, "cloudflare", "Workers"]}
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
        crumbs={[workspaceSlug, "cloudflare", "Token permissions"]}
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
