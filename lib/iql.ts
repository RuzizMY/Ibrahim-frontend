// docs/CLICKHOUSE.md §5 — what the platform telemetry query bar (IQL) tells the UI.
//
// The plane parses the query bar itself now (C2): a refusal arrives as `invalid_query` with a
// named `reason` and a character `position`, and a response may carry `warnings`. Both are
// additive — the customer Elasticsearch explorer never sends either, so these helpers return
// nothing there and its UI is unchanged.

import { isApiError } from "@/lib/api";

export type IqlReason =
  | "syntax"
  | "fuzzy_unsupported"
  | "regex_unsupported"
  | "boost_unsupported"
  | "leading_wildcard_on_id"
  | "wildcard_unsupported"
  | "operator_unsupported"
  | "unknown_field";

const REASON_LABEL: Record<IqlReason, string> = {
  syntax: "Syntax error",
  fuzzy_unsupported: "Fuzzy matching (~) is not supported",
  regex_unsupported: "Regular expressions are not supported",
  boost_unsupported: "Boosts (^) are not supported",
  leading_wildcard_on_id: "Ids cannot be searched with a leading wildcard",
  wildcard_unsupported: "That wildcard is not supported",
  operator_unsupported: "That comparison is not supported on this field",
  unknown_field: "Unknown field",
};

export interface QueryBarIssue {
  reason: IqlReason;
  label: string;
  message: string;
  /** 0-based character offset, when the plane said where */
  position?: number;
}

/** The query bar's own error, or null when the failure is something else (timeout, outage…). */
export function queryBarIssue(err: unknown): QueryBarIssue | null {
  if (!isApiError(err) || err.code !== "invalid_query") return null;
  const reason = err.details?.reason as IqlReason | undefined;
  if (!reason || !(reason in REASON_LABEL)) return null;
  const position = typeof err.details?.position === "number" ? err.details.position : undefined;
  return { reason, label: REASON_LABEL[reason], message: err.message, position };
}

/**
 * One line per warning. `contains_unindexed:<field>` runs but scans; `iql_fallback:<reason>` is
 * lint mode — the query was answered the old way and will be refused once strict mode is on.
 */
export function queryWarningText(warning: string): string | null {
  const [kind, arg] = [warning.slice(0, warning.indexOf(":")), warning.slice(warning.indexOf(":") + 1)];
  if (kind === "contains_unindexed") {
    return `A contains search on ${arg} is not indexed and may be slow — a prefix (abc*) or an exact value is faster.`;
  }
  if (kind === "iql_fallback") {
    const label = REASON_LABEL[arg as IqlReason] ?? arg;
    return `${label}. This query still runs for now, but will stop working — rewrite it in the supported syntax (?).`;
  }
  return null;
}
