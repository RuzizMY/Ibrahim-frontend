"use client";

// docs/APPS.md "one shared context" — environment / live version / time range for
// every application view. It lives in the TOPBAR, after the app switcher
// (`workspace / app ● running / Staging ⌄ / ● 6384752 / Last 15 minutes ⌄`), not
// as a second breadcrumb on each page: one place says which app, which
// environment and which window you are looking at. Picking an environment or a
// range here is what every panel and every link out of the app reads
// (lib/app-context.ts), so nobody re-picks production on each page.

import { useEffect } from "react";
import { StatusDot } from "@/components/ops";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useApplication, useApplicationDeployments } from "@/hooks/api/useApplications";
import { CONTEXT_RANGES, seedScopeFromUrl, useAppContextStore, useAppScope } from "@/lib/app-context";
import type { MetricRange } from "@/lib/api/endpoints/applications";
import { liveByEnvironment } from "@/lib/app-live";
import { relativeTime } from "@/lib/infra-format";
import { cn } from "@/lib/utils";

/** Seeds the scope from `?env=&range=` on an app page; draws nothing. */
export function useSeedAppScope(appId: string) {
  useEffect(() => seedScopeFromUrl(appId), [appId]);
}

/** A select trigger that reads as a crumb: no box until hovered. */
const crumbTrigger =
  "h-8 min-w-0 gap-1 border-0 bg-transparent px-2 text-sm font-medium text-foreground shadow-none hover:bg-accent dark:bg-transparent dark:hover:bg-accent aria-expanded:bg-accent";

function Sep({ className }: { className?: string }) {
  return (
    <span aria-hidden className={cn("select-none text-muted-foreground/50", className)}>
      /
    </span>
  );
}

/** The topbar segments after the app switcher: environment, live version, range. */
export function AppScopeCrumb({ appId }: { appId: string }) {
  const app = useApplication(appId).data;
  const deployments = useApplicationDeployments(appId, 25);
  const scope = useAppScope(appId);
  const setEnvironment = useAppContextStore((s) => s.setEnvironment);
  const setRange = useAppContextStore((s) => s.setRange);

  if (!app) return null;

  const envs = app.environments ?? [];
  const env =
    envs.find((e) => e.id === scope.environmentId) ?? envs.find((e) => e.slot === "production") ?? envs[0] ?? null;
  const live = env ? liveByEnvironment(deployments.data?.items ?? []).get(env.slot) : undefined;
  const refreshed =
    deployments.dataUpdatedAt > 0 ? `refreshed ${relativeTime(new Date(deployments.dataUpdatedAt).toISOString())}` : "";

  return (
    <>
      {env && (
        <>
          <Sep className="hidden sm:inline" />
          <Select value={env.id} onValueChange={(v) => setEnvironment(appId, v ?? undefined)}>
            <SelectTrigger className={cn(crumbTrigger, "hidden sm:flex")} aria-label="Environment">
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

          <Sep className="hidden lg:inline" />
          <span
            className="hidden max-w-36 items-center gap-1.5 px-1 text-sm tabular-nums lg:inline-flex"
            title={live ? `Live in ${env.name}: ${live.version}${refreshed ? ` · ${refreshed}` : ""}` : `Nothing live in ${env.name}`}
          >
            <StatusDot status={live ? "ok" : "neutral"} />
            <span className={cn("truncate", live ? "text-foreground" : "text-muted-foreground")}>
              {live ? live.version : "nothing live"}
            </span>
          </span>
        </>
      )}

      <Sep className="hidden md:inline" />
      <Select value={scope.range} onValueChange={(v) => v && setRange(appId, v as MetricRange)}>
        <SelectTrigger className={cn(crumbTrigger, "hidden font-normal text-muted-foreground md:flex")} aria-label="Time range">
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
    </>
  );
}
