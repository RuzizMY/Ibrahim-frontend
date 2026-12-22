import type { DatabaseAction, DbFilterNode, DbMutation } from "@/lib/api";

// Button-specific helpers: reading and validating the block's `action` prop (an
// OBJECT in storage, which BlockNote's PropSpec cannot type — see
// ButtonBlock.tsx) and switching between the action shapes the settings author.
// Mutation ops, dynamic values and result text are shared with the database UI
// and live in lib/page-database/mutations.ts.

/** The three shapes the button settings can author. Anything else round-trips untouched. */
export type ButtonActionKind = "createRow" | "updateFiltered" | "updateView";

export const BUTTON_ACTION_LABELS: Record<ButtonActionKind, string> = {
  createRow: "Add a row",
  updateFiltered: "Update rows matching a filter",
  updateView: "Update all rows in a view",
};

function isObject(v: unknown): v is Record<string, unknown> {
  return !!v && typeof v === "object" && !Array.isArray(v);
}

/** The stored action if it is shaped like one; null for missing / pasted-as-string props. */
export function readButtonAction(value: unknown): DatabaseAction | null {
  if (!isObject(value) || typeof value.type !== "string") return null;
  switch (value.type) {
    case "createRow":
      return value as DatabaseAction;
    case "updateRows":
      return isObject(value.target) && Array.isArray(value.set) ? (value as DatabaseAction) : null;
    case "duplicateRows":
    case "archiveRows":
      return isObject(value.target) ? (value as DatabaseAction) : null;
    default:
      return null;
  }
}

export function actionKind(action: DatabaseAction | null): ButtonActionKind | null {
  if (!action) return null;
  if (action.type === "createRow") return "createRow";
  if (action.type === "updateRows") return action.target.viewId ? "updateView" : "updateFiltered";
  return null;
}

export function mutationsOf(action: DatabaseAction | null): DbMutation[] {
  if (!action) return [];
  if (action.type === "createRow") return action.set ?? [];
  if (action.type === "updateRows") return action.set;
  return [];
}

/** Switch kinds, keeping the mutations the user already wrote. */
export function actionForKind(
  kind: ButtonActionKind,
  prev: DatabaseAction | null,
  opts: { viewId?: string; filter?: DbFilterNode | null } = {},
): DatabaseAction {
  const set = mutationsOf(prev);
  if (kind === "createRow") {
    return { type: "createRow", ...(prev?.type === "createRow" && prev.title ? { title: prev.title } : {}), set };
  }
  if (kind === "updateView") return { type: "updateRows", target: { viewId: opts.viewId }, set };
  const prevFilter = prev?.type === "updateRows" ? (prev.target.filter ?? null) : null;
  return { type: "updateRows", target: { filter: opts.filter ?? prevFilter }, set };
}

export function withMutations(action: DatabaseAction, set: DbMutation[]): DatabaseAction {
  if (action.type === "createRow") return { ...action, set };
  if (action.type === "updateRows") return { ...action, set };
  return action;
}

/** Why the button cannot run yet, or null when it can. */
export function actionProblem(databaseId: string, action: DatabaseAction | null): string | null {
  if (!databaseId) return "Pick a database in the button's settings.";
  if (!action) return "Choose what the button does in its settings.";
  if (action.type === "updateRows") {
    const t = action.target;
    if (!t.viewId && !t.filter && !t.rowIds?.length) {
      return "Pick a view or add a filter — a button never updates every row by accident.";
    }
    if (action.set.length === 0) return "Add at least one property change.";
  }
  return null;
}
