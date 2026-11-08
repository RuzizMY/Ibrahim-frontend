"use client";

// docs/APPS.md "application identity contract" — what this app runs on, routes
// through, depends on, and what tests, scans and observes it.

import { use } from "react";
import { AppSection } from "@/components/apps/story/AppSection";
import { RelationsEditor } from "@/components/apps/story/RelationsEditor";

export default function AppRelationsPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  return (
    <AppSection
      appId={id}
      eyebrow="configure · relationships"
      title="Relationships"
      description="How every module knows this is the same service — by stable id, with where each link came from. Reject one that is wrong; add what no module can see."
    >
      <RelationsEditor appId={id} />
    </AppSection>
  );
}
