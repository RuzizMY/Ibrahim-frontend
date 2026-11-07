"use client";

// docs/CI.md — CI health for one application: the workspace CI page with this
// application's pipeline pinned.
import { use } from "react";
import Link from "next/link";
import { Activity, ArrowLeft } from "lucide-react";
import { EmptyState, Eyebrow, Frame } from "@/components/ops";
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
    <div className="@container w-full space-y-5 p-3 sm:p-4">
      <Link href={`/apps/${id}`} className="inline-flex items-center gap-1.5 text-xs text-fg-subtle transition-colors hover:text-foreground">
        <ArrowLeft className="size-3.5" />
        {app?.name ?? "Application"}
      </Link>
      <AppTabs appId={id} />
      <div>
        <Eyebrow>{app?.name ?? "application"} · CI health</Eyebrow>
        <h1 className="mt-1.5 text-2xl font-semibold tracking-tight">CI health</h1>
        <p className="mt-1 max-w-2xl text-[13px] text-muted-foreground">
          How reliable and fast this application&apos;s builds are over time — which jobs are flaky, which got slower,
          how long builds wait for a runner, and what they cost.
        </p>
      </div>
      {appQuery.isLoading ? (
        <div className="h-64 animate-pulse rounded-xl bg-muted/50" />
      ) : !app?.projectId ? (
        <Frame crumbs={[slug, "apps", app?.name ?? "application", "ci"]}>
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
