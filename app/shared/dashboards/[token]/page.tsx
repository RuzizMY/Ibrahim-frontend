"use client";

// PLAN_12 §10.2 — the public share link. Anyone holding the URL reads the
// dashboard: no session, the token in the path is the capability, and every
// request carries it. Read-only by construction, the embed's reasoning — see
// components/dashboards/ReadOnlyDashboard.tsx.

import { use } from "react";
import { useQuery } from "@tanstack/react-query";
import { Loader2 } from "lucide-react";
import { DashboardInteractionProvider } from "@/components/dashboards/DashboardInteraction";
import { ReadOnlyDashboard } from "@/components/dashboards/ReadOnlyDashboard";
import { api } from "@/lib/api";

export default function SharedDashboardPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = use(params);

  const dashboard = useQuery({
    queryKey: ["shared-dashboard", token],
    queryFn: () => api.dashboards.shared.get(token),
    retry: false,
  });
  const data = dashboard.data;

  if (dashboard.isLoading) {
    return (
      <div className="flex h-64 items-center justify-center">
        <Loader2 className="size-5 animate-spin text-fg-subtle" />
      </div>
    );
  }
  if (dashboard.isError || !data) {
    return (
      <div className="flex h-64 items-center justify-center p-6 text-center text-[13px] text-muted-foreground">
        This shared dashboard is not available. The link may have been revoked.
      </div>
    );
  }

  return (
    <DashboardInteractionProvider filters={data.filters}>
      <div className="space-y-3 p-4 sm:p-6">
        <div className="min-w-0">
          <h1 className="truncate text-lg font-semibold tracking-tight">{data.name}</h1>
          {data.description && (
            <p className="mt-0.5 truncate text-[13px] text-muted-foreground">{data.description}</p>
          )}
        </div>
        <ReadOnlyDashboard
          dashboardId={data.id}
          pages={data.pages}
          filters={data.filters}
          loadOptions={(filterId) => api.dashboards.shared.filterValues(token, filterId)}
          fetchData={(panelId, body) => api.dashboards.shared.panelData(token, panelId, body)}
        />
      </div>
    </DashboardInteractionProvider>
  );
}
