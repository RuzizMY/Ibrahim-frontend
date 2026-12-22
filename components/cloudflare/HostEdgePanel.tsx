"use client";

// The Cloudflare surface for one hostname (CLOUDFLARE.md C5, generalized).
//
// `AppDomainStrip` answers the same question for an application domain, but it
// resolves from a binding the app stored. A monitored service has no binding —
// it has a probe URL — so this panel takes the host and the zone that was matched
// for it (`useCloudflareZoneForHost`) and shows the edge side of that hostname.
//
// Two restraints carried over from the strip:
//
//   - **Host-scoped where Cloudflare can scope, zone-scoped where it cannot.**
//     Traffic and firewall events narrow to the hostname; DNS, SSL and cache
//     settings are zone objects and say so, rather than pretending a per-host
//     view exists. Purge is the exception — it takes a host list.
//   - **Nothing metered runs until its tab is opened.** Analytics is Cloudflare's
//     GraphQL budget, shared with every other surface on the same token, so the
//     tabs mount their reads lazily and the panel itself costs one DNS list.

import { useState } from "react";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { FilterChips, Frame, Panel, Pill, confirmAction } from "@/components/ops";
import { toast } from "@/components/api/toast";
import {
  useCloudflareDns,
  useCloudflareSsl,
  usePurgeCloudflareCache,
} from "@/hooks/api/useCloudflare";
import { isApiError } from "@/lib/api";
import type { CfCertificatePack, CfDnsRecord } from "@/lib/api/endpoints/cloudflare";
import { cn } from "@/lib/utils";
import { ExternalLink, Info, Loader2, Trash2 } from "lucide-react";
import { AnalyticsCharts, ZoneTrafficTiles } from "./AnalyticsCharts";
import { CachePanel } from "./CachePanel";
import { DnsTable } from "./DnsTable";
import { SslPanel } from "./SslPanel";
import { ThreatsTable } from "./ThreatsTable";
import { CapabilityGate, CloudflareMark, INLINE_CHIPS, Notice, PlanBadge } from "./shared";

const TABS = [
  { id: "overview", label: "Overview" },
  { id: "analytics", label: "Analytics" },
  { id: "threats", label: "Threats" },
  { id: "dns", label: "DNS" },
  { id: "ssl", label: "SSL" },
  { id: "cache", label: "Cache & Settings" },
] as const;

type TabId = (typeof TABS)[number]["id"];

const SSL_MODE_LABEL: Record<string, string> = {
  off: "Off — plain HTTP",
  flexible: "Flexible — origin leg unencrypted",
  full: "Full",
  strict: "Full (strict)",
  full_strict: "Full (strict)",
};

/** Does this certificate pack cover the hostname, wildcards included? */
function covers(pack: CfCertificatePack, host: string): boolean {
  return pack.hosts.some((h) => h === host || (h.startsWith("*.") && host.endsWith(h.slice(1))));
}

/** The record actually answering for this hostname: an exact name, else the
 *  wildcard that would serve it. A CNAME chain inside the zone is not resolved —
 *  Cloudflare answers that, we only report what is written. */
function recordForHost(records: CfDnsRecord[], host: string): CfDnsRecord | null {
  return (
    records.find((r) => r.name.toLowerCase() === host) ??
    records.find((r) => r.name.startsWith("*.") && host.endsWith(r.name.slice(1).toLowerCase())) ??
    null
  );
}

