"use client";

// One Cloudflare zone (CLOUDFLARE.md C1–C3).
//
// Tabs appear as their phase ships — Overview, DNS, Cache & Settings, SSL,
// Analytics and Threats now; Firewall writes land with C4. A tab is never shown
// disabled: an empty placeholder tab teaches the user the feature is broken
// rather than absent.
//
// The two C3 tabs are wrapped in `CapabilityGate`: analytics is a separate
// Cloudflare permission from everything else on this page, so a token without it
// must say which permission to add rather than render empty charts.
//
// The account is not in the URL. A zone id is globally unique inside Cloudflare
// and the workspace usually has one account, so the page resolves the owning
// account itself and only asks when there is genuine ambiguity.

import { use, useEffect, useState } from "react";
import Link from "next/link";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { QueryState } from "@/components/api/QueryState";
import {
  useCloudflareAccounts,
  useCloudflareCapabilities,
  useCloudflareZone,
} from "@/hooks/api/useCloudflare";
import { AnalyticsCharts, ZoneTrafficTiles } from "@/components/cloudflare/AnalyticsCharts";
import { CachePanel } from "@/components/cloudflare/CachePanel";
import { DnsTable } from "@/components/cloudflare/DnsTable";
import { FirewallPanel } from "@/components/cloudflare/FirewallPanel";
import { SslPanel } from "@/components/cloudflare/SslPanel";
import { ThreatsTable } from "@/components/cloudflare/ThreatsTable";
import {
  CF_ACCENT,
  CF_ACCENT_DIM,
  CapabilityGate,
  CapabilityRow,
  CAPABILITY_ORDER,
  CloudflareMark,
  PlanBadge,
  ZoneStatusBadge,
} from "@/components/cloudflare/shared";
import { ArrowLeft, ExternalLink, Globe } from "lucide-react";

const TABS = [
  { id: "overview", label: "Overview" },
  { id: "analytics", label: "Analytics" },
  { id: "threats", label: "Threats" },
  { id: "firewall", label: "Firewall" },
  { id: "dns", label: "DNS" },
  { id: "cache", label: "Cache & Settings" },
  { id: "ssl", label: "SSL" },
] as const;

type TabId = (typeof TABS)[number]["id"];

