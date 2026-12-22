"use client";

// docs/CI.md — CI health for one application: the workspace CI page with this
// application's pipeline pinned.
import { use } from "react";
import { Activity } from "lucide-react";
import { EmptyState, Frame, PageHeader, Skeleton } from "@/components/ops";
import { AppTabs } from "@/components/apps/AppTabs";
import { CiInsights } from "@/components/ci/CiInsights";
import { useApplication } from "@/hooks/api/useApplications";
import { useWorkspaceSlug } from "@/lib/auth-store";

export default function ApplicationCiPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const appQuery = useApplication(id);
  const app = appQuery.data;
  const slug = useWorkspaceSlug();

  return (
    <div className="@container w-full space-y-5 p-3 pt-2 sm:p-4 sm:pt-2">
      <AppTabs appId={id} />
      <PageHeader
        title="CI health"
        description="How reliable and fast this application's builds are over time — which jobs are flaky, which got slower, how long builds wait for a runner, and what they cost."
        empty={!appQuery.isLoading && !!app && !app.projectId}
      />
      {appQuery.isLoading ? (
        <Skeleton className="h-64 rounded-xl" />
      ) : !app?.projectId ? (
        <Frame crumbs={[slug, "apps", app?.name ?? "application", "CI"]}>
          <EmptyState
            icon={<Activity />}
            title="This application has no pipeline"
            description="CI health comes from builds. An application deployed from a container image you push yourself has none."
          />
        </Frame>
      ) : (
        <CiInsights projectId={app.projectId} />
      )}
    </div>
  );
}
