"use client";

// docs/APPS.md "one shared context" — environment / live version / time range for
// every application view. It lives in the TOPBAR, after the app switcher
// (`workspace / app ● running / Staging · develop ⌄ / Last 15 minutes ⌄`), not
// as a second breadcrumb on each page: one place says which app, which
// environment (and the branch it deploys from) and which window you are looking at. Picking an environment or a
// range here is what every panel and every link out of the app reads
// (lib/app-context.ts), so nobody re-picks production on each page.

import { useEffect } from "react";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useApplication } from "@/hooks/api/useApplications";
import { CONTEXT_RANGES, seedScopeFromUrl, useAppContextStore, useAppScope } from "@/lib/app-context";
import type { AppEnvironment, MetricRange } from "@/lib/api/endpoints/applications";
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

function envLabel(env: AppEnvironment) {
  return env.branchPattern ? `${env.name} · ${env.branchPattern}` : env.name;
}

/** An environment as the crumb names it: its name, then the branch it deploys from. */
function EnvLabel({ env }: { env: AppEnvironment }) {
  return (
    <span className="truncate">
      {env.name}
      {env.branchPattern && <span className="font-normal text-muted-foreground"> · {env.branchPattern}</span>}
    </span>
  );
}

/** The topbar segments after the app switcher: environment (with its branch), range. */
export function AppScopeCrumb({ appId }: { appId: string }) {
  const app = useApplication(appId).data;
  const scope = useAppScope(appId);
  const setEnvironment = useAppContextStore((s) => s.setEnvironment);
  const setRange = useAppContextStore((s) => s.setRange);

  if (!app) return null;

  const envs = app.environments ?? [];
  const env =
    envs.find((e) => e.id === scope.environmentId) ?? envs.find((e) => e.slot === "production") ?? envs[0] ?? null;

  return (
    <>
      {env && (
        <>
          <Sep className="hidden sm:inline" />
          <Select value={env.id} onValueChange={(v) => setEnvironment(appId, v ?? undefined)}>
            <SelectTrigger
              className={cn(crumbTrigger, "hidden min-w-20 max-w-[22rem] sm:flex lg:max-w-[28rem]")}
              aria-label="Environment"
              title={envLabel(env)}
            >
              <SelectValue>{() => <EnvLabel env={env} />}</SelectValue>
            </SelectTrigger>
            <SelectContent>
              {envs.map((e) => (
                <SelectItem key={e.id} value={e.id}>
                  <EnvLabel env={e} />
                </SelectItem>
              ))}
            </SelectContent>
          </Select>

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
