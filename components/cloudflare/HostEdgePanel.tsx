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
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { toast } from "@/components/api/toast";
import {
  useCloudflareDns,
  useCloudflareSsl,
  usePurgeCloudflareCache,
} from "@/hooks/api/useCloudflare";
import { isApiError } from "@/lib/api";
import type { CfCertificatePack, CfDnsRecord } from "@/lib/api/endpoints/cloudflare";
import { cn } from "@/lib/utils";
import { ExternalLink, Loader2, Trash2 } from "lucide-react";
import { AnalyticsCharts, ZoneTrafficTiles } from "./AnalyticsCharts";
import { CachePanel } from "./CachePanel";
import { DnsTable } from "./DnsTable";
import { SslPanel } from "./SslPanel";
import { ThreatsTable } from "./ThreatsTable";
import { CF_ACCENT, CapabilityGate, CloudflareMark, PlanBadge } from "./shared";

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

  return (
    <div className="space-y-4">
      {/* ── Identity strip ── */}
      <div className="flex flex-wrap items-center gap-2 rounded-md border border-border/60 bg-muted/20 px-3 py-2">
        <CloudflareMark className="h-4 w-4" />
        <span className="text-sm font-medium">{zoneName}</span>
        {plan && <PlanBadge plan={plan} />}
        <Badge variant="outline" className="border-border/60 font-mono text-[11px] text-muted-foreground">
          {host}
        </Badge>
        {record && (
          <Badge
            variant="outline"
            className={record.proxied ? "" : "border-border/60 text-muted-foreground"}
            style={record.proxied ? { borderColor: CF_ACCENT, color: CF_ACCENT } : undefined}
          >
            {record.proxied ? "proxied" : "DNS only"}
          </Badge>
        )}
        <Link
          href={`/cloudflare/${zoneId}`}
          className="ml-auto inline-flex items-center gap-1 text-xs"
          style={{ color: CF_ACCENT }}
        >
          Manage zone
          <ExternalLink className="h-3 w-3" />
        </Link>
      </div>

      {/* ── Tabs ── */}
      <div className="flex w-fit flex-wrap items-center gap-1 rounded-lg border border-border/60 p-0.5">
        {TABS.map((t) => (
          <Button
            key={t.id}
            variant={tab === t.id ? "secondary" : "ghost"}
            size="sm"
            className="h-7 text-xs"
            onClick={() => setTab(t.id)}
          >
            {t.label}
          </Button>
        ))}
      </div>

      {tab === "overview" && (
        <div className="space-y-4">
          <CapabilityGate accountId={accountId} zoneId={zoneId} capability="analytics">
            <ZoneTrafficTiles accountId={accountId} zoneId={zoneId} host={host} />
          </CapabilityGate>

          <div className="grid gap-4 lg:grid-cols-2">
            <Card>
              <CardHeader className="pb-2">
                <CardTitle className="text-sm">How this hostname resolves</CardTitle>
                <CardDescription className="text-xs">
                  The DNS record Cloudflare answers with. Editing it is the DNS tab.
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-2 text-xs">
                {dnsQuery.isLoading && <p className="text-muted-foreground">Reading DNS…</p>}
                {!dnsQuery.isLoading && !record && (
                  <p className="text-amber-500">
                    No record in {zoneName} names {host}. The probe may be reaching this host through
                    a CNAME elsewhere, or through a record this token cannot read.
                  </p>
                )}
                {record && (
                  <dl className="space-y-2">
                    <Row label="Record" value={`${record.type} ${record.name}`} mono />
                    <Row label="Points at" value={record.content} mono />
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
              </CardContent>
            </Card>

            <Card>
              <CardHeader className="pb-2">
                <CardTitle className="text-sm">TLS</CardTitle>
                <CardDescription className="text-xs">
                  Zone SSL mode, and the certificate covering {host}.
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-2 text-xs">
                {sslQuery.isLoading && <p className="text-muted-foreground">Reading certificates…</p>}
                {sslMode && (
                  <Row
                    label="SSL mode"
                    value={SSL_MODE_LABEL[sslMode] ?? sslMode}
                    tone={sslMode === "off" || sslMode === "flexible" ? "text-destructive" : undefined}
                  />
                )}
                {pack ? (
                  <>
                    <Row label="Certificate" value={pack.hosts.join(", ")} mono />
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
                          ? "text-amber-500"
                          : undefined
                      }
                    />
                  </>
                ) : (
                  !sslQuery.isLoading && (
                    <p className="text-muted-foreground">
                      No certificate pack in this zone covers {host}
                      {sslQuery.data?.unavailable?.length
                        ? " — parts of the SSL configuration are not readable with this token."
                        : "."}
                    </p>
                  )
                )}
              </CardContent>
            </Card>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-border/60 px-3 py-2">
            <p className="text-[11px] text-muted-foreground">
              Purging drops this hostname&apos;s cached responses only — the rest of {zoneName} keeps
              serving from cache. Useful when a probe is failing on a stale asset.
            </p>
            <Button
              size="sm"
              variant="outline"
              className="gap-1.5"
              disabled={purgeM.isPending}
              onClick={() =>
                purgeM.mutate(
                  { scope: "hosts", values: [host] },
                  {
                    onSuccess: (result) => toast.success(result.message),
                    onError: (err) =>
                      toast.error(isApiError(err) ? err.message : "Could not purge the cache"),
                  },
                )
              }
            >
              {purgeM.isPending ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Trash2 className="h-3.5 w-3.5" />
              )}
              Purge cache for {host}
            </Button>
          </div>
        </div>
      )}

      {tab === "analytics" && (
        <CapabilityGate accountId={accountId} zoneId={zoneId} capability="analytics">
          <AnalyticsCharts accountId={accountId} zoneId={zoneId} host={host} />
        </CapabilityGate>
      )}

      {tab === "threats" && (
        <CapabilityGate accountId={accountId} zoneId={zoneId} capability="analytics">
          <ThreatsTable accountId={accountId} zoneId={zoneId} host={host} />
        </CapabilityGate>
      )}

      {(tab === "dns" || tab === "ssl" || tab === "cache") && (
        <p className="text-[11px] text-muted-foreground">
          Zone-wide — these are objects of {zoneName}, not of {host}, so a change here affects every
          hostname in the zone.
        </p>
      )}

      {tab === "dns" && <DnsTable accountId={accountId} zoneId={zoneId} />}
      {tab === "ssl" && <SslPanel accountId={accountId} zoneId={zoneId} />}
      {tab === "cache" && <CachePanel accountId={accountId} zoneId={zoneId} />}
    </div>
  );
}

function Row({
  label,
  value,
  mono,
  tone,
}: {
  label: string;
  value: string;
  mono?: boolean;
  tone?: string;
}) {
  return (
    <div className="flex items-start justify-between gap-4">
      <dt className="shrink-0 text-muted-foreground">{label}</dt>
      <dd className={cn("min-w-0 break-all text-right", mono && "font-mono", tone)}>{value}</dd>
    </div>
  );
}
