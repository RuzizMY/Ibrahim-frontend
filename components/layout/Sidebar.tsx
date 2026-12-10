"use client";

import Link from "next/link";
import { useRouteVisible } from "@/hooks/api/useTeams";
import { moduleForPath } from "@/lib/module-routes";
import Image from "next/image";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { cn } from "@/lib/utils";
import {
  ArrowLeft,
  ChevronDown,
  Check,
  ChevronRight,
  Database,
  LayoutDashboard,
  Search,
  Settings,
  Workflow,
  Server,
  Table2,
  Globe,
  BookOpen,
  PanelLeftClose,
  X,
  PanelLeftOpen,
  Folder,
  FolderOpen,
  Layers,
  Plus,
  Braces,
  Radio,
  ChartNoAxesCombined,
  GitFork,
  ShieldCheck,
  FolderPlus,
  FilePlus2,
  Upload,
  DatabaseZap,
  MoreHorizontal,
  Pencil,
  Share2,
  SlidersHorizontal,
  Variable as VariableIcon,
  Play,
  Trash2,
  FileJson,
  Terminal,
  Boxes,
  AppWindow,
  Route,
  Bell,
  Siren,
  Cloud,
  CloudCog,
  ScrollText,
  Waypoints,
  LifeBuoy,
  Inbox,
  Users,
  Timer,
  Ticket,
  CalendarClock,
  Gauge,
  Rocket,
  HeartPulse,
  Shield,
  ShieldAlert,
  Crosshair,
  ListChecks,
  History,
  ArrowLeftRight,
  MonitorSmartphone,
  Activity as ActivityIcon,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { Suspense, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Input } from "@/components/ui/input";
import { useLayoutStore } from "@/lib/store";
import { useDiscoverTabs, type DiscoverSurface } from "@/lib/discover-tabs";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  METHOD_SHORT,
  type ApiCollection,
  type ApiRequest,
  type ApiFolder,
  type HttpMethod,
} from "@/lib/api-collections";
import {
  apiCollectionsToUi,
  apiItemToRequest,
  appendItem,
  newFolderItem,
  newHttpItem,
} from "@/lib/api-collections-map";
import { useDataSources, useEsIndices, useSqlSchemas, useMongoCollections } from "@/hooks/api/useDataSources";
import { useCloudflareAccounts } from "@/hooks/api/useCloudflare";
import { useAlerts } from "@/hooks/api/useAlerts";
import { useSupportCases } from "@/hooks/api/useSupport";
import {
  useApiCollections,
  useCreateApiCollection,
  usePutCollectionItems,
  useImportCollection,
  useRenameApiCollection,
  useDeleteApiCollection,
  useShareCollection,
} from "@/hooks/api/useApiBuilder";
import { toast } from "@/components/api/toast";
import { confirmAction } from "@/components/ops";
import { methodTextClass } from "@/components/api/method";
import type { Source } from "@/lib/api/endpoints/data-sources";
import type { ApiCollection as ApiCollectionDto } from "@/lib/api/endpoints/api-builder";
import { isSqlSourceType } from "@/lib/sql-introspect";
import {
  // IngestUsageCard, — card commented out below
  SidebarEdgeHandle,
  SidebarGroupSection,
  SidebarSearch,
  SIDEBAR_RAIL_WIDTH,
  SIDEBAR_WIDTH,
  SidebarAccountBar,
  groupLabelClass,
  menuButtonClass,
  type SearchEntry,
} from "./sidebar-parts";
import { APP_NAV } from "@/components/apps/AppNav";
import { NODE_NAV } from "@/components/infra/NodeNav";
import { CLUSTER_NAV } from "@/components/k8s/ClusterNav";
import { ZONE_NAV } from "@/components/cloudflare/ZoneNav";
import type { EntityNavDescriptor } from "@/components/layout/EntityNav";

// ─── ES / SQL data sources ────────────────────────────────────────────────
// Connections come from the store (managed in /settings); the tree contents
// (indices, databases, tables) come from mock introspection in lib/data-sources.

/**
 * A nested level of a sidebar tree (indices under a connection, tables under a
 * database, requests under a folder). 12px indent and a faint neutral well, no
 * hairline: the wells stack, so each level reads one shade deeper. Neutral on
 * purpose — colour in this UI means state (STYLING.md §5.3), never depth.
 */
const TREE_NEST = "ml-3 mt-0.5 space-y-0.5 rounded-md bg-muted/40 p-0.5";

const SQL_DB_LABEL: Record<string, string> = {
  postgresql: "pg",
  mysql: "mysql",
};

// ─── Nav model ────────────────────────────────────────────────────────────
// Single source of truth for the static nav so the collapsed rail and the full
// sidebar can never drift out of sync.

type NavItem = {
  href: string;
  label: string;
  icon: LucideIcon;
  /** Custom active test; defaults to `pathname.startsWith(href)`. */
  match?: (pathname: string) => boolean;
  /**
   * Names another NavGroup: inside an inline group this row drills into that group
   * (Infrastructure → Kubernetes ›) instead of linking, and the named group is not
   * listed again under "More".
   */
  drill?: string;
};

/**
 * A titled group of nav items. The icon fronts the group on the collapsed rail.
 * `owns` claims routes that are not items themselves (a connection's own page),
 * so landing on one still opens the group's drill view.
 */
type NavGroup = {
  title: string;
  icon: LucideIcon;
  items: NavItem[];
  owns?: (pathname: string) => boolean;
  /**
   * Render the group open on the root list (a heading and its pages) instead of a
   * drill row. For short groups only — two to four pages — where a drill costs a
   * click in and a click back to reach two links. Long groups and groups with a
   * tree under them (Data Sources, API) stay drill rows.
   */
  inline?: boolean;
};

const DASHBOARD_NAV: NavItem = {
  href: "/",
  label: "Dashboard",
  icon: ChartNoAxesCombined,
  match: (p) => p === "/",
};

/** The connection registry itself — the tree below it browses what it manages. */
const DATA_SOURCES_NAV: NavItem = {
  href: "/data-sources",
  label: "All Connections",
  icon: Database,
};

/** Ad-hoc query workbench — a top-level entry under Data Sources, not nested
 *  inside the SQL tree. */
const QUERY_LABS_NAV: NavItem = {
  href: "/sql/console",
  label: "Query Labs",
  icon: Terminal,
};

/** Data-source shortcuts — only shown on the collapsed rail (the full sidebar
 *  renders the browsable connection trees instead). */
const DATA_NAV: NavItem[] = [
  { href: "/elasticsearch/discover", label: "Elasticsearch", icon: Database },
  QUERY_LABS_NAV,
  { href: "/mongo/discover", label: "MongoDB", icon: Database },
];

/** Settings sits alone in the footer, away from the scrolling section list. */
const SETTINGS_NAV: NavItem = { href: "/settings", label: "Settings", icon: Settings };

/**
 * Sections rendered above the Data Sources tree. One noun per route — no word is
 * reused between a section title and an item, and no route appears twice.
 */