export function HostEdgePanel({
  accountId,
  zoneId,
  zoneName,
  plan,
  host,
}: {
  accountId: string;
  zoneId: string;
  zoneName: string;
  plan?: string;
  host: string;
}) {
  const [tab, setTab] = useState<TabId>("overview");

  // One cheap REST list, narrowed server-side to this name. Everything else on
  // the Overview tab is either free or already cached by another surface.
  const dnsQuery = useCloudflareDns(accountId, zoneId, { name: host }, !!accountId && !!zoneId);
  const sslQuery = useCloudflareSsl(accountId, zoneId, tab === "overview");
  const purgeM = usePurgeCloudflareCache(accountId, zoneId);

  const record = recordForHost(dnsQuery.data?.items ?? [], host);
  const pack = sslQuery.data?.certificatePacks?.filter((p) => covers(p, host))[0] ?? null;
  const sslMode = sslQuery.data?.mode ?? null;

  const crumbs = (section: string) => ["cloudflare", zoneName, host, section];

  return (
    <div className="space-y-3">
      {/* ── Identity strip ── */}
      <div className="flex flex-wrap items-center gap-2">
        <CloudflareMark className="h-4 w-4" />
        <span className="text-[13px] font-medium text-foreground">{zoneName}</span>
        {plan && <PlanBadge plan={plan} />}
        <Pill className="text-[11px]">{host}</Pill>
        {record && (
          <Pill className={cn("text-[11px]", record.proxied && "text-foreground")}>
            {record.proxied ? "proxied" : "DNS only"}
          </Pill>
        )}
        <Link
          href={`/cloudflare/${zoneId}`}
          className="ml-auto inline-flex items-center gap-1 text-xs text-primary hover:underline"
        >
          Manage zone
          <ExternalLink className="h-3 w-3" />
        </Link>
      </div>

      {/* ── Tabs ── */}
      <FilterChips
        options={TABS.map((t) => ({ value: t.id, label: t.label }))}
        value={tab}
        onChange={setTab}
        className={INLINE_CHIPS}
      />

      {tab === "overview" && (
        <Frame crumbs={crumbs("Overview")}>
          <CapabilityGate accountId={accountId} zoneId={zoneId} capability="analytics">
            <ZoneTrafficTiles accountId={accountId} zoneId={zoneId} host={host} />
          </CapabilityGate>

          <div className="grid gap-3 lg:grid-cols-2">
            <Panel title="How this hostname resolves" meta="editing it is the DNS tab">
              <div className="space-y-2 text-xs">
                {dnsQuery.isLoading && <p className="text-fg-subtle">Reading DNS…</p>}
                {!dnsQuery.isLoading && !record && (
                  <Notice tone="warn">
                    No record in {zoneName} names {host}. The probe may be reaching this host through
                    a CNAME elsewhere, or through a record this token cannot read.
                  </Notice>
                )}
                {record && (
                  <dl className="divide-y divide-border">
                    <Row label="Record" value={`${record.type} ${record.name}`} />
                    <Row label="Points at" value={record.content} />
                    <Row label="TTL" value={record.ttl === 1 ? "automatic" : `${record.ttl}s`} />
                    <Row
                      label="Edge"
                      value={record.proxied ? "proxied through Cloudflare" : "DNS only — traffic goes straight to the origin"}
                    />
                    {record.managedBy && (
                      <Row
                        label="Published by"
                        value={`application domain ${record.managedBy.domain}`}
                      />
                    )}
                  </dl>
                )}
              </div>
            </Panel>

            <Panel title="TLS" meta={`zone SSL mode · certificate for ${host}`}>
              <div className="space-y-2 text-xs">
                {sslQuery.isLoading && <p className="text-fg-subtle">Reading certificates…</p>}
                <dl className="divide-y divide-border">
                  {sslMode && (
                    <Row
                      label="SSL mode"
                      value={SSL_MODE_LABEL[sslMode] ?? sslMode}
                      tone={sslMode === "off" || sslMode === "flexible" ? "text-error" : undefined}
                    />
                  )}
                  {pack && (
                    <>
                      <Row label="Certificate" value={pack.hosts.join(", ")} />
                      <Row
                        label="Expires"
                        value={
                          pack.daysToExpiry !== null
                            ? pack.daysToExpiry < 0
                              ? `expired ${Math.abs(pack.daysToExpiry)}d ago`
                              : `in ${pack.daysToExpiry} days`
                            : pack.status
                        }
                        tone={
                          pack.daysToExpiry !== null && pack.daysToExpiry <= 14
                            ? "text-warn"
                            : undefined
                        }
                      />
                    </>
                  )}
                </dl>
                {!pack && !sslQuery.isLoading && (
                  <p className="text-muted-foreground">
                    No certificate pack in this zone covers {host}
                    {sslQuery.data?.unavailable?.length
                      ? " — parts of the SSL configuration are not readable with this token."
                      : "."}
                  </p>
                )}
              </div>
            </Panel>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border bg-elev-2 p-3">
            <p className="text-[11px] text-fg-subtle">
              Purging drops this hostname&apos;s cached responses only — the rest of {zoneName} keeps
              serving from cache. Useful when a probe is failing on a stale asset.
            </p>
            <Button
              size="xs"
              variant="outline"
              className="gap-1.5"
              disabled={purgeM.isPending}
              onClick={async () => {
                if (
                  !(await confirmAction({
                    title: `Purge the cache for ${host}?`,
                    description:
                      "Its cached responses are dropped, so the next requests go to the origin until the cache refills.",
                    confirmLabel: "Purge cache",
                  }))
                )
                  return;
                purgeM.mutate(
                  { scope: "hosts", values: [host] },
                  {
                    onSuccess: (result) => toast.success(result.message),
                    onError: (err) =>
                      toast.error(isApiError(err) ? err.message : "Could not purge the cache"),
                  },
                );
              }}
            >
              {purgeM.isPending ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Trash2 className="h-3.5 w-3.5" />
              )}
              Purge cache for {host}
            </Button>
          </div>
        </Frame>
      )}

      {tab === "analytics" && (
        <CapabilityGate accountId={accountId} zoneId={zoneId} capability="analytics">
          <AnalyticsCharts accountId={accountId} zoneId={zoneId} host={host} crumbs={crumbs("Analytics")} />
        </CapabilityGate>
      )}

      {tab === "threats" && (
        <CapabilityGate accountId={accountId} zoneId={zoneId} capability="analytics">
          <ThreatsTable accountId={accountId} zoneId={zoneId} host={host} crumbs={crumbs("Threats")} />
        </CapabilityGate>
      )}

      {(tab === "dns" || tab === "ssl" || tab === "cache") && (
        <Notice tone="neutral" icon={<Info />}>
          Zone-wide — these are objects of {zoneName}, not of {host}, so a change here affects every
          hostname in the zone.
        </Notice>
      )}

      {tab === "dns" && (
        <DnsTable accountId={accountId} zoneId={zoneId} crumbs={["cloudflare", zoneName, "DNS"]} />
      )}
      {tab === "ssl" && (
        <SslPanel accountId={accountId} zoneId={zoneId} crumbs={["cloudflare", zoneName, "SSL"]} />
      )}
      {tab === "cache" && (
        <CachePanel accountId={accountId} zoneId={zoneId} crumbs={["cloudflare", zoneName, "Cache & settings"]} />
      )}
    </div>
  );
}

function Row({
  label,
  value,
  tone,
}: {
  label: string;
  value: string;
  tone?: string;
}) {
  return (
    <div className="flex items-start justify-between gap-4 py-1.5">
      <dt className="shrink-0 text-fg-subtle">{label}</dt>
      <dd className={cn("min-w-0 break-all text-right tabular-nums text-foreground", tone)}>{value}</dd>
    </div>
  );
}
