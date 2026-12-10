"use client";

// An application's own navigation, rendered in the SIDEBAR rather than as a tab
// row on the page: open an app and the sidebar drills into it — the app's name on
// top, then every group (Overview · Monitoring · Deploys · Security & testing · Hosting ·
// Settings · Real users) with all of its pages listed under it.
//
// The groups are the ones PLAN_13 S4 / docs/APPS.md settled on for the old
// AppTabs; nothing was removed and no route changed, so every deep link still
// resolves. On the collapsed rail each group is a flyout (Sidebar renders
// `appNavGroups` through its own NavIconMenu).

import {
  Activity,
  Bug,
  Boxes,
  Cloud,
  Gauge,
  GitBranch,
  Globe,
  HeartPulse,
  History,
  KeyRound,
  LayoutDashboard,
  ListTree,
  MonitorSmartphone,
  Network,
  Package,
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
import { useApplication, useApplications } from "@/hooks/api/useApplications";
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
    ],
  },
  {
    label: "Deploys",
    icon: Rocket,
    pages: [
      { segment: "timeline", label: "Timeline", icon: History },
      { segment: "deployments", label: "Deployments", icon: Rocket },
      { segment: "releases", label: "Releases", icon: Package },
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
  {
    label: "Hosting",
    icon: Server,
    pages: [
      { segment: "kubernetes", label: "Kubernetes", icon: Boxes },
      { segment: "cloud", label: "Cloud", icon: Cloud },
      { segment: "edge", label: "Edge", icon: Network },
    ],
  },
  {
    label: "Settings",
    icon: Settings,
    pages: [
      { segment: "domains", label: "Domains", icon: Globe },
      { segment: "environment", label: "Variables & environments", icon: Variable },
      { segment: "scaling", label: "Scaling & storage", icon: Scaling },
      { segment: "relations", label: "Relationships", icon: ListTree },
      { segment: "rum/install", label: "Real-user monitoring", icon: KeyRound },
      { segment: "settings", label: "Build & repo", icon: SlidersHorizontal },
    ],
  },
  // docs/ANALYTICS.md R2 — real-user monitoring. The overview has a segment of its own
  // because a segment matches every path below it (`rum` would light up on all of them).
  // Traffic lives here, not under Monitoring: since R5 it reads RUM sessions
  // (`/applications/:id/rum/traffic`). Install is setup, so it sits under Settings.
  {
    label: "Real users",
    icon: MonitorSmartphone,
    pages: [
      { segment: "rum/overview", label: "Overview", icon: MonitorSmartphone },
      { segment: "rum/sessions", label: "Sessions", icon: UsersRound },
      { segment: "rum/pages", label: "Pages", icon: PanelsTopLeft },
      { segment: "rum/errors", label: "Errors", icon: Bug },
      { segment: "traffic", label: "Traffic", icon: Waypoints },
    ],
  },
];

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
  return (
    <EntitySidebarPanel
      title={app?.name ?? "Application"}
      icon={Rocket}
      base={appBase(appId)}
      groups={GROUPS}
      pathname={pathname}
      listHref="/apps"
      listLabel="All apps"
    />
  );
}

/** Topbar: this application's name, and a menu to switch to another one. */
function AppCrumb({ id }: { id: string }) {
  const [open, setOpen] = useState(false);
  const app = useApplication(id).data;
  const list = useApplications({ limit: 100 }, { enabled: open });
  return (
    <EntityCrumb
      title={app?.name ?? "Application"}
      currentId={id}
      items={(list.data?.items ?? []).map((a) => ({ id: a.id, name: a.name }))}
      isLoading={list.isLoading}
      open={open}
      onOpenChange={setOpen}
      hrefFor={appBase}
      listHref="/apps"
      listLabel="All apps"
      noun="apps"
    />
  );
}

export const APP_NAV: EntityNavDescriptor = {
  section: "Applications",
  idFromPath: appIdFromPath,
  Panel: ({ id, pathname }) => <AppSidebarPanel appId={id} pathname={pathname} />,
  Crumb: AppCrumb,
  railGroups: (id, search) => entityRailGroups(GROUPS, appBase(id), search),
};