const NAV_SECTIONS: NavGroup[] = [
  {
    title: "Applications",
    icon: Rocket,
    inline: true,
    items: [
      {
        href: "/apps",
        label: "My Apps",
        icon: Rocket,
        match: (p) => p === "/apps" || p.startsWith("/apps/"),
      },
      // docs/CI.md — build reliability, flakiness, queue time, runners and cost across every pipeline
      { href: "/ci", label: "CI health", icon: HeartPulse },
      // K6_TESTING L0 — load tests run from a Docker host the workspace chooses.
      // An app's own performance page reads them; this is the workspace list.
      {
        href: "/performance",
        label: "Load testing",
        icon: Gauge,
        match: (p) => p === "/performance" || p.startsWith("/performance/"),
      },
      // docs/ANALYTICS.md — every application's real-user numbers side by side; each row
      // opens that app's own Real users pages, which stay in its sidebar
      { href: "/rum", label: "Real users", icon: MonitorSmartphone },
      // PLAN_13 S2 — "Deploy History" was a second entry for what My Apps already
      // is: the same feed lives there as the Activity tab, and deploy targets are
      // workspace furniture that moved to My Apps → Settings.
    ],
  },
  {
    title: "Infrastructure",
    icon: Server,
    inline: true,
    items: [
      { href: "/infrastructure", label: "Servers", icon: Server },
      // Accounts · Resources · Topology · Cost all live behind this one route.
      // Explicit match — the default startsWith("/cloud") would also claim /cloudflare.
      {
        href: "/cloud",
        label: "Cloud",
        icon: Cloud,
        match: (p) => p === "/cloud" || p.startsWith("/cloud/"),
      },
      // A cluster is infrastructure: Kubernetes drills into its own panel from here.
      { href: "/kubernetes", label: "Kubernetes", icon: Boxes, drill: "Kubernetes" },
      // Cloudflare is appended here at render time, only when an account is
      // connected — see `useNavSections`.
    ],
  },
  {
    title: "Kubernetes",
    icon: Boxes,
    items: [
      { href: "/kubernetes", label: "Overview", icon: Boxes, match: (p) => p === "/kubernetes" },
      // Not "Applications"/"Infrastructure" — both are main sections already.
      { href: "/kubernetes/applications", label: "Workloads", icon: AppWindow },
      {
        href: "/kubernetes/infrastructure",
        label: "Clusters",
        icon: Server,
        match: (p) =>
          p.startsWith("/kubernetes/infrastructure") || p.startsWith("/kubernetes/clusters") || p.startsWith("/kubernetes/compare"),
      },
      { href: "/kubernetes/traffic", label: "Traffic", icon: Route },
      {
        href: "/kubernetes/changes",
        label: "Changes",
        icon: Layers,
        match: (p) => p.startsWith("/kubernetes/changes") || p.startsWith("/kubernetes/blueprints"),
      },
      // Search is the `/` command bar on every Kubernetes page; /kubernetes/search still resolves.
    ],
  },
  {
    title: "Monitoring",
    icon: Radio,
    inline: true,
    items: [
      { href: "/observe", label: "Services", icon: Radio },
      // PLAN_7 T2/T3 — the platform's OWN telemetry. `/elasticsearch/discover`
      // stays pointed at connected customer sources; these two read ibrahim-logs
      // and ibrahim-traces, which our collectors ship.
      { href: "/logs", label: "Logs", icon: ScrollText },
      {
        href: "/traces",
        label: "Traces",
        icon: Waypoints,
        match: (p) => p === "/traces" || p.startsWith("/traces/"),
      },
      // DATADOG_IMPLT_2 O7 — ibrahim-events: alerts, deploys, audit and the agent lifecycle
      { href: "/events", label: "Events", icon: CalendarClock },
    ],
  },
  {
    // The workspace's merged stream — deploys, runs, alerts (was the overview's
    // "Recent activity" card). A one-item section: a plain link under Platform.
    title: "Activity",
    icon: ActivityIcon,
    items: [{ href: "/activity", label: "Activity", icon: ActivityIcon }],
  },
  {
    // Its own top-level entry: alerts are acted on, the Monitoring pages are read.
    // A one-item section renders as a plain link on the root list.
    title: "Alerts",
    icon: Bell,
    items: [{ href: "/alerts", label: "Alerts", icon: Bell }],
  },
  {
    // BURPSUITE Phase 3 — scoped, approved security testing: target → plan → run → finding
    title: "Security",
    icon: Shield,
    items: [
      // the section's only nav — app/security has no tab row of its own
      // In the order of the work. Plans and Schedules are tabs on Runs (a plan is
      // what a run executes, a schedule is a run on a timer); engine settings moved
      // to /settings → Security.
      { href: "/security", label: "Overview", icon: HeartPulse, match: (p) => p === "/security" },
      { href: "/security/findings", label: "Findings", icon: ShieldAlert },
      { href: "/security/targets", label: "Targets", icon: Crosshair },
      {
        href: "/security/runs",
        label: "Runs",
        icon: History,
        match: (p) => ["/security/runs", "/security/plans", "/security/schedules"].some((r) => p === r || p.startsWith(`${r}/`)),
      },
      { href: "/security/traffic", label: "Traffic", icon: ArrowLeftRight },
      { href: "/security/gates", label: "Gates", icon: ShieldCheck },
    ],
  },
  {
    title: "Automation",
    icon: Workflow,
    inline: true,
    items: [
      { href: "/workflows", label: "Workflows", icon: Workflow },
      { href: "/state-machines", label: "State machines", icon: GitFork },
      // PLAN_2 P4 — self-healing policies, execution log, kill-switch, maintenance windows
      { href: "/remediation", label: "Auto-Fix", icon: ShieldCheck },
    ],
  },
  {
    // PLAN_10 — support operations domain
    title: "Support",
    icon: LifeBuoy,
    items: [
      { href: "/support", label: "Overview", icon: LifeBuoy, match: (p) => p === "/support" },
      { href: "/support/inbox", label: "Inbox", icon: Inbox },
      { href: "/support/cases", label: "Cases", icon: Ticket },
      // DATADOG_IMPLT_2 O4 — incidents ARE support cases (type incident, opened by an
      // alert rule or by hand); /incidents is the case list with the type pinned.
      { href: "/incidents", label: "Incidents", icon: Siren },
      { href: "/support/customers", label: "Customers", icon: Users },
      { href: "/support/sla", label: "SLA", icon: Timer },
      { href: "/support/channels", label: "Channels", icon: Share2 },
      { href: "/support/portal", label: "Customer Portal", icon: Globe },
      { href: "/support/settings", label: "Settings", icon: SlidersHorizontal },
    ],
  },
];

/**
 * API section nav — sits directly above the collection tree, which carries its own
 * "+" menu. Every API-shaped tool lives here, JSON Crack included: it is a payload
 * inspector, not a general utility.
 */
const API_NAV: NavItem[] = [
  { href: "/api-catalog", label: "API Catalog", icon: BookOpen },
  { href: "/api/request", label: "API Client", icon: Globe },
  { href: "/api/environments", label: "Environments", icon: VariableIcon },
  { href: "/api/runner", label: "Endpoint Runner", icon: Play },
  { href: "/api/mock", label: "Mock Servers", icon: FileJson },
  { href: "/json-crack", label: "JSON Crack", icon: Braces },
];

const CLOUDFLARE_NAV: NavItem = { href: "/cloudflare", label: "Cloudflare", icon: CloudCog };

/** Rail groups for the two sections the full sidebar renders as trees. */
const DATA_GROUP: NavGroup = {
  title: "Data Sources",
  icon: Database,
  items: [DATA_SOURCES_NAV, ...DATA_NAV],
  owns: (p) => ["/elasticsearch", "/sql", "/mongo"].some((r) => p === r || p.startsWith(`${r}/`)),
};
const API_GROUP: NavGroup = { title: "API", icon: Globe, items: API_NAV };

/**
 * NAV_SECTIONS with the connection-gated entries folded in. Cloudflare only earns
 * a nav row once an account is connected (CLOUDFLARE.md §5.4) — the route stays
 * reachable by URL and explains itself when it is not.
 *
 * Both the full sidebar and the collapsed rail render from this one array, so the
 * two can never disagree about which items exist.
 */
function useNavSections(): NavGroup[] {
  const { data } = useCloudflareAccounts();
  const hasCloudflare = (data?.items.length ?? 0) > 0;
  // docs/TEAMS.md §6.5 — an item whose module this member may not use is left out,
  // and a section left empty goes with it. The server refuses those modules anyway.
  const visible = useRouteVisible();

  return useMemo(() => {
    const sections = !hasCloudflare
      ? NAV_SECTIONS
      : NAV_SECTIONS.map((section) =>
          section.title === "Infrastructure"
            ? { ...section, items: [...section.items, CLOUDFLARE_NAV] }
            : section,
        );
    return sections
      .map((section) => ({ ...section, items: section.items.filter((i) => visible(i.href)) }))
      .filter((section) => section.items.length > 0);
  }, [hasCloudflare, visible]);
}

/**
 * A tree pick is an EVENT, so it opens its Discover tab here. Leaving it to the
 * page (which reacts to the stored selection) loses every pick that does not
 * change that value — the same table again after switching or closing its tab.
 */
function openDiscoverTab(surface: DiscoverSurface, sourceId: string, sourceType: string, index: string) {
  useDiscoverTabs.getState().openTab(surface, { sourceId, sourceType, index });
}

function isNavActive(pathname: string, item: NavItem): boolean {
  return item.match ? item.match(pathname) : pathname.startsWith(item.href);
}

/** The group holding the current page, if any — the drill view the sidebar opens on. */
function activeGroupTitle(groups: NavGroup[], pathname: string): string | null {
  // An inline group is already open on the root list, so landing on one of its
  // pages stays on the root — unless the page is one object's (an app, a node),
  // whose own pages live in the drilled panel for that section.
  const entitySection = entityForPath(pathname)?.nav.section;
  // A one-page section is a plain link on the root list — drilling would open a
  // panel holding only that link.
  const drillable = groups.filter(
    (g) => g.title === entitySection || (!g.inline && g.items.length > 1),
  );
  const group =
    drillable.find((g) => g.items.some((item) => isNavActive(pathname, item))) ??
    drillable.find((g) => g.owns?.(pathname));
  return group?.title ?? null;
}

/** A count on a nav row: what is waiting on somebody. */
type NavCount = { label: string; tone: "error" | "warn" | "info"; noun: string };

const COUNT_BG: Record<NavCount["tone"], string> = { error: "bg-error", warn: "bg-warn", info: "bg-info" };

/**
 * The count pill at the end of a row. On the collapsed rail it moves onto the
 * icon's corner (kept inside the button, whose overflow is clipped).
 */
function NavBadge({ count }: { count: NavCount | null | undefined }) {
  if (!count) return null;
  return (
    <span
      aria-hidden
      className={cn(
        "ml-auto inline-flex h-4 min-w-4 shrink-0 items-center justify-center rounded-full px-1 text-[10px] font-semibold leading-none tabular-nums text-white",
        "group-data-[state=collapsed]/sb:absolute group-data-[state=collapsed]/sb:top-0 group-data-[state=collapsed]/sb:right-0 group-data-[state=collapsed]/sb:h-3.5 group-data-[state=collapsed]/sb:min-w-3.5 group-data-[state=collapsed]/sb:text-[9px]",
        COUNT_BG[count.tone],
      )}
    >
      {count.label}
    </span>
  );
}

const countTitle = (label: string, count: NavCount | null | undefined) =>
  count ? `${label}, ${count.label} ${count.noun}` : label;

/**
 * A top-level item with children. There is no inline dropdown: the row drills
 * the whole sidebar into the group (see `NavDrillPanel`), so the root list stays
 * one short column of nouns. On the icon rail the same group is a flyout instead.
 */
