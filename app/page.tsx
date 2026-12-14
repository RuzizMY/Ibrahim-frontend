"use client";

// "/" — the workspace overview, or a dashboard this reader chose as their first
// page. The overview itself lives in components/overview/WorkspaceOverview.tsx.

import { useCallback, useState } from "react";
import Link from "next/link";
import { LayoutDashboard, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { DashboardView } from "@/components/dashboards/DashboardView";
import { WorkspaceOverview } from "@/components/overview/WorkspaceOverview";
import { useMe } from "@/hooks/api/useAuth";

/**
 * What opens at "/".
 *
 * Either the built-in overview, or a dashboard this reader chose — the choice
 * is made on /dashboards and stored as a user preference, so it follows the
 * person and not the workspace, and two people sharing one workspace can open
 * different first pages.
 *
 * The default is the overview, and it stays the default for every account that
 * never picks anything. A chosen dashboard that has since been deleted, or that
 * a grant stopped this reader from opening, falls back to the overview rather
 * than showing an error where an overview belongs; the stale preference is left
 * alone, because silently clearing somebody's setting is a worse answer than
 * ignoring it until they change it themselves.
 */
export default function OverviewPage() {
  const me = useMe();
  const [unavailableId, setUnavailableId] = useState<string | null>(null);

  const chosenId = me.data?.user.preferences?.firstPageDashboard?.dashboardId ?? null;
  const markUnavailable = useCallback(() => setUnavailableId(chosenId), [chosenId]);

  // The session has not resolved yet — rendering the overview first and swapping
  // it for a dashboard a moment later would flash the page nobody chose.
  if (me.isLoading) {
    return (
      <div className="flex items-center justify-center py-24">
        <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
      </div>
    );
  }

  if (chosenId && chosenId !== unavailableId) {
    return (
      <div className="space-y-3 p-3 sm:p-4">
        <div className="flex flex-wrap items-end justify-between gap-3 pb-3">
          <div className="min-w-0">
            <h1 className="text-2xl font-semibold tracking-tight">Home</h1>
            <p className="mt-1 text-[13px] text-muted-foreground">
              Your first page. Change it under Dashboards <span className="text-fg-subtle">→</span> Set as first page.
            </p>
          </div>
          <Link href={`/dashboards?id=${chosenId}`}>
            <Button variant="outline" size="sm">
              <LayoutDashboard className="size-3.5" />
              Open in Dashboards
            </Button>
          </Link>
        </div>
        <DashboardView id={chosenId} onUnavailable={markUnavailable} />
      </div>
    );
  }

  return <WorkspaceOverview />;
}
