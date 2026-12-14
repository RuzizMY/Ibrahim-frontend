"use client";

// An application's own navigation, rendered in the SIDEBAR rather than as a tab
// row on the page: open an app and the sidebar drills into it — the app's name on
// top, then every group (Overview · Monitoring · Deploys · Security & testing · Hosting ·
// Settings · Real users) with all of its pages listed under it.
//
// Real users (RUM) is browser data — page views, Web Vitals, JS errors from
// `rum.js` running in a page — so it is only listed where a browser can load the
// app: `web` and `static` always, `api` and `worker` never, and `docker` / `k8s`
// (which may or may not serve a site) once the app has a RUM key. Those two keep
// Settings → Real-user monitoring as the way to set it up. No route was removed:
// a deep link to `/apps/<id>/rum/…` still resolves.
//
// The groups are the ones PLAN_13 S4 / docs/APPS.md settled on for the old
// AppTabs; nothing was removed and no route changed, so every deep link still
// resolves. On the collapsed rail each group is a flyout (Sidebar renders
// `appNavGroups` through its own NavIconMenu).

import {
  Activity,
  Bug,
  Gauge,
  GitBranch,
  Globe,
  HeartPulse,
  KeyRound,
  LayoutDashboard,
  ListTree,
  MonitorSmartphone,
  Network,
  PanelsTopLeft,
  Rocket,
  ScrollText,
  Settings,
  Shield,
  ShieldCheck,
  Server,
  SlidersHorizontal,
  Scaling,
  UsersRound,
  Variable,
  Waypoints,
  Zap,
} from "lucide-react";
import { useState } from "react";
import { useAppDomains, useApplication, useApplications } from "@/hooks/api/useApplications";
import { useRumSetup } from "@/hooks/api/useRum";
import { rumApplies } from "@/lib/rum-scope";
import { APP_STATUS_META, useAppRunStatus } from "@/components/apps/app-status";
import { AppScopeCrumb } from "@/components/apps/AppContextBar";
import {
  EntityCrumb,
  EntitySidebarPanel,
  entityRailGroups,
  type EntityNavDescriptor,
  type EntityNavGroup,
} from "@/components/layout/EntityNav";

const GROUPS: EntityNavGroup[] = [
  { label: "Overview", icon: LayoutDashboard, pages: [{ segment: "", label: "Overview", icon: LayoutDashboard }] },
  {
    label: "Monitoring",
    icon: Activity,
    pages: [
      { segment: "metrics", label: "Health", icon: HeartPulse },
      { segment: "logs", label: "Logs & traces", icon: ScrollText },
      // requests as Cloudflare saw them — web and API alike; listed only while a domain is behind Cloudflare
      { segment: "edge", label: "Edge traffic", icon: Network },
    ],
  },
  {
    label: "Deploys",
    icon: Rocket,
    pages: [
      { segment: "deployments", label: "Deployments", icon: Rocket },
      { segment: "pipeline", label: "Pipeline", icon: GitBranch },
      { segment: "ci", label: "CI health", icon: Gauge },
    ],
  },
  {
    label: "Security & testing",
    icon: ShieldCheck,
    pages: [
      { segment: "security", label: "Security", icon: Shield },
      { segment: "performance", label: "Performance", icon: Zap },
    ],
  },
  // One page for where the app runs: the deploy target, then whichever of a
  // Kubernetes workload / cloud resources / servers sits under it. `kubernetes` and
  // `cloud` redirect here.
  { label: "Hosting", icon: Server, pages: [{ segment: "hosting", label: "Hosting", icon: Server }] },
  {
    label: "Settings",
    icon: Settings,
    pages: [
      // first: the app's name, description, build, run and danger zone live here —
      // "Build & repo" hid the name from anyone looking to rename the app
      { segment: "settings", label: "General", icon: SlidersHorizontal },
      { segment: "domains", label: "Domains", icon: Globe },
      { segment: "environment", label: "Environments", icon: Variable },
      { segment: "scaling", label: "Scaling & storage", icon: Scaling },
      { segment: "relations", label: "Relationships", icon: ListTree },
      { segment: "rum/install", label: "RUM setup", icon: KeyRound },
    ],
  },
  // docs/ANALYTICS.md R2 — real-user monitoring. The overview has a segment of its own
  // because a segment matches every path below it (`rum` would light up on all of them).
  // Visitors (segment `traffic`) lives here, not under Monitoring: since R5 it reads RUM
  // sessions (`/applications/:id/rum/traffic`). Named Visitors so it is never confused with
  // Edge traffic. Install is setup, so it sits under Settings.
  {
    label: "Real users",
    icon: MonitorSmartphone,
    pages: [
      { segment: "rum/overview", label: "Overview", icon: MonitorSmartphone },
      { segment: "rum/sessions", label: "Sessions", icon: UsersRound },
      { segment: "rum/pages", label: "Pages", icon: PanelsTopLeft },
      { segment: "rum/errors", label: "Errors", icon: Bug },
      { segment: "traffic", label: "Visitors", icon: Waypoints },
    ],
  },
];

