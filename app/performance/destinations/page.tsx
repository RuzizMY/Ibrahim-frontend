"use client";

import { Frame, PageHeader } from "@/components/ops";
import { useWorkspaceSlug } from "@/lib/auth-store";
import { TargetsPanel } from "@/components/performance/TargetsPanel";

export default function TestDestinationsPage() {
  const slug = useWorkspaceSlug();
  return (
    <div className="@container w-full space-y-5 p-3 sm:p-4">
      <PageHeader
        eyebrow="load testing · advanced"
        title="Approved test destinations"
        description="A test only sends traffic to an address this workspace runs: a verified domain of one of your apps, or one approved here."
      />
      <Frame crumbs={[slug, "load testing", "destinations"]}>
        <TargetsPanel />
      </Frame>
    </div>
  );
}
