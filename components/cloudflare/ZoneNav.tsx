"use client";

// One Cloudflare zone's navigation, in the sidebar — the seven views that used to
// be a chip row on /cloudflare/[zoneId], grouped by what the edge is doing:
// what traffic it saw, what it blocks, and how it is configured.

import { BarChart3, Globe, LayoutDashboard, Lock, Network, Shield, ShieldAlert, Settings, Gauge } from "lucide-react";
import { useState } from "react";
import { useCloudflareAccounts, useCloudflareZone, useCloudflareZones } from "@/hooks/api/useCloudflare";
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

function ZoneSidebarPanel({ id, pathname }: { id: string; pathname: string }) {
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
    />
  );
}

/** Topbar: this zone's name, and a menu to switch to another zone on the same account. */
function ZoneCrumb({ id }: { id: string }) {
  const [open, setOpen] = useState(false);
  const accountId = useCloudflareAccounts().data?.items[0]?.id ?? "";
  const zone = useCloudflareZone(accountId, id, !!accountId).data;
  const list = useCloudflareZones(accountId, undefined, open);
  return (
    <EntityCrumb
      title={zone?.name ?? "Zone"}
      currentId={id}
      items={(list.data?.items ?? []).map((z) => ({ id: z.id, name: z.name }))}
      isLoading={list.isLoading}
      open={open}
      onOpenChange={setOpen}
      hrefFor={zoneBase}
      listHref="/cloudflare"
      listLabel="All zones"
      noun="zones"
    />
  );
}

export const ZONE_NAV: EntityNavDescriptor = {
  section: "Infrastructure",
  idFromPath: zoneIdFromPath,
  Panel: (props) => <ZoneSidebarPanel {...props} />,
  Crumb: ZoneCrumb,
  railGroups: (id, search) => entityRailGroups(GROUPS, zoneBase(id), search),
};
