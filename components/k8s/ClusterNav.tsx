"use client";

// One cluster's navigation, in the sidebar — the six task views and the Advanced
// drawer that used to sit as a tab row + dropdown on /kubernetes/clusters/[id].
// Views stay in `?view=` because that shape is already deep-linked everywhere
// (object actions, shell links, the KubernetesNav Advanced menu, docs/KUBE.md).

import {
  Activity,
  ArrowLeftRight,
  Boxes,
  LayoutDashboard,
  Route,
  Server,
  ShieldAlert,
  Wrench,
} from "lucide-react";
import { useState } from "react";
import { useCluster, useClusters } from "@/hooks/api/useK8s";
import { ADVANCED_VIEWS } from "@/components/k8s/KubernetesNav";
import {
  EntityCrumb,
  EntitySidebarPanel,
  entityRailGroups,
  type EntityNavDescriptor,
  type EntityNavGroup,
  type EntityNavQuery,
} from "@/components/layout/EntityNav";

/** The task views, in the order a person diagnosing something walks them. */
export const CLUSTER_TASK_VIEWS = [
  { view: "summary", label: "Summary", icon: LayoutDashboard },
  { view: "workloads", label: "Workloads", icon: Boxes },
  { view: "infrastructure", label: "Infrastructure", icon: Server },
  { view: "traffic", label: "Traffic", icon: Route },
  { view: "changes", label: "Changes", icon: ArrowLeftRight },
  { view: "issues", label: "Issues", icon: ShieldAlert },
] as const;

const VIEWS = new Set<string>([...CLUSTER_TASK_VIEWS.map((v) => v.view), ...ADVANCED_VIEWS.map((v) => v.view)]);
// the eleven-tab names still resolve, so a bookmark from before lands somewhere sensible
const LEGACY: Record<string, string> = {
  overview: "summary",
  nodes: "infrastructure",
  network: "traffic",
  storage: "config",
  helm: "changes",
  operations: "audit",
};

/** `?view=` → the view the page shows; unknown values read as the summary. */
export function resolveClusterView(raw: string): string {
  const v = LEGACY[raw] ?? raw;
  return VIEWS.has(v) ? v : "summary";
}

const QUERY: EntityNavQuery = { param: "view", fallback: "summary", resolve: resolveClusterView };

const GROUPS: EntityNavGroup[] = [
  { label: "Summary", icon: LayoutDashboard, pages: [{ segment: "summary", label: "Summary", icon: LayoutDashboard }] },
  {
    label: "Explore",
    icon: Activity,
    pages: CLUSTER_TASK_VIEWS.filter((v) => v.view !== "summary").map((v) => ({
      segment: v.view,
      label: v.label,
      icon: v.icon,
    })),
  },
  {
    label: "Advanced",
    icon: Wrench,
    pages: ADVANCED_VIEWS.map((v) => ({ segment: v.view, label: v.label, icon: v.icon })),
  },
];

function clusterIdFromPath(pathname: string): string | null {
  const m = /^\/kubernetes\/clusters\/([^/]+)$/.exec(pathname);
  return m ? decodeURIComponent(m[1]!) : null;
}

const clusterBase = (id: string) => `/kubernetes/clusters/${encodeURIComponent(id)}`;

function ClusterSidebarPanel({ id, pathname }: { id: string; pathname: string }) {
  const cluster = useCluster(id).data;
  return (
    <EntitySidebarPanel
      title={cluster?.name ?? "Cluster"}
      icon={Boxes}
      base={clusterBase(id)}
      groups={GROUPS}
      pathname={pathname}
      listHref="/kubernetes/infrastructure"
      listLabel="All clusters"
      query={QUERY}
    />
  );
}

/** Topbar: this cluster's name, and a menu to switch to another one. */
function ClusterCrumb({ id }: { id: string }) {
  const [open, setOpen] = useState(false);
  const cluster = useCluster(id).data;
  const list = useClusters(undefined, { enabled: open });
  return (
    <EntityCrumb
      title={cluster?.name ?? "Cluster"}
      currentId={id}
      items={(list.data?.items ?? []).map((c) => ({ id: c.id, name: c.name, hint: c.region || undefined }))}
      isLoading={list.isLoading}
      open={open}
      onOpenChange={setOpen}
      hrefFor={clusterBase}
      listHref="/kubernetes/infrastructure"
      listLabel="All clusters"
      noun="clusters"
    />
  );
}

export const CLUSTER_NAV: EntityNavDescriptor = {
  section: "Kubernetes",
  idFromPath: clusterIdFromPath,
  Panel: (props) => <ClusterSidebarPanel {...props} />,
  Crumb: ClusterCrumb,
  useRailGroups: (id, search) => entityRailGroups(GROUPS, clusterBase(id), search, QUERY),
};
