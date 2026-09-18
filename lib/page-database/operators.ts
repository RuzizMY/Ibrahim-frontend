import type {
  DbFilterCondition,
  DbFilterOperator,
  DbProperty,
  DbPropertyType,
} from "@/lib/api/endpoints/page-databases";

// Filter operators per property type — the table in the API contract
// (NOTION_STYLE M3 §3). The backend rejects anything else with
// 400 invalid_filter, so the builder only ever offers these.

/** Person filter value meaning "the current user" (contract §3); mutations use `{ $: "me" }` instead. */
export const FILTER_ME = "@me";

/** Pseudo-properties every database has, filterable/sortable like real ones. */
export const PSEUDO_PROPERTIES = ["title", "createdAt", "updatedAt"] as const;
export type PseudoProperty = (typeof PSEUDO_PROPERTIES)[number];

/** What a filter/sort target "is": a real property type, or a pseudo-property. */
export type FieldKind = DbPropertyType | PseudoProperty;

export const PSEUDO_LABELS: Record<PseudoProperty, string> = {
  title: "Name",
  createdAt: "Created time",
  updatedAt: "Last edited time",
};

const TEXT_OPS: DbFilterOperator[] = [
  "equals",
  "notEquals",
  "contains",
  "notContains",
  "startsWith",
  "endsWith",
  "isEmpty",
  "isNotEmpty",
];
const NUMBER_OPS: DbFilterOperator[] = [
  "equals",
  "notEquals",
  "greaterThan",
  "greaterThanOrEqual",
  "lessThan",
  "lessThanOrEqual",
  "isEmpty",
  "isNotEmpty",
];
const OPTION_OPS: DbFilterOperator[] = ["equals", "notEquals", "in", "notIn", "isEmpty", "isNotEmpty"];
const LIST_OPS: DbFilterOperator[] = ["contains", "notContains", "isEmpty", "isNotEmpty"];
const DATE_OPS: DbFilterOperator[] = [
  "equals",
  "before",
  "after",
  "onOrBefore",
  "onOrAfter",
  "withinPastDays",
  "withinNextDays",
  "isEmpty",
  "isNotEmpty",
];

export function operatorsFor(kind: FieldKind): DbFilterOperator[] {
  switch (kind) {
    case "title":
    case "text":
    case "url":
    case "email":
    case "phone":
      return TEXT_OPS;
    case "number":
      return NUMBER_OPS;
    case "select":
    case "status":
      return OPTION_OPS;
    case "multiSelect":
    case "person":
    case "relation":
      return LIST_OPS;
    case "date":
    case "createdAt":
    case "updatedAt":
      return DATE_OPS;
    case "checkbox":
      return ["equals"];
    case "rollup":
      return [];
  }
}

/** Rollups are computed on read — the backend can neither filter nor sort them. */
export const isFilterable = (kind: FieldKind) => operatorsFor(kind).length > 0;
export const isSortable = (kind: FieldKind) => kind !== "rollup";

export const OPERATOR_LABELS: Record<DbFilterOperator, string> = {
  equals: "is",
  notEquals: "is not",
  contains: "contains",
  notContains: "does not contain",
  startsWith: "starts with",
  endsWith: "ends with",
  in: "is any of",
  notIn: "is none of",
  greaterThan: ">",
  greaterThanOrEqual: "≥",
  lessThan: "<",
  lessThanOrEqual: "≤",
  before: "is before",
  after: "is after",
  onOrBefore: "is on or before",
  onOrAfter: "is on or after",
  withinPastDays: "is within past",
  withinNextDays: "is within next",
  isEmpty: "is empty",
  isNotEmpty: "is not empty",
};

/** Operator label tuned to the field — "has"/"does not have" reads better for lists. */
export function operatorLabel(kind: FieldKind, op: DbFilterOperator): string {
  if (kind === "multiSelect" || kind === "person" || kind === "relation") {
    if (op === "contains") return "has";
    if (op === "notContains") return "does not have";
  }
  return OPERATOR_LABELS[op];
}

