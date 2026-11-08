"use client";

// docs/APPS.md "Runtime → Edge / Cloudflare" — edge health, WAF activity, cache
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
      eyebrow="runtime · edge"
      title="Edge"
      description="What visitors hit before your origin: Cloudflare traffic, threats, cache and origin errors for this application's own hostnames."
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
