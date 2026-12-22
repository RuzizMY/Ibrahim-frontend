"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useMemo, useRef, useState } from "react";
import {
  BarChart3,
  BookMarked,
  Bot,
  Boxes,
  BrainCircuit,
  Cloud,
  Cpu,
  FileText,
  FlaskConical,
  GitFork,
  Grip,
  LayoutDashboard,
  Package,
  Search,
  SearchX,
  ShieldCheck,
  Table2,
  Workflow,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { useRouteVisible } from "@/hooks/api/useTeams";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { Kbd } from "@/components/ops";
import { cn } from "@/lib/utils";

type LauncherItem = {
  href: string;
  label: string;
  /** One plain line saying what the place is for — shown on the card and searched. */
  description: string;
  icon: LucideIcon;
  /** Custom active test; defaults to `pathname.startsWith(href)`. */
  match?: (pathname: string) => boolean;
};

type LauncherGroup = { title: string; description: string; items: LauncherItem[] };

/**
 * Authoring and secondary surfaces — kept out of the sidebar so it stays on
 * operations, and reached from the topbar's app drawer instead.
 */
const LAUNCHER_GROUPS: LauncherGroup[] = [
  {
    title: "Workspace",
    description: "Shared notes, schedules and connections",
    items: [
      { href: "/pages", label: "Pages", description: "Docs and wikis your team writes", icon: FileText },
      { href: "/integrations", label: "Integrations", description: "Install apps and connect services", icon: Package },
      { href: "/docs", label: "Documentation", description: "How the platform works", icon: BookMarked },
    ],
  },
  {
    // Moved out of the sidebar to keep it short; same routes.
    title: "Automation",
    description: "Things that run on their own",
    items: [
      {
        href: "/workflows",
        label: "Workflows",
        description: "Scheduled and triggered task graphs",
        icon: Workflow,
      },
      {
        href: "/state-machines",
        label: "State machines",
        description: "Objects that move through states",
        icon: GitFork,
      },
      // PLAN_2 P4 — self-healing policies, execution log, kill-switch, maintenance windows
      {
        href: "/remediation",
        label: "Auto-Fix",
        description: "Policies that fix known problems",
        icon: ShieldCheck,
      },
    ],
  },
  {
    // Dashboards + the chart builder — one home for everything that renders data.
    title: "Visualization",
    description: "Turn data into something you can read",
    items: [
      {
        href: "/dashboards",
        label: "Dashboards",
        description: "Panels, filters and shared views",
        icon: LayoutDashboard,
      },
      {
        href: "/visualize",
        label: "Charts",
        description: "Build a chart from any dataset",
        icon: BarChart3,
        match: (p) => p === "/visualize" || p.startsWith("/visualize/"),
      },
    ],
  },
  {
    title: "Build",
    description: "Data, storage and the assistant",
    items: [
      {
        href: "/datasets",
        label: "Datasets",
        description: "Queries, uploads and their fields",
        icon: Table2,
        match: (p) => p === "/datasets" || (p.startsWith("/datasets/") && !p.startsWith("/datasets/lab")),
      },
      { href: "/datasets/lab", label: "Datasets Lab", description: "Try joins and transforms", icon: FlaskConical },
      { href: "/object-storage", label: "Object Storage", description: "Buckets and the files in them", icon: Cloud },
      { href: "/features", label: "Feature Store", description: "Reusable features for models", icon: Boxes },
      // PLAN_9 — runs on a registry model, so it sits beside the registry
      { href: "/assistant", label: "Assistant", description: "Ask questions about your workspace", icon: Bot },
    ],
  },
  {
    title: "Machine learning",
    description: "Train, compare and ship models",
    items: [
      { href: "/experiments", label: "Experiments", description: "Compare runs side by side", icon: FlaskConical },
      { href: "/training", label: "Training Jobs", description: "Runs, datasets and lineage", icon: Cpu },
      { href: "/models", label: "Model Registry", description: "Versions, stages and APIs", icon: BrainCircuit },
    ],
  },
];

function isActive(pathname: string, item: LauncherItem): boolean {
  return item.match ? item.match(pathname) : pathname.startsWith(item.href);
}

function matches(item: LauncherItem, group: LauncherGroup, q: string): boolean {
  if (!q) return true;
  return `${item.label} ${item.description} ${group.title}`.toLowerCase().includes(q);
}

/** Topbar app drawer — every secondary destination, grouped, searchable, one card each. */
export function AppLauncher() {
  const pathname = usePathname();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const searchRef = useRef<HTMLInputElement>(null);

  // docs/TEAMS.md §6.5 — a card whose module this member may not use is left out
  const visible = useRouteVisible();
  const allowed = useMemo(
    () =>
      LAUNCHER_GROUPS.map((g) => ({ ...g, items: g.items.filter((i) => visible(i.href)) })).filter(
        (g) => g.items.length > 0,
      ),
    [visible],
  );
  const q = query.trim().toLowerCase();
  const groups = useMemo(
    () => allowed.map((g) => ({ ...g, items: g.items.filter((i) => matches(i, g, q)) })).filter((g) => g.items.length > 0),
    [allowed, q],
  );
  const firstMatch = groups[0]?.items[0];
  const anyActive = allowed.some((g) => g.items.some((item) => isActive(pathname, item)));
  const total = allowed.reduce((n, g) => n + g.items.length, 0);

  const onOpenChange = (next: boolean) => {
    setOpen(next);
    if (!next) setQuery("");
  };

  return (
    <>
      <button
        type="button"
        title="All apps"
        aria-label="All apps"
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={() => setOpen(true)}
        className={cn(
          "inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-md text-fg-subtle outline-none transition-colors hover:bg-elev-3 hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring",
          (open || anyActive) && "text-foreground",
          open && "bg-elev-3",
        )}
      >
        <Grip className="size-4" />
      </button>

      <Sheet open={open} onOpenChange={onOpenChange}>
        <SheetContent
          side="right"
          initialFocus={searchRef}
          className="app-type w-full gap-0 p-0 data-[side=right]:sm:max-w-[440px]"
        >
          <SheetHeader className="gap-3 border-b border-border px-5 pb-4 pt-5 pr-12">
            <div className="space-y-0.5">
              <SheetTitle className="text-base">All apps</SheetTitle>
              <SheetDescription className="text-[13px]">
                Everything beyond day-to-day operations — {total} {total === 1 ? "place" : "places"} to go.
              </SheetDescription>
            </div>
            <label className="flex h-9 items-center gap-2 rounded-lg border border-border bg-background px-2.5 text-[13px] transition-colors focus-within:border-border-strong focus-within:ring-2 focus-within:ring-ring/40">
              <Search className="size-4 shrink-0 text-muted-foreground" aria-hidden />
              <input
                ref={searchRef}
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && firstMatch) {
                    e.preventDefault();
                    router.push(firstMatch.href);
                    onOpenChange(false);
                  }
                }}
                placeholder="Find an app"
                aria-label="Find an app"
                className="min-w-0 flex-1 bg-transparent text-foreground outline-none placeholder:text-muted-foreground"
              />
              {q && firstMatch && <Kbd aria-hidden>↵</Kbd>}
            </label>
          </SheetHeader>

          <div className="flex-1 overflow-y-auto px-5 py-4">
            {groups.length === 0 ? (
              <div className="flex flex-col items-center gap-2 py-16 text-center">
                <span className="flex size-10 items-center justify-center rounded-lg border border-border bg-elev-2 text-muted-foreground">
                  <SearchX className="size-5" />
                </span>
                <p className="text-sm font-medium text-foreground">Nothing called “{query.trim()}”</p>
                <p className="text-[13px] text-muted-foreground">Try a shorter word, or what the place is for.</p>
              </div>
            ) : (
              <div className="space-y-6">
                {groups.map((group) => (
                  <section key={group.title} aria-labelledby={`launcher-${group.title}`}>
                    <div className="mb-2.5 flex items-baseline justify-between gap-3">
                      <div className="min-w-0">
                        <h3 id={`launcher-${group.title}`} className="text-[13px] font-semibold text-foreground">
                          {group.title}
                        </h3>
                        <p className="truncate text-xs text-muted-foreground">{group.description}</p>
                      </div>
                      <span className="shrink-0 tabular-nums text-xs text-muted-foreground">{group.items.length}</span>
                    </div>
                    <ul className="grid grid-cols-2 gap-2">
                      {group.items.map((item) => (
                        <li key={item.href}>
                          <LauncherCard
                            item={item}
                            active={isActive(pathname, item)}
                            highlighted={!!q && item === firstMatch}
                            onPick={() => onOpenChange(false)}
                          />
                        </li>
                      ))}
                    </ul>
                  </section>
                ))}
              </div>
            )}
          </div>

          <div className="flex items-center justify-between gap-3 border-t border-border px-5 py-3 text-xs text-muted-foreground">
            <span>Operations live in the sidebar.</span>
            <span className="flex items-center gap-1.5">
              <Kbd>Esc</Kbd> to close
            </span>
          </div>
        </SheetContent>
      </Sheet>
    </>
  );
}

