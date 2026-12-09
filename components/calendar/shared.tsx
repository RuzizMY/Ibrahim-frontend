"use client";

// Calendar kit — what each entry kind is called, which tone its state reads as, and
// the time math the week and month grids share. Colour is the entry's STATE (a failed
// deploy, a breached SLA, a firing alert), never its kind: kind is the icon.
import { useEffect, useState } from "react";
import { Bell, GitCommitHorizontal, Rocket, Ticket, Timer, type LucideIcon } from "lucide-react";
import { addDays, differenceInMinutes, format, startOfDay } from "date-fns";
import type { CalendarEntry, CalendarKind, ServerCalendarKind } from "@/lib/api/endpoints/calendar";
import type { Status } from "@/components/ops";
import { statusTone } from "@/components/ops";

/** "Now", ticking once a minute — where a running deploy or a firing alert currently ends. */
export function useNow(): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 60_000);
    return () => clearInterval(t);
  }, []);
  return now;
}

/** The kinds `GET /calendar` serves, in filter order. Commits have their own filter. */
export const KIND_ORDER: ServerCalendarKind[] = ["deployment", "case", "case_due", "alert"];

export const KIND_META: Record<CalendarKind, { label: string; noun: string; icon: LucideIcon }> = {
  deployment: { label: "Deployments", noun: "Deployment", icon: Rocket },
  case: { label: "Tickets opened", noun: "Ticket", icon: Ticket },
  case_due: { label: "SLA due", noun: "SLA deadline", icon: Timer },
  alert: { label: "Alerts", noun: "Alert", icon: Bell },
  commit: { label: "Commits", noun: "Commit", icon: GitCommitHorizontal },
};

const OPEN_CASE = /^(new|triaged|assigned|investigating|waiting_customer|waiting_engineering|waiting_approval)$/;

/** Still happening: a deploy in flight, an alert not yet resolved. Its end is "now". */
export function isOngoing(e: CalendarEntry): boolean {
  if (e.end) return false;
  if (e.kind === "deployment") return e.status === "pending" || e.status === "running";
  if (e.kind === "alert") return e.status !== "resolved";
  return false;
}

/** Point entries are moments, not spans — a case being opened, a deadline. */
export const isPoint = (e: CalendarEntry) => e.kind === "case" || e.kind === "case_due" || e.kind === "commit";

export function entryTone(e: CalendarEntry, now = Date.now()): Status {
  switch (e.kind) {
    case "deployment":
      if (e.status === "rolled_back") return "warn";
      if (e.status === "pending" || e.status === "running") return "deploy";
      return statusTone(e.status);
    case "case":
      if (e.status === "resolved" || e.status === "closed") return "ok";
      if (e.status === "cancelled") return "neutral";
      return "info";
    case "case_due": {
      const due = new Date(e.start).getTime();
      if (e.meta.breached || due < now) return "error";
      return due - now < 24 * 60 * 60 * 1000 ? "warn" : "info";
    }
    case "alert":
      if (e.status === "resolved") return "ok";
      if (e.status === "acknowledged") return "warn";
      if (e.meta.silencedUntil && new Date(String(e.meta.silencedUntil)).getTime() > now) return "neutral";
      return e.meta.severity === "critical" ? "error" : e.meta.severity === "warning" ? "warn" : "info";
    case "commit":
      // the commit's build: no build yet is neutral, a running one is a deploy in motion
      if (e.status === "none") return "neutral";
      if (e.status === "running" || e.status === "queued" || e.status === "pending") return "deploy";
      return statusTone(e.status);
  }
}

/** The short lowercase state word shown on a chip. */
export function entryStateWord(e: CalendarEntry, now = Date.now()): string {
  if (e.kind === "case_due") {
    const due = new Date(e.start).getTime();
    return e.meta.breached || due < now ? "breached" : "due";
  }
  if (e.kind === "alert" && e.status === "active") return "firing";
  if (e.kind === "commit") return e.meta.deployed ? "deployed" : e.status === "none" ? "no build" : e.status;
  return e.status.replace(/_/g, " ");
}

export const caseRef = (e: CalendarEntry) => (e.meta.number != null ? `SUP-${e.meta.number}` : null);