export default function CloudflareZonePage({ params }: { params: Promise<{ zoneId: string }> }) {
  const { zoneId } = use(params);
  const [tab, setTab] = useState<TabId>("overview");

  const accountsQuery = useCloudflareAccounts();
  const accounts = accountsQuery.data?.items ?? [];

  // Resolve which account owns this zone. One account is the common case and
  // needs no choice; with several, the first that can read the zone wins.
  const [accountId, setAccountId] = useState<string>("");
  useEffect(() => {
    if (!accountId && accounts[0]) setAccountId(accounts[0].id);
  }, [accountId, accounts]);

  const zoneQuery = useCloudflareZone(accountId, zoneId, !!accountId);
  const caps = useCloudflareCapabilities(accountId, { zoneId }, !!accountId);

  // The zone is not on this account — try the next one before giving up.
  useEffect(() => {
    if (!zoneQuery.isError || accounts.length < 2) return;
    const index = accounts.findIndex((a) => a.id === accountId);
    const next = accounts[index + 1];
    if (next) setAccountId(next.id);
  }, [zoneQuery.isError, accounts, accountId]);

  const zone = zoneQuery.data;

  return (
    <div className="p-6 space-y-6">
      {/* ── Header ── */}
      <div className="space-y-3">
        <Link
          href="/cloudflare"
          className="inline-flex items-center gap-1.5 text-xs text-muted-foreground hover:text-foreground"
        >
          <ArrowLeft className="h-3 w-3" />
          All zones
        </Link>

        <div className="flex items-end justify-between gap-4 flex-wrap">
          <div className="flex items-center gap-3">
            <div
              className="flex h-10 w-10 items-center justify-center rounded-xl border"
              style={{ borderColor: `${CF_ACCENT}50`, background: CF_ACCENT_DIM }}
            >
              <CloudflareMark className="h-6 w-6" />
            </div>
            <div>
              <h1 className="text-2xl font-bold tracking-tight">{zone?.name ?? zoneId}</h1>
              <div className="mt-1 flex items-center gap-2">
                {zone && <ZoneStatusBadge zone={zone} />}
                {zone && <PlanBadge plan={zone.plan} />}
                {zone && zone.developmentMode > 0 && (
                  <Badge variant="outline" className="border-amber-500 text-amber-500">
                    development mode
                  </Badge>
                )}
              </div>
            </div>
          </div>

          {zone && (
            <a
              href={`https://dash.cloudflare.com/?to=/:account/${zone.name}`}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1.5 text-xs"
              style={{ color: CF_ACCENT }}
            >
              Open in Cloudflare
              <ExternalLink className="h-3 w-3" />
            </a>
          )}
        </div>
      </div>

      <QueryState
        isLoading={zoneQuery.isLoading || accountsQuery.isLoading}
        isError={zoneQuery.isError}
        error={zoneQuery.error}
        onRetry={() => zoneQuery.refetch()}
      >
        {zone && accountId && (
          <>
            {/* ── Tabs ── */}
            <div className="flex items-center gap-1 rounded-lg border border-border/60 p-0.5 w-fit">
              {TABS.map((t) => (
                <Button
                  key={t.id}
                  variant={tab === t.id ? "secondary" : "ghost"}
                  size="sm"
                  onClick={() => setTab(t.id)}
                >
                  {t.label}
                </Button>
              ))}
            </div>

            {tab === "overview" && caps.data?.probes.analytics.state !== "denied" && (
              <ZoneTrafficTiles accountId={accountId} zoneId={zoneId} />
            )}

            {tab === "overview" && (
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                <Card>
                  <CardHeader>
                    <CardTitle className="text-base">Zone</CardTitle>
                    <CardDescription>What Cloudflare knows about this domain.</CardDescription>
                  </CardHeader>
                  <CardContent>
                    <dl className="space-y-3 text-sm">
                      <Row label="Status" value={zone.status} />
                      <Row label="Type" value={zone.type} />
                      <Row label="Plan" value={zone.plan} />
                      <Row
                        label="Activated"
                        value={zone.activatedOn ? new Date(zone.activatedOn).toLocaleDateString() : "—"}
                      />
                      <Row
                        label="Last modified"
                        value={zone.modifiedOn ? new Date(zone.modifiedOn).toLocaleString() : "—"}
                      />
                      <div>
                        <dt className="text-xs uppercase tracking-wider text-muted-foreground">
                          Name servers
                        </dt>
                        <dd className="mt-1 font-mono text-xs text-muted-foreground">
                          {zone.nameServers.length > 0 ? zone.nameServers.join(", ") : "—"}
                        </dd>
                      </div>
                      {zone.originalNameServers.length > 0 && (
                        <div>
                          <dt className="text-xs uppercase tracking-wider text-muted-foreground">
                            Original name servers
                          </dt>
                          <dd className="mt-1 font-mono text-xs text-muted-foreground">
                            {zone.originalNameServers.join(", ")}
                          </dd>
                        </div>
                      )}
                    </dl>

                    {zone.status !== "active" && (
                      <div className="mt-4 rounded-lg border border-amber-500/30 bg-amber-500/8 px-3 py-2.5 text-xs text-amber-500">
                        {zone.status === "pending"
                          ? "Cloudflare is waiting for the domain's name servers to point at it. Until then, nothing here takes effect."
                          : `This zone is ${zone.status}. Settings here may not apply to live traffic.`}
                      </div>
                    )}
                  </CardContent>
                </Card>

                <Card>
                  <CardHeader>
                    <CardTitle className="text-base">Token permissions</CardTitle>
                    <CardDescription>Measured against this zone.</CardDescription>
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
            )}

            {tab === "analytics" && (
              <CapabilityGate accountId={accountId} zoneId={zoneId} capability="analytics">
                <AnalyticsCharts accountId={accountId} zoneId={zoneId} />
              </CapabilityGate>
            )}
            {tab === "threats" && (
              <CapabilityGate accountId={accountId} zoneId={zoneId} capability="analytics">
                <ThreatsTable accountId={accountId} zoneId={zoneId} />
              </CapabilityGate>
            )}
            {tab === "firewall" && (
              <CapabilityGate accountId={accountId} zoneId={zoneId} capability="firewall">
                <FirewallPanel accountId={accountId} zoneId={zoneId} />
              </CapabilityGate>
            )}
            {tab === "dns" && <DnsTable accountId={accountId} zoneId={zoneId} />}
            {tab === "cache" && <CachePanel accountId={accountId} zoneId={zoneId} />}
            {tab === "ssl" && <SslPanel accountId={accountId} zoneId={zoneId} />}
          </>
        )}

        {!accountsQuery.isLoading && accounts.length === 0 && (
          <div className="py-24 text-center">
            <Globe className="mx-auto h-8 w-8 text-muted-foreground" />
            <p className="mt-3 text-sm font-medium">No Cloudflare account connected</p>
            <Button className="mt-4" size="sm" render={<Link href="/settings?tab=cloud" />}>
              Connect in Settings
            </Button>
          </div>
        )}
      </QueryState>
    </div>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-center justify-between gap-4">
      <dt className="text-xs uppercase tracking-wider text-muted-foreground">{label}</dt>
      <dd className="text-sm capitalize">{value}</dd>
    </div>
  );
}
