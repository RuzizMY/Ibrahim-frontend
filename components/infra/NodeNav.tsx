"use client";

// One Fleet Agent node's navigation, in the sidebar — the nine views that used to
// be a tab row on /infrastructure/nodes/[id], grouped by what an operator came to
// do: act on the host, read what it says, or change how it is set up.

import {
  Archive,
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
import { useInfraNode } from "@/hooks/api/useInfra";
import {
  EntitySidebarPanel,
  entityRailGroups,
  type EntityNavDescriptor,
  type EntityNavGroup,
} from "@/components/layout/EntityNav";

const GROUPS: EntityNavGroup[] = [
  { label: "Overview", icon: LayoutDashboard, pages: [{ segment: "", label: "Overview", icon: LayoutDashboard }] },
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
      { segment: "backups", label: "Backups", icon: Archive },
    ],
  },
  {
    label: "Observe",
    icon: Telescope,
    pages: [
      { segment: "logs", label: "Logs", icon: ScrollText },
      { segment: "collectors", label: "Collectors", icon: Radio },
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
      title={node?.name ?? "Node"}
      icon={Server}
      base={nodeBase(nodeId)}
      groups={GROUPS}
      pathname={pathname}
      listHref="/infrastructure"
      listLabel="All nodes"
    />
  );
}

export const NODE_NAV: EntityNavDescriptor = {
  section: "Infrastructure",
  idFromPath: nodeIdFromPath,
  Panel: ({ id, pathname }) => <NodeSidebarPanel nodeId={id} pathname={pathname} />,
  railGroups: (id, search) => entityRailGroups(GROUPS, nodeBase(id), search),
};
