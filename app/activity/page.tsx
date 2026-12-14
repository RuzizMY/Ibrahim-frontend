"use client";

// Activity — what happened across the workspace, drawn as a calendar: deployments,
// workflow runs, support tickets (opened + SLA due) and alerts on one time axis, from
// `GET /calendar`, plus — when an application with a repository is picked —
// that branch's commits from `GET /applications/:id/changes`; a commit opens its diff.
// Board (the default: one column per day), Week (hour by hour) and Month views over the
// same window math. Filters live in a popover beside the date, not a rail. Colour is
// the entry's state, as a light wash over the whole card; its kind is the icon. Read
// only: an entry opens a small popover beside it that links to where it lives.
import { Suspense, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useSearchParams } from "next/navigation";
import {
  addDays,
  addMonths,
  addWeeks,
  format,
  isSameMonth,
  startOfMonth,
  startOfWeek,
} from "date-fns";
import { ChevronLeft, ChevronRight, GitBranch, ListFilter, Loader2, Search } from "lucide-react";
import { useCalendar } from "@/hooks/api";
import { useAppChanges, useApplications } from "@/hooks/api/useApplications";
import { useProjectBranches } from "@/hooks/api/usePipelines";
import type { AppChange } from "@/lib/api/endpoints/applications";
import type { CalendarEntry, CalendarKind, CalendarResponse } from "@/lib/api/endpoints/calendar";
import { useAuthStore } from "@/lib/auth-store";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { CommitDiffSheet } from "@/components/apps/CommitDiffSheet";
import { Frame, Notice } from "@/components/ops";
import { Popover } from "@/components/pages/database/ui/Popover";
import { BoardView } from "@/components/calendar/BoardView";
import { EntryDetail } from "@/components/calendar/EntryDetail";
import { MonthView } from "@/components/calendar/MonthView";
import { WeekView } from "@/components/calendar/WeekView";
import { KIND_META, KIND_ORDER, entrySubtitle } from "@/components/calendar/shared";

type View = "board" | "week" | "month";
type Ownership = "everyone" | "mine";

const VIEWS: { value: View; label: string }[] = [
  { value: "board", label: "Board" },
  { value: "week", label: "Week" },
  { value: "month", label: "Month" },
];

/** `/applications/:id/changes` answers at most this many, newest first, with no date window. */
const COMMIT_LIMIT = 50;
const NO_APP = "__none";

function commitEntry(c: AppChange, appId: string, appName: string, branch: string): CalendarEntry {
  return {
    id: `commit:${appId}:${c.sha}`,
    kind: "commit",
    refId: c.sha,
    title: c.message.split("\n")[0] || c.shortSha,
    start: c.at!,
    end: null,
    status: c.run?.status ?? "none",
    ownerId: null,
    meta: {
      applicationId: appId,
      applicationName: appName,
      branch,
      sha: c.sha,
      shortSha: c.shortSha,
      author: c.author,
      deployed: c.deployed,
    },
  };
}

const weekOf = (d: Date) => startOfWeek(d, { weekStartsOn: 1 });

/** The window a view asks for: a week, or the six-week grid around a month. */
function windowFor(view: View, anchor: Date): { start: Date; days: number } {
  if (view === "month") return { start: weekOf(startOfMonth(anchor)), days: 42 };
  return { start: weekOf(anchor), days: 7 };
}

function rangeLabel(view: View, anchor: Date): string {
  if (view === "month") return format(anchor, "MMMM yyyy");
  const start = weekOf(anchor);
  const end = addDays(start, 6);
  if (isSameMonth(start, end)) return `${format(start, "MMMM d")} – ${format(end, "d, yyyy")}`;
  return `${format(start, "MMM d")} – ${format(end, "MMM d, yyyy")}`;
}