const RUM_GROUP = "Real users";
const RUM_SETUP_SEGMENT = "rum/install";

const EDGE_SEGMENT = "edge";

type RumNav = "full" | "setup" | "none";

function groupsFor(rum: RumNav, edge: boolean): EntityNavGroup[] {
  const hidden = new Set<string>();
  if (rum === "none") hidden.add(RUM_SETUP_SEGMENT);
  if (!edge) hidden.add(EDGE_SEGMENT);
  return GROUPS.filter((g) => rum === "full" || g.label !== RUM_GROUP)
    .map((g) => ({ ...g, pages: g.pages.filter((p) => !hidden.has(p.segment)) }))
    .filter((g) => g.pages.length > 0);
}

/**
 * This application's sidebar groups: RUM only where a browser can reach the app,
 * Edge traffic only while one of its domains is served through Cloudflare (any
 * environment — the page itself scopes to the context bar's).
 */
function useAppGroups(appId: string): EntityNavGroup[] {
  const kind = useApplication(appId).data?.kind;
  // still loading: add RUM once the kind is known rather than flash it away
  const applies = kind ? rumApplies(kind) : "no";
  const setup = useRumSetup(appId, { enabled: applies === "maybe" });
  const hasKey = setup.data?.keys.some((k) => !k.revokedAt) ?? false;
  const edge = (useAppDomains(appId).data?.items ?? []).some((d) => d.zoneId && d.cloudAccountId);
  return groupsFor(applies === "yes" ? "full" : applies === "no" ? "none" : hasKey ? "full" : "setup", edge);
}

/** `/apps/<id>/…` → `<id>`; null for `/apps`, `/apps/new` and everything else. */
export function appIdFromPath(pathname: string): string | null {
  const m = /^\/apps\/([^/]+)/.exec(pathname);
  if (!m || m[1] === "new") return null;
  return decodeURIComponent(m[1]!);
}

const appBase = (appId: string) => `/apps/${encodeURIComponent(appId)}`;


/** The drilled sidebar for one application. */
export function AppSidebarPanel({
  appId,
  pathname,
}: {
  appId: string;
  pathname: string;
}) {
  const app = useApplication(appId).data;
  const groups = useAppGroups(appId);
  return (
    <EntitySidebarPanel
      title={app?.name ?? "Application"}
      icon={Rocket}
      base={appBase(appId)}
      groups={groups}
      pathname={pathname}
      listHref="/apps"
      listLabel="All apps"
    />
  );
}

/** Topbar: this application's name with a menu to switch to another one, then its scope. */
function AppCrumb({ id }: { id: string }) {
  const [open, setOpen] = useState(false);
  const app = useApplication(id).data;
  const list = useApplications({ limit: 100 }, { enabled: open });
  const run = useAppRunStatus(id);
  return (
    <>
      <EntityCrumb
        title={app?.name ?? "Application"}
        status={run.loading ? null : run}
        currentId={id}
        items={(list.data?.items ?? []).map((a) => ({
          id: a.id,
          name: a.name,
          // the current app's dot follows the live phase; siblings show their rollup
          status: a.id === id ? run.tone : APP_STATUS_META[a.status].tone,
        }))}
        isLoading={list.isLoading}
        open={open}
        onOpenChange={setOpen}
        hrefFor={appBase}
        listHref="/apps"
        listLabel="All apps"
        noun="apps"
      />
      {/* environment · live version · range — the scope every app view reads */}
      <AppScopeCrumb appId={id} />
    </>
  );
}

export const APP_NAV: EntityNavDescriptor = {
  section: "Applications",
  idFromPath: appIdFromPath,
  Panel: ({ id, pathname }) => <AppSidebarPanel appId={id} pathname={pathname} />,
  Crumb: AppCrumb,
  useRailGroups: function useAppRailGroups(id, search) {
    return entityRailGroups(useAppGroups(id), appBase(id), search);
  },
};