function NavGroupRow({
  group,
  pathname,
  collapsed,
  onOpen,
  count,
}: {
  group: NavGroup;
  pathname: string;
  collapsed: boolean;
  onOpen: (title: string) => void;
  count?: NavCount | null;
}) {
  if (collapsed) {
    return (
      <li className="relative">
        <NavIconMenu group={group} pathname={pathname} count={count} />
      </li>
    );
  }

  const Icon = group.icon;
  const active = group.items.some((item) => isNavActive(pathname, item));
  return (
    <li className="relative">
      <button
        type="button"
        onClick={() => onOpen(group.title)}
        aria-label={count ? countTitle(group.title, count) : undefined}
        data-active={active}
        className={menuButtonClass}
      >
        <Icon aria-hidden />
        <span className="min-w-0 flex-1 truncate">{group.title}</span>
        <NavBadge count={count} />
        <ChevronRight aria-hidden className={cn("size-4 shrink-0 opacity-60", !count && "ml-auto")} />
      </button>
    </li>
  );
}

/**
 * The drilled sidebar: a back button and the group's title on top, then only that
 * group's pages. Anything else the group owns (the connection trees, the API
 * collections) renders below it as `children`.
 */
function NavDrillPanel({
  group,
  pathname,
  onBack,
  countFor,
  children,
}: {
  group: NavGroup;
  pathname: string;
  onBack: () => void;
  countFor?: (href: string) => NavCount | null;
  children?: ReactNode;
}) {
  // same rows as the main list's open groups: icon + label
  return (
    <>
      <div className="relative flex w-full min-w-0 flex-col p-2">
        <div className="mb-1 flex h-8 items-center gap-1.5">
          <button
            type="button"
            onClick={onBack}
            title="Back to menu"
            aria-label="Back to menu"
            className="inline-flex size-7 shrink-0 items-center justify-center rounded-md text-muted-foreground outline-none hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring [&_svg]:size-4"
          >
            <ArrowLeft aria-hidden />
          </button>
          <span className="truncate text-sm font-medium text-foreground">{group.title}</span>
        </div>
        <ul className="flex w-full min-w-0 flex-col gap-px">
          {group.items.map((item) => {
            const count = countFor?.(item.href);
            return (
              <li key={item.href} className="relative">
                <Link
                  href={item.href}
                  title={countTitle(item.label, count)}
                  data-active={isNavActive(pathname, item)}
                  className={menuButtonClass}
                >
                  <item.icon aria-hidden />
                  <span className="min-w-0 flex-1 truncate">{item.label}</span>
                  <NavBadge count={count} />
                </Link>
              </li>
            );
          })}
        </ul>
      </div>
      {children}
    </>
  );
}

/**
 * A group orb. Clicking it expands the group as a flyout beside the rail — the
 * rail has no room for labels, and a hover tooltip cannot hold a list. The
 * trigger keeps its own open state (`data-popup-open`) separate from the routed
 * one, so "what I am pointing at" never gets confused with "where I am".
 */
