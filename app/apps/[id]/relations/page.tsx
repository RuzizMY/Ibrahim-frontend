"use client";

// docs/APPS.md "application identity contract" — what this app runs on, routes
// through, depends on, and what tests, scans and observes it.

import { use } from "react";
import { AppSection } from "@/components/apps/story/AppSection";
import { RelationsEditor } from "@/components/apps/story/RelationsEditor";
import { ServiceMap } from "@/components/apps/story/ServiceMap";
import { useLinkContext } from "@/components/apps/story/Evidence";
import { useScopedOverview } from "@/components/apps/overview/OverviewPanels";

export default function AppRelationsPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  return (
    <AppSection
      appId={id}
      title="Relationships"
      description="How every module knows this is the same service — by stable id, with where each link came from. Reject one that is wrong; add what no module can see."
    >
      <AppServiceMap appId={id} />
      <RelationsEditor appId={id} />
    </AppSection>
  );
}

/** How a request reaches this app and what it calls — moved here from the overview. */
function AppServiceMap({ appId }: { appId: string }) {
  const ctx = useLinkContext(appId);
  const map = useScopedOverview(appId).data?.map;
  if (!map || map.nodes.length <= 1) return null;
  return <ServiceMap nodes={map.nodes} edges={map.edges} ctx={ctx} />;
}