function Segmented<T extends string>({
  options,
  value,
  onChange,
}: {
  options: { value: T; label: string }[];
  value: T;
  onChange: (v: T) => void;
}) {
  return (
    <div role="tablist" className="inline-flex h-8 items-center rounded-lg bg-muted p-[3px]">
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          role="tab"
          aria-selected={value === o.value}
          data-active={value === o.value ? "" : undefined}
          onClick={() => onChange(o.value)}
          className="h-full rounded-md border border-transparent px-2.5 text-sm font-medium text-foreground/60 transition-colors data-active:bg-background data-active:text-foreground data-active:shadow-sm dark:data-active:border-input dark:data-active:bg-input/30"
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

function FilterRow({
  active,
  onToggle,
  icon,
  label,
  count,
  muted,
}: {
  active: boolean;
  onToggle: () => void;
  icon?: ReactNode;
  label: string;
  count?: number | string;
  muted?: boolean;
}) {
  return (
    <button
      type="button"
      onClick={onToggle}
      aria-pressed={active}
      className={cn(
        "flex h-8 w-full items-center gap-2 rounded-md px-2 text-left text-sm transition-colors hover:bg-muted/40",
        muted && "opacity-60",
      )}
    >
      <span
        aria-hidden
        className={cn(
          "flex size-4 shrink-0 items-center justify-center rounded-[4px] border",
          active ? "border-foreground bg-foreground text-background" : "border-border-strong",
        )}
      >
        {active && (
          <svg viewBox="0 0 12 12" className="size-3" fill="none" stroke="currentColor" strokeWidth="2">
            <path d="M2.5 6.5 5 9l4.5-6" />
          </svg>
        )}
      </span>
      {icon}
      <span className={cn("truncate", active ? "text-foreground" : "text-muted-foreground")}>{label}</span>
      {count != null && <span className="ml-auto text-xs text-muted-foreground tabular-nums">{count}</span>}
    </button>
  );
}

export default function CalendarPage() {
  return (
    <Suspense>
      <CalendarScreen />
    </Suspense>
  );
}

function CalendarScreen() {
  // `?view=month&date=2026-10-01` deep-links a range, so a link in chat opens the same week.
  // The old `agenda` view became the board, so an old link still lands on the list of days.
  const params = useSearchParams();
  const [view, setView] = useState<View>(() => {
    const v = params.get("view");
    return v === "week" || v === "month" ? v : "board";
  });
  const [anchor, setAnchor] = useState(() => {
    const d = params.get("date");
    return d && !Number.isNaN(Date.parse(d)) ? new Date(`${d}T00:00:00`) : new Date();
  });
  const [hidden, setHidden] = useState<Set<CalendarKind>>(new Set());
  const [ownership, setOwnership] = useState<Ownership>("everyone");
  const [q, setQ] = useState("");
  // the open entry and the card it opened from — the popover sits beside that card
  const [selected, setSelected] = useState<CalendarEntry | null>(null);
  const anchorEl = useRef<HTMLElement | null>(null);
  // A click outside the popover closes it on pointer-down, BEFORE the card's own click
  // runs. Remember what was just closed, so a click on that same card stays closed
  // (a toggle) instead of reopening it a moment later.
  const justClosed = useRef<{ id: string; at: number } | null>(null);
  const closeDetail = useCallback(() => {
    setSelected((cur) => {
      if (cur) justClosed.current = { id: cur.id, at: Date.now() };
      return null;
    });
  }, []);
  // `?app=<id>&branch=<name>` — the commit layer, so a shared link shows the same commits
  const [commitAppId, setCommitAppId] = useState(() => params.get("app") ?? "");
  const [commitBranch, setCommitBranch] = useState(() => params.get("branch") ?? "");
  const [diffOf, setDiffOf] = useState<{ appId: string; change: AppChange } | null>(null);
  const [diffOpen, setDiffOpen] = useState(false);
  const userId = useAuthStore((s) => s.user?.id ?? null);

  useEffect(() => {
    const p = new URLSearchParams(window.location.search);
    p.set("view", view);
    p.set("date", format(anchor, "yyyy-MM-dd"));
    if (commitAppId) p.set("app", commitAppId);
    else p.delete("app");
    if (commitAppId && commitBranch) p.set("branch", commitBranch);
    else p.delete("branch");
    window.history.replaceState(null, "", `${window.location.pathname}?${p}`);
  }, [view, anchor, commitAppId, commitBranch]);

  // ---- commit layer ----
  const apps = useApplications({ limit: 200 });
  const gitApps = useMemo(() => (apps.data?.items ?? []).filter((a) => !!a.projectId), [apps.data]);
  const commitApp = gitApps.find((a) => a.id === commitAppId) ?? null;
  const branches = useProjectBranches(commitApp?.projectId ?? "");
  const branchNames = useMemo(() => {
    const names = (branches.data?.items ?? []).map((b) => b.name);
    const def = commitApp?.repo?.defaultBranch;
    // the repository default first — the branch somebody almost always means
    return def && names.includes(def) ? [def, ...names.filter((n) => n !== def)] : names;
  }, [branches.data, commitApp]);
  const branch = commitBranch || commitApp?.repo?.defaultBranch || "";
  const changes = useAppChanges(commitApp ? commitApp.id : null, {
    limit: COMMIT_LIMIT,
    branch: branch || undefined,
  });

  const win = useMemo(() => windowFor(view, anchor), [view, anchor]);
  const from = win.start.toISOString();
  const to = addDays(win.start, win.days).toISOString();
  const { data, isLoading, isFetching, error } = useCalendar({ from, to });

  const commitItems = useMemo(() => changes.data?.items ?? [], [changes.data]);
  const commitEntries = useMemo(() => {
    if (!commitApp) return [];
    const lo = Date.parse(from);
    const hi = Date.parse(to);
    const listed = changes.data?.branch ?? branch;
    return commitItems
      .filter((c) => c.at && Date.parse(c.at) >= lo && Date.parse(c.at) < hi)
      .map((c) => commitEntry(c, commitApp.id, commitApp.name, listed));
  }, [commitApp, commitItems, changes.data, branch, from, to]);
  // a full page whose oldest commit is still inside the range means older ones were never loaded
  const commitsCut = useMemo(() => {
    if (commitItems.length < COMMIT_LIMIT) return false;
    const oldest = commitItems.reduce<number>((m, c) => (c.at ? Math.min(m, Date.parse(c.at)) : m), Infinity);
    return oldest > Date.parse(from);
  }, [commitItems, from]);

  const owned = useMemo(() => {
    // commits have no owner: "Mine" is about deploys, tickets and alerts
    const all = [...(data?.entries ?? []), ...commitEntries];
    return ownership === "mine" ? all.filter((e) => e.ownerId != null && e.ownerId === userId) : all;
  }, [data, commitEntries, ownership, userId]);
  const visible = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return owned.filter(
      (e) =>
        !hidden.has(e.kind) &&
        (!needle || `${e.title} ${entrySubtitle(e)} ${KIND_META[e.kind].noun}`.toLowerCase().includes(needle)),
    );
  }, [owned, hidden, q]);
  const counts = useMemo(() => {
    const c = {} as Record<CalendarKind, number>;
    for (const k of KIND_ORDER) c[k] = 0;
    c.commit = 0;
    for (const e of owned) c[e.kind]++;
    return c;
  }, [owned]);

  const step = (dir: 1 | -1) =>
    setAnchor((a) => (view === "month" ? addMonths(startOfMonth(a), dir) : addWeeks(a, dir)));

  const select = useCallback(
    (e: CalendarEntry, el?: HTMLElement | null) => {
      if (e.kind === "commit") {
        // a commit opens the same diff sheet as Latest changes on the app page
        const change = commitItems.find((c) => c.sha === e.refId);
        if (!change) return;
        setSelected(null);
        setDiffOf({ appId: String(e.meta.applicationId), change });
        setDiffOpen(true);
        return;
      }
      const jc = justClosed.current;
      if (jc && jc.id === e.id && Date.now() - jc.at < 500) {
        justClosed.current = null;
        return;
      }
      anchorEl.current = el ?? null;
      // the same card again (e.g. from the keyboard, where no outside press fired) closes it
      setSelected((cur) => (cur?.id === e.id ? null : e));
    },
    [commitItems],
  );

  const toggleKind = (k: CalendarKind) =>
    setHidden((h) => {
      const next = new Set(h);
      if (next.has(k)) next.delete(k);
      else next.add(k);
      return next;
    });

  // how many filters move the view away from "everything" — the number on the button
  const activeFilters = hidden.size + (ownership === "mine" ? 1 : 0) + (commitApp && !hidden.has("commit") ? 1 : 0);

  // A kind the server did not report at all (an older backend that predates it) is
  // neither denied nor truncated: it is simply not served, and its count reads "—".
  const denied = data ? KIND_ORDER.filter((k) => data.kinds[k] && !data.kinds[k].allowed) : [];
  const truncated = data ? KIND_ORDER.filter((k) => data.kinds[k]?.truncated) : [];
  const monthAnchor = view === "month" ? startOfMonth(anchor) : anchor;

  return (
    <div className="flex h-full w-full flex-col gap-4 overflow-hidden p-3 sm:p-4">
      <div className="min-w-0">
        <h1 className="text-2xl font-semibold tracking-tight">Activity</h1>
        <p className="mt-1 text-[13px] text-muted-foreground">
          Deployments, workflow runs, tickets and alerts across the workspace, day by day.
        </p>
      </div>

      {/* Toolbar: where you are in time and what is shown on the left, how it is drawn on the right. */}
      <div className="flex flex-wrap items-center gap-2">
        <div className="flex items-center gap-1">
          <Button variant="outline" size="icon-sm" aria-label="Previous" onClick={() => step(-1)}>
            <ChevronLeft />
          </Button>
          <span className="flex h-8 min-w-48 items-center justify-center rounded-md border border-border bg-card px-3 text-sm font-medium tabular-nums">
            {rangeLabel(view, monthAnchor)}
          </span>
          <Button variant="outline" size="icon-sm" aria-label="Next" onClick={() => step(1)}>
            <ChevronRight />
          </Button>
        </div>
        <Button variant="outline" size="sm" onClick={() => setAnchor(new Date())}>
          Today
        </Button>
        <Popover
          side="bottom"
          align="start"
          className="w-72 p-2"
          trigger={
            <Button variant="outline" size="sm">
              <ListFilter />
              Filters
              {activeFilters > 0 && (
                <span className="flex h-4 min-w-4 items-center justify-center rounded bg-foreground px-1 text-[10px] tabular-nums text-background">
                  {activeFilters}
                </span>
              )}
            </Button>
          }
        >
          <FiltersBody
            data={data}
            counts={counts}
            hidden={hidden}
            toggleKind={toggleKind}
            ownership={ownership}
            setOwnership={setOwnership}
            userId={userId}
            commitEntriesCount={commitEntries.length}
            gitApps={gitApps}
            appsLoading={apps.isLoading}
            commitAppId={commitAppId}
            setCommitAppId={(id) => {
              setCommitAppId(id);
              setCommitBranch("");
            }}
            commitApp={commitApp}
            branch={branch}
            branchNames={branchNames}
            branchesLoading={branches.isLoading}
            setCommitBranch={setCommitBranch}
            changesLoading={changes.isLoading}
            changesError={changes.error?.message ?? null}
          />
        </Popover>
        <div className="relative">
          <Search className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={q}
            onChange={(ev) => setQ(ev.target.value)}
            placeholder="Search activity"
            aria-label="Search activity"
            className="h-8 w-52 pl-8 text-sm"
          />
        </div>
        {isFetching && <Loader2 className="size-3.5 animate-spin text-muted-foreground" />}
        <div className="ml-auto flex items-center gap-3">
          <span className="hidden text-xs text-muted-foreground tabular-nums sm:inline">
            {visible.length} {visible.length === 1 ? "entry" : "entries"}
          </span>
          <Segmented options={VIEWS} value={view} onChange={setView} />
        </div>
      </div>

      {(denied.length > 0 || truncated.length > 0 || commitsCut) && (
        <div className="flex flex-col gap-2">
          {denied.length > 0 && (
            <Notice tone="warn">
              Your token cannot read {denied.map((k) => KIND_META[k].label.toLowerCase()).join(", ")}, so those are left
              out, not empty.
            </Notice>
          )}
          {commitsCut && (
            <Notice tone="info">
              Only the latest {COMMIT_LIMIT} commits on {branch || "this branch"} are loaded. Older commits in this range
              are not shown.
            </Notice>
          )}
          {truncated.length > 0 && (
            <Notice tone="info">
              More {truncated.map((k) => KIND_META[k].label.toLowerCase()).join(", ")} fell in this range than one view
              shows (500 each). Narrow to a week to see them all.
            </Notice>
          )}
        </div>
      )}

      {error ? (
        <Notice tone="error">Could not load the calendar: {error.message}</Notice>
      ) : isLoading ? (
        <div className="flex flex-1 items-center justify-center py-20 text-sm text-muted-foreground">
          <Loader2 className="mr-2 size-4 animate-spin" /> Loading…
        </div>
      ) : view === "board" ? (
        <BoardView start={win.start} days={win.days} entries={visible} onSelect={select} selectedId={selected?.id} />
      ) : (
        <Frame className="min-h-[32rem] min-w-0 flex-1" bodyClassName="flex min-h-0 flex-1 flex-col space-y-0 p-0 sm:p-0">
          {view === "week" ? (
            <WeekView weekStart={win.start} entries={visible} onSelect={select} selectedId={selected?.id} />
          ) : (
            <MonthView
              gridStart={win.start}
              month={monthAnchor}
              entries={visible}
              onSelect={select}
              selectedId={selected?.id}
              onOpenDay={(d) => {
                setAnchor(d);
                setView("week");
              }}
            />
          )}
        </Frame>
      )}

      {/* One popover for whichever card was clicked, placed beside that card. Keyed by
          the entry, so a different card mounts a fresh popover measured against IT. */}
      <Popover
        key={selected?.id ?? "none"}
        open={selected != null}
        onOpenChange={(o) => {
          if (!o) closeDetail();
        }}
        anchor={anchorEl}
        side="right"
        align="start"
        sideOffset={8}
        className="w-80 p-2"
      >
        {selected && <EntryDetail entry={selected} onClose={() => setSelected(null)} onDismiss={() => setSelected(null)} />}
      </Popover>

      {diffOf && (
        <CommitDiffSheet
          key={`${diffOf.appId}:${diffOf.change.sha}`}
          appId={diffOf.appId}
          change={diffOf.change}
          relation={null}
          open={diffOpen}
          onOpenChange={setDiffOpen}
        />
      )}
    </div>
  );
}

