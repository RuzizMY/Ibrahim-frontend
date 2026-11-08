"use client";

// docs/APPS.md "one shared context bar" — Application / Environment / live version /
// time range, on every application view. Picking an environment or a range here
// is what every panel and every link out of the app reads (lib/app-context.ts),
// so nobody re-picks production on each tab.

import { useEffect } from "react";
import { ChevronRight } from "lucide-react";
import { StatusDot } from "@/components/ops";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useApplication, useApplicationDeployments } from "@/hooks/api/useApplications";
import { CONTEXT_RANGES, seedScopeFromUrl, useAppContextStore, useAppScope } from "@/lib/app-context";
import type { MetricRange } from "@/lib/api/endpoints/applications";
import { liveByEnvironment } from "@/lib/app-live";
import { relativeTime } from "@/lib/infra-format";

export function AppContextBar({ appId }: { appId: string }) {
  const app = useApplication(appId).data;
  const deployments = useApplicationDeployments(appId, 25);
  const scope = useAppScope(appId);
  const setEnvironment = useAppContextStore((s) => s.setEnvironment);
  const setRange = useAppContextStore((s) => s.setRange);

  useEffect(() => seedScopeFromUrl(appId), [appId]);

  const envs = app?.environments ?? [];
  const env =
    envs.find((e) => e.id === scope.environmentId) ?? envs.find((e) => e.slot === "production") ?? envs[0] ?? null;
  const live = env ? liveByEnvironment(deployments.data?.items ?? []).get(env.slot) : undefined;

  if (!app) return null;

  return (
    <div className="flex flex-wrap items-center gap-x-1.5 gap-y-2 text-xs text-muted-foreground">
      <span className="truncate font-medium text-foreground">{app.name}</span>
      <ChevronRight className="size-3 shrink-0 text-fg-subtle" />
      {envs.length > 0 && env ? (
        <Select value={env.id} onValueChange={(v) => setEnvironment(appId, v ?? undefined)}>
          <SelectTrigger size="sm" className="h-7 min-w-0 gap-1.5 px-2 text-xs" aria-label="Environment">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {envs.map((e) => (
              <SelectItem key={e.id} value={e.id}>
                {e.name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      ) : (
        <span>no environments</span>
      )}
      <ChevronRight className="size-3 shrink-0 text-fg-subtle" />
      <span className="inline-flex items-center gap-1.5 tabular-nums">
        <StatusDot status={live ? "ok" : "neutral"} />
        {live ? <span className="text-foreground">{live.version}</span> : "nothing live"}
      </span>
      <ChevronRight className="size-3 shrink-0 text-fg-subtle" />
      <Select value={scope.range} onValueChange={(v) => v && setRange(appId, v as MetricRange)}>
        <SelectTrigger size="sm" className="h-7 min-w-0 gap-1.5 px-2 text-xs" aria-label="Time range">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {CONTEXT_RANGES.map((r) => (
            <SelectItem key={r.value} value={r.value}>
              {r.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      {deployments.dataUpdatedAt > 0 && (
        <span className="ml-auto text-[11px] text-fg-subtle tabular-nums">
          refreshed {relativeTime(new Date(deployments.dataUpdatedAt).toISOString())}
        </span>
      )}
    </div>
  );
}