function NavIconMenu({ group, pathname, count }: { group: NavGroup; pathname: string; count?: NavCount | null }) {
  const Icon = group.icon;
  const active = group.items.some((item) => isNavActive(pathname, item));
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={
          <button
            type="button"
            title={countTitle(group.title, count)}
            aria-label={countTitle(group.title, count)}
            data-active={active}
            className={menuButtonClass}
          />
        }
      >
        <Icon aria-hidden />
        <NavBadge count={count} />
      </DropdownMenuTrigger>
      <DropdownMenuContent side="right" align="start" sideOffset={12} className="app-type w-56 p-1.5">
        <DropdownMenuLabel className="flex items-center gap-2 px-2 pb-1.5 text-xs font-medium text-muted-foreground">
          {group.title}
        </DropdownMenuLabel>
        <div className="mx-2 mb-1 h-px bg-border" />
        {group.items.map((item) => {
          const itemActive = isNavActive(pathname, item);
          return (
            <DropdownMenuItem
              key={item.href}
              className={cn(
                "cursor-pointer gap-2 rounded-md px-2 py-1.5 text-sm",
                itemActive && "bg-accent font-medium text-foreground",
              )}
              render={<Link href={item.href} />}
            >
              <span className="truncate">{item.label}</span>
              {itemActive ? <Check aria-hidden className="ml-auto size-3.5" /> : null}
            </DropdownMenuItem>
          );
        })}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/** Objects whose detail pages are navigated from the sidebar; first match wins. */
const ENTITY_NAVS: EntityNavDescriptor[] = [APP_NAV, NODE_NAV, CLUSTER_NAV, ZONE_NAV];

export function entityForPath(pathname: string): { nav: EntityNavDescriptor; id: string } | null {
  for (const nav of ENTITY_NAVS) {
    const id = nav.idFromPath(pathname);
    if (id) return { nav, id };
  }
  return null;
}

/**
 * The open object's groups on the collapsed rail, one flyout each, under a rule.
 * Its own component so the search-param read (query-mode views) stays inside a
 * Suspense boundary.
 */
function EntityRail({ nav, id, pathname }: { nav: EntityNavDescriptor; id: string; pathname: string }) {
  const search = useSearchParams();
  const groups = nav.useRailGroups(id, search);
  return (
    <>
      <li aria-hidden className="mx-2 my-1 h-px bg-border" />
      {groups.map((group) => (
        <li key={`entity-${group.title}`} className="relative">
          <NavIconMenu group={group} pathname={pathname} />
        </li>
      ))}
    </>
  );
}

// ─── Sidebar ──────────────────────────────────────────────────────────────

export function Sidebar({ variant = "desktop" }: { variant?: "desktop" | "mobile" }) {
  const pathname = usePathname();
  const router = useRouter();
  const isMobile = variant === "mobile";
  // The full sidebar is the default; the 48px rail is opt-in via the edge
  // handle and remembered per browser. The mobile drawer is always full — it is
  // already a deliberate open, and a rail inside a drawer would be two steps.
  // The shell only mounts after the session resolves, never on the server, so
  // reading storage in the initializer cannot mismatch hydration.
  const [railCollapsed, setRailCollapsed] = useState(() => {
    try {
      return localStorage.getItem("ibrahim.sidebar") === "collapsed";
    } catch {
      return false;
    }
  });
  const setIsCollapsed = (next: boolean | ((c: boolean) => boolean)) =>
    setRailCollapsed((c) => {
      const v = typeof next === "function" ? next(c) : next;
      try {
        localStorage.setItem("ibrahim.sidebar", v ? "collapsed" : "expanded");
      } catch {}
      return v;
    });
  const isCollapsed = !isMobile && railCollapsed;
  const setMobileNavOpen = useLayoutStore((s) => s.setMobileNavOpen);
  // Gated nav (Cloudflare appears only when connected) — one array, both layouts.
  const navSections = useNavSections();
  const routeVisible = useRouteVisible();
  // What is waiting on somebody, counted on the rows that hold it (was the
  // topbar bell): firing alerts on Alerts; open cases and open incidents on
  // Support and on its Cases / Incidents rows. The list routes carry no total,
  // so past one page a count reads "99+".
  const firing = useAlerts({ status: "active", limit: 100 });
  const openTickets = useSupportCases({ open: true, type: "ticket", limit: 100 });
  const openIncidents = useSupportCases({ open: true, type: "incident", limit: 100 });
  const pageCount = (d: { items: unknown[]; nextCursor: string | null } | undefined, href: string) =>
    d && routeVisible(href) ? { n: d.items.length, more: d.nextCursor != null || d.items.length >= 100 } : { n: 0, more: false };
  const makeCount = (c: { n: number; more: boolean }, tone: NavCount["tone"], noun: string): NavCount | null =>
    c.n > 0 ? { label: c.more ? "99+" : String(c.n), tone, noun } : null;
  const alertsC = pageCount(firing.data, "/alerts");
  const ticketsC = pageCount(openTickets.data, "/support/cases");
  const incidentsC = pageCount(openIncidents.data, "/incidents");
  const countFor = (href: string): NavCount | null =>
    href === "/alerts"
      ? makeCount(alertsC, "error", "firing")
      : href === "/support/cases"
        ? makeCount(ticketsC, "info", "open")
        : href === "/incidents"
          ? makeCount(incidentsC, "warn", "open")
          : null;
  // the Support row sums both; an open incident makes it a warning
  const supportCount = makeCount(
    { n: ticketsC.n + incidentsC.n, more: ticketsC.more || incidentsC.more },
    incidentsC.n > 0 ? "warn" : "info",
    "open",
  );
  const groupCount = (title: string) => (title === "Support" ? supportCount : null);
  const navGroups = useMemo(() => [...navSections, DATA_GROUP, API_GROUP], [navSections]);
  // Groups reached from a row inside an inline group (Infrastructure → Kubernetes ›)
  const drillTargets = useMemo(
    () => new Set(navSections.flatMap((g) => g.items.flatMap((i) => (i.drill ? [i.drill] : [])))),
    [navSections],
  );

  // Drill-down: `drill` names the group the sidebar is showing, null = the root
  // list. It follows the route — landing on a page (from the tree, ⌘K or a link)
  // opens that page's group, the dashboard returns to the root — and Back only
  // changes what is shown, never where you are.
  const [drill, setDrill] = useState<string | null>(() => activeGroupTitle(navGroups, pathname));
  const [drillPath, setDrillPath] = useState(pathname);
  if (pathname !== drillPath) {
    setDrillPath(pathname);
    setDrill(activeGroupTitle(navGroups, pathname));
  }
  const drillGroup = isCollapsed ? undefined : navGroups.find((g) => g.title === drill);
  // Inside one object (an app, a node, a cluster, a zone) its section's drill
  // shows that object's own pages instead of the section's list — the object's
  // navigation lives here, not as a tab row on its page (components/layout/EntityNav).
  const entity = entityForPath(pathname);
  const showEntityPanel = !!entity && !isCollapsed && drill === entity.nav.section;

  // ES / SQL expand state — type headers start open so the connections are
  // visible; individual connections stay closed until opened, so nothing is
  // introspected on first paint
  const [expandedTypes, setExpandedTypes] = useState<Record<string, boolean>>({
    Elasticsearch: true,
    SQL: true,
    MongoDB: true,
  });
  const [expandedSources, setExpandedSources] = useState<Record<string, boolean>>({});
  const [expandedIndices, setExpandedIndices] = useState<Record<string, boolean>>({});
  // SQL databases, keyed "<sourceId>:<dbName>" so same db name on two connections stays independent
  const [expandedDatabases, setExpandedDatabases] = useState<Record<string, boolean>>({});

  const [expandedCollections, setExpandedCollections] = useState<Record<string, boolean>>({ "col-core-api": true });
  const [expandedFolders, setExpandedFolders] = useState<Record<string, boolean>>({});


  const {
    selectedSource, selectedIndex, setSelection, selectedApiRequest, setApiRequest,
  } = useLayoutStore();

  // Connections come from the API; tree contents (indices/schemas) are fetched
  // lazily per source when its node is expanded (see EsSourceNode/SqlSourceNode).
  const { data: sourcesPage } = useDataSources();
  const sources = useMemo(() => sourcesPage?.items ?? [], [sourcesPage]);
  const esSources = sources.filter((ds) => ds.type === "elasticsearch");
  const sqlSources = sources.filter((ds) => isSqlSourceType(ds.type));
  const mongoSources = sources.filter((ds) => ds.type === "mongodb");

  // ⌘K: every page the sidebar can reach, then every connection.
  const searchEntries = useMemo<SearchEntry[]>(() => {
    const pages: SearchEntry[] = [
      { id: "p-dashboard", group: "Pages", label: DASHBOARD_NAV.label, href: DASHBOARD_NAV.href, icon: DASHBOARD_NAV.icon },
      ...[...navSections, DATA_GROUP, API_GROUP].flatMap((g) =>
        g.items.filter((item) => !item.drill && routeVisible(item.href)).map((item) => ({
          id: `p-${g.title}-${item.href}`,
          group: "Pages",
          label: item.label,
          hint: g.title,
          href: item.href,
          icon: item.icon,
        })),
      ),
      { id: "p-settings", group: "Pages", label: SETTINGS_NAV.label, href: SETTINGS_NAV.href, icon: SETTINGS_NAV.icon },
    ];
    // Each connection lands where its tree row does: ES on its overview, SQL and
    // Mongo on Discover with the connection selected.
    // A pick also opens the Data Sources view with that connection's tree row
    // expanded — the route may not change (already on /sql/discover), so the
    // drill cannot wait for it.
    const reveal = (ds: Source, type: string) => {
      setDrill(DATA_GROUP.title);
      setExpandedTypes((prev) => ({ ...prev, [type]: true }));
      setExpandedSources((prev) => ({ ...prev, [ds.id]: true }));
    };
    const conns: SearchEntry[] = sources.flatMap((ds): SearchEntry[] => {
      const base = { id: `c-${ds.id}`, group: "Connections", label: ds.name, hint: ds.type, icon: Database };
      if (ds.type === "elasticsearch")
        return [{ ...base, href: `/elasticsearch/connections/${ds.id}`, onSelect: () => reveal(ds, "Elasticsearch") }];
      if (isSqlSourceType(ds.type))
        return [{ ...base, href: "/sql/discover", onSelect: () => { setSelection(ds.id, ds.type); reveal(ds, "SQL"); } }];
      if (ds.type === "mongodb")
        return [{ ...base, href: "/mongo/discover", onSelect: () => { setSelection(ds.id, "mongodb"); reveal(ds, "MongoDB"); } }];
      return [{ ...base, href: "/data-sources", onSelect: () => setDrill(DATA_GROUP.title) }];
    });
    return [...pages, ...conns];
  }, [navSections, sources, setSelection, routeVisible]);

  // API collections come from the backend; UI tree is mapped from the DTOs.
  const { data: collectionsPage } = useApiCollections();
  const rawCollections: ApiCollectionDto[] = collectionsPage?.items ?? [];
  const collections: ApiCollection[] = apiCollectionsToUi(rawCollections);
  const createColM = useCreateApiCollection();
  const putItemsM = usePutCollectionItems();
  const importM = useImportCollection();
  const renameColM = useRenameApiCollection();
  const deleteColM = useDeleteApiCollection();
  const shareColM = useShareCollection();

  // Collection rename / share dialog
  const [collectionAction, setCollectionAction] = useState<null | { mode: "rename" | "share"; id: string; name: string }>(null);

  // API "add new" dialog + postman import
  const [addDialog, setAddDialog] = useState<null | "collection" | "folder" | "request">(null);
  const postmanInputRef = useRef<HTMLInputElement>(null);

  const handlePostmanFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    file.text().then((text) => {
      let json: Record<string, unknown>;
      try {
        json = JSON.parse(text);
      } catch {
        window.alert("Could not parse file — expected a Postman collection (v2.x) JSON export.");
        return;
      }
      importM.mutate(json, {
        onSuccess: (col) => {
          setExpandedCollections((prev) => ({ ...prev, [col.id]: true }));
        },
        onError: (err) => toast.error(err instanceof Error ? err.message : "Import failed"),
      });
    });
  };

  const toggleType = (type: string) =>
    setExpandedTypes((prev) => ({ ...prev, [type]: !prev[type] }));
  const toggleSource = (id: string) =>
    setExpandedSources((prev) => ({ ...prev, [id]: !prev[id] }));
  const toggleIndex = (name: string) =>
    setExpandedIndices((prev) => ({ ...prev, [name]: !prev[name] }));
  const toggleDatabase = (key: string) =>
    setExpandedDatabases((prev) => ({ ...prev, [key]: !prev[key] }));
  const toggleCollection = (id: string) =>
    setExpandedCollections((prev) => ({ ...prev, [id]: !prev[id] }));
  const toggleFolder = (id: string) =>
    setExpandedFolders((prev) => ({ ...prev, [id]: !prev[id] }));

  // ⌘/Ctrl+B toggles the rail, the usual editor shortcut. Skipped inside a text
  // field so it never steals bold from an editor.
  useEffect(() => {
    if (isMobile) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key.toLowerCase() !== "b" || !(e.metaKey || e.ctrlKey) || e.shiftKey || e.altKey) return;
      const t = e.target as HTMLElement | null;
      if (t?.closest("input, textarea, select, [contenteditable=''], [contenteditable='true'], .monaco-editor")) return;
      e.preventDefault();
      setIsCollapsed((c) => !c);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [isMobile]);

  // The drawer covers the page it navigates, so any navigation closes it —
  // a route change, or a tree pick that only changes the selection.
  const openedAt = useRef({ pathname, selectedSource, selectedIndex, selectedApiRequest });
  useEffect(() => {
    if (!isMobile) return;
    const o = openedAt.current;
    if (
      o.pathname !== pathname ||
      o.selectedSource !== selectedSource ||
      o.selectedIndex !== selectedIndex ||
      o.selectedApiRequest !== selectedApiRequest
    ) {
      setMobileNavOpen(false);
    }
  }, [isMobile, pathname, selectedSource, selectedIndex, selectedApiRequest, setMobileNavOpen]);

  const handleRequestClick = (req: ApiRequest) => {
    setApiRequest(req);
    router.push(req.source === "sql" ? "/api/mock" : "/api/request");
  };

  // ─── The Tempo sidebar (STYLING.md §3.1) ──────────────────────────────
  // One tree for both widths: `data-state` on the root drives every collapsed
  // style through `group-data-[state=collapsed]/sb:`, so the 180px → 48px
  // change animates instead of swapping layouts.

  // Connection browsers — pick an index, a table or a collection. Shown inside the
  // Data Sources drill view.
  const connectionsSection = (
            <SidebarGroupSection label="Connections">
              <div className="space-y-1">
                      {/* Elasticsearch */}
                      <div className="space-y-1">
                        <div
                          className="rail-label flex h-8 cursor-pointer items-center justify-between rounded-md px-2 font-medium text-foreground hover:bg-accent"
                          onClick={() => toggleType("Elasticsearch")}
                        >
                          <div className="flex items-center gap-2">
                            <Database className="size-4 shrink-0 text-muted-foreground" />
                            Elasticsearch
                          </div>
                          {expandedTypes["Elasticsearch"] ? (
                            <ChevronDown className="size-4 shrink-0 opacity-60" />
                          ) : (
                            <ChevronRight className="size-4 shrink-0 opacity-60" />
                          )}
                        </div>

                        {expandedTypes["Elasticsearch"] && (
                          <div className="space-y-0.5">
                            {esSources.map((source) => (
                                <EsSourceNode
                                  key={source.id}
                                  source={source}
                                  expanded={!!expandedSources[source.id]}
                                  selectedSource={selectedSource}
                                  selectedIndex={selectedIndex}
                                  expandedIndices={expandedIndices}
                                  onToggleSource={toggleSource}
                                  onToggleIndex={toggleIndex}
                                  onSelect={setSelection}
                                  router={router}
                                />
                              ))}
                          </div>
                        )}
                      </div>

                      {/* SQL — per-connection tree: connection → database → tables */}
                      <div className="space-y-1">
                        <div
                          className="rail-label flex h-8 cursor-pointer items-center justify-between rounded-md px-2 font-medium text-foreground hover:bg-accent"
                          onClick={() => toggleType("SQL")}
                        >
                          <div className="flex items-center gap-2">
                            <Database className="size-4 shrink-0 text-muted-foreground" />
                            SQL
                          </div>
                          {expandedTypes["SQL"] ? (
                            <ChevronDown className="size-4 shrink-0 opacity-60" />
                          ) : (
                            <ChevronRight className="size-4 shrink-0 opacity-60" />
                          )}
                        </div>

                        {expandedTypes["SQL"] && (
                          <div className="space-y-0.5">
                            {sqlSources.map((source) => (
                                <SqlSourceNode
                                  key={source.id}
                                  source={source}
                                  expanded={!!expandedSources[source.id]}
                                  selectedSource={selectedSource}
                                  selectedIndex={selectedIndex}
                                  expandedDatabases={expandedDatabases}
                                  onToggleSource={toggleSource}
                                  onToggleDatabase={toggleDatabase}
                                  onSelect={setSelection}
                                  router={router}
                                />
                              ))}
                          </div>
                        )}
                      </div>

                      {/* MongoDB — per-connection tree: connection → collections */}
                      <div className="space-y-1">
                        <div
                          className="rail-label flex h-8 cursor-pointer items-center justify-between rounded-md px-2 font-medium text-foreground hover:bg-accent"
                          onClick={() => toggleType("MongoDB")}
                        >
                          <div className="flex items-center gap-2">
                            <Database className="size-4 shrink-0 text-muted-foreground" />
                            MongoDB
                          </div>
                          {expandedTypes["MongoDB"] ? (
                            <ChevronDown className="size-4 shrink-0 opacity-60" />
                          ) : (
                            <ChevronRight className="size-4 shrink-0 opacity-60" />
                          )}
                        </div>

                        {expandedTypes["MongoDB"] && (
                          <div className="space-y-0.5">
                            {mongoSources.map((source) => (
                                <MongoSourceNode
                                  key={source.id}
                                  source={source}
                                  expanded={!!expandedSources[source.id]}
                                  selectedSource={selectedSource}
                                  selectedIndex={selectedIndex}
                                  onToggleSource={toggleSource}
                                  onSelect={setSelection}
                                  router={router}
                                />
                              ))}
                          </div>
                        )}
                      </div>
              </div>
            </SidebarGroupSection>
  );

  // API collections — the request tree, with its own "+" menu. Shown inside the API
  // drill view.
  const collectionsSection = (
            <SidebarGroupSection
              label="API collections"
              action={
                          <span
                            className="flex size-6 items-center justify-center"
                            onClick={(e) => e.stopPropagation()}
                          >
                            <input
                              ref={postmanInputRef}
                              type="file"
                              accept=".json,application/json"
                              className="hidden"
                              onChange={handlePostmanFile}
                            />
                            <DropdownMenu>
                              <DropdownMenuTrigger
                                render={
                                  <Button
                                    variant="ghost"
                                    size="icon"
                                    className="size-6 rounded-md p-0 text-muted-foreground hover:bg-accent hover:text-foreground"
                                  />
                                }
                              >
                                <Plus className="h-3.5 w-3.5" />
                              </DropdownMenuTrigger>
                            <DropdownMenuContent align="start" className="w-56">
                              <DropdownMenuItem className="rail-label cursor-pointer" onClick={() => setAddDialog("collection")}>
                                <Layers className="h-3.5 w-3.5" />
                                New Collection
                              </DropdownMenuItem>
                              <DropdownMenuItem className="rail-label cursor-pointer" onClick={() => setAddDialog("folder")}>
                                <FolderPlus className="h-3.5 w-3.5" />
                                New Folder
                              </DropdownMenuItem>
                              <DropdownMenuItem className="rail-label cursor-pointer" onClick={() => setAddDialog("request")}>
                                <FilePlus2 className="h-3.5 w-3.5" />
                                New API Request
                              </DropdownMenuItem>
                              <DropdownMenuSeparator />
                              <DropdownMenuItem
                                className="rail-label cursor-pointer"
                                onClick={() => {
                                  setApiRequest(null);
                                  router.push("/api/mock?new=sql");
                                }}
                              >
                                <DatabaseZap className="h-3.5 w-3.5" />
                                New SQL API (from data source)
                              </DropdownMenuItem>
                              <DropdownMenuSeparator />
                              <DropdownMenuItem
                                className="rail-label cursor-pointer"
                                onClick={() => postmanInputRef.current?.click()}
                              >
                                <Upload className="h-3.5 w-3.5" />
                                Import Postman Collection
                              </DropdownMenuItem>
                            </DropdownMenuContent>
                          </DropdownMenu>
                          </span>
              }
            >
              <div className="space-y-0.5">
                          {collections.map((collection) => (
                            <div key={collection.id}>
                              {/* Collection row */}
                              <div
                                className="group flex items-center gap-2 px-2 py-1.5 rounded-md cursor-pointer rail-label hover:bg-accent text-muted-foreground hover:text-accent-foreground"
                                onClick={() => toggleCollection(collection.id)}
                              >
                                {expandedCollections[collection.id] ? (
                                  <ChevronDown className="h-3.5 w-3.5 shrink-0" />
                                ) : (
                                  <ChevronRight className="h-3.5 w-3.5 shrink-0" />
                                )}
                                <Layers className="h-3.5 w-3.5 shrink-0 text-primary/70" />
                                <span className="truncate font-medium flex-1">{collection.name}</span>
                                <span onClick={(e) => e.stopPropagation()}>
                                  <DropdownMenu>
                                    <DropdownMenuTrigger
                                      render={
                                        <Button variant="ghost" size="icon" className="h-5 w-5 opacity-0 group-hover:opacity-100 text-muted-foreground hover:text-foreground" />
                                      }
                                    >
                                      <MoreHorizontal className="h-3.5 w-3.5" />
                                    </DropdownMenuTrigger>
                                    <DropdownMenuContent align="end" className="w-44">
                                      <DropdownMenuItem className="rail-label cursor-pointer" onClick={() => setCollectionAction({ mode: "rename", id: collection.id, name: collection.name })}>
                                        <Pencil className="h-3.5 w-3.5" />
                                        Rename
                                      </DropdownMenuItem>
                                      <DropdownMenuItem className="rail-label cursor-pointer" onClick={() => setCollectionAction({ mode: "share", id: collection.id, name: collection.name })}>
                                        <Share2 className="h-3.5 w-3.5" />
                                        Share
                                      </DropdownMenuItem>
                                      <DropdownMenuSeparator />
                                      <DropdownMenuItem
                                        className="rail-label cursor-pointer text-destructive"
                                        onClick={async () => {
                                          const ok = await confirmAction({
                                            title: `Delete the collection "${collection.name}"?`,
                                            description: "Every request saved in it is deleted with it. This cannot be undone.",
                                            confirmLabel: "Delete collection",
                                            tone: "danger",
                                          });
                                          if (!ok) return;
                                          deleteColM.mutate(collection.id, {
                                            onError: (err) => toast.error(err instanceof Error ? err.message : "Failed to delete"),
                                          });
                                        }}
                                      >
                                        <Trash2 className="h-3.5 w-3.5" />
                                        Delete
                                      </DropdownMenuItem>
                                    </DropdownMenuContent>
                                  </DropdownMenu>
                                </span>
                              </div>

                              {expandedCollections[collection.id] && (
                                <div className={TREE_NEST}>
                                  {collection.items.map((item) => {
                                    if (item.type === "folder") {
                                      const folder = item as ApiFolder;
                                      const isOpen = !!expandedFolders[folder.id];
                                      return (
                                        <div key={folder.id}>
                                          {/* Folder row */}
                                          <div
                                            className="flex items-center gap-2 px-2 py-1.5 rounded-md cursor-pointer rail-mono hover:bg-accent text-muted-foreground hover:text-accent-foreground"
                                            onClick={() => toggleFolder(folder.id)}
                                          >
                                            {isOpen ? (
                                              <FolderOpen className="h-3.5 w-3.5 shrink-0 text-warn/70" />
                                            ) : (
                                              <Folder className="h-3.5 w-3.5 shrink-0 text-warn/70" />
                                            )}
                                            <span className="truncate">{folder.name}</span>
                                            {isOpen ? (
                                              <ChevronDown className="h-3 w-3 shrink-0 ml-auto" />
                                            ) : (
                                              <ChevronRight className="h-3 w-3 shrink-0 ml-auto" />
                                            )}
                                          </div>
                                          {isOpen && (
                                            <div className={TREE_NEST}>
                                              {folder.requests.map((req) => (
                                                <RequestRow
                                                  key={req.id}
                                                  req={req}
                                                  isActive={selectedApiRequest?.id === req.id}
                                                  onClick={() => handleRequestClick(req)}
                                                />
                                              ))}
                                            </div>
                                          )}
                                        </div>
                                      );
                                    }
                                    // Direct request in collection (no folder)
                                    const req = item as ApiRequest;
                                    return (
                                      <RequestRow
                                        key={req.id}
                                        req={req}
                                        isActive={selectedApiRequest?.id === req.id}
                                        onClick={() => handleRequestClick(req)}
                                      />
                                    );
                                  })}
                                </div>
                              )}
                            </div>
                          ))}
              </div>
            </SidebarGroupSection>
  );

  const state = isCollapsed ? "collapsed" : "expanded";

  return (
    <>
      <div
        data-state={state}
        className={cn(
          "group/sb app-rail app-type flex h-full shrink-0 flex-col overflow-hidden transition-[width] duration-200 ease-linear",
          isMobile && "w-full",
        )}
        style={isMobile ? undefined : { width: isCollapsed ? SIDEBAR_RAIL_WIDTH : SIDEBAR_WIDTH }}
      >
        {/* Header — logo + name, the alerts bell (and close, in the drawer). */}
        <div className="flex flex-row items-center justify-between gap-2 p-2 group-data-[state=collapsed]/sb:flex-col group-data-[state=collapsed]/sb:items-start">
          <Link href="/" className="inline-flex min-h-10 items-center gap-2 px-0.5">
            <Image
              src="/brand/ibrahim-mark-dark.svg"
              alt="Ibrahim"
              width={28}
              height={28}
              priority
              className="size-7 shrink-0"
            />
            <span className="text-sm font-medium text-foreground group-data-[state=collapsed]/sb:hidden">Ibrahim</span>
          </Link>
          <div className="inline-flex items-center gap-0.5 group-data-[state=collapsed]/sb:mx-auto group-data-[state=collapsed]/sb:flex-col">
            {!isMobile && (
              <button
                type="button"
                title={isCollapsed ? "Expand sidebar (⌘B)" : "Collapse sidebar (⌘B)"}
                aria-label={isCollapsed ? "Expand sidebar" : "Collapse sidebar"}
                onClick={() => setIsCollapsed((c) => !c)}
                className="inline-flex size-7 items-center justify-center rounded-md text-foreground/90 hover:bg-border-strong [&_svg]:size-4"
              >
                {isCollapsed ? <PanelLeftOpen aria-hidden /> : <PanelLeftClose aria-hidden />}
              </button>
            )}
            {isMobile && (
              <button
                type="button"
                title="Close menu"
                aria-label="Close menu"
                onClick={() => setMobileNavOpen(false)}
                className="inline-flex size-7 items-center justify-center rounded-md text-foreground/90 hover:bg-border-strong [&_svg]:size-4"
              >
                <X aria-hidden />
              </button>
            )}
          </div>
        </div>

        {/* Content — scrolls; the quota card pins to the bottom of it. */}
        <div className="flex min-h-0 flex-1 flex-col overflow-auto [scrollbar-width:none] group-data-[state=collapsed]/sb:overflow-hidden [&::-webkit-scrollbar]:hidden">
          <div className="px-2 py-2">
            <SidebarSearch entries={searchEntries} />
          </div>

          <nav aria-label="Main" className="flex flex-col">
            {showEntityPanel && entity ? (
              <Suspense>
                <entity.nav.Panel id={entity.id} pathname={pathname} />
              </Suspense>
            ) : drillGroup ? (
              <NavDrillPanel
                group={{ ...drillGroup, items: drillGroup.items.filter((i) => routeVisible(i.href)) }}
                pathname={pathname}
                onBack={() => setDrill(null)}
                countFor={countFor}
              >
                {drillGroup === DATA_GROUP && connectionsSection}
                {drillGroup === API_GROUP && collectionsSection}
              </NavDrillPanel>
            ) : (
            <div className="relative flex w-full min-w-0 flex-col p-2">
              {/* Platform: the dashboard and every one-page section, as plain links. */}
              <div className={cn(groupLabelClass, "group-data-[state=collapsed]/sb:hidden")}>Platform</div>
              <ul className="flex w-full min-w-0 flex-col gap-px">
                {[DASHBOARD_NAV, ...navSections.filter((s) => s.items.length === 1).map((s) => s.items[0])].map(
                  (item) => {
                    const count = countFor(item.href);
                    return (
                      <li key={item.href} className="relative">
                        <Link
                          href={item.href}
                          title={countTitle(item.label, count)}
                          data-active={isNavActive(pathname, item)}
                          className={menuButtonClass}
                        >
                          <item.icon aria-hidden />
                          <span className="min-w-0 flex-1 truncate">{item.label}</span>
                          <NavBadge count={count} />
                        </Link>
                      </li>
                    );
                  },
                )}
              </ul>

              {/* Short groups stay open: a heading and its pages. On the rail, one flyout each. */}
              {navSections
                .filter((s) => s.inline && s.items.length > 1)
                .map((section) => (
                  <div key={section.title} className="mt-2 group-data-[state=collapsed]/sb:mt-0">
                    <div className={cn(groupLabelClass, "group-data-[state=collapsed]/sb:hidden")}>
                      {section.title}
                    </div>
                    <ul className="flex w-full min-w-0 flex-col gap-px">
                      {isCollapsed ? (
                        <NavGroupRow group={section} pathname={pathname} collapsed onOpen={setDrill} />
                      ) : (
                        section.items.map((item) => {
                          const sub = item.drill ? navSections.find((g) => g.title === item.drill) : undefined;
                          if (sub) {
                            return (
                              <NavGroupRow
                                key={item.href}
                                group={{ ...sub, title: item.label, icon: item.icon }}
                                pathname={pathname}
                                collapsed={false}
                                onOpen={() => setDrill(sub.title)}
                              />
                            );
                          }
                          return (
                          <li key={item.href} className="relative">
                            <Link
                              href={item.href}
                              title={item.label}
                              data-active={isNavActive(pathname, item)}
                              className={menuButtonClass}
                            >
                              <item.icon aria-hidden />
                              <span>{item.label}</span>
                            </Link>
                          </li>
                          );
                        })
                      )}
                    </ul>
                  </div>
                ))}

              {/* Long groups and the two trees drill into their own panel. */}
              <div className={cn(groupLabelClass, "mt-2 group-data-[state=collapsed]/sb:hidden")}>More</div>
              <ul className="flex w-full min-w-0 flex-col gap-px">
                {navSections
                  .filter((s) => !s.inline && s.items.length > 1 && !drillTargets.has(s.title))
                  .map((section) => (
                    <NavGroupRow
                      key={section.title}
                      group={section}
                      pathname={pathname}
                      collapsed={isCollapsed}
                      onOpen={setDrill}
                      count={groupCount(section.title)}
                    />
                  ))}
                {DATA_GROUP.items.some((i) => routeVisible(i.href)) && (
                  <NavGroupRow group={DATA_GROUP} pathname={pathname} collapsed={isCollapsed} onOpen={setDrill} />
                )}
                {API_GROUP.items.some((i) => routeVisible(i.href) && moduleForPath(i.href)) && (
                  <NavGroupRow group={API_GROUP} pathname={pathname} collapsed={isCollapsed} onOpen={setDrill} />
                )}
                {isCollapsed && entity && (
                  <Suspense>
                    <EntityRail nav={entity.nav} id={entity.id} pathname={pathname} />
                  </Suspense>
                )}
              </ul>
            </div>
            )}
          </nav>

          {/* Ingest quota card — hidden for now; uncomment (and its import) to bring it back.
          <div className="mt-auto">
            <IngestUsageCard />
          </div> */}
        </div>

        {/* Footer — settings · theme · sign out, one click each. */}
        <div className="border-t border-border p-2">
          <SidebarAccountBar />
        </div>

      {/* Add collection / folder / request dialog */}
      {addDialog && (
        <ApiAddDialog
          key={addDialog}
          mode={addDialog}
          collections={collections}
          onClose={() => setAddDialog(null)}
          onCreateCollection={(name) => {
            createColM.mutate(
              { name },
              {
                onSuccess: (col) => {
                          setExpandedCollections((p) => ({ ...p, [col.id]: true }));
                },
                onError: (err) => toast.error(err instanceof Error ? err.message : "Failed to create collection"),
              },
            );
          }}
          onCreateFolder={(collectionId, name) => {
            const col = rawCollections.find((c) => c.id === collectionId);
            if (!col) return;
            const id = `fld-${crypto.randomUUID().slice(0, 8)}`;
            const items = appendItem(col.items, null, newFolderItem(id, name));
            putItemsM.mutate(
              { id: collectionId, items },
              {
                onSuccess: () => {
                          setExpandedCollections((p) => ({ ...p, [collectionId]: true }));
                  setExpandedFolders((p) => ({ ...p, [id]: true }));
                },
                onError: (err) => toast.error(err instanceof Error ? err.message : "Failed to create folder"),
              },
            );
          }}
          onCreateRequest={(collectionId, folderId, name, method) => {
            const col = rawCollections.find((c) => c.id === collectionId);
            if (!col) return;
            const id = `req-${crypto.randomUUID().slice(0, 8)}`;
            const item = newHttpItem(id, name, method);
            const items = appendItem(col.items, folderId, item);
            putItemsM.mutate(
              { id: collectionId, items },
              {
                onSuccess: () => {
                          setExpandedCollections((p) => ({ ...p, [collectionId]: true }));
                  if (folderId) setExpandedFolders((p) => ({ ...p, [folderId]: true }));
                  setApiRequest(apiItemToRequest(item));
                  router.push("/api/request");
                },
                onError: (err) => toast.error(err instanceof Error ? err.message : "Failed to create request"),
              },
            );
          }}
        />
      )}

      {/* Rename / share collection dialog */}
      {collectionAction && (
        <CollectionActionDialog
          key={collectionAction.id + collectionAction.mode}
          action={collectionAction}
          onClose={() => setCollectionAction(null)}
          onRename={(id, name) =>
            renameColM.mutate(
              { id, name },
              { onError: (err) => toast.error(err instanceof Error ? err.message : "Failed to rename") },
            )
          }
          onShare={(id, email, access) =>
            shareColM.mutate(
              { id, email, access },
              {
                onSuccess: () => toast.success(email ? `Shared with ${email}` : "Share link created"),
                onError: (err) => toast.error(err instanceof Error ? err.message : "Failed to share"),
              },
            )
          }
        />
      )}
      </div>

      {!isMobile && <SidebarEdgeHandle expanded={!isCollapsed} onToggle={() => setIsCollapsed((c) => !c)} />}
    </>
  );
}

