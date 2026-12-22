// Calendar hook — one window of deployments, cases and alerts.
"use client";

import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { api } from "@/lib/api";
import type { CalendarQuery } from "@/lib/api/endpoints/calendar";
import { queryKeys } from "./queryKeys";

export function useCalendar(args: CalendarQuery) {
  return useQuery({
    queryKey: queryKeys.calendar(args),
    queryFn: () => api.calendar.get(args),
    // keep last week's grid on screen while the next one loads, instead of blanking it
    placeholderData: keepPreviousData,
    refetchInterval: 60_000,
  });
}
