"use client";

// An application's own navigation, rendered in the SIDEBAR rather than as a tab
// row on the page: open an app and the sidebar drills into it — the app's name on
// top, then every group (Overview · Monitoring · Deploys · Security & testing ·
// Hosting · Settings) with all of its pages listed under it.
//
// The groups are the ones PLAN_13 S4 / docs/APPS.md settled on for the old
// AppTabs; nothing was removed and no route changed, so every deep link still
// resolves. On the collapsed rail each group is a flyout (Sidebar renders
// `appNavGroups` through its own NavIconMenu).

import {
  Activity,
  Boxes,
  Cloud,
  Gauge,
  GitBranch,
  Globe,
  HeartPulse,
  History,
  LayoutDashboard,
  ListTree,
  Network,
  Package,
  Rocket,
  ScrollText,
  Settings,
  Shield,
  ShieldCheck,
  Server,
  SlidersHorizontal,
  Scaling,
  Variable,
  Waypoints,
  Zap,
} from "lucide-react";
import { useApplication } from "@/hooks/api/useApplications";
import {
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
      { segment: "traffic", label: "Traffic", icon: Waypoints },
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
      { segment: "scaling", label: "Scaling", icon: Scaling },
      { segment: "relations", label: "Relationships", icon: ListTree },
      { segment: "settings", label: "Build & repo", icon: SlidersHorizontal },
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
  onBack,
}: {
  appId: string;
  pathname: string;
  onBack: () => void;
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
      onBack={onBack}
    />
  );
}

export const APP_NAV: EntityNavDescriptor = {
  section: "Applications",
  idFromPath: appIdFromPath,
  Panel: ({ id, pathname, onBack }) => <AppSidebarPanel appId={id} pathname={pathname} onBack={onBack} />,
  railGroups: (id, search) => entityRailGroups(GROUPS, appBase(id), search),
};
