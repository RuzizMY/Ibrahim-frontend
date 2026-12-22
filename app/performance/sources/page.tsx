"use client";

import { Frame, PageHeader } from "@/components/ops";
import { useWorkspaceSlug } from "@/lib/auth-store";
import { RunnerPanel } from "@/components/performance/RunnerPanel";

export default function TrafficSourcesPage() {
  const slug = useWorkspaceSlug();
  return (
    <div className="@container w-full space-y-5 p-3 sm:p-4">
      <PageHeader
        title="Where traffic comes from"
        description="The machines that simulate visitors. Every test can use the platform's own machine with no setup; add your own to test from closer to your app, or to send more traffic."
      />
      <Frame crumbs={[slug, "load testing", "Traffic sources"]}>
        <RunnerPanel />
      </Frame>
    </div>
  );
}
