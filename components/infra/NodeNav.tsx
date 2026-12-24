"use client";

// One Fleet Agent node's navigation, in the sidebar — the nine views that used to
// be a tab row on /infrastructure/nodes/[id], grouped by what an operator came to
// do: read what it says (first — it is what a visit usually starts with), act on
// the host, or change how it is set up.

import {
  Activity,
  Archive,
  Database,
  FolderTree,
  Cpu,
  Globe,
  Package,
  KeyRound,
  LockKeyhole,
  LayoutDashboard,
  ListOrdered,
  Radio,
  ScrollText,
  Server,
  Settings,
  ShieldCheck,
  SquareTerminal,
  Telescope,
  Terminal,
  Wrench,
} from "lucide-react";
import { useState } from "react";
import { useInfraNode, useInfraNodes } from "@/hooks/api/useInfra";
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
    label: "Observe",
    icon: Telescope,
    pages: [
      { segment: "metrics", label: "Metrics", icon: Activity },
      { segment: "logs", label: "Logs", icon: ScrollText },
      { segment: "collectors", label: "Collectors", icon: Radio },
    ],
  },
  {
    label: "Operate",
    icon: Wrench,
    pages: [
      { segment: "commands", label: "Commands", icon: Terminal },
      { segment: "terminal", label: "Terminal", icon: SquareTerminal },
      { segment: "files", label: "Files", icon: FolderTree },
    ],
  },
  {
    label: "Host",
    icon: Globe,
    pages: [
      { segment: "web", label: "Web", icon: Globe },
      { segment: "software", label: "Software", icon: Package },
      { segment: "processes", label: "Processes", icon: Cpu },
      { segment: "databases", label: "Databases", icon: Database },
      { segment: "backups", label: "Backups", icon: Archive },
    ],
  },
  {
    label: "Configure",
    icon: Settings,
    pages: [
      { segment: "policy", label: "Policy", icon: ShieldCheck },
      { segment: "security", label: "Security", icon: LockKeyhole },
      { segment: "priority", label: "Priority", icon: ListOrdered },
      { segment: "agent", label: "Agent", icon: KeyRound },
    ],
  },
];

/** `/infrastructure/nodes/<id>/…` → `<id>`. */
export function nodeIdFromPath(pathname: string): string | null {
  const m = /^\/infrastructure\/nodes\/([^/]+)/.exec(pathname);
  return m ? decodeURIComponent(m[1]!) : null;
}

const nodeBase = (nodeId: string) => `/infrastructure/nodes/${encodeURIComponent(nodeId)}`;


export function NodeSidebarPanel({
  nodeId,
  pathname,
}: {
  nodeId: string;
  pathname: string;
}) {
  const node = useInfraNode(nodeId).data;
  return (
    <EntitySidebarPanel
      title={node?.name ?? "Server"}
      icon={Server}
      base={nodeBase(nodeId)}
      groups={GROUPS}
      pathname={pathname}
      listHref="/infrastructure"
      listLabel="All servers"
    />
  );
}

/** Topbar: this node's name, and a menu to switch to another one. */
function NodeCrumb({ id }: { id: string }) {
  const [open, setOpen] = useState(false);
  const node = useInfraNode(id).data;
  const list = useInfraNodes({ limit: 100 }, { enabled: open });
  return (
    <EntityCrumb
      title={node?.name ?? "Server"}
      currentId={id}
      items={(list.data?.items ?? []).map((n) => ({ id: n.id, name: n.name, hint: n.status }))}
      isLoading={list.isLoading}
      open={open}
      onOpenChange={setOpen}
      hrefFor={nodeBase}
      listHref="/infrastructure"
      listLabel="All servers"
      noun="servers"
    />
  );
}

export const NODE_NAV: EntityNavDescriptor = {
  section: "Infrastructure",
  idFromPath: nodeIdFromPath,
  Panel: ({ id, pathname }) => <NodeSidebarPanel nodeId={id} pathname={pathname} />,
  Crumb: NodeCrumb,
  useRailGroups: (id, search) => entityRailGroups(GROUPS, nodeBase(id), search),
};
