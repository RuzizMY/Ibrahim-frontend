"use client";

// docs/CI.md — CI health across every pipeline in the workspace: job health,
// flaky evidence, queue time, runners, cost, and approved auto-retry. Computed
// on read from the builds the pipeline runner already records.
import { PageHeader } from "@/components/ops";
import { CiInsights } from "@/components/ci/CiInsights";

export default function CiHealthPage() {
  return (
    <div className="@container w-full space-y-5 p-3 sm:p-4">
      <PageHeader
        eyebrow="Applications"
        title="CI health"
        description="Is CI reliable, fast and affordable? Flaky means the same commit passed and failed — never a guess."
      />
      <CiInsights />
    </div>
  );
}
