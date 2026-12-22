import type { Database, DbViewConfig, DbViewType } from "@/lib/api";
import { GROUPABLE_TYPES } from "@/lib/page-database/board";

/**
 * Layout config a new (or re-typed) view needs to render something useful:
 * a board groups by the first status/select, calendars and timelines use the
 * first date property. Existing choices are kept.
 */
export function layoutDefaults(database: Database, type: DbViewType, config: DbViewConfig = {}): DbViewConfig {
  const next: DbViewConfig = { ...config };
  if (type === "board" && !config.groupByPropertyId) {
    const group =
      database.properties.find((p) => p.type === "status") ??
      database.properties.find((p) => GROUPABLE_TYPES.includes(p.type));
    if (group) next.groupByPropertyId = group.id;
  }
  if ((type === "calendar" || type === "timeline") && !config.datePropertyId) {
    const date = database.properties.find((p) => p.type === "date");
    if (date) next.datePropertyId = date.id;
  }
  return next;
}

/** Fractional-index positions compare by plain code-unit order, not locale order. */
export const byPosition = <T extends { position: string }>(a: T, b: T) =>
  a.position < b.position ? -1 : a.position > b.position ? 1 : 0;
