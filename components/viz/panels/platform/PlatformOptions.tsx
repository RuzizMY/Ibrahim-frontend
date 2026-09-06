"use client";

// Choosing what a platform panel draws, and what it is pinned to.
//
// One component, used by BOTH the dashboard studio's properties rail and the
// `/visualize` builder — a rollup configured in one place and a rollup
// configured in the other are the same object, and two forms would be two
// chances for them to disagree about what a scope means.
//
// What is offered comes from the catalog, never from a list typed here: the
// rollup names come from the catalog's keys, and whether a range or a subject
// is shown comes from that rollup's own `ranged` / `scope`. A control that
// would do nothing is not rendered, which is why a `service-health` panel is
// never asked which service it means.

import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { useServices } from "@/hooks/api/useObserve";
import { useApplications } from "@/hooks/api/useApplications";
import { useInfraNodes } from "@/hooks/api/useInfra";
import { useClusters } from "@/hooks/api/useK8s";
import type { PlatformPanelId, PlatformRange, VizPanelConfig } from "@/lib/viz-types";
import { PLATFORM_PANEL_CATALOG, PLATFORM_PANEL_IDS, PLATFORM_SOURCES } from "./rollups";
import type { PlatformScopeKind } from "./shared";

const RANGES: PlatformRange[] = ["15m", "1h", "6h", "24h", "7d"];

/** Which config key a scope writes to, and how its chooser reads. */
const SCOPE_META: Record<
  PlatformScopeKind,
  { key: "serviceId" | "appId" | "nodeId" | "clusterId"; label: string; placeholder: string; note: string }
> = {
  service: {
    key: "serviceId",
    label: "Service",
    placeholder: "Whichever is worst",
    note: "Unpinned, it shows the service in the worst state — the one an operator opened the page for.",
  },
  app: {
    key: "appId",
    label: "Application",
    placeholder: "The first application",
    note: "Unpinned, it reads the first application, so a workspace with one app needs no configuration.",
  },
  node: {
    key: "nodeId",
    label: "Host",
    placeholder: "The first node",
    note: "Unpinned, it reads the first enrolled node.",
  },
  cluster: {
    key: "clusterId",
    label: "Cluster",
    placeholder: "Every cluster",
    note: "Unpinned, it adds up every connected cluster instead of reporting one.",
  },
};

/** The entity list a scope offers. Only the one in use is fetched. */
function useScopeOptions(scope: PlatformScopeKind | undefined) {
  const services = useServices({ limit: 100 }, { enabled: scope === "service" });
  const apps = useApplications({ limit: 100 }, { enabled: scope === "app" });
  const nodes = useInfraNodes({ limit: 100 }, { enabled: scope === "node" });
  const clusters = useClusters(undefined, { enabled: scope === "cluster" });

  if (scope === "service") return (services.data?.items ?? []).map((s) => ({ id: s.id, name: s.name }));
  if (scope === "app") return (apps.data?.items ?? []).map((a) => ({ id: a.id, name: a.name }));
  if (scope === "node") return (nodes.data?.items ?? []).map((n) => ({ id: n.id, name: n.name }));
  if (scope === "cluster") return (clusters.data?.items ?? []).map((c) => ({ id: c.id, name: c.name }));
  return [];
}

export function PlatformOptions({
  config,
  onChange,
}: {
  config: VizPanelConfig;
  /** a partial patch — the caller merges it into the panel's stored config */
  onChange: (patch: VizPanelConfig) => void;
}) {
  const platform = config.platform ?? {};
  const def = platform.panel ? PLATFORM_PANEL_CATALOG[platform.panel] : null;
  const scope = def?.scope;
  const options = useScopeOptions(scope);
  const meta = scope ? SCOPE_META[scope] : null;

  const set = (patch: Partial<NonNullable<VizPanelConfig["platform"]>>) =>
    onChange({ platform: { ...platform, ...patch } });

  return (
    <div className="space-y-3">
      <div className="space-y-1.5">
        <Label className="text-xs">Rollup</Label>
        <Select
          value={platform.panel ?? null}
          onValueChange={(v) => {
            const next = (v as PlatformPanelId | null) ?? undefined;
            // Changing the rollup drops the old subject: a node id left behind
            // on a Kubernetes panel is a stored value nothing will ever read,
            // and the next reader would have no way to tell it was stale.
            set({ panel: next, serviceId: undefined, appId: undefined, nodeId: undefined, clusterId: undefined });
          }}
        >
          <SelectTrigger className="h-8 w-full text-xs">
            <SelectValue placeholder="Pick a rollup" />
          </SelectTrigger>
          <SelectContent>
            {PLATFORM_SOURCES.map((source) => {
              const ids = PLATFORM_PANEL_IDS.filter((id) => PLATFORM_PANEL_CATALOG[id].source === source);
              if (ids.length === 0) return null;
              return (
                <SelectGroup key={source}>
                  <SelectLabel>{source}</SelectLabel>
                  {ids.map((id) => (
                    <SelectItem key={id} value={id}>
                      {PLATFORM_PANEL_CATALOG[id].label}
                    </SelectItem>
                  ))}
                </SelectGroup>
              );
            })}
          </SelectContent>
        </Select>
        {def && <p className="text-[11px] text-muted-foreground">{def.hint}</p>}
      </div>

      {meta && (
        <div className="space-y-1.5">
          <Label className="text-xs">{meta.label}</Label>
          <Select
            value={platform[meta.key] ?? null}
            onValueChange={(v) => set({ [meta.key]: v ?? undefined })}
          >
            <SelectTrigger className="h-8 w-full text-xs">
              <SelectValue placeholder={meta.placeholder} />
            </SelectTrigger>
            <SelectContent>
              {options.map((option) => (
                <SelectItem key={option.id} value={option.id}>
                  {option.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <p className="text-[11px] text-muted-foreground">{meta.note}</p>
        </div>
      )}

      {def?.ranged && (
        <div className="space-y-1.5">
          <Label className="text-xs">Window</Label>
          <Select
            value={platform.range ?? "6h"}
            onValueChange={(v) => set({ range: (v as PlatformRange | null) ?? undefined })}
          >
            <SelectTrigger className="h-8 w-full text-xs">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {RANGES.map((r) => (
                <SelectItem key={r} value={r}>
                  Last {r}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      )}
    </div>
  );
}
