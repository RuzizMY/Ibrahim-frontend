"use client";

// One Cloudflare zone's navigation, in the sidebar — the seven views that used to
// be a chip row on /cloudflare/[zoneId], grouped by what the edge is doing:
// what traffic it saw, what it blocks, and how it is configured.

import { BarChart3, Globe, LayoutDashboard, Lock, Network, Shield, ShieldAlert, Settings, Gauge } from "lucide-react";
import { useCloudflareAccounts, useCloudflareZone } from "@/hooks/api/useCloudflare";
import {
  EntitySidebarPanel,
  entityRailGroups,
  type EntityNavDescriptor,
  type EntityNavGroup,
} from "@/components/layout/EntityNav";

const GROUPS: EntityNavGroup[] = [
  { label: "Overview", icon: LayoutDashboard, pages: [{ segment: "", label: "Overview", icon: LayoutDashboard }] },
  {
    label: "Traffic",
    icon: BarChart3,
    pages: [
      { segment: "analytics", label: "Analytics", icon: BarChart3 },
      { segment: "threats", label: "Threats", icon: ShieldAlert },
    ],
  },
  {
    label: "Security",
    icon: Shield,
    pages: [
      { segment: "firewall", label: "Firewall", icon: Shield },
      { segment: "ssl", label: "SSL", icon: Lock },
    ],
  },
  {
    label: "Configuration",
    icon: Settings,
    pages: [
      { segment: "dns", label: "DNS", icon: Network },
      { segment: "cache", label: "Cache & Settings", icon: Gauge },
    ],
  },
];

function zoneIdFromPath(pathname: string): string | null {
  const m = /^\/cloudflare\/([^/]+)/.exec(pathname);
  return m ? decodeURIComponent(m[1]!) : null;
}

const zoneBase = (id: string) => `/cloudflare/${encodeURIComponent(id)}`;

function ZoneSidebarPanel({ id, pathname, onBack }: { id: string; pathname: string; onBack: () => void }) {
  // The page resolves the owning account itself; the first account is the one it
  // tries first, so this read shares its cache entry in the common case and the
  // title falls back to "Zone" in the rare multi-account one.
  const accountId = useCloudflareAccounts().data?.items[0]?.id ?? "";
  const zone = useCloudflareZone(accountId, id, !!accountId).data;
  return (
    <EntitySidebarPanel
      title={zone?.name ?? "Zone"}
      icon={Globe}
      base={zoneBase(id)}
      groups={GROUPS}
      pathname={pathname}
      listHref="/cloudflare"
      listLabel="All zones"
      onBack={onBack}
    />
  );
}

export const ZONE_NAV: EntityNavDescriptor = {
  section: "Infrastructure",
  idFromPath: zoneIdFromPath,
  Panel: (props) => <ZoneSidebarPanel {...props} />,
  railGroups: (id, search) => entityRailGroups(GROUPS, zoneBase(id), search),
};
