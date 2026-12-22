"use client";

// docs/APPS.md "Runtime → Edge / Cloudflare" — listed under Monitoring as "Edge traffic"
// (it is about requests, not where the app runs), and only while a domain is behind Cloudflare.
// — edge health, WAF activity, cache
// and origin errors for THIS application's hostnames, read through the zone its
// domain record was published in. Every chart is host-scoped, so a zone shared
// with other sites shows only this one.

import { use } from "react";
import Link from "next/link";
import { Globe } from "lucide-react";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ops";
import { QueryState } from "@/components/api/QueryState";
import { AnalyticsCharts, ZoneTrafficTiles } from "@/components/cloudflare/AnalyticsCharts";
import { AppDomainStrip } from "@/components/cloudflare/AppDomainStrip";
import { AppSection } from "@/components/apps/story/AppSection";
import { useAppDomains } from "@/hooks/api/useApplications";
import { useAppScope } from "@/lib/app-context";

export default function AppEdgePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const scope = useAppScope(id);
  const domains = useAppDomains(id);
  const all = domains.data?.items ?? [];
  // an environment-less domain answers for every environment
  const scoped = all.filter((d) => !scope.environmentId || !d.environmentId || d.environmentId === scope.environmentId);
  const edged = scoped.filter((d) => d.zoneId && d.cloudAccountId);

  return (
    <AppSection
      appId={id}
      title="Edge traffic"
      description="Requests to this application's hostnames as Cloudflare saw them, before they reach your app — volume, blocked threats, cache hits and origin errors. Works the same for a website and an API."
    >
      <QueryState isLoading={domains.isLoading} isError={domains.isError} error={domains.error}>
        {edged.length === 0 ? (
          <EmptyState
            icon={<Globe />}
            title={scoped.length ? "These domains are not served through Cloudflare" : "No domain attached"}
            description={
              scoped.length
                ? "Edge analytics appear once a domain's record is published in a connected Cloudflare zone."
                : "Attach a domain and its edge traffic appears here."
            }
            action={
              <Button variant="outline" size="sm" render={<Link href={`/apps/${id}/domains`} />}>
                Domains
              </Button>
            }
          />
        ) : (
          edged.map((d) => (
            <div key={d.id} className="space-y-3">
              <AppDomainStrip domain={d} />
              <ZoneTrafficTiles accountId={d.cloudAccountId!} zoneId={d.zoneId!} host={d.domain} />
              <AnalyticsCharts accountId={d.cloudAccountId!} zoneId={d.zoneId!} host={d.domain} crumbs={["edge", d.domain]} />
            </div>
          ))
        )}
      </QueryState>
    </AppSection>
  );
}