/** One line under the title: what someone scanning a week needs to tell two entries apart. */
export function entrySubtitle(e: CalendarEntry): string {
  switch (e.kind) {
    case "deployment":
      return [e.meta.environment, e.meta.version].filter(Boolean).join(" · ");
    case "case":
      return [caseRef(e), e.meta.priority].filter(Boolean).join(" · ");
    case "case_due":
      return [caseRef(e), e.meta.priority, "resolution due"].filter(Boolean).join(" · ");
    case "alert":
      return [e.meta.severity, e.meta.value != null ? `${e.meta.value} vs ${e.meta.threshold}` : null]
        .filter(Boolean)
        .join(" · ");
    case "commit":
      return [e.meta.shortSha, e.meta.author].filter(Boolean).join(" · ");
  }
}

/** Where the entry lives in the product. */
export function entryHref(e: CalendarEntry): string {
  switch (e.kind) {
    case "deployment":
      return e.meta.applicationId ? `/apps/${e.meta.applicationId}/deployments` : "/apps?tab=activity";
    case "case":
    case "case_due":
      return `/support/cases/${e.refId}`;
    case "alert":
      return "/alerts";
    case "commit":
      return `/apps/${e.meta.applicationId}`;
  }
}

const POINT_MINUTES = 30;
const MIN_SPAN_MINUTES = 15;

/** Start/end in ms as DRAWN: an ongoing span runs to now, a point gets a small slot. */
export function drawnSpan(e: CalendarEntry, now = Date.now()): { start: number; end: number } {
  const start = new Date(e.start).getTime();
  let end: number;
  if (isPoint(e)) end = start + POINT_MINUTES * 60_000;
  else if (e.end) end = new Date(e.end).getTime();
  else end = isOngoing(e) ? Math.max(now, start) : start;
  return { start, end: Math.max(end, start + MIN_SPAN_MINUTES * 60_000) };
}

/** A span of half a day or more goes in the all-day row; shorter ones are placed by the hour. */
export function isAllDay(e: CalendarEntry, now = Date.now()): boolean {
  if (isPoint(e)) return false;
  const { start, end } = drawnSpan(e, now);
  return end - start >= 12 * 60 * 60 * 1000;
}

export function overlapsDay(e: CalendarEntry, day: Date, now = Date.now()): boolean {
  const { start, end } = drawnSpan(e, now);
  const d0 = startOfDay(day).getTime();
  return start < addDays(d0, 1).getTime() && end > d0;
}

export function formatDuration(e: CalendarEntry, now = Date.now()): string | null {
  if (isPoint(e)) return null;
  const start = new Date(e.start);
  const end = e.end ? new Date(e.end) : isOngoing(e) ? new Date(now) : null;
  if (!end) return null;
  const mins = Math.max(0, differenceInMinutes(end, start));
  if (mins < 1) return "<1 min";
  if (mins < 90) return `${mins} min`;
  const hours = mins / 60;
  if (hours < 48) return `${hours.toFixed(hours < 10 ? 1 : 0)} h`;
  return `${Math.round(hours / 24)} d`;
}

export const formatTime = (iso: string) => format(new Date(iso), "h:mm a");

/** The tone's colour, for the small bar inside an entry card. */
export const ENTRY_BAR: Record<Status, string> = {
  ok: "bg-ok",
  info: "bg-info",
  warn: "bg-warn",
  error: "bg-error",
  deploy: "bg-deploy",
  neutral: "bg-border-strong",
};

/**
 * An entry card: neutral surface with a layered ("double") shadow — a 1px hairline
 * ring plus a soft drop in light mode, the ring plus a top highlight in dark mode
 * where a drop would not read. State lives in the small bar, not the surface.
 */
export const ENTRY_CARD =
  "bg-card text-foreground transition-[background-color,box-shadow] " +
  "shadow-[0_0_0_1px_var(--border),0_1px_2px_0_rgb(0_0_0/0.06)] " +
  "hover:shadow-[0_0_0_1px_var(--border-strong),0_2px_6px_-1px_rgb(0_0_0/0.10)] " +
  "dark:bg-elev-2 dark:shadow-[0_0_0_1px_var(--border),inset_0_1px_0_rgb(255_255_255/0.05)] " +
  "dark:hover:bg-elev-3 dark:hover:shadow-[0_0_0_1px_var(--border-strong),inset_0_1px_0_rgb(255_255_255/0.06)]";

/** Selected card: ring goes to the foreground colour. */
export const ENTRY_CARD_SELECTED =
  "shadow-[0_0_0_1.5px_var(--foreground),0_1px_2px_0_rgb(0_0_0/0.06)] " +
  "hover:shadow-[0_0_0_1.5px_var(--foreground),0_2px_6px_-1px_rgb(0_0_0/0.10)] " +
  "dark:shadow-[0_0_0_1.5px_var(--foreground)] dark:hover:shadow-[0_0_0_1.5px_var(--foreground)]";
