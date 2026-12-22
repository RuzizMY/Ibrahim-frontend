"use client";

// One answer to "is this app running?" — read by the overview header and the
// topbar app switcher, so the two can never disagree.
//
// The stored rollup (`app.status`) is recomputed from deployment rows and lags a
// deploy that is in flight; the deploy timeline's phase does not. So an attempt in
// flight wins, and the rollup answers otherwise.

import { useEffect, useRef } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import type { Status } from "@/components/ops";
import { isInFlight } from "@/components/apps/DeployTimeline";
import { useApplication } from "@/hooks/api/useApplications";
import { queryKeys } from "@/hooks/api/queryKeys";
import { api } from "@/lib/api";
import type { AppStatus } from "@/lib/api/endpoints/applications";

export const APP_STATUS_META: Record<AppStatus, { tone: Status; label: string }> = {
  healthy: { tone: "ok", label: "running" },
  deploying: { tone: "deploy", label: "deploying" },
  failed: { tone: "error", label: "failed" },
  never_deployed: { tone: "neutral", label: "not deployed" },
};

export interface AppRunStatus {
  status: AppStatus;
  tone: Status;
  label: string;
  /** neither the app nor its timeline has answered yet */
  loading: boolean;
}

/** The app's run status, kept current while a deploy is in flight. */
export function useAppRunStatus(appId: string | null | undefined): AppRunStatus {
  const qc = useQueryClient();
  const app = useApplication(appId);
  // limit 1: only the phase is read. Polls fast while something is shipping, so
  // the topbar moves on every app page — not only the ones that hold a stream.
  const timeline = useQuery({
    queryKey: queryKeys.applicationTimeline(appId ?? "", { limit: 1 }),
    queryFn: () => api.applications.timeline(appId!, { limit: 1 }),
    enabled: !!appId,
    refetchInterval: (q) => (q.state.data && isInFlight(q.state.data.phase) ? 5_000 : 60_000),
  });
  const phase = timeline.data?.phase ?? "pending";
  const inFlight = isInFlight(phase);

  // a deploy that just finished changes the rollup — reread it rather than show
  // "running" over a deploy that failed a second ago
  const wasInFlight = useRef(inFlight);
  useEffect(() => {
    if (wasInFlight.current && !inFlight && appId) {
      void qc.invalidateQueries({ queryKey: queryKeys.application(appId) });
    }
    wasInFlight.current = inFlight;
  }, [inFlight, appId, qc]);

  const status: AppStatus = inFlight ? "deploying" : (app.data?.status ?? "never_deployed");
  return {
    status,
    ...APP_STATUS_META[status],
    loading: app.isLoading || timeline.isLoading,
  };
}
