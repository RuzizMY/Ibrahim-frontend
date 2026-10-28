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
import { Button } from "@/components/ui/button";
import { EmptyState, Eyebrow, FilterChips, Frame, Panel, StatusPill } from "@/components/ops";
import { QueryState } from "@/components/api/QueryState";
import { ExplainWithAssistant } from "@/components/assistant/ExplainWithAssistant";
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
  CapabilityGate,
  CapabilityRow,
  CAPABILITY_ORDER,
  CloudflareMark,
  DetailRow,
  INLINE_CHIPS,
  Notice,
  PlanBadge,
  ZoneStatusBadge,
  useWorkspaceSlug,
} from "@/components/cloudflare/shared";
import { AlertTriangle, ArrowLeft, ExternalLink, Globe } from "lucide-react";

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
  const workspaceSlug = useWorkspaceSlug();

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
  const crumbs = (section: string) => [workspaceSlug, "cloudflare", zone?.name ?? zoneId, section];

  return (
    <div className="@container mx-auto w-full max-w-7xl space-y-5 p-4 lg:p-6">
      {/* ── Header ── */}
      <Link
        href="/cloudflare"
        className="inline-flex items-center gap-1.5 text-xs text-muted-foreground hover:text-foreground"
      >
        <ArrowLeft className="h-3.5 w-3.5" />
        All zones
      </Link>

      <div className="flex flex-wrap items-end justify-between gap-3 pb-3">
        <div className="min-w-0">
          <Eyebrow>
            <CloudflareMark className="size-3.5" />
            cloudflare · zone
          </Eyebrow>
          <h1 className="mt-1.5 break-all text-2xl font-semibold tracking-tight">{zone?.name ?? zoneId}</h1>
          <div className="mt-1.5 flex flex-wrap items-center gap-2">
            {zone && <ZoneStatusBadge zone={zone} />}
            {zone && <PlanBadge plan={zone.plan} />}
            {zone && zone.developmentMode > 0 && (
              <StatusPill status="warn">development mode</StatusPill>
            )}
          </div>
        </div>

        {zone && (
          <div className="flex flex-wrap items-center gap-1.5">
            {/* Wave 5 (docs/AI_ASSISTANT_TOOLS.md §10.3): the edge is where "healthy app,
                unreachable site" is decided, and every origin drawer is blind to it. */}
            <ExplainWithAssistant
              scope={{ kind: "cloudflare_zone", id: zoneId, label: zone.name }}
              seed={`What is the edge doing to traffic for ${zone.name} — DNS, cache and firewall?`}
              variant="ghost"
              size="sm"
            />
            <Button
              variant="outline"
              size="sm"
              className="gap-1.5"
              render={
                <a
                  href={`https://dash.cloudflare.com/?to=/:account/${zone.name}`}
                  target="_blank"
                  rel="noreferrer"
                />
              }
            >
              Open in Cloudflare
              <ExternalLink className="h-3 w-3" />
            </Button>
          </div>
        )}
      </div>

      <QueryState
        isLoading={zoneQuery.isLoading || accountsQuery.isLoading}
        isError={zoneQuery.isError}
        error={zoneQuery.error}
        onRetry={() => zoneQuery.refetch()}
      >
        {zone && accountId && (
          <div className="space-y-3">
            {/* ── Tabs ── */}
            <FilterChips
              options={TABS.map((t) => ({ value: t.id, label: t.label }))}
              value={tab}
              onChange={setTab}
              className={INLINE_CHIPS}
            />

            {tab === "overview" && (
              <Frame crumbs={crumbs("overview")}>
                {caps.data?.probes.analytics.state !== "denied" && (
                  <ZoneTrafficTiles accountId={accountId} zoneId={zoneId} />
                )}

                <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
                  <Panel title="Zone" meta="what Cloudflare knows about this domain">
                    <dl className="divide-y divide-border">
                      <DetailRow label="Status" value={zone.status} />
                      <DetailRow label="Type" value={zone.type} />
                      <DetailRow label="Plan" value={zone.plan} />
                      <DetailRow
                        label="Activated"
                        value={zone.activatedOn ? new Date(zone.activatedOn).toLocaleDateString() : "—"}
                      />
                      <DetailRow
                        label="Last modified"
                        value={zone.modifiedOn ? new Date(zone.modifiedOn).toLocaleString() : "—"}
                      />
                      <DetailRow
                        label="Name servers"
                        value={zone.nameServers.length > 0 ? zone.nameServers.join(", ") : "—"}
                        className="text-muted-foreground"
                      />
                      {zone.originalNameServers.length > 0 && (
                        <DetailRow
                          label="Original name servers"
                          value={zone.originalNameServers.join(", ")}
                          className="text-muted-foreground"
                        />
                      )}
                    </dl>

                    {zone.status !== "active" && (
                      <Notice tone="warn" icon={<AlertTriangle />} className="mt-3">
                        {zone.status === "pending"
                          ? "Cloudflare is waiting for the domain's name servers to point at it. Until then, nothing here takes effect."
                          : `This zone is ${zone.status}. Settings here may not apply to live traffic.`}
                      </Notice>
                    )}
                  </Panel>

                  <Panel title="Token permissions" meta="measured against this zone">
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
                  </Panel>
                </div>
              </Frame>
            )}

            {tab === "analytics" && (
              <CapabilityGate accountId={accountId} zoneId={zoneId} capability="analytics">
                <AnalyticsCharts accountId={accountId} zoneId={zoneId} crumbs={crumbs("analytics")} />
              </CapabilityGate>
            )}
            {tab === "threats" && (
              <CapabilityGate accountId={accountId} zoneId={zoneId} capability="analytics">
                <ThreatsTable accountId={accountId} zoneId={zoneId} crumbs={crumbs("threats")} />
              </CapabilityGate>
            )}
            {tab === "firewall" && (
              <CapabilityGate accountId={accountId} zoneId={zoneId} capability="firewall">
                <FirewallPanel accountId={accountId} zoneId={zoneId} crumbs={crumbs("firewall")} />
              </CapabilityGate>
            )}
            {tab === "dns" && <DnsTable accountId={accountId} zoneId={zoneId} crumbs={crumbs("dns")} />}
            {tab === "cache" && (
              <CachePanel accountId={accountId} zoneId={zoneId} crumbs={crumbs("cache & settings")} />
            )}
            {tab === "ssl" && <SslPanel accountId={accountId} zoneId={zoneId} crumbs={crumbs("ssl")} />}
          </div>
        )}

        {!accountsQuery.isLoading && accounts.length === 0 && (
          <Frame crumbs={[workspaceSlug, "cloudflare"]}>
            <EmptyState
              icon={<Globe />}
              title="No Cloudflare account connected"
              action={
                <Button className="cta" size="sm" render={<Link href="/settings?tab=cloud" />}>
                  Connect in Settings
                </Button>
              }
            />
          </Frame>
        )}
      </QueryState>
    </div>
  );
}