// ─── Collection rename / share dialog ────────────────────────────────────────

function CollectionActionDialog({
  action,
  onClose,
  onRename,
  onShare,
}: {
  action: { mode: "rename" | "share"; id: string; name: string };
  onClose: () => void;
  onRename: (id: string, name: string) => void;
  onShare: (id: string, email: string | undefined, access: "view" | "edit") => void;
}) {
  const [name, setName] = useState(action.name);
  const [email, setEmail] = useState("");
  const [access, setAccess] = useState<"view" | "edit">("view");

  const submit = () => {
    if (action.mode === "rename") {
      if (name.trim()) onRename(action.id, name.trim());
    } else {
      onShare(action.id, email.trim() || undefined, access);
    }
    onClose();
  };

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{action.mode === "rename" ? "Rename collection" : `Share "${action.name}"`}</DialogTitle>
        </DialogHeader>

        {action.mode === "rename" ? (
          <div className="space-y-1.5">
            <span className="text-xs text-muted-foreground">Name</span>
            <Input
              autoFocus
              value={name}
              onChange={(e) => setName(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && submit()}
              className="h-8 text-xs"
            />
          </div>
        ) : (
          <div className="space-y-3">
            <div className="space-y-1.5">
              <span className="text-xs text-muted-foreground">Invite by email (leave blank to create a shareable link)</span>
              <Input
                autoFocus
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                onKeyDown={(e) => e.key === "Enter" && submit()}
                placeholder="teammate@company.com"
                className="h-8 text-xs"
              />
            </div>
            <div className="space-y-1.5">
              <span className="text-xs text-muted-foreground">Access</span>
              <Select value={access} onValueChange={(v) => setAccess((v as "view" | "edit") ?? "view")}>
                <SelectTrigger className="h-8 text-xs w-full"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="view" className="text-xs">Can view</SelectItem>
                  <SelectItem value="edit" className="text-xs">Can edit</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>
        )}

        <DialogFooter>
          <Button variant="outline" size="sm" onClick={onClose}>Cancel</Button>
          <Button size="sm" onClick={submit}>{action.mode === "rename" ? "Save" : "Share"}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// ─── Add dialog ────────────────────────────────────────────────────────────

const DIALOG_TITLE: Record<"collection" | "folder" | "request", string> = {
  collection: "New Collection",
  folder: "New Folder",
  request: "New API Request",
};

function ApiAddDialog({
  mode,
  collections,
  onClose,
  onCreateCollection,
  onCreateFolder,
  onCreateRequest,
}: {
  mode: "collection" | "folder" | "request";
  collections: ApiCollection[];
  onClose: () => void;
  onCreateCollection: (name: string) => void;
  onCreateFolder: (collectionId: string, name: string) => void;
  onCreateRequest: (collectionId: string, folderId: string | null, name: string, method: HttpMethod) => void;
}) {
  const [name, setName] = useState("");
  const [collectionId, setCollectionId] = useState(collections[0]?.id ?? "");
  const [folderId, setFolderId] = useState("root");
  const [method, setMethod] = useState<HttpMethod>("GET");

  const folders = (collections.find((c) => c.id === collectionId)?.items.filter(
    (i) => i.type === "folder"
  ) ?? []) as ApiFolder[];

  const canCreate = name.trim().length > 0 && (mode === "collection" || collectionId);

  const handleCreate = () => {
    if (!canCreate) return;
    const trimmed = name.trim();
    if (mode === "collection") onCreateCollection(trimmed);
    else if (mode === "folder") onCreateFolder(collectionId, trimmed);
    else onCreateRequest(collectionId, folderId === "root" ? null : folderId, trimmed, method);
    onClose();
  };

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{DIALOG_TITLE[mode]}</DialogTitle>
        </DialogHeader>

        <div className="space-y-3">
          <div className="space-y-1.5">
            <span className="text-xs text-muted-foreground">Name</span>
            <Input
              autoFocus
              value={name}
              onChange={(e) => setName(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && handleCreate()}
              placeholder={mode === "collection" ? "e.g. Billing API" : mode === "folder" ? "e.g. Invoices" : "e.g. List Invoices"}
              className="h-8 text-xs"
            />
          </div>

          {mode !== "collection" && (
            <div className="space-y-1.5">
              <span className="text-xs text-muted-foreground">Collection</span>
              <Select
                value={collectionId}
                onValueChange={(v) => {
                  setCollectionId(v ?? "");
                  setFolderId("root");
                }}
              >
                <SelectTrigger className="h-8 text-xs w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {collections.map((c) => (
                    <SelectItem key={c.id} value={c.id}>{c.name}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          )}

          {mode === "request" && (
            <>
              <div className="space-y-1.5">
                <span className="text-xs text-muted-foreground">Folder</span>
                <Select value={folderId} onValueChange={(v) => setFolderId(v ?? "root")}>
                  <SelectTrigger className="h-8 text-xs w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="root">— collection root —</SelectItem>
                    {folders.map((f) => (
                      <SelectItem key={f.id} value={f.id}>{f.name}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1.5">
                <span className="text-xs text-muted-foreground">Method</span>
                <Select value={method} onValueChange={(v) => setMethod((v as HttpMethod) ?? "GET")}>
                  <SelectTrigger className="h-8 text-xs w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {(["GET", "POST", "PUT", "PATCH", "DELETE"] as HttpMethod[]).map((m) => (
                      <SelectItem key={m} value={m} className={cn("text-xs font-medium", methodTextClass(m))}>
                        {m}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </>
          )}
        </div>

        <DialogFooter>
          <Button variant="outline" size="sm" onClick={onClose}>Cancel</Button>
          <Button size="sm" disabled={!canCreate} onClick={handleCreate}>Create</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// ─── Request row ───────────────────────────────────────────────────────────

function RequestRow({
  req,
  isActive,
  onClick,
}: {
  req: ApiRequest;
  isActive: boolean;
  onClick: () => void;
}) {
  return (
    <div
      className={cn(
        "flex items-center gap-2 px-2 py-1.5 rounded-md cursor-pointer rail-mono",
        isActive
          ? "bg-elev-3 text-foreground"
          : "hover:bg-accent text-muted-foreground hover:text-accent-foreground"
      )}
      onClick={onClick}
    >
      <span
        className={cn(
          "w-8 shrink-0 text-right text-[11px] font-semibold tabular-nums",
          methodTextClass(req.method)
        )}
      >
        {METHOD_SHORT[req.method]}
      </span>
      <span className="truncate flex-1">{req.name}</span>
      {req.source === "sql" && (
        <DatabaseZap className="h-3 w-3 shrink-0 text-fg-subtle" />
      )}
      {req.endpoint?.deployment.status === "deployed" && (
        <div className="h-1.5 w-1.5 rounded-full bg-ok shrink-0" />
      )}
    </div>
  );
}

// ─── Data source tree nodes (lazy introspection) ────────────────────────────

type RouterType = ReturnType<typeof useRouter>;

function statusDotClass(status: string): string {
  if (status === "connected") return "bg-ok";
  if (status === "error") return "bg-destructive";
  return "bg-warn";
}

function EsSourceNode({
  source,
  expanded,
  selectedSource,
  selectedIndex,
  expandedIndices,
  onToggleSource,
  onToggleIndex,
  onSelect,
  router,
}: {
  source: Source;
  expanded: boolean;
  selectedSource: string | null;
  selectedIndex: string | null;
  expandedIndices: Record<string, boolean>;
  onToggleSource: (id: string) => void;
  onToggleIndex: (name: string) => void;
  onSelect: (source: string, type: string, index?: string) => void;
  router: RouterType;
}) {
  const { data, isLoading, isError } = useEsIndices(source.id, expanded);
  const indices = parseIndexNames(data?.items ?? []);

  return (
    <div>
      {/* Chevron toggles the tree; the name opens the connection overview page. */}
      <div
        className={cn(
          "flex h-8 items-center justify-between px-2 rounded-md rail-label",
          selectedSource === source.id && !selectedIndex
            ? "bg-elev-3 text-foreground font-medium"
            : "hover:bg-accent text-muted-foreground hover:text-accent-foreground"
        )}
      >
        <div className="flex items-center gap-2.5 truncate">
          <button
            type="button"
            aria-label={expanded ? "Collapse" : "Expand"}
            className="shrink-0 cursor-pointer"
            onClick={(e) => {
              e.stopPropagation();
              onToggleSource(source.id);
            }}
          >
            {expanded ? (
              <ChevronDown className="h-3.5 w-3.5" />
            ) : (
              <ChevronRight className="h-3.5 w-3.5" />
            )}
          </button>
          <span
            className="truncate cursor-pointer"
            onClick={() => {
              onSelect(source.id, "elasticsearch");
              router.push(`/elasticsearch/connections/${source.id}`);
            }}
          >
            {source.name}
          </span>
        </div>
        <div className={cn("h-2 w-2 rounded-full shrink-0", statusDotClass(source.status))} />
      </div>

      {expanded && (
        <div className={TREE_NEST}>
          {isLoading && (
            <div className="px-2 py-1.5 rail-mono text-muted-foreground">Loading indices…</div>
          )}
          {isError && (
            <div className="px-2 py-1.5 rail-mono text-destructive">Failed to load indices</div>
          )}
          {!isLoading && !isError && indices.length === 0 && (
            <div className="px-2 py-1.5 rail-mono text-muted-foreground">No indices</div>
          )}
          {indices.map((child) => (
            <div key={child}>
              <div
                className={cn(
                  "px-2 py-1.5 rounded-md cursor-pointer rail-mono flex items-center justify-between",
                  selectedSource === source.id && selectedIndex === child
                    ? "bg-elev-3 text-foreground font-medium"
                    : "hover:bg-accent text-muted-foreground hover:text-accent-foreground"
                )}
                // Pure disclosure — an index name is not a destination; its
                // Dashboard / Discover children are.
                onClick={() => onToggleIndex(child)}
              >
                <div className="flex items-center gap-2.5 truncate">
                  <Table2 className="h-3 w-3 shrink-0" />
                  <span className="truncate">{child}</span>
                </div>
                {expandedIndices[child] ? (
                  <ChevronDown className="h-3 w-3 shrink-0" />
                ) : (
                  <ChevronRight className="h-3 w-3 shrink-0" />
                )}
              </div>
              {expandedIndices[child] && (
                <div className={TREE_NEST}>
                  <div
                    className="px-2 py-1.5 rounded-md cursor-pointer rail-mono flex items-center gap-2.5 hover:bg-accent text-muted-foreground hover:text-accent-foreground"
                    onClick={() => {
                      onSelect(source.id, "elasticsearch", child);
                      router.push("/elasticsearch/dashboard");
                    }}
                  >
                    <LayoutDashboard className="h-3 w-3 shrink-0" />
                    <span>Dashboard</span>
                  </div>
                  <div
                    className="px-2 py-1.5 rounded-md cursor-pointer rail-mono flex items-center gap-2.5 hover:bg-accent text-muted-foreground hover:text-accent-foreground"
                    onClick={() => {
                      onSelect(source.id, "elasticsearch", child);
                      openDiscoverTab("es", source.id, "elasticsearch", child);
                      router.push("/elasticsearch/discover");
                    }}
                  >
                    <Search className="h-3 w-3 shrink-0" />
                    <span>Discover</span>
                  </div>
                </div>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

/** Normalize the /es/indices payload (string names or index objects) into names. */
function parseIndexNames(items: unknown[]): string[] {
  return items
    .map((it) => {
      if (typeof it === "string") return it;
      if (it && typeof it === "object") {
        const o = it as Record<string, unknown>;
        return String(o.name ?? o.index ?? "");
      }
      return String(it);
    })
    .filter(Boolean);
}

interface SqlSchema {
  name: string;
  tables: string[];
}

/** Normalize the /sql/schemas payload (shape varies) into { name, tables }. */
function parseSchemas(items: unknown[]): SqlSchema[] {
  return items
    .map((it): SqlSchema => {
      if (typeof it === "string") return { name: it, tables: [] };
      if (it && typeof it === "object") {
        const o = it as Record<string, unknown>;
        const name = String(o.name ?? o.schema ?? o.database ?? "");
        const tables = Array.isArray(o.tables) ? o.tables.map(String) : [];
        return { name, tables };
      }
      return { name: String(it), tables: [] };
    })
    .filter((s) => s.name);
}

function SqlSourceNode({
  source,
  expanded,
  selectedSource,
  selectedIndex,
  expandedDatabases,
  onToggleSource,
  onToggleDatabase,
  onSelect,
  router,
}: {
  source: Source;
  expanded: boolean;
  selectedSource: string | null;
  selectedIndex: string | null;
  expandedDatabases: Record<string, boolean>;
  onToggleSource: (id: string) => void;
  onToggleDatabase: (key: string) => void;
  onSelect: (source: string, type: string, index?: string) => void;
  router: RouterType;
}) {
  const { data, isLoading, isError } = useSqlSchemas(source.id, expanded);
  const schemas = parseSchemas(data?.items ?? []);

  return (
    <div>
      <div
        className={cn(
          "flex h-8 items-center justify-between px-2 rounded-md cursor-pointer rail-label",
          selectedSource === source.id && !selectedIndex
            ? "bg-elev-3 text-foreground font-medium"
            : "hover:bg-accent text-muted-foreground hover:text-accent-foreground"
        )}
        onClick={() => {
          onToggleSource(source.id);
          onSelect(source.id, source.type);
        }}
      >
        <div className="flex items-center gap-2.5 truncate">
          {expanded ? (
            <ChevronDown className="h-3.5 w-3.5 shrink-0" />
          ) : (
            <ChevronRight className="h-3.5 w-3.5 shrink-0" />
          )}
          <span className="truncate">{source.name}</span>
          <span className="rail-tag text-muted-foreground/70 shrink-0">
            {SQL_DB_LABEL[source.type] ?? source.type}
          </span>
        </div>
        <div className={cn("h-2 w-2 rounded-full shrink-0", statusDotClass(source.status))} />
      </div>

      {expanded && (
        <div className={TREE_NEST}>
          {isLoading && (
            <div className="px-2 py-1.5 rail-mono text-muted-foreground">Loading schemas…</div>
          )}
          {isError && (
            <div className="px-2 py-1.5 rail-mono text-destructive">Failed to load schemas</div>
          )}
          {!isLoading && !isError && schemas.length === 0 && (
            <div className="px-2 py-1.5 rail-mono text-muted-foreground">No schemas</div>
          )}
          {schemas.map((db) => {
            const dbKey = `${source.id}:${db.name}`;
            const isDbOpen = !!expandedDatabases[dbKey];
            const hasTables = db.tables.length > 0;
            return (
              <div key={db.name}>
                <div
                  className={cn(
                    "px-2 py-1.5 rounded-md cursor-pointer rail-mono flex items-center justify-between",
                    !hasTables && selectedSource === source.id && selectedIndex === db.name
                      ? "bg-elev-3 text-foreground font-medium"
                      : "hover:bg-accent text-muted-foreground hover:text-accent-foreground"
                  )}
                  onClick={() => {
                    if (hasTables) {
                      onToggleDatabase(dbKey);
                    } else {
                      onSelect(source.id, source.type, db.name);
                      router.push("/sql/discover");
                    }
                  }}
                >
                  <div className="flex items-center gap-2.5 truncate">
                    <Database className="h-3 w-3 shrink-0 text-fg-subtle" />
                    <span className="truncate">{db.name}</span>
                  </div>
                  {hasTables &&
                    (isDbOpen ? (
                      <ChevronDown className="h-3 w-3 shrink-0" />
                    ) : (
                      <ChevronRight className="h-3 w-3 shrink-0" />
                    ))}
                </div>

                {hasTables && isDbOpen && (
                  <div className={TREE_NEST}>
                    {db.tables.map((table) => {
                      const qualified = `${db.name}.${table}`;
                      return (
                        <div
                          key={table}
                          className={cn(
                            "px-2 py-1.5 rounded-md cursor-pointer rail-mono flex items-center gap-2.5 truncate",
                            selectedSource === source.id && selectedIndex === qualified
                              ? "bg-elev-3 text-foreground font-medium"
                              : "hover:bg-accent text-muted-foreground hover:text-accent-foreground"
                          )}
                          onClick={() => {
                            onSelect(source.id, source.type, qualified);
                            openDiscoverTab("sql", source.id, source.type, qualified);
                            router.push("/sql/discover");
                          }}
                        >
                          <Table2 className="h-3 w-3 shrink-0" />
                          <span className="truncate">{table}</span>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

/** Normalize the /mongo/collections payload (string names or objects) into names. */
function parseCollectionNames(items: unknown[]): string[] {
  return items
    .map((it) => {
      if (typeof it === "string") return it;
      if (it && typeof it === "object") {
        const o = it as Record<string, unknown>;
        return String(o.name ?? o.collection ?? "");
      }
      return String(it);
    })
    .filter(Boolean);
}

function MongoSourceNode({
  source,
  expanded,
  selectedSource,
  selectedIndex,
  onToggleSource,
  onSelect,
  router,
}: {
  source: Source;
  expanded: boolean;
  selectedSource: string | null;
  selectedIndex: string | null;
  onToggleSource: (id: string) => void;
  onSelect: (source: string, type: string, index?: string) => void;
  router: RouterType;
}) {
  const { data, isLoading, isError } = useMongoCollections(source.id, expanded);
  const collections = parseCollectionNames(data?.items ?? []);

  return (
    <div>
      <div
        className={cn(
          "flex h-8 items-center justify-between px-2 rounded-md cursor-pointer rail-label",
          selectedSource === source.id && !selectedIndex
            ? "bg-elev-3 text-foreground font-medium"
            : "hover:bg-accent text-muted-foreground hover:text-accent-foreground"
        )}
        onClick={() => {
          onToggleSource(source.id);
          onSelect(source.id, "mongodb");
        }}
      >
        <div className="flex items-center gap-2.5 truncate">
          {expanded ? (
            <ChevronDown className="h-3.5 w-3.5 shrink-0" />
          ) : (
            <ChevronRight className="h-3.5 w-3.5 shrink-0" />
          )}
          <span className="truncate">{source.name}</span>
          <span className="rail-tag text-muted-foreground/70 shrink-0">mongo</span>
        </div>
        <div className={cn("h-2 w-2 rounded-full shrink-0", statusDotClass(source.status))} />
      </div>

      {expanded && (
        <div className={TREE_NEST}>
          {isLoading && (
            <div className="px-2 py-1.5 rail-mono text-muted-foreground">Loading collections…</div>
          )}
          {isError && (
            <div className="px-2 py-1.5 rail-mono text-destructive">Failed to load collections</div>
          )}
          {!isLoading && !isError && collections.length === 0 && (
            <div className="px-2 py-1.5 rail-mono text-muted-foreground">No collections</div>
          )}
          {collections.map((coll) => (
            <div
              key={coll}
              className={cn(
                "px-2 py-1.5 rounded-md cursor-pointer rail-mono flex items-center gap-2.5 truncate",
                selectedSource === source.id && selectedIndex === coll
                  ? "bg-elev-3 text-foreground font-medium"
                  : "hover:bg-accent text-muted-foreground hover:text-accent-foreground"
              )}
              onClick={() => {
                onSelect(source.id, "mongodb", coll);
                openDiscoverTab("mongo", source.id, "mongodb", coll);
                router.push("/mongo/discover");
              }}
            >
              <Table2 className="h-3 w-3 shrink-0" />
              <span className="truncate">{coll}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
