"use client";

import type { Database, DbProperty, DbViewConfig } from "@/lib/api";

/**
 * The date property a calendar/timeline lays rows out by: the view's
 * datePropertyId, else the first date property (not saved — an editor picks
 * one explicitly in view settings). `end` is the timeline's separate end
 * property, when configured and still a date.
 */
export function resolveDateProperties(database: Database, config: DbViewConfig): { date: DbProperty | null; end: DbProperty | null } {
  const dates = database.properties.filter((p) => p.type === "date");
  const date = dates.find((p) => p.id === config.datePropertyId) ?? dates[0] ?? null;
  const end = dates.find((p) => p.id === config.endDatePropertyId && p.id !== date?.id) ?? null;
  return { date, end };
}
