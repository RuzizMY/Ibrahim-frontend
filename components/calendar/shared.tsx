"use client";

// Calendar kit — what each entry kind is called, which tone its state reads as, and
// the time math the week and month grids share. Colour is the entry's STATE (a failed
// deploy, a breached SLA, a firing alert), never its kind: kind is the icon.
import { useEffect, useState } from "react";
import { Bell, Rocket, Ticket, Timer, type LucideIcon } from "lucide-react";
import { addDays, differenceInMinutes, format, startOfDay } from "date-fns";
import type { CalendarEntry, CalendarKind } from "@/lib/api/endpoints/calendar";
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

export const KIND_ORDER: CalendarKind[] = ["deployment", "case", "case_due", "alert"];

export const KIND_META: Record<CalendarKind, { label: string; noun: string; icon: LucideIcon }> = {
  deployment: { label: "Deployments", noun: "Deployment", icon: Rocket },
  case: { label: "Tickets opened", noun: "Ticket", icon: Ticket },
  case_due: { label: "SLA due", noun: "SLA deadline", icon: Timer },
  alert: { label: "Alerts", noun: "Alert", icon: Bell },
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
export const isPoint = (e: CalendarEntry) => e.kind === "case" || e.kind === "case_due";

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
  }
}

/** The short lowercase state word shown on a chip. */
export function entryStateWord(e: CalendarEntry, now = Date.now()): string {
  if (e.kind === "case_due") {
    const due = new Date(e.start).getTime();
    return e.meta.breached || due < now ? "breached" : "due";
  }
  if (e.kind === "alert" && e.status === "active") return "firing";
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

/** A tone's left bar + tinted surface, for an entry card on the grid. */
export const ENTRY_SURFACE: Record<Status, string> = {
  ok: "border-l-ok bg-ok/10 hover:bg-ok/15",
  info: "border-l-info bg-info/10 hover:bg-info/15",
  warn: "border-l-warn bg-warn/10 hover:bg-warn/15",
  error: "border-l-error bg-error/10 hover:bg-error/15",
  deploy: "border-l-deploy bg-deploy/10 hover:bg-deploy/15",
  neutral: "border-l-border-strong bg-elev-2 hover:bg-elev-3",
};
