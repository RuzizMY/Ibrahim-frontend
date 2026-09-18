import type {
  DbOptionColor,
  DbProperty,
  DbPropertyType,
  DbView,
} from "@/lib/api/endpoints/page-databases";

// Board lanes and view-level helpers, kept free of React so lane membership
// and "what does dropping a card here write" are testable.

export const GROUPABLE_TYPES: DbPropertyType[] = ["select", "status", "person", "checkbox"];

export const NO_VALUE_LANE = "__none__";

export interface Lane {
  /** option id / user id / "true" / "false" / NO_VALUE_LANE */
  id: string;
  label: string;
  color: DbOptionColor;
}

/** Lanes for a group-by property; person lanes come from the workspace members. */
export function lanesFor(property: DbProperty, members: Array<{ userId: string; name: string }> = []): Lane[] {
  switch (property.type) {
    case "select":
    case "status":
      return [
        ...(property.config.options ?? []).map((o) => ({ id: o.id, label: o.name, color: o.color })),
        { id: NO_VALUE_LANE, label: `No ${property.name}`, color: "default" as const },
      ];
    case "checkbox":
      return [
        { id: "true", label: "Checked", color: "green" },
        { id: "false", label: "Unchecked", color: "default" },
      ];
    case "person":
      return [
        ...members.map((m) => ({ id: m.userId, label: m.name || "Unnamed", color: "default" as const })),
        { id: NO_VALUE_LANE, label: `No ${property.name}`, color: "default" as const },
      ];
    default:
      return [];
  }
}

/**
 * Which lanes a row appears in. A person cell with two assignees shows the
 * card in both lanes, as Notion does; a value whose option was deleted falls
 * back to "No value".
 */
export function lanesOfValue(property: DbProperty, value: unknown, laneIds: Set<string>): string[] {
  switch (property.type) {
    case "select":
    case "status":
      return typeof value === "string" && laneIds.has(value) ? [value] : [NO_VALUE_LANE];
    case "checkbox":
      return [value === true ? "true" : "false"];
    case "person": {
      const ids = Array.isArray(value) ? value.filter((v): v is string => typeof v === "string" && laneIds.has(v)) : [];
      return ids.length ? ids : [NO_VALUE_LANE];
    }
    default:
      return [NO_VALUE_LANE];
  }
}

/**
 * The cell value after moving a card from `fromLane` to `toLane`. For person
 * cells only the dragged-from assignee is swapped, so other assignees stay.
 */
export function valueForLaneMove(
  property: DbProperty,
  current: unknown,
  fromLane: string,
  toLane: string,
): unknown {
  switch (property.type) {
    case "select":
    case "status":
      return toLane === NO_VALUE_LANE ? null : toLane;
    case "checkbox":
      return toLane === "true";
    case "person": {
      const ids = Array.isArray(current) ? current.filter((v): v is string => typeof v === "string") : [];
      const kept = ids.filter((id) => id !== fromLane);
      if (toLane === NO_VALUE_LANE) return kept.length ? kept : null;
      return kept.includes(toLane) ? kept : [...kept, toLane];
    }
    default:
      return current;
  }
}

/** The cell value a row created in a lane starts with. */
export function valueForNewInLane(property: DbProperty, lane: string): unknown {
  if (lane === NO_VALUE_LANE) return undefined;
  if (property.type === "checkbox") return lane === "true";
  if (property.type === "person") return [lane];
  return lane;
}

/** Properties a view shows, in schema order. An absent list means "all". */
export function visibleProperties(properties: DbProperty[], view: Pick<DbView, "config"> | undefined): DbProperty[] {
  const ids = view?.config.visiblePropertyIds;
  if (!ids) return properties;
  const set = new Set(ids);
  return properties.filter((p) => set.has(p.id));
}

/** Toggle one property in a view's visibility list, materializing "all" first. */
export function toggleVisible(properties: DbProperty[], current: string[] | undefined, propertyId: string): string[] {
  const base = current ?? properties.map((p) => p.id);
  return base.includes(propertyId) ? base.filter((id) => id !== propertyId) : [...base, propertyId];
}

/** Clamp a column width to what the backend accepts (40–1200, integer). */
export const clampWidth = (w: number) => Math.round(Math.min(1200, Math.max(40, w)));
