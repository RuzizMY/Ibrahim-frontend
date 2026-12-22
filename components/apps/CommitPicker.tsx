"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { ChevronRight, GitBranch, GitCommitHorizontal, Package, Search } from "lucide-react";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { RunStatusBadge, timeAgo } from "@/components/apps/BuildRuns";
import { useApplications } from "@/hooks/api/useApplications";
import { useProjectBranches, useProjectCommits } from "@/hooks/api/usePipelines";
import type { Application } from "@/lib/api/endpoints/applications";
import type { ProjectCommit } from "@/lib/api/endpoints/pipelines";
import { cn } from "@/lib/utils";

/**
 * Pick a commit: application → branch → commit.
 *
 * A dialog rather than a caret-anchored popover, because there is no positioning
 * primitive in components/ui and a centred palette is the better keyboard
 * surface anyway. Both the support composer and the wiki editor mount this same
 * component — a commit chosen in either place means the same thing.
 */

export interface PickedCommit {
  projectId: string;
  applicationId: string | null;
  appName: string;
  repo: string;
  branch: string;
  sha: string;
  shortSha: string;
  message: string;
  author: string;
  date: string | null;
  url: string;
  runStatus: string;
}

/** Commits are fetched one provider page at a time; the filter narrows that page. */
const COMMIT_PAGE = 50;

type Step = "app" | "branch" | "commit";

/** Arrow/Enter over a filtered list — the PageSearchDialog keyboard contract. */
function useListKeys<T>(items: T[], onPick: (item: T) => void, onBack: () => void, filter: string) {
  const [active, setActive] = useState(0);
  useEffect(() => setActive(0), [filter, items.length]);
  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setActive((i) => Math.min(i + 1, items.length - 1));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setActive((i) => Math.max(i - 1, 0));
    } else if (e.key === "Enter" && items[active]) {
      e.preventDefault();
      onPick(items[active]!);
    } else if (e.key === "Backspace" && filter === "") {
      // an empty filter means Backspace has nothing to delete — step back instead
      onBack();
    }
  };
  return { active, setActive, onKeyDown };
}

function Row({
  active,
  disabled,
  onSelect,
  onHover,
  children,
}: {
  active: boolean;
  disabled?: boolean;
  onSelect: () => void;
  onHover: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      disabled={disabled}
      onMouseEnter={onHover}
      onClick={onSelect}
      className={cn(
        "flex w-full items-center gap-3 rounded-md px-2 py-2 text-left transition-colors duration-200",
        disabled && "cursor-not-allowed opacity-50",
        !disabled && (active ? "bg-elev-3" : "hover:bg-elev-3"),
      )}
    >
      {children}
    </button>
  );
}

