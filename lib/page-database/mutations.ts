import type {
  DatabaseActionResult,
  DbAutomation,
  DbAutomationTrigger,
  DbDynamicValue,
  DbMutation,
  DbMutationOp,
  DbProperty,
  DbPropertyType,
  DbRow,
} from "@/lib/api/endpoints/page-databases";
import { addDays } from "./dates";
import { cellToText, type FormatContext } from "./format";

// Mutations (contract §4) — the one vocabulary shared by bulk actions, row
// quick actions, button blocks and automations. Everything here is pure: what
// ops a type accepts, builders for the common ones, local application for
// optimistic updates, and human-readable summaries.

export type MutationTargetKind = DbPropertyType | "title";

/** Ops the backend accepts per property type. Rollups are read-only. */
export function opsFor(kind: MutationTargetKind): DbMutationOp[] {
  switch (kind) {
    case "title":
      return ["set"];
    case "text":
    case "url":
    case "email":
    case "phone":
    case "select":
    case "status":
    case "date":
      return ["set", "clear"];
    case "number":
      return ["set", "increment", "clear"];
    case "multiSelect":
    case "person":
    case "relation":
      return ["set", "add", "remove", "clear"];
    case "checkbox":
      return ["set", "toggle"];
    case "rollup":
      return [];
  }
}

export const isMutable = (kind: MutationTargetKind) => opsFor(kind).length > 0;

export const OP_LABELS: Record<DbMutationOp, string> = {
  set: "Set to",
  clear: "Clear",
  add: "Add",
  remove: "Remove",
  toggle: "Toggle",
  increment: "Increase by",
};

/** Whether an op takes a value at all. */
export const opNeedsValue = (op: DbMutationOp) => op !== "clear" && op !== "toggle";

export function isDynamicValue(v: unknown): v is DbDynamicValue {
  return (
    typeof v === "object" &&
    v !== null &&
    !Array.isArray(v) &&
    ["me", "creator", "today", "now"].includes((v as DbDynamicValue).$)
  );
}

/** Dynamic values that make sense for a type: people for person cells, dates for date cells. */
export function dynamicChoicesFor(kind: MutationTargetKind): DbDynamicValue["$"][] {
  if (kind === "person") return ["me", "creator"];
  if (kind === "date") return ["today", "now"];
  return [];
}

/** The browser's IANA zone — actions always send it so `today` is the user's today. */
export function browserTimezone(): string | undefined {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || undefined;
  } catch {
    return undefined;
  }
}

// ── builders ───────────────────────────────────────────────────────────────

export const ME: DbDynamicValue = { $: "me" };
export const today = (offsetDays = 0): DbDynamicValue => (offsetDays ? { $: "today", offsetDays } : { $: "today" });

export const setTo = (propertyId: string, value: unknown): DbMutation => ({ propertyId, op: "set", value });
export const clearProp = (propertyId: string): DbMutation => ({ propertyId, op: "clear" });
export const assignMe = (propertyId: string): DbMutation => ({ propertyId, op: "add", value: ME });
export const unassignMe = (propertyId: string): DbMutation => ({ propertyId, op: "remove", value: ME });
export const dueIn = (propertyId: string, offsetDays: number): DbMutation => ({
  propertyId,
  op: "set",
  value: today(offsetDays),
});

/** Quick date choices offered by menus and the bulk bar. */
export const DATE_PRESETS: Array<{ label: string; offsetDays: number }> = [
  { label: "Today", offsetDays: 0 },
  { label: "Tomorrow", offsetDays: 1 },
  { label: "Next week", offsetDays: 7 },
];

// ── local application (optimistic updates) ─────────────────────────────────

export interface ApplyContext {
  /** current user id */
  me?: string;
  /** today as YYYY-MM-DD in the browser's zone */
  today: string;
  /** now as an ISO datetime */
  now: string;
}

const NOT_LOCAL = Symbol("not-local");

function resolveDynamic(v: DbDynamicValue, kind: MutationTargetKind, row: DbRow, ctx: ApplyContext): unknown {
  switch (v.$) {
    case "me":
      return ctx.me ?? NOT_LOCAL;
    case "creator":
      return row.createdBy ?? NOT_LOCAL;
    case "today":
      return kind === "date" ? { start: addDays(ctx.today, v.offsetDays ?? 0) } : NOT_LOCAL;
    case "now":
      return kind === "date" ? { start: ctx.now } : NOT_LOCAL;
  }
}

const idList = (v: unknown): string[] =>
  Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : typeof v === "string" ? [v] : [];

/**
 * A row after one mutation, computed locally, or null when the result is not
 * knowable client-side (unknown user id, bad shape) — callers then just wait
 * for the refetch. Mirrors the server semantics in contract §4.
 */
export function applyMutation(row: DbRow, property: Pick<DbProperty, "id" | "type"> | "title", m: DbMutation, ctx: ApplyContext): DbRow | null {
  const kind: MutationTargetKind = property === "title" ? "title" : property.type;
  const op = m.op ?? "set";
  if (!opsFor(kind).includes(op)) return null;

  let value: unknown = m.value;
  if (isDynamicValue(value)) {
    value = resolveDynamic(value, kind, row, ctx);
    if (value === NOT_LOCAL) return null;
    // a single person id resolved from me/creator is still a list for set
    if (op === "set" && kind === "person" && typeof value === "string") value = [value];
  }

  if (kind === "title") return typeof value === "string" ? { ...row, title: value } : null;

  const id = (property as DbProperty).id;
  const current = row.properties[id];
  let next: unknown;
  switch (op) {
    case "set":
      next = value;
      break;
    case "clear":
      next = kind === "checkbox" ? false : null;
      break;
    case "toggle":
      next = !(current === true);
      break;
    case "increment": {
      const step = typeof value === "number" ? value : 1;
      next = (typeof current === "number" ? current : 0) + step;
      break;
    }
    case "add": {
      const merged = [...idList(current)];
      for (const x of idList(value)) if (!merged.includes(x)) merged.push(x);
      next = merged;
      break;
    }
    case "remove": {
      const drop = new Set(idList(value));
      const kept = idList(current).filter((x) => !drop.has(x));
      next = kept.length ? kept : null;
      break;
    }
  }
  return { ...row, properties: { ...row.properties, [id]: next ?? null } };
}