function LauncherCard({
  item,
  active,
  highlighted,
  onPick,
}: {
  item: LauncherItem;
  active: boolean;
  highlighted: boolean;
  onPick: () => void;
}) {
  const Icon = item.icon;
  return (
    <Link
      href={item.href}
      onClick={onPick}
      aria-current={active ? "page" : undefined}
      className={cn(
        "group flex h-full flex-col gap-2.5 rounded-xl border border-border bg-card p-3 outline-none transition-colors",
        "hover:border-border-strong hover:bg-elev-2 focus-visible:ring-2 focus-visible:ring-ring",
        (active || highlighted) && "border-border-strong bg-elev-2",
      )}
    >
      <div className="flex items-center justify-between">
        <span
          className={cn(
            "flex size-8 items-center justify-center rounded-lg border border-border bg-elev-2 text-muted-foreground transition-colors",
            "group-hover:bg-elev-3 group-hover:text-foreground",
            active && "bg-elev-3 text-foreground",
          )}
        >
          <Icon className="size-4" />
        </span>
        {active && <span className="text-[11px] text-muted-foreground">You are here</span>}
      </div>
      <div className="min-w-0 space-y-0.5">
        <p className="truncate text-sm font-medium text-foreground">{item.label}</p>
        <p className="line-clamp-2 text-xs leading-snug text-muted-foreground">{item.description}</p>
      </div>
    </Link>
  );
}