export function CommitPickerDialog({
  open,
  onOpenChange,
  onPick,
  defaultApplicationId,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onPick: (commit: PickedCommit) => void;
  /** the subject's own application — opens straight on its branch list */
  defaultApplicationId?: string | null;
}) {
  const [step, setStep] = useState<Step>("app");
  const [app, setApp] = useState<Application | null>(null);
  const [branch, setBranch] = useState<string>("");
  const [filter, setFilter] = useState("");

  const apps = useApplications({ limit: 200 }, { enabled: open });
  const appItems = apps.data?.items ?? [];

  // Reopening starts over, except that a named application skips the first step.
  const opened = useRef(false);
  useEffect(() => {
    if (open === opened.current) return;
    opened.current = open;
    if (!open) return;
    setFilter("");
    setBranch("");
    const preset = defaultApplicationId ? appItems.find((a) => a.id === defaultApplicationId) : undefined;
    if (preset?.projectId) {
      setApp(preset);
      setStep("branch");
    } else {
      setApp(null);
      setStep("app");
    }
  }, [open, defaultApplicationId, appItems]);

  const branches = useProjectBranches(step === "branch" && app?.projectId ? app.projectId : "");
  const commits = useProjectCommits(app?.projectId ?? "", branch || undefined, {
    limit: COMMIT_PAGE,
    enabled: step === "commit" && !!app?.projectId && !!branch,
  });

  const goto = (next: Step) => {
    setStep(next);
    setFilter("");
  };

  const chooseApp = (a: Application) => {
    if (!a.projectId) return;
    setApp(a);
    goto("branch");
  };

  const chooseBranch = (name: string) => {
    setBranch(name);
    goto("commit");
  };

  const back = () => {
    if (step === "commit") goto("branch");
    else if (step === "branch") {
      setApp(null);
      goto("app");
    }
  };

  const needle = filter.trim().toLowerCase();

  const shownApps = useMemo(
    () =>
      appItems.filter(
        (a) => !needle || a.name.toLowerCase().includes(needle) || (a.repo?.repo ?? "").toLowerCase().includes(needle),
      ),
    [appItems, needle],
  );

  const shownBranches = useMemo(() => {
    const names = (branches.data?.items ?? []).map((b) => b.name);
    const fallback = app?.repo?.defaultBranch ?? "main";
    // the repository default first, so the common case is Enter-Enter
    const ordered = [fallback, ...names.filter((n) => n !== fallback)];
    return ordered.filter((n) => !needle || n.toLowerCase().includes(needle));
  }, [branches.data, app, needle]);

  const shownCommits = useMemo(() => {
    const items = commits.data?.items ?? [];
    if (!needle) return items;
    return items.filter(
      (c) =>
        c.message.toLowerCase().includes(needle) ||
        c.sha.toLowerCase().startsWith(needle) ||
        c.author.toLowerCase().includes(needle),
    );
  }, [commits.data, needle]);

  const appKeys = useListKeys(shownApps, chooseApp, back, filter);
  const branchKeys = useListKeys(shownBranches, chooseBranch, back, filter);
  const chooseCommit = (c: ProjectCommit) => {
    if (!app?.projectId) return;
    onPick({
      projectId: app.projectId,
      applicationId: app.id,
      appName: app.name,
      repo: app.repo?.repo ?? "",
      branch,
      sha: c.sha,
      shortSha: c.shortSha,
      message: c.message,
      author: c.author,
      date: c.date,
      url: c.url,
      runStatus: c.run?.status ?? "",
    });
    onOpenChange(false);
  };

  const commitKeys = useListKeys(shownCommits, chooseCommit, back, filter);

  const keys = step === "app" ? appKeys : step === "branch" ? branchKeys : commitKeys;
  const placeholder =
    step === "app"
      ? "Search applications…"
      : step === "branch"
        ? "Search branches…"
        : `Filter the last ${COMMIT_PAGE} commits…`;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-2xl p-0">
        <DialogTitle className="sr-only">Reference a commit</DialogTitle>

        <div className="flex h-9 min-w-0 items-center gap-1 overflow-hidden border-b border-border px-3 text-xs text-fg-subtle">
          <button
            type="button"
            onClick={() => {
              setApp(null);
              goto("app");
            }}
            className={cn("rounded px-1 py-0.5 transition-colors", step === "app" ? "text-muted-foreground" : "hover:bg-elev-3 hover:text-foreground")}
          >
            Applications
          </button>
          {app && (
            <>
              <ChevronRight className="size-3 text-fg-subtle/60" />
              <button
                type="button"
                onClick={() => goto("branch")}
                className={cn("min-w-0 truncate rounded px-1 py-0.5 transition-colors", step === "commit" ? "hover:bg-elev-3 hover:text-foreground" : "text-muted-foreground")}
              >
                {app.name}
              </button>
            </>
          )}
          {step === "commit" && branch && (
            <>
              <ChevronRight className="size-3 text-fg-subtle/60" />
              <span className="min-w-0 truncate px-1 py-0.5 text-muted-foreground">{branch}</span>
            </>
          )}
        </div>

        <div className="flex items-center gap-2 border-b border-border px-3">
          <Search className="size-4 shrink-0 text-fg-subtle" />
          <Input
            autoFocus
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
            placeholder={placeholder}
            className="border-0 bg-transparent focus-visible:ring-0"
            onKeyDown={keys.onKeyDown}
          />
        </div>

        <div className="max-h-96 overflow-y-auto p-2">
          {step === "app" && (
            <>
              {apps.isLoading && <p className="px-2 py-6 text-center text-[13px] text-fg-subtle">Loading…</p>}
              {!apps.isLoading && shownApps.length === 0 && (
                <p className="px-2 py-6 text-center text-[13px] text-fg-subtle">No applications match.</p>
              )}
              {shownApps.map((a, i) => (
                <Row
                  key={a.id}
                  active={i === appKeys.active}
                  // listed rather than hidden: an app missing from the list reads
                  // as a missing app, and sends the reader looking for it
                  disabled={!a.projectId}
                  onSelect={() => chooseApp(a)}
                  onHover={() => appKeys.setActive(i)}
                >
                  <Package className="size-4 shrink-0 text-fg-subtle" />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[13px] text-foreground">{a.name}</span>
                    <span className="block truncate tabular-nums text-[11px] text-fg-subtle">
                      {a.projectId ? (a.repo?.repo ?? "connected repository") : "no repository connected"}
                    </span>
                  </span>
                </Row>
              ))}
            </>
          )}

          {step === "branch" && (
            <>
              {branches.isLoading && <p className="px-2 py-6 text-center text-[13px] text-fg-subtle">Loading…</p>}
              {!branches.isLoading && shownBranches.length === 0 && (
                <p className="px-2 py-6 text-center text-[13px] text-fg-subtle">No branches match.</p>
              )}
              {shownBranches.map((name, i) => (
                <Row
                  key={name}
                  active={i === branchKeys.active}
                  onSelect={() => chooseBranch(name)}
                  onHover={() => branchKeys.setActive(i)}
                >
                  <GitBranch className="size-4 shrink-0 text-fg-subtle" />
                  <span className="flex-1 truncate text-[13px] text-foreground">{name}</span>
                  {name === (app?.repo?.defaultBranch ?? "main") && (
                    <span className="shrink-0 text-[11px] text-fg-subtle">default</span>
                  )}
                </Row>
              ))}
            </>
          )}

          {step === "commit" && (
            <>
              {commits.isLoading && <p className="px-2 py-6 text-center text-[13px] text-fg-subtle">Loading…</p>}
              {commits.error && (
                <p className="px-2 py-6 text-center text-[13px] text-error">
                  Could not read commits from the provider.
                </p>
              )}
              {!commits.isLoading && !commits.error && shownCommits.length === 0 && (
                <p className="px-2 py-6 text-center text-[13px] text-fg-subtle">
                  {/* the endpoint has no search, so say what was actually searched */}
                  {needle
                    ? `No match in the last ${COMMIT_PAGE} commits on ${branch}.`
                    : `No commits on ${branch}.`}
                </p>
              )}
              {shownCommits.map((c, i) => (
                <Row
                  key={c.sha}
                  active={i === commitKeys.active}
                  onSelect={() => chooseCommit(c)}
                  onHover={() => commitKeys.setActive(i)}
                >
                  <GitCommitHorizontal className="size-4 shrink-0 text-fg-subtle" />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[13px] text-foreground">{c.message || c.shortSha}</span>
                    <span className="block truncate tabular-nums text-[11px] text-fg-subtle">
                      <span>{c.shortSha}</span> · {c.author} · {timeAgo(c.date)}
                    </span>
                  </span>
                  {c.run ? (
                    <RunStatusBadge status={c.run.status} />
                  ) : (
                    <span className="shrink-0 text-[11px] text-fg-subtle">no build</span>
                  )}
                </Row>
              ))}
            </>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
