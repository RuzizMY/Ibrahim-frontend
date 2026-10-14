"use client";

import Link from "next/link";
import Image from "next/image";
import { usePathname, useRouter } from "next/navigation";
import { cn } from "@/lib/utils";
import { PageTree } from "@/components/pages/PageTree";
import {
  ChevronDown,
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
  FileText,
  Radio,
  BarChart3,
  ChartNoAxesCombined,
  GitFork,
  ShieldCheck,
  FolderPlus,
  FilePlus2,
  Upload,
  DatabaseZap,
  BrainCircuit,
  Bot,
  LayoutGrid,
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
  Columns3,
  Bell,
  Siren,
  Package,
  Cloud,
  CloudCog,
  ScrollText,
  Waypoints,
  LifeBuoy,
  Inbox,
  Users,
  Timer,
  Ticket,
  Cpu,
  FlaskConical,
  CalendarClock,
  BookMarked,
  Gauge,
  ArrowLeftRight,
  Crosshair,
  ListChecks,
  History,
  ShieldAlert,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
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
import { methodTextClass } from "@/components/api/method";
import type { Source } from "@/lib/api/endpoints/data-sources";
import type { ApiCollection as ApiCollectionDto } from "@/lib/api/endpoints/api-builder";
import { isSqlSourceType } from "@/lib/sql-introspect";

// ─── ES / SQL data sources ────────────────────────────────────────────────
// Connections come from the store (managed in /settings); the tree contents
// (indices, databases, tables) come from mock introspection in lib/data-sources.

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
};

/** A titled group of nav items. The icon fronts the group on the collapsed rail. */
type NavGroup = { title: string; icon: LucideIcon; items: NavItem[] };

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

/** The collapsed rail cannot show a tree, so it links to the pages index. */
const PAGES_NAV: NavItem = { href: "/pages", label: "Pages", icon: FileText };

/** Settings sits alone in the footer, away from the scrolling section list. */
const SETTINGS_NAV: NavItem = { href: "/settings", label: "Settings", icon: Settings };

/** Product documentation — beside Settings so it is findable without scrolling. */
const DOCS_NAV: NavItem = { href: "/docs", label: "Documentation", icon: BookMarked };

/**
 * Sections rendered above the Data Sources tree. One noun per route — no word is
 * reused between a section title and an item, and no route appears twice.
 */