/** The editor a condition's value needs. */
export type ValueEditorKind =
  | "none"
  | "text"
  | "number"
  | "option"
  | "options"
  | "date"
  | "days"
  | "checkbox"
  | "person"
  | "relation";

export function valueEditorFor(kind: FieldKind, op: DbFilterOperator): ValueEditorKind {
  if (op === "isEmpty" || op === "isNotEmpty") return "none";
  switch (kind) {
    case "title":
    case "text":
    case "url":
    case "email":
    case "phone":
      return "text";
    case "number":
      return "number";
    case "select":
    case "status":
      return op === "in" || op === "notIn" ? "options" : "option";
    case "multiSelect":
      return "option";
    case "person":
      return "person";
    case "relation":
      return "relation";
    case "date":
    case "createdAt":
    case "updatedAt":
      return op === "withinPastDays" || op === "withinNextDays" ? "days" : "date";
    case "checkbox":
      return "checkbox";
    case "rollup":
      return "none";
  }
}

/** A sensible starting value for an editor kind, so a fresh condition is already valid where possible. */
export function defaultValueFor(editor: ValueEditorKind): unknown {
  switch (editor) {
    case "none":
      return undefined;
    case "options":
      return [];
    case "days":
      return 7;
    case "checkbox":
      return true;
    default:
      return undefined;
  }
}

/** Resolve the kind of a filter/sort target id against the schema; null when the property is gone. */
export function fieldKind(propertyId: string, properties: DbProperty[]): FieldKind | null {
  if ((PSEUDO_PROPERTIES as readonly string[]).includes(propertyId)) return propertyId as PseudoProperty;
  return properties.find((p) => p.id === propertyId)?.type ?? null;
}

export function fieldLabel(propertyId: string, properties: DbProperty[]): string {
  if ((PSEUDO_PROPERTIES as readonly string[]).includes(propertyId)) {
    return PSEUDO_LABELS[propertyId as PseudoProperty];
  }
  return properties.find((p) => p.id === propertyId)?.name ?? "Deleted property";
}

/** A new condition on a field, with its first operator and a matching default value. */
export function newCondition(propertyId: string, kind: FieldKind): DbFilterCondition {
  const operator = operatorsFor(kind)[0] ?? "isNotEmpty";
  const value = defaultValueFor(valueEditorFor(kind, operator));
  return value === undefined ? { property: propertyId, operator } : { property: propertyId, operator, value };
}

/**
 * Change a condition's operator. The value is kept when the new operator uses
 * the same editor (e.g. "is" → "is not"), otherwise reset — an option id makes
 * no sense as a list for "is any of", and a date is not a day count.
 */
export function withOperator(
  cond: DbFilterCondition,
  kind: FieldKind,
  operator: DbFilterOperator,
): DbFilterCondition {
  const before = valueEditorFor(kind, cond.operator);
  const after = valueEditorFor(kind, operator);
  if (after === "none") return { property: cond.property, operator };
  if (before === after) return { ...cond, operator };
  if (before === "option" && after === "options" && typeof cond.value === "string") {
    return { property: cond.property, operator, value: [cond.value] };
  }
  const value = defaultValueFor(after);
  return value === undefined ? { property: cond.property, operator } : { property: cond.property, operator, value };
}

/**
 * Whether a condition has what the backend needs. Incomplete conditions stay
 * in the builder but are left out of the query, so a half-typed filter does
 * not 400.
 */
export function isConditionComplete(cond: DbFilterCondition, kind: FieldKind | null): boolean {
  if (!kind || !operatorsFor(kind).includes(cond.operator)) return false;
  const editor = valueEditorFor(kind, cond.operator);
  const v = cond.value;
  switch (editor) {
    case "none":
      return true;
    case "text":
      return typeof v === "string" && v.length > 0;
    case "number":
    case "days":
      return typeof v === "number" && Number.isFinite(v);
    case "checkbox":
      return typeof v === "boolean";
    case "options":
      return Array.isArray(v) && v.length > 0;
    default:
      return typeof v === "string" && v.length > 0;
  }
}
