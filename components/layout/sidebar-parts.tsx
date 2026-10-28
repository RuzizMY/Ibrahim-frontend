"use client";

/**
 * The pieces of the Tempo sidebar (STYLING.md §3.1) that are not the nav tree:
 * the ⌘K search, the "Needs attention" views, the ingest-quota card, the
 * workspace/account switcher in the footer and the collapse handle on the edge.
 * Every one of them reads real data — nothing here is a sample.
 */

import { useEffect, useId, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useTheme } from "next-themes";
import {
  Bell,
  Check,
  ChevronDown,
  ChevronsUpDown,
  CornerDownLeft,
  Loader2,
  LogOut,
  Monitor,
  Moon,
  Palette,
  Plus,
  Search,
  Settings,
  Sun,
  type LucideIcon,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { useAuth } from "@/components/providers/AuthProvider";
import { useLogout } from "@/hooks/api/useAuth";
import { useAlerts } from "@/hooks/api/useAlerts";
import { useSupportCases } from "@/hooks/api/useSupport";
import { useInfraNodes } from "@/hooks/api/useInfra";
import { useTelemetryUsage } from "@/hooks/api/useTelemetry";

// ─── Shared row classes ──────────────────────────────────────────────────────
// shadcn's sidebar-menu-button / sub-button, as Tempo ships them. The rail
// re-points --accent onto the zinc-800 row surface (globals.css .app-rail).

export const menuButtonClass =
  "flex h-8 w-full min-w-0 items-center gap-2 overflow-hidden rounded-md p-2 text-left text-sm text-foreground outline-none transition-[width,height,padding,background-color] hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring data-[active=true]:bg-accent data-[active=true]:font-medium [&>span:last-child]:truncate [&_svg]:size-4 [&_svg]:shrink-0 group-data-[state=collapsed]/sb:size-8 group-data-[state=collapsed]/sb:p-2";

export const subButtonClass =
  "flex h-7 min-w-0 -translate-x-px items-center gap-2 overflow-hidden rounded-md px-2 text-sm text-foreground outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring data-[active=true]:bg-accent data-[active=true]:font-medium [&>span:last-child]:truncate";

export const groupLabelClass =
  "flex h-8 w-full shrink-0 items-center rounded-md px-2 text-xs font-medium text-foreground/70 outline-none focus-visible:ring-2 focus-visible:ring-ring [&>svg]:size-4 [&>svg]:shrink-0";

/** A collapsible sidebar group whose label carries the chevron (Tempo "Saved Views"). */
export function SidebarGroupSection({
  label,
  action,
  defaultOpen = true,
  children,
}: {
  label: string;
  action?: ReactNode;
  defaultOpen?: boolean;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(defaultOpen);
  const id = useId();
  return (
    <div className="relative flex w-full min-w-0 flex-col p-2 group-data-[state=collapsed]/sb:hidden">
      <div className="flex items-center">
        <button
          type="button"
          onClick={() => setOpen((o) => !o)}
          aria-expanded={open}
          aria-controls={id}
          // flex-1 + min-w-0, not groupLabelClass's w-full shrink-0 — otherwise the
          // label takes the whole row and pushes the action past the clipped edge.
          className={cn(groupLabelClass, "min-w-0 w-auto flex-1 shrink cursor-pointer")}
        >
          <span className="truncate">{label}</span>
          <ChevronDown
            aria-hidden
            className={cn("ml-auto size-4 shrink-0 opacity-60 transition-transform duration-200", !open && "-rotate-90")}
          />
        </button>
        {action && <div className="ml-1 flex shrink-0 items-center">{action}</div>}
      </div>
      {open && (
        <div id={id} className="w-full text-sm">
          {children}
        </div>
      )}
    </div>
  );
}

// ─── Count badge (ReUI light variants) ───────────────────────────────────────

type CountTone = "success" | "info" | "warning" | "destructive";

const countTone: Record<CountTone, string> = {
  success: "border-ok/25 bg-ok/15 text-ok",
  info: "border-info/25 bg-info/15 text-info",
  warning: "border-warn/25 bg-warn/15 text-warn",
  destructive: "border-error/25 bg-error/15 text-error",
};

function CountBadge({ tone, children }: { tone: CountTone; children: ReactNode }) {
  return (
    <span
      className={cn(
        "inline-flex h-5 min-w-5 shrink-0 items-center justify-center rounded-sm border px-1.25 text-xs font-medium tabular-nums",
        countTone[tone],
      )}
    >
      {children}
    </span>
  );
}

// ─── ⌘K search ───────────────────────────────────────────────────────────────

export type SearchEntry = {
  id: string;
  group: string;
  label: string;
  hint?: string;
  href: string;
  icon?: LucideIcon;
  /** Runs before navigating — a connection sets the sidebar selection its page reads. */
  onSelect?: () => void;
};

function score(e: SearchEntry, q: string): number {
  const l = e.label.toLowerCase();
  if (l.startsWith(q)) return 0;
  if (l.includes(q)) return 1;
  if ((e.hint ?? "").toLowerCase().includes(q)) return 2;
  return -1;
}

/** The search field at the top of the sidebar, and the ⌘K dialog it opens. */
export function SidebarSearch({ entries }: { entries: SearchEntry[] }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const [active, setActive] = useState(0);
  const listRef = useRef<HTMLDivElement>(null);
  const inputId = useId();

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key.toLowerCase() === "k" && (e.metaKey || e.ctrlKey)) {
        e.preventDefault();
        setQ("");
        setActive(0);
        setOpen(true);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  // Every open starts from an empty query with the first result highlighted.
  const openSearch = (next: boolean) => {
    if (next) {
      setQ("");
      setActive(0);
    }
    setOpen(next);
  };

  const results = useMemo(() => {
    const needle = q.trim().toLowerCase();
    if (!needle) return entries;
    return entries
      .map((e) => ({ e, s: score(e, needle) }))
      .filter((x) => x.s >= 0)
      .sort((a, b) => a.s - b.s)
      .slice(0, 20)
      .map((x) => x.e);
  }, [entries, q]);

  const groups = useMemo(() => {
    const order: string[] = [];
    const by: Record<string, SearchEntry[]> = {};
    for (const r of results) {
      if (!by[r.group]) {
        by[r.group] = [];
        order.push(r.group);
      }
      by[r.group].push(r);
    }
    return order.map((g) => ({ group: g, items: by[g] }));
  }, [results]);

  useEffect(() => {
    listRef.current?.querySelector('[data-active="true"]')?.scrollIntoView({ block: "nearest" });
  }, [active]);

  const go = (e: SearchEntry) => {
    setOpen(false);
    e.onSelect?.();
    router.push(e.href);
  };

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setActive((i) => (results.length ? (i + 1) % results.length : 0));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setActive((i) => (results.length ? (i - 1 + results.length) % results.length : 0));
    } else if (e.key === "Enter") {
      e.preventDefault();
      const hit = results[active];
      if (hit) go(hit);
    }
  };

  return (
    <>
      <div className="relative">
        <button
          type="button"
          aria-label="Search"
          onClick={() => openSearch(true)}
          className="flex h-8 w-full items-center overflow-hidden rounded-lg bg-zinc-800 pl-7 text-left text-sm text-zinc-300 transition-[width,padding,background-color] duration-200 ease-linear hover:bg-zinc-700 hover:text-white focus-visible:bg-zinc-700 focus-visible:text-white focus-visible:outline-none group-data-[state=collapsed]/sb:w-8 group-data-[state=collapsed]/sb:pl-4"
        >
          <span className="whitespace-nowrap transition-opacity duration-200 ease-linear group-data-[state=collapsed]/sb:opacity-0">
            Search...
          </span>
        </button>
        <Search
          aria-hidden
          className="pointer-events-none absolute top-1/2 left-2 size-3.5 -translate-y-1/2 text-zinc-300 opacity-60 transition-[left] duration-200 ease-linear group-data-[state=collapsed]/sb:left-[9px]"
        />
        <kbd className="pointer-events-none absolute top-1/2 right-2 inline-flex h-5 min-w-5 -translate-y-1/2 items-center justify-center rounded-sm bg-zinc-700 px-1 font-sans text-xs font-medium text-zinc-200 transition-opacity duration-200 ease-linear group-data-[state=collapsed]/sb:opacity-0">
          ⌘K
        </kbd>
      </div>

      <Dialog open={open} onOpenChange={openSearch}>
        <DialogContent className="max-w-md gap-0 p-0" showCloseButton={false}>
          <DialogHeader className="sr-only">
            <DialogTitle>Search</DialogTitle>
            <DialogDescription>Search pages and connections.</DialogDescription>
          </DialogHeader>
          <div className="flex items-center gap-3 border-b border-border px-4 py-2">
            <Search aria-hidden className="size-4 shrink-0 opacity-60" />
            <input
              id={inputId}
              value={q}
              onChange={(e) => {
                setQ(e.target.value);
                setActive(0);
              }}
              onKeyDown={onKeyDown}
              autoFocus
              autoComplete="off"
              placeholder="Search pages and connections..."
              aria-label="Search"
              role="combobox"
              aria-expanded={results.length > 0}
              aria-controls="sidebar-search-results"
              aria-activedescendant={results[active]?.id}
              className="h-10 w-full border-none bg-transparent p-0 text-sm outline-none placeholder:text-muted-foreground"
            />
          </div>
          <div ref={listRef} id="sidebar-search-results" role="listbox" aria-label="Search results" className="max-h-80 overflow-y-auto p-1.5">
            {results.length === 0 ? (
              <p className="px-2 py-6 text-center text-sm text-muted-foreground">No matches for “{q.trim()}”.</p>
            ) : (
              groups.map((g) => (
                <div key={g.group} className="mb-1 last:mb-0">
                  <div className="px-2 py-1 text-xs font-medium text-muted-foreground">{g.group}</div>
                  {g.items.map((e) => {
                    const idx = results.indexOf(e);
                    const isActive = idx === active;
                    const Icon = e.icon;
                    return (
                      <button
                        key={e.id}
                        id={e.id}
                        type="button"
                        role="option"
                        aria-selected={isActive}
                        data-active={isActive}
                        onMouseMove={() => setActive(idx)}
                        onClick={() => go(e)}
                        className={cn(
                          "flex w-full items-center gap-2.5 rounded-md px-2 py-1.5 text-left text-sm transition-colors",
                          isActive ? "bg-accent text-accent-foreground" : "text-foreground",
                        )}
                      >
                        {Icon ? <Icon aria-hidden className="size-4 shrink-0 opacity-60" /> : <span aria-hidden className="size-4 shrink-0" />}
                        <span className="min-w-0 flex-1 truncate">{e.label}</span>
                        {e.hint && <span className="shrink-0 truncate text-xs text-muted-foreground">{e.hint}</span>}
                        {isActive && <CornerDownLeft aria-hidden className="size-3.5 shrink-0 opacity-60" />}
                      </button>
                    );
                  })}
                </div>
              ))
            )}
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}

// ─── Header bell ─────────────────────────────────────────────────────────────

const PAGE = 100;
/** A page-bounded count: the list routes carry no total, so past a page it reads "99+". */
const pageCount = (n: number, more: boolean) => (more || n >= PAGE ? "99+" : String(n));

/** The bell beside the logo: alerts, with a dot while anything is firing. */
export function AlertsBell() {
  const { data } = useAlerts({ status: "active", limit: PAGE });
  const firing = data?.items.length ?? 0;
  return (
    <Link
      href="/alerts"
      aria-label={firing > 0 ? `Alerts, ${firing} firing` : "Alerts"}
      title="Alerts"
      className="relative inline-flex size-7 items-center justify-center rounded-md text-zinc-200 transition-colors hover:bg-zinc-700 [&_svg]:size-4 [&_svg]:opacity-60 hover:[&_svg]:opacity-100"
    >
      <Bell aria-hidden />
      {firing > 0 && <span aria-hidden className="absolute top-0.5 right-1 size-1.5 rounded-full bg-zinc-100" />}
    </Link>
  );
}

// ─── Needs attention (Tempo "Saved Views") ───────────────────────────────────

function AttentionRow({
  href,
  label,
  icon: Icon,
  tone,
  count,
  active,
}: {
  href: string;
  label: string;
  icon: LucideIcon;
  tone: CountTone;
  count: string | null;
  active: boolean;
}) {
  return (
    <li className="relative">
      <Link href={href} title={label} data-active={active} className={menuButtonClass}>
        <Icon aria-hidden />
        <span className="min-w-0 flex-1 truncate text-sm">{label}</span>
        {count != null && <CountBadge tone={tone}>{count}</CountBadge>}
      </Link>
    </li>
  );
}

/**
 * Four standing questions with a live count each, in Tempo's four badge tones:
 * what is healthy, what is waiting, what is degrading, what is broken.
 */
export function AttentionViews({
  pathname,
  icons,
}: {
  pathname: string;
  icons: { nodes: LucideIcon; cases: LucideIcon; incidents: LucideIcon; alerts: LucideIcon };
}) {
  const nodes = useInfraNodes({ limit: 200 });
  const cases = useSupportCases({ open: true, type: "ticket", limit: PAGE });
  const incidents = useSupportCases({ open: true, type: "incident", limit: PAGE });
  const alerts = useAlerts({ status: "active", limit: PAGE });

  const online = nodes.data ? nodes.data.items.filter((n) => n.status === "online").length : null;
  const count = <T,>(d: { items: T[]; nextCursor: string | null } | undefined) =>
    d ? pageCount(d.items.length, d.nextCursor != null) : null;

  return (
    <SidebarGroupSection label="Needs attention">
      <ul className="flex w-full min-w-0 flex-col gap-px">
        <AttentionRow
          href="/infrastructure"
          label="Agents online"
          icon={icons.nodes}
          tone="success"
          count={online == null ? null : String(online)}
          active={pathname.startsWith("/infrastructure")}
        />
        <AttentionRow
          href="/support/cases"
          label="Open cases"
          icon={icons.cases}
          tone="info"
          count={count(cases.data)}
          active={pathname.startsWith("/support/cases")}
        />
        <AttentionRow
          href="/incidents"
          label="Open incidents"
          icon={icons.incidents}
          tone="warning"
          count={count(incidents.data)}
          active={pathname.startsWith("/incidents")}
        />
        <AttentionRow
          href="/alerts"
          label="Firing alerts"
          icon={icons.alerts}
          tone="destructive"
          count={count(alerts.data)}
          active={pathname.startsWith("/alerts")}
        />
      </ul>
    </SidebarGroupSection>
  );
}

// ─── Ingest quota card (Tempo "Usage Limit") ─────────────────────────────────

const fmtBytes = (b: number) => {
  const u = ["B", "KB", "MB", "GB", "TB"];
  let i = 0;
  let v = b;
  while (v >= 1024 && i < u.length - 1) {
    v /= 1024;
    i++;
  }
  return `${v >= 10 || i === 0 ? Math.round(v) : v.toFixed(1)} ${u[i]}`;
};

/**
 * Today's telemetry bytes against the workspace's daily quota. A workspace with
 * no quota has nothing to run out of, so the card is not drawn.
 */
export function IngestUsageCard() {
  const { data } = useTelemetryUsage(1);
  const limit = data?.limits.bytesPerDay.value ?? null;
  if (!data || limit == null || limit <= 0) return null;
  const today = new Date().toISOString().slice(0, 10);
  const used = data.days.find((d) => d.day === today)?.bytes ?? 0;
  const pct = Math.min(100, Math.round((used / limit) * 100));

  return (
    <div className="overflow-hidden p-2 group-data-[state=collapsed]/sb:hidden">
      <div className="mx-auto flex w-full flex-col overflow-hidden rounded-xl border border-zinc-700 bg-zinc-900/90 md:w-[230px]">
        <div className="flex items-center justify-between gap-2 px-3 py-1.5">
          <span className="text-xs text-warn">Ingest quota</span>
          {!data.enforced && <span className="text-[11px] text-zinc-400">not enforced</span>}
        </div>
        <div className="-mx-px -mb-px space-y-3 rounded-xl border border-zinc-700 bg-zinc-900/80 p-3 text-zinc-100">
          <p className="text-xs leading-snug text-zinc-400">
            {fmtBytes(used)} of {fmtBytes(limit)} today · resets at midnight UTC
          </p>
          <div className="relative h-1.5 overflow-hidden rounded-sm bg-zinc-700/55">
            <div
              aria-hidden
              className="pointer-events-none absolute inset-0 text-white opacity-20"
              style={{
                backgroundImage:
                  "repeating-linear-gradient(-45deg, currentColor 0, currentColor 1px, transparent 0, transparent 4px)",
              }}
            />
            <div
              role="progressbar"
              aria-valuenow={pct}
              aria-valuemin={0}
              aria-valuemax={100}
              aria-label="Ingest quota used"
              className={cn("absolute inset-y-0 left-0", pct >= 90 ? "bg-error" : pct >= 75 ? "bg-warn" : "bg-ok")}
              style={{ width: `${pct}%` }}
            />
          </div>
          <div className="flex items-center justify-between text-xs leading-none text-zinc-300">
            <div className="flex items-center gap-1">
              <span className="font-semibold text-zinc-100 tabular-nums">{pct}%</span>
              <span className="text-zinc-400">Used</span>
            </div>
            <div className="flex items-center gap-1">
              <span className="font-semibold text-zinc-100 tabular-nums">{100 - pct}%</span>
              <span className="text-zinc-400">Free</span>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

// ─── Footer: workspace + account ─────────────────────────────────────────────

function initials(name: string | undefined): string {
  const parts = (name || "?").trim().split(/\s+/).filter(Boolean);
  if (parts.length >= 2) return (parts[0][0] + parts[1][0]).toUpperCase();
  return (parts[0] ?? "?").slice(0, 2).toUpperCase();
}

function WorkspaceMark({ name, className }: { name: string | undefined; className?: string }) {
  return (
    <span
      className={cn(
        "flex size-6 shrink-0 items-center justify-center rounded-full border border-border bg-background text-[11px] font-medium text-foreground",
        className,
      )}
    >
      {initials(name)}
    </span>
  );
}

/** Light · dark · system as one segmented control inside the menu row. */
function ThemeSegment() {
  const { theme, setTheme } = useTheme();
  // The stored theme is only known in the browser: render unselected on the server.
  const mounted = useSyncExternalStore(
    () => () => {},
    () => true,
    () => false,
  );
  const opts = [
    { v: "light", icon: Sun, label: "Light" },
    { v: "dark", icon: Moon, label: "Dark" },
    { v: "system", icon: Monitor, label: "System" },
  ] as const;
  return (
    <div className="flex items-center rounded-md bg-muted p-0.5" role="radiogroup" aria-label="Theme">
      {opts.map(({ v, icon: Icon, label }) => (
        <button
          key={v}
          type="button"
          role="radio"
          aria-checked={mounted && theme === v}
          aria-label={label}
          title={label}
          onClick={(e) => {
            e.stopPropagation();
            setTheme(v);
          }}
          className={cn(
            "inline-flex size-6 items-center justify-center rounded-sm text-muted-foreground transition-colors hover:text-foreground [&_svg]:size-3.5",
            mounted && theme === v && "bg-background text-foreground shadow-xs",
          )}
        >
          <Icon aria-hidden />
        </button>
      ))}
    </div>
  );
}

/** The footer switcher: workspace on the trigger, workspaces + account in the menu. */
export function WorkspaceSwitcher({ isMobile }: { isMobile: boolean }) {
  const router = useRouter();
  const { user, workspaces, activeWorkspaceId, switchWorkspace } = useAuth();
  const logout = useLogout();
  const active = workspaces.find((w) => w.id === activeWorkspaceId) ?? workspaces[0];

  const handleLogout = async () => {
    const { redirectUrl } = await logout.mutateAsync();
    // An SSO session also has to end at the provider, or "Sign in" signs straight
    // back in. `signedOut` keeps an auto-login page from doing exactly that.
    window.location.assign(redirectUrl ?? "/login?signedOut=1");
  };

  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={<button type="button" aria-label="Open workspace menu" className={cn(menuButtonClass, "-ml-1 pr-0")} />}
      >
        <WorkspaceMark name={active?.name} />
        <span className="truncate text-sm font-medium group-data-[state=collapsed]/sb:hidden">{active?.name ?? "Workspace"}</span>
        <ChevronsUpDown aria-hidden className="mr-1 ml-auto size-4 shrink-0 opacity-50 group-data-[state=collapsed]/sb:hidden" />
      </DropdownMenuTrigger>
      <DropdownMenuContent side={isMobile ? "top" : "right"} align="end" sideOffset={8} className="w-60">
        <DropdownMenuGroup>
          <DropdownMenuLabel className="text-xs font-normal text-muted-foreground">Workspaces</DropdownMenuLabel>
          {workspaces.map((ws) => (
            <DropdownMenuItem key={ws.id} onClick={() => switchWorkspace(ws.id)}>
              <WorkspaceMark name={ws.name} className="size-5 text-[10px]" />
              <span className="flex-1 truncate text-sm font-medium">{ws.name}</span>
              {ws.id === active?.id && <Check aria-hidden className="size-4" />}
            </DropdownMenuItem>
          ))}
          <DropdownMenuItem onClick={() => router.push("/settings")}>
            <Plus aria-hidden className="mx-0.5" />
            Manage workspace
          </DropdownMenuItem>
        </DropdownMenuGroup>
        <DropdownMenuSeparator />
        <DropdownMenuGroup>
          <DropdownMenuLabel className="text-xs font-normal text-muted-foreground">
            <span className="block truncate">{user?.name ?? "Account"}</span>
            {user?.email && <span className="block truncate font-normal">{user.email}</span>}
          </DropdownMenuLabel>
          <DropdownMenuItem onClick={() => router.push("/settings")}>
            <Settings aria-hidden />
            Settings
          </DropdownMenuItem>
          <DropdownMenuItem closeOnClick={false} className="cursor-default focus:bg-transparent">
            <Palette aria-hidden />
            Theme
            <div className="ml-auto">
              <ThemeSegment />
            </div>
          </DropdownMenuItem>
        </DropdownMenuGroup>
        <DropdownMenuSeparator />
        <DropdownMenuItem onClick={handleLogout} disabled={logout.isPending}>
          {logout.isPending ? <Loader2 aria-hidden className="animate-spin" /> : <LogOut aria-hidden />}
          Sign out
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

// ─── Edge handle ─────────────────────────────────────────────────────────────

/** Tempo's collapse handle: two bars on the sidebar edge that fold into a chevron on hover. */
export function SidebarEdgeHandle({ expanded, onToggle }: { expanded: boolean; onToggle: () => void }) {
  return (
    <button
      type="button"
      aria-label={expanded ? "Collapse sidebar" : "Expand sidebar"}
      onClick={onToggle}
      style={{ left: expanded ? 250 : 48 }}
      className="group/rail fixed top-1/2 z-30 hidden h-12 w-7 -translate-y-1/2 cursor-pointer items-center pl-2 outline-none transition-[left] duration-200 ease-linear md:flex"
    >
      <span className="flex flex-col items-center">
        <span
          aria-hidden
          className={cn(
            "block h-2 w-0.5 origin-bottom rounded-t-full bg-foreground/40 transition-all duration-100 ease-linear group-hover/rail:bg-foreground/60",
            expanded ? "group-hover/rail:rotate-40" : "group-hover/rail:-rotate-40",
          )}
        />
        <span
          aria-hidden
          className={cn(
            "block h-2 w-0.5 origin-top rounded-b-full bg-foreground/40 transition-all duration-100 ease-linear group-hover/rail:bg-foreground/60",
            expanded ? "group-hover/rail:-rotate-40" : "group-hover/rail:rotate-40",
          )}
        />
      </span>
      <span className="pointer-events-none absolute left-full -ml-2 -translate-x-0.5 rounded-md border border-border bg-foreground px-2 py-0.5 text-[11px] font-medium whitespace-nowrap text-background opacity-0 shadow-xs transition-all duration-200 ease-out group-hover/rail:translate-x-0 group-hover/rail:opacity-100">
        {expanded ? "Collapse" : "Expand"}
      </span>
    </button>
  );
}