/** What the Filters popover holds: categories, the commit layer, and ownership. */
function FiltersBody({
  data,
  counts,
  hidden,
  toggleKind,
  ownership,
  setOwnership,
  userId,
  commitEntriesCount,
  gitApps,
  appsLoading,
  commitAppId,
  setCommitAppId,
  commitApp,
  branch,
  branchNames,
  branchesLoading,
  setCommitBranch,
  changesLoading,
  changesError,
}: {
  data: CalendarResponse | undefined;
  counts: Record<CalendarKind, number>;
  hidden: Set<CalendarKind>;
  toggleKind: (k: CalendarKind) => void;
  ownership: Ownership;
  setOwnership: (o: Ownership) => void;
  userId: string | null;
  commitEntriesCount: number;
  gitApps: { id: string; name: string }[];
  appsLoading: boolean;
  commitAppId: string;
  setCommitAppId: (id: string) => void;
  commitApp: { id: string } | null;
  branch: string;
  branchNames: string[];
  branchesLoading: boolean;
  setCommitBranch: (b: string) => void;
  changesLoading: boolean;
  changesError: string | null;
}) {
  return (
    <div className="space-y-4">
      <div className="space-y-0.5">
        <p className="px-2 pb-1 text-xs text-muted-foreground">Show</p>
        {KIND_ORDER.map((k) => {
          const Icon = KIND_META[k].icon;
          const info = data?.kinds[k];
          // no summary from the server = not served there (older backend), not "nothing"
          const allowed = data ? (info?.allowed ?? false) : true;
          return (
            <FilterRow
              key={k}
              active={!hidden.has(k)}
              onToggle={() => toggleKind(k)}
              icon={<Icon className="size-3.5 shrink-0 text-muted-foreground" />}
              label={KIND_META[k].label}
              count={allowed ? `${counts[k]}${info?.truncated ? "+" : ""}` : "—"}
              muted={!allowed}
            />
          );
        })}
      </div>
      <div className="space-y-1.5">
        <p className="px-2 text-xs text-muted-foreground">Commits</p>
        <div className="space-y-1.5 px-2">
          <Select value={commitAppId || NO_APP} onValueChange={(v) => setCommitAppId(!v || v === NO_APP ? "" : v)}>
            <SelectTrigger size="sm" className="w-full">
              <SelectValue placeholder="Application" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={NO_APP}>No application</SelectItem>
              {gitApps.map((a) => (
                <SelectItem key={a.id} value={a.id}>
                  {a.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          {commitApp && (
            <Select value={branch} onValueChange={(v) => setCommitBranch(v ?? "")}>
              <SelectTrigger size="sm" className="w-full">
                <GitBranch className="size-3.5 text-muted-foreground" />
                <SelectValue placeholder={branchesLoading ? "Loading branches…" : "Branch"} />
              </SelectTrigger>
              <SelectContent>
                {(branchNames.length ? branchNames : branch ? [branch] : []).map((n) => (
                  <SelectItem key={n} value={n}>
                    {n}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          )}
        </div>
        {commitApp ? (
          <FilterRow
            active={!hidden.has("commit")}
            onToggle={() => toggleKind("commit")}
            icon={<GitBranch className="size-3.5 shrink-0 text-muted-foreground" />}
            label={changesLoading ? "Loading commits…" : "Show commits"}
            count={changesError ? "—" : counts.commit}
            muted={!!changesError}
          />
        ) : (
          <p className="px-2 text-xs text-muted-foreground">
            {appsLoading
              ? "Loading applications…"
              : gitApps.length
                ? "Pick an application to see a branch's commits. Click one to read its changes."
                : "No application has a repository connected."}
          </p>
        )}
        {changesError && commitApp && <p className="px-2 text-xs text-error">Could not read commits: {changesError}</p>}
      </div>
      <div className="space-y-0.5">
        <p className="px-2 pb-1 text-xs text-muted-foreground">Whose</p>
        <FilterRow
          active={ownership === "everyone"}
          onToggle={() => setOwnership("everyone")}
          label="Everyone"
          count={data ? data.entries.length + commitEntriesCount : undefined}
        />
        <FilterRow
          active={ownership === "mine"}
          onToggle={() => setOwnership("mine")}
          label="Mine"
          count={userId ? (data?.entries ?? []).filter((e) => e.ownerId === userId).length : undefined}
        />
        <p className="px-2 pt-1 text-xs text-muted-foreground">
          Deploys you started, tickets assigned to you, alerts you acknowledged.
        </p>
      </div>
    </div>
  );
}