/** Apply a list of mutations; null as soon as one cannot be computed locally. */
export function applyMutations(row: DbRow, properties: DbProperty[], set: DbMutation[], ctx: ApplyContext): DbRow | null {
  let out: DbRow | null = row;
  for (const m of set) {
    if (!out) return null;
    const prop = m.propertyId === "title" ? "title" : properties.find((p) => p.id === m.propertyId);
    if (!prop) return null;
    out = applyMutation(out, prop, m, ctx);
  }
  return out;
}

// ── summaries ──────────────────────────────────────────────────────────────

export function describeDynamic(v: DbDynamicValue): string {
  switch (v.$) {
    case "me":
      return "me";
    case "creator":
      return "the row creator";
    case "now":
      return "now";
    case "today": {
      const n = v.offsetDays ?? 0;
      if (n === 0) return "today";
      if (n === 1) return "tomorrow";
      if (n === -1) return "yesterday";
      if (n === 7) return "next week";
      return n > 0 ? `today + ${n} days` : `today − ${-n} days`;
    }
  }
}

/** A value as words: dynamic values by name, literals through the cell formatter. */
export function describeValue(property: DbProperty | undefined, value: unknown, fmt: FormatContext = {}): string {
  if (isDynamicValue(value)) return describeDynamic(value);
  if (!property) return typeof value === "string" ? `“${value}”` : String(value);
  // add/remove may carry a single id for list types
  const shaped =
    (property.type === "multiSelect" || property.type === "person" || property.type === "relation") && typeof value === "string"
      ? [value]
      : value;
  const text = cellToText(property, shaped, fmt);
  if (!text) return "empty";
  return property.type === "text" || property.type === "url" || property.type === "email" || property.type === "phone"
    ? `“${text}”`
    : text;
}

const propName = (id: string, properties: DbProperty[]) =>
  id === "title" ? "Name" : (properties.find((p) => p.id === id)?.name ?? "a deleted property");

/** "set Completed to today", "add me to Owner", "toggle Done", "increase Points by 2". */
export function summarizeMutation(m: DbMutation, properties: DbProperty[], fmt: FormatContext = {}): string {
  const name = propName(m.propertyId, properties);
  const prop = properties.find((p) => p.id === m.propertyId);
  const v = () => describeValue(prop, m.value, fmt);
  switch (m.op ?? "set") {
    case "set":
      return `set ${name} to ${v()}`;
    case "clear":
      return `clear ${name}`;
    case "add":
      return `add ${v()} to ${name}`;
    case "remove":
      return `remove ${v()} from ${name}`;
    case "toggle":
      return `toggle ${name}`;
    case "increment": {
      const step = typeof m.value === "number" ? m.value : 1;
      return step < 0 ? `decrease ${name} by ${-step}` : `increase ${name} by ${step}`;
    }
  }
}

export function summarizeTrigger(trigger: DbAutomationTrigger, properties: DbProperty[], fmt: FormatContext = {}): string {
  if (trigger.type === "rowCreated") return "When a row is created";
  const name = propName(trigger.propertyId, properties);
  if (trigger.to === undefined || trigger.to === null) return `When ${name} changes`;
  const prop = properties.find((p) => p.id === trigger.propertyId);
  return `When ${name} → ${describeValue(prop, trigger.to, fmt)}`;
}

/** "When Status → Done, set Completed to today and clear Blocked". */
export function summarizeAutomation(
  a: Pick<DbAutomation, "trigger" | "actions" | "condition">,
  properties: DbProperty[],
  fmt: FormatContext = {},
): string {
  const parts = a.actions.map((m) => summarizeMutation(m, properties, fmt));
  const list = parts.length <= 1 ? (parts[0] ?? "do nothing") : `${parts.slice(0, -1).join(", ")} and ${parts.at(-1)}`;
  const cond = a.condition ? " (if the row matches the condition)" : "";
  return `${summarizeTrigger(a.trigger, properties, fmt)}${cond}, ${list}`;
}

const rows = (n: number) => `${n} ${n === 1 ? "row" : "rows"}`;

/** Toast text for an action result. */
export function actionResultMessage(result: DatabaseActionResult): string {
  switch (result.type) {
    case "updateRows":
      return `Updated ${rows(result.updated)}`;
    case "createRow":
      return `Created “${result.row.title || "Untitled"}”`;
    case "duplicateRows":
      return `Duplicated ${rows(result.created.length)}`;
    case "archiveRows":
      return `Deleted ${rows(result.archived)}`;
  }
}

/** Inclusive index range for shift-click selection, in list order. */
export function rangeBetween(ids: string[], anchor: string, target: string): string[] {
  const a = ids.indexOf(anchor);
  const b = ids.indexOf(target);
  if (a === -1 || b === -1) return [target];
  const [lo, hi] = a < b ? [a, b] : [b, a];
  return ids.slice(lo, hi + 1);
}
