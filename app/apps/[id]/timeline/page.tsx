"use client";

// docs/APPS.md "unified change timeline" — the application's whole story on one axis.

import { use } from "react";
import { AppSection } from "@/components/apps/story/AppSection";
import { AppStoryTimeline } from "@/components/apps/story/AppStoryTimeline";
import { useApplication } from "@/hooks/api/useApplications";

export default function AppTimelinePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const app = useApplication(id).data;
  return (
    <AppSection
      appId={id}
      eyebrow="deliver · timeline"
      title="Timeline"
      description="Commits, builds, tests, scans, releases, deploys, canary steps, load tests, alerts and security findings, newest first. Each line opens its evidence."
    >
      <AppStoryTimeline appId={id} crumbs={[app?.slug ?? "application", "timeline"]} />
    </AppSection>
  );
}
