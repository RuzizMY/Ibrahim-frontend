"use client";

// docs/CI.md — CI health across every pipeline in the workspace: job health,
// flaky evidence, queue time, runners, cost, and approved auto-retry. Computed
// on read from the builds the pipeline runner already records.
import { PageHeader } from "@/components/ops";
import { CiInsights } from "@/components/ci/CiInsights";
import { useProjects } from "@/hooks/api/usePipelines";

export default function CiHealthPage() {
  // same args as CiInsights, so this shares its query
  const projects = useProjects({ limit: 100 });
  return (
    <div className="@container w-full space-y-5 p-3 sm:p-4">
      <PageHeader
        title="CI health"
        description="Is CI reliable, fast and affordable? Flaky means the same commit passed and failed — never a guess."
        empty={!projects.isLoading && !projects.error && (projects.data?.items ?? []).length === 0}
      />
      <CiInsights />
    </div>
  );
}
