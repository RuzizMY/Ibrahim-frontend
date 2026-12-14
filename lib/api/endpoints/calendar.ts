// Calendar — deployments, support cases (opened + SLA due) and alerts on one
// time axis. A read over rows those modules own; nothing is stored for it.
import { get } from "../client";

/** What `GET /calendar` serves. */
export type ServerCalendarKind = "deployment" | "case" | "case_due" | "alert" | "workflow_run";
/**
 * Every kind the calendar draws. `commit` is client-side only: the page reads an
 * application's branch through `GET /applications/:id/changes` and places those
 * commits on the same axis — the calendar endpoint never returns one.
 */
export type CalendarKind = ServerCalendarKind | "commit";

export interface CalendarEntry {
  /** `<kind>:<row id>` — one case yields both a `case` and a `case_due` entry */
  id: string;
  kind: CalendarKind;
  /** the deployment / case / alert id */
  refId: string;
  title: string;
  start: string;
  /** null while still happening (running deploy, firing alert) and for point entries */
  end: string | null;
  /** the source row's own status word */
  status: string;
  /** deployer · assignee · acknowledger */
  ownerId: string | null;
  meta: Record<string, string | number | boolean | null>;
}

export interface CalendarKindSummary {
  /** false when the token lacks that module's read scope — omitted, not empty */
  allowed: boolean;
  count: number;
  /** more rows than the per-kind cap fell in the window */
  truncated: boolean;
}

export interface CalendarResponse {
  from: string;
  to: string;
  entries: CalendarEntry[];
  /** Partial: a server older than a kind does not report it at all. */
  kinds: Partial<Record<ServerCalendarKind, CalendarKindSummary>>;
}

export interface CalendarQuery {
  from: string;
  to: string;
  kinds?: ServerCalendarKind[];
}

export const calendar = {
  get: ({ from, to, kinds }: CalendarQuery) =>
    get<CalendarResponse>("/calendar", { query: { from, to, kinds: kinds?.join(",") } }),
};