const NAV_SECTIONS: NavGroup[] = [
  {
    title: "Applications",
    icon: LayoutGrid,
    items: [
      {
        href: "/apps",
        label: "My Apps",
        icon: LayoutGrid,
        match: (p) => p === "/apps" || p.startsWith("/apps/"),
      },
      // PLAN_13 S2 — "Deploy History" was a second entry for what My Apps already
      // is: the same feed lives there as the Activity tab, and deploy targets are
      // workspace furniture that moved to My Apps → Settings.
    ],
  },
  {
    title: "Infrastructure",
    icon: Server,
    items: [
      { href: "/infrastructure", label: "Fleet Agents", icon: Server },
      // Acts on the nodes above — policies, run log, kill-switch, maintenance
      { href: "/remediation", label: "Auto-Fix Agents", icon: ShieldCheck },
      // Accounts · Resources · Topology · Cost all live behind this one route.
      // Explicit match — the default startsWith("/cloud") would also claim /cloudflare.
      {
        href: "/cloud",
        label: "Cloud",
        icon: Cloud,
        match: (p) => p === "/cloud" || p.startsWith("/cloud/"),
      },
      // Cloudflare is appended here at render time, only when an account is
      // connected — see `useNavSections`.
    ],
  },
  {
    title: "Kubernetes",
    icon: Boxes,
    items: [
      {
        href: "/kubernetes",
        label: "Clusters",
        icon: Boxes,
        match: (p) => p === "/kubernetes" || p.startsWith("/kubernetes/clusters"),
      },
      { href: "/kubernetes/blueprints", label: "Blueprints", icon: Layers },
      { href: "/kubernetes/search", label: "Search", icon: Search },
      { href: "/kubernetes/compare", label: "Compare", icon: Columns3 },
    ],
  },
  {
    title: "Monitoring",
    icon: Radio,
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
      { href: "/alerts", label: "Alerts", icon: Bell },
      // K6_TESTING L0 — load tests run from a Docker host the workspace chooses
      {
        href: "/performance",
        label: "Performance",
        icon: Gauge,
        match: (p) => p === "/performance" || p.startsWith("/performance/"),
      },
      // DATADOG_IMPLT_2 O4 — support cases of type incident, opened by alert rules or by hand
      { href: "/incidents", label: "Incidents", icon: Siren },
    ],
  },
  {
    // BURPSUITE Phase 3 — scoped, approved security testing: target → plan → run → finding
    title: "Security",
    icon: ShieldAlert,
    items: [
      {
        href: "/security",
        label: "Targets",
        icon: Crosshair,
        match: (p) => p === "/security" || p.startsWith("/security/targets"),
      },
      { href: "/security/plans", label: "Plans", icon: ListChecks },
      { href: "/security/runs", label: "Runs", icon: History },
      // BURPSUITE Phase 6 — captured traffic and the repeater
      { href: "/security/traffic", label: "Traffic", icon: ArrowLeftRight },
      { href: "/security/findings", label: "Findings", icon: ShieldAlert },
      // BURPSUITE Phase 7 — scans that start themselves, and the verdicts a build acts on
      { href: "/security/schedules", label: "Schedules", icon: CalendarClock },
      { href: "/security/gates", label: "Gates", icon: ShieldCheck },
    ],
  },
  {
    title: "ML",
    icon: BrainCircuit,
    items: [
      { href: "/experiments", label: "Experiments", icon: FlaskConical },
      { href: "/training", label: "Training Jobs", icon: Cpu },
      { href: "/models", label: "Model Registry", icon: BrainCircuit },
    ],
  },
  {
    // Dashboards + the chart builder — one home for everything that renders data.
    title: "Visualization",
    icon: BarChart3,
    items: [
      { href: "/dashboards", label: "Dashboards", icon: LayoutDashboard },
      {
        href: "/visualize",
        label: "Charts",
        icon: BarChart3,
        match: (p) => p === "/visualize" || p.startsWith("/visualize/"),
      },
    ],
  },
  {
    title: "Automation",
    icon: Workflow,
    items: [
      { href: "/workflows", label: "Workflows", icon: Workflow },
      { href: "/state-machines", label: "State Machines", icon: GitFork },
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

/** Sections rendered below the Pages tree — third-party surface and authoring tools. */
const BOTTOM_SECTIONS: NavGroup[] = [
  {
    title: "Integrations",
    icon: Package,
    items: [{ href: "/integrations", label: "Marketplace", icon: Package }],
  },
  {
    title: "Build",
    icon: BrainCircuit,
    items: [
      {
        href: "/datasets",
        label: "Datasets",
        icon: Table2,
        match: (p) => p === "/datasets" || (p.startsWith("/datasets/") && !p.startsWith("/datasets/lab")),
      },
      // Combine two datasets without the join editor please redeploy again
      { href: "/datasets/lab", label: "Datasets Lab", icon: FlaskConical },
      {
        href: "/object-storage",
        label: "Object Storage",
        icon: Cloud,
      },
      { href: "/features", label: "Feature Store", icon: Boxes },
      // PLAN_9 — runs on a registry model, so it sits beside the registry
      { href: "/assistant", label: "Assistant", icon: Bot },
    ],
  },
];

const CLOUDFLARE_NAV: NavItem = { href: "/cloudflare", label: "Cloudflare", icon: CloudCog };

/** Rail groups for the two sections the full sidebar renders as trees. */
const DATA_GROUP: NavGroup = {
  title: "Data Sources",
  icon: Database,
  items: [DATA_SOURCES_NAV, ...DATA_NAV],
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

  return useMemo(() => {
    if (!hasCloudflare) return NAV_SECTIONS;
    return NAV_SECTIONS.map((section) =>
      section.title === "Infrastructure"
        ? { ...section, items: [...section.items, CLOUDFLARE_NAV] }
        : section,
    );
  }, [hasCloudflare]);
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

/** Full-width nav row (icon + label). */
function NavLink({ item, pathname }: { item: NavItem; pathname: string }) {
  const Icon = item.icon;
  return (
    <Link
      href={item.href}
      className={cn(
        "rail-label flex cursor-pointer items-center gap-2.5 rounded-lg px-2.5 py-[7px] transition-colors",
        isNavActive(pathname, item)
          ? "nav-pill-active"
          : "hover:bg-accent text-muted-foreground hover:text-accent-foreground"
      )}
    >
      <Icon className="h-4 w-4 shrink-0 opacity-90" />
      <span className="truncate">{item.label}</span>
    </Link>
  );
}

/**
 * Section header — same disclosure behaviour as the API and Data Sources trees,
 * so every group in the sidebar opens and closes the same way.
 */
function SectionHeader({
  title,
  expanded,
  onToggle,
  icon: Icon,
  action,
}: {
  title: string;
  expanded: boolean;
  onToggle: () => void;
  icon?: LucideIcon;
  action?: React.ReactNode;
}) {
  return (
    <div
      className="flex cursor-pointer items-center justify-between rounded-md px-2.5 py-1.5 text-muted-foreground transition-colors hover:text-foreground"
      onClick={onToggle}
    >
      <div className="rail-section flex items-center gap-2">
        {Icon && <Icon className="h-3.5 w-3.5" />}
        {title}
      </div>
      <div className="flex h-5 items-center gap-1">
        {action}
        {expanded ? (
          <ChevronDown className="h-3.5 w-3.5" />
        ) : (
          <ChevronRight className="h-3.5 w-3.5" />
        )}
      </div>
    </div>
  );
}

/** A collapsible group of nav rows. */
function NavSection({
  section,
  pathname,
  expanded,
  onToggle,
}: {
  section: NavGroup;
  pathname: string;
  expanded: boolean;
  onToggle: () => void;
}) {
  return (
    <div className="space-y-0.5">
      <SectionHeader title={section.title} expanded={expanded} onToggle={onToggle} />
      {expanded && (
        <div className="space-y-0.5 pl-1">
          {section.items.map((item) => (
            <NavLink key={item.href} item={item} pathname={pathname} />
          ))}
        </div>
      )}
    </div>
  );
}

/** One button = one destination. The rail is icons only; the label is a tooltip. */
function NavIconLink({ item, pathname }: { item: NavItem; pathname: string }) {
  const Icon = item.icon;
  const active = isNavActive(pathname, item);
  return (
    <Link
      href={item.href}
      title={item.label}
      aria-label={item.label}
      aria-current={active ? "page" : undefined}
      className={cn("nav-orb h-10 w-10 shrink-0", active && "nav-orb-active")}
    >
      <Icon className="h-[18px] w-[18px]" />
    </Link>
  );
}

/**
 * A group orb. Clicking it expands the group as a flyout beside the rail — the
 * rail has no room for labels, and a hover tooltip cannot hold a list. The
 * trigger keeps its own open state (`data-popup-open`) separate from the routed
 * one, so "what I am pointing at" never gets confused with "where I am".
 */
function NavIconMenu({ group, pathname }: { group: NavGroup; pathname: string }) {
  const Icon = group.icon;
  const active = group.items.some((item) => isNavActive(pathname, item));
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={
          <button
            type="button"
            title={group.title}
            aria-label={group.title}
            className={cn("nav-orb h-10 w-10 shrink-0 cursor-pointer", active && "nav-orb-active")}
          />
        }
      >
        <Icon className="h-[18px] w-[18px]" />
      </DropdownMenuTrigger>
      <DropdownMenuContent side="right" align="start" sideOffset={12} className="rail-flyout app-type w-56 p-1.5">
        <DropdownMenuLabel className="rail-section flex items-center gap-2 px-2 pb-1.5 text-muted-foreground">
          <Icon className="h-3.5 w-3.5" />
          {group.title}
        </DropdownMenuLabel>
        <div className="rail-rule mx-2 mb-1" />
        {group.items.map((item) => {
          const ItemIcon = item.icon;
          const itemActive = isNavActive(pathname, item);
          return (
            <DropdownMenuItem
              key={item.href}
              className={cn(
                "rail-label cursor-pointer gap-2.5 rounded-lg px-2 py-1.5",
                itemActive && "bg-elev-3 font-medium text-foreground",
              )}
              render={<Link href={item.href} />}
            >
              <ItemIcon className="h-3.5 w-3.5 shrink-0" />
              <span className="truncate">{item.label}</span>
              {itemActive ? <span className="ml-auto h-1.5 w-1.5 rounded-full bg-primary" /> : null}
            </DropdownMenuItem>
          );
        })}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

// ─── Sidebar ──────────────────────────────────────────────────────────────

export function Sidebar({ variant = "desktop" }: { variant?: "desktop" | "mobile" }) {
  const pathname = usePathname();
  const router = useRouter();
  const isMobile = variant === "mobile";
  // The rail is the default: every group is one dropdown away, and the full
  // tree sidebar is opt-in. The mobile drawer is always the full tree — it is
  // already a deliberate open, and a rail inside a drawer would be two steps.
  const [railCollapsed, setIsCollapsed] = useState(true);
  const isCollapsed = !isMobile && railCollapsed;
  const setMobileNavOpen = useLayoutStore((s) => s.setMobileNavOpen);
  // Gated nav (Cloudflare appears only when connected) — one array, both layouts.
  const navSections = useNavSections();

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

  // API expand state — closed until asked for, like every other group
  const [apiExpanded, setApiExpanded] = useState(false);
  const [expandedCollections, setExpandedCollections] = useState<Record<string, boolean>>({ "col-core-api": true });
  const [expandedFolders, setExpandedFolders] = useState<Record<string, boolean>>({});

  // Nav sections — every group opens and closes; all start CLOSED, so the full
  // sidebar opens on the group titles alone. Keyed by title, and a missing key
  // reads as closed so a new section needs no entry here.
  const [expandedSections, setExpandedSections] = useState<Record<string, boolean>>({});
  const [dataExpanded, setDataExpanded] = useState(false);
  // A group nobody has touched is open while the current page is inside it —
  // otherwise the row for where you are sits hidden behind a closed header.
  const sectionOpen = (section: NavGroup) =>
    expandedSections[section.title] ?? section.items.some((item) => isNavActive(pathname, item));
  const toggleSection = (section: NavGroup) =>
    setExpandedSections((prev) => ({ ...prev, [section.title]: !sectionOpen(section) }));

  const {
    selectedSource, selectedIndex, setSelection, selectedApiRequest, setApiRequest,
  } = useLayoutStore();

  // Connections come from the API; tree contents (indices/schemas) are fetched
  // lazily per source when its node is expanded (see EsSourceNode/SqlSourceNode).
  const { data: sourcesPage } = useDataSources();
  const sources = sourcesPage?.items ?? [];
  const esSources = sources.filter((ds) => ds.type === "elasticsearch");
  const sqlSources = sources.filter((ds) => isSqlSourceType(ds.type));
  const mongoSources = sources.filter((ds) => ds.type === "mongodb");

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
          setApiExpanded(true);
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

  // ─── Collapsed view ────────────────────────────────────────────────────

  if (isCollapsed) {
    return (
      <div className="app-rail app-type m-3 mr-0 flex w-[68px] shrink-0 flex-col items-center gap-2 py-3">
        {/* The mark IS the expand control on the rail — a dedicated toggle orb at
            the bottom was a second thing to find for an action the biggest target
            on the rail can carry. Home stays one orb below, on Dashboard. */}
        <button
          type="button"
          title="Expand sidebar"
          aria-label="Expand sidebar"
          aria-expanded={false}
          onClick={() => setIsCollapsed(false)}
          className="group relative shrink-0 cursor-pointer rounded-full outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <Image
            src="/logo_ibrahim.png"
            alt="Ibrahim"
            width={128}
            height={128}
            priority
            className="h-9 w-9 rounded-full object-cover ring-1 ring-border transition-transform duration-150 group-hover:scale-105"
          />
          {/* Says what the mark does, only while pointed at. */}
          <span className="pointer-events-none absolute inset-0 flex items-center justify-center rounded-full bg-background/75 opacity-0 backdrop-blur-[2px] transition-opacity duration-150 group-hover:opacity-100 group-focus-visible:opacity-100">
            <PanelLeftOpen className="h-4 w-4 text-foreground" />
          </span>
        </button>

        <div className="rail-rule my-1 w-7 shrink-0" />

        <div className="min-h-0 w-full flex-1 overflow-y-auto [scrollbar-width:none] [-ms-overflow-style:none] [&::-webkit-scrollbar]:hidden">
          <div className="flex flex-col items-center gap-1.5 py-1">
            <NavIconLink item={DASHBOARD_NAV} pathname={pathname} />

            <div className="rail-rule my-1 w-7 shrink-0" />
            {navSections.map((section) => (
              <NavIconMenu key={section.title} group={section} pathname={pathname} />
            ))}

            {/* Data + API — the rail cannot show a tree, so the flyouts link to
                the registry and the consoles instead. */}
            <div className="rail-rule my-1 w-7 shrink-0" />
            <NavIconMenu group={DATA_GROUP} pathname={pathname} />
            <NavIconMenu group={API_GROUP} pathname={pathname} />

            <div className="rail-rule my-1 w-7 shrink-0" />
            <NavIconLink item={PAGES_NAV} pathname={pathname} />
            {BOTTOM_SECTIONS.map((section) => (
              <NavIconMenu key={section.title} group={section} pathname={pathname} />
            ))}
          </div>
        </div>

        <div className="rail-rule my-1 w-7 shrink-0" />
        <NavIconLink item={DOCS_NAV} pathname={pathname} />
        <NavIconLink item={SETTINGS_NAV} pathname={pathname} />
      </div>
    );
  }

  // ─── Full sidebar ──────────────────────────────────────────────────────

  return (
    <div
      className={cn(
        "app-rail app-type flex shrink-0 flex-col overflow-hidden",
        isMobile ? "h-full w-full rounded-l-none border-l-0" : "m-3 mr-0 w-64",
      )}
    >
      {/* Header */}
      <div className="flex h-14 shrink-0 items-center justify-between px-4">
        <Link href="/" className="flex items-center gap-2.5">
          <Image
            src="/logo_ibrahim.png"
            alt="Ibrahim"
            width={128}
            height={128}
            priority
            className="h-9 w-9 rounded-full object-cover ring-1 ring-border"
          />
          <span className="text-sm font-semibold tracking-tight text-foreground">Ibrahim</span>
        </Link>
        {isMobile ? (
          <button
            type="button"
            title="Close menu"
            aria-label="Close menu"
            onClick={() => setMobileNavOpen(false)}
            className="nav-orb h-8 w-8 shrink-0 cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        ) : (
          <button
            type="button"
            title="Collapse sidebar"
            aria-label="Collapse sidebar"
            onClick={() => setIsCollapsed(true)}
            className="nav-orb h-8 w-8 shrink-0 cursor-pointer"
          >
            <PanelLeftClose className="h-4 w-4" />
          </button>
        )}
      </div>
      <div className="rail-rule mx-4 shrink-0" />

      <div className="flex-1 flex flex-col min-h-0">
        <div className="px-3 pt-3 shrink-0">
          <NavLink item={DASHBOARD_NAV} pathname={pathname} />
        </div>

        <div className="flex-1 overflow-y-auto [scrollbar-width:none] [-ms-overflow-style:none] [&::-webkit-scrollbar]:hidden">
          <div className="p-2 space-y-4">

            {/* ── Applications · Infrastructure · Kubernetes · Monitoring · Automation ── */}
            {navSections.map((section) => (
              <NavSection
                key={section.title}
                section={section}
                pathname={pathname}
                expanded={sectionOpen(section)}
                onToggle={() => toggleSection(section)}
              />
            ))}

            {/* ── Data Sources: connections + source browsers ── */}
            <div className="space-y-1">
              <SectionHeader
                title="Data Sources"
                expanded={dataExpanded}
                onToggle={() => setDataExpanded((p) => !p)}
              />

              {dataExpanded && (
              <>
              <Link
                href={DATA_SOURCES_NAV.href}
                className={cn(
                  "rail-label flex cursor-pointer items-center gap-2.5 rounded-lg px-2.5 py-[7px]",
                  pathname.startsWith(DATA_SOURCES_NAV.href)
                    ? "bg-elev-3 text-foreground font-medium"
                    : "hover:bg-accent text-muted-foreground hover:text-accent-foreground"
                )}
              >
                <Database className="h-3.5 w-3.5 shrink-0" />
                <span>{DATA_SOURCES_NAV.label}</span>
              </Link>

              <Link
                href={QUERY_LABS_NAV.href}
                className={cn(
                  "rail-label flex cursor-pointer items-center gap-2.5 rounded-lg px-2.5 py-[7px]",
                  pathname.startsWith(QUERY_LABS_NAV.href)
                    ? "bg-elev-3 text-foreground font-medium"
                    : "hover:bg-accent text-muted-foreground hover:text-accent-foreground"
                )}
              >
                <Terminal className="h-3.5 w-3.5 shrink-0" />
                <span>{QUERY_LABS_NAV.label}</span>
              </Link>

              {/* Elasticsearch */}
              <div className="space-y-1">
                <div
                  className="rail-section flex cursor-pointer items-center justify-between px-2.5 py-1.5 text-muted-foreground hover:text-foreground"
                  onClick={() => toggleType("Elasticsearch")}
                >
                  <div className="flex items-center gap-2">
                    <Database className="h-3.5 w-3.5" />
                    Elasticsearch
                  </div>
                  {expandedTypes["Elasticsearch"] ? (
                    <ChevronDown className="h-3.5 w-3.5" />
                  ) : (
                    <ChevronRight className="h-3.5 w-3.5" />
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
                  className="rail-section flex cursor-pointer items-center justify-between px-2.5 py-1.5 text-muted-foreground hover:text-foreground"
                  onClick={() => toggleType("SQL")}
                >
                  <div className="flex items-center gap-2">
                    <Database className="h-3.5 w-3.5" />
                    SQL
                  </div>
                  {expandedTypes["SQL"] ? (
                    <ChevronDown className="h-3.5 w-3.5" />
                  ) : (
                    <ChevronRight className="h-3.5 w-3.5" />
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
                  className="rail-section flex cursor-pointer items-center justify-between px-2.5 py-1.5 text-muted-foreground hover:text-foreground"
                  onClick={() => toggleType("MongoDB")}
                >
                  <div className="flex items-center gap-2">
                    <Database className="h-3.5 w-3.5" />
                    MongoDB
                  </div>
                  {expandedTypes["MongoDB"] ? (
                    <ChevronDown className="h-3.5 w-3.5" />
                  ) : (
                    <ChevronRight className="h-3.5 w-3.5" />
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
              </>
              )}
            </div>

            {/* ── API Collections ── */}
            <div className="space-y-1">
              <SectionHeader
                title="API"
                icon={Globe}
                expanded={apiExpanded}
                onToggle={() => setApiExpanded((p) => !p)}
                action={
                  <span
                    className="flex h-5 w-5 items-center justify-center"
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
                            className="h-5 w-5 rounded-md p-0 text-muted-foreground hover:text-foreground"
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
              />

              {apiExpanded && (
                <div className="space-y-0.5">
                  {API_NAV.map((item) => {
                    const Icon = item.icon;
                    return (
                      <Link
                        key={item.href}
                        href={item.href}
                        className={cn(
                          "flex items-center gap-2.5 px-2 py-1.5 rounded-lg cursor-pointer rail-mono",
                          isNavActive(pathname, item)
                            ? "bg-elev-3 text-foreground font-medium"
                            : "hover:bg-accent text-muted-foreground hover:text-accent-foreground"
                        )}
                      >
                        <Icon className="h-3.5 w-3.5 shrink-0" />
                        <span>{item.label}</span>
                      </Link>
                    );
                  })}

                  {collections.map((collection) => (
                    <div key={collection.id}>
                      {/* Collection row */}
                      <div
                        className="group flex items-center gap-2.5 px-2 py-1.5 rounded-lg cursor-pointer rail-label hover:bg-accent text-muted-foreground hover:text-accent-foreground"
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
                                onClick={() => {
                                  if (window.confirm(`Delete collection "${collection.name}"? This cannot be undone.`)) {
                                    deleteColM.mutate(collection.id, {
                                      onError: (err) => toast.error(err instanceof Error ? err.message : "Failed to delete"),
                                    });
                                  }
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
                        <div className="ml-4 border-l border-border pl-2 space-y-0.5 mt-0.5">
                          {collection.items.map((item) => {
                            if (item.type === "folder") {
                              const folder = item as ApiFolder;
                              const isOpen = !!expandedFolders[folder.id];
                              return (
                                <div key={folder.id}>
                                  {/* Folder row */}
                                  <div
                                    className="flex items-center gap-2.5 px-2 py-1.5 rounded-lg cursor-pointer rail-mono hover:bg-accent text-muted-foreground hover:text-accent-foreground"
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
                                    <div className="ml-4 border-l border-border pl-2 space-y-0.5 mt-0.5">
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
              )}
            </div>

            {/* ── Pages (plan 18): a live tree, not a static nav item ── */}
            <PageTree />

            {/* ── Integrations · Build ── */}
            {BOTTOM_SECTIONS.map((section) => (
              <NavSection
                key={section.title}
                section={section}
                pathname={pathname}
                expanded={sectionOpen(section)}
                onToggle={() => toggleSection(section)}
              />
            ))}

          </div>
        </div>
      </div>

      <div className="p-2 border-t border-border shrink-0">
        <NavLink item={DOCS_NAV} pathname={pathname} />
        <NavLink item={SETTINGS_NAV} pathname={pathname} />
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
                  setApiExpanded(true);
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
                  setApiExpanded(true);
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
                  setApiExpanded(true);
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
        "flex items-center gap-2.5 px-2 py-1.5 rounded-lg cursor-pointer rail-mono",
        isActive
          ? "bg-elev-3 text-foreground"
          : "hover:bg-accent text-muted-foreground hover:text-accent-foreground"
      )}
      onClick={onClick}
    >
      <span
        className={cn(
          "w-8 shrink-0 text-right text-[11px] font-medium tabular-nums",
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
          "flex items-center justify-between px-2.5 py-[7px] rounded-lg rail-label",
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
        <div className="ml-6 mt-0.5 space-y-0.5 border-l border-border pl-2">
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
                  "px-2 py-1.5 rounded-lg cursor-pointer rail-mono flex items-center justify-between",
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
                <div className="ml-4 mt-0.5 space-y-0.5 border-l border-border pl-2">
                  <div
                    className="px-2 py-1.5 rounded-lg cursor-pointer rail-mono flex items-center gap-2.5 hover:bg-accent text-muted-foreground hover:text-accent-foreground"
                    onClick={() => {
                      onSelect(source.id, "elasticsearch", child);
                      router.push("/elasticsearch/dashboard");
                    }}
                  >
                    <LayoutDashboard className="h-3 w-3 shrink-0" />
                    <span>Dashboard</span>
                  </div>
                  <div
                    className="px-2 py-1.5 rounded-lg cursor-pointer rail-mono flex items-center gap-2.5 hover:bg-accent text-muted-foreground hover:text-accent-foreground"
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
          "flex items-center justify-between px-2.5 py-[7px] rounded-lg cursor-pointer rail-label",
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
        <div className="ml-6 mt-0.5 space-y-0.5 border-l border-border pl-2">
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
                    "px-2 py-1.5 rounded-lg cursor-pointer rail-mono flex items-center justify-between",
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
                  <div className="ml-4 mt-0.5 space-y-0.5 border-l border-border pl-2">
                    {db.tables.map((table) => {
                      const qualified = `${db.name}.${table}`;
                      return (
                        <div
                          key={table}
                          className={cn(
                            "px-2 py-1.5 rounded-lg cursor-pointer rail-mono flex items-center gap-2.5 truncate",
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
          "flex items-center justify-between px-2.5 py-[7px] rounded-lg cursor-pointer rail-label",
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
        <div className="ml-6 mt-0.5 space-y-0.5 border-l border-border pl-2">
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
                "px-2 py-1.5 rounded-lg cursor-pointer rail-mono flex items-center gap-2.5 truncate",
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
