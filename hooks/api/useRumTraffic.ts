// docs/ANALYTICS.md R5 — the Traffic tab, read from real-user monitoring (the Postgres
// analytics_events counter it used to read is retired). Its own module so the R2/R4 RUM
// hooks stay one file per phase's owner; keys come from the shared `rumRead` factory.
"use client";

import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { api } from "@/lib/api";
import type { RumScopeQuery } from "@/lib/api/endpoints/rum";
import { queryKeys } from "./queryKeys";

export function useRumTraffic(appId: string, q: RumScopeQuery) {
  return useQuery({
    queryKey: queryKeys.rumRead(appId, "traffic", q),
    queryFn: () => api.rumTraffic.get(appId, q),
    enabled: !!appId,
    placeholderData: keepPreviousData,
    refetchInterval: 60_000,
  });
}
