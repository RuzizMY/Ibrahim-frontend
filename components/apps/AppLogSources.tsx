"use client";

// Runtime → Collected: WHERE this application's lines come from, and the one
// control that fixes "it's empty".
//
// A line is this app's when it carries the app's id (every deploy stamps it), OR
// when it comes from a service somebody linked here — a service that ships logs
// without the id (an existing deployment, a sidecar, a host log file). The link is
// an ordinary `observed_as → telemetry_service` relationship (docs/APPS.md), so
// it shows on the relationship map too and is removed the same way.

import { Link2, Loader2, X } from "lucide-react";
import { useMemo } from "react";
import { toast } from "@/components/api/toast";
import { Pill } from "@/components/ops";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useAddAppRelation, useAppRelations, useRemoveAppRelation } from "@/hooks/api/useApplications";
import { useLogFacets } from "@/hooks/api/useTelemetry";
import type { AppEnvironment, AppRelation } from "@/lib/api/endpoints/applications";
import type { TelemetryFilter } from "@/lib/api/endpoints/telemetry";

const isServiceLink = (r: AppRelation) => r.kind === "observed_as" && r.entity.type === "telemetry_service";

/** The services whose lines count as this app's, for one environment. */
export function useLinkedLogServices(appId: string, environmentId: string | undefined) {
  const query = useAppRelations(appId, environmentId);
  const links = useMemo(() => (query.data?.relations ?? []).filter(isServiceLink), [query.data]);
  return { links, isLoading: query.isLoading };
}

/**
 * The scope the explorer pins: this app's id (in this environment), OR any linked
 * service. Null when nothing is linked — the plain id filter then stays a flat
 * filter, which keeps "Alert on this search" available.
 */
export function appLogScope(
  appId: string,
  envValue: string | null,
  links: AppRelation[],
): { scope: TelemetryFilter[]; anyOf?: TelemetryFilter[][] } {
  const own: TelemetryFilter[] = [
    { field: "appId", op: "eq", value: appId },
    ...(envValue ? [{ field: "environment", op: "eq" as const, value: envValue }] : []),
  ];
  // `in` is comma-separated, so a name containing one cannot be listed
  const names = [...new Set(links.map((l) => l.entity.id))].filter((n) => n && !n.includes(","));
  if (names.length === 0) return { scope: own };
  return { scope: [], anyOf: [own, [{ field: "service.name", op: "in", value: names.join(",") }]] };
}

export function AppLogSources({
  appId,
  environment,
  links,
}: {
  appId: string;
  environment: AppEnvironment | null;
  links: AppRelation[];
}) {
  const addM = useAddAppRelation();
  const removeM = useRemoveAppRelation();
  // services that shipped anything this week — what can be linked
  const facets = useLogFacets({ from: "now-7d", filters: [], size: 50 });
  const linked = new Set(links.map((l) => l.entity.id));
  const candidates = (facets.data?.items["service.name"] ?? []).filter(
    (b) => b.value && b.value !== "—" && !linked.has(b.value),
  );

  const link = (name: string) =>
    addM.mutate(
      {
        id: appId,
        body: {
          environmentId: environment?.id ?? null,
          kind: "observed_as",
          entityType: "telemetry_service",
          entityId: name,
          entityName: name,
          evidence: "Linked by hand from Runtime logs",
        },
      },
      {
        onSuccess: () => toast.success(`Linked ${name}`),
        onError: (err) => toast.error(err instanceof Error ? err.message : "Could not link the service"),
      },
    );

  return (
    <div className="flex flex-wrap items-center gap-2 rounded-lg border border-border bg-card px-3 py-2 text-xs">
      <span className="text-muted-foreground">Showing lines from</span>
      <Pill title="Every deploy stamps this application's id on its workload">this app</Pill>
      {links.map((l) => (
        <Pill key={l.key} className="gap-1 text-foreground" title={l.evidence}>
          <Link2 className="size-3 text-muted-foreground" />
          {l.entity.name || l.entity.id}
          {/* a derived link is the platform's own (the stamped name) — only hand-made ones are removed here */}
          {l.manual && (
            <button
              type="button"
              aria-label={`Unlink ${l.entity.name || l.entity.id}`}
              title="Unlink — its lines stop showing here; nothing is deleted"
              disabled={removeM.isPending}
              onClick={() => removeM.mutate({ id: appId, key: l.key })}
              className="-mr-0.5 rounded-sm p-0.5 text-muted-foreground hover:bg-muted/60 hover:text-foreground"
            >
              <X className="size-3" />
            </button>
          )}
        </Pill>
      ))}

      <Select value="" onValueChange={(v) => v && link(v)} disabled={addM.isPending}>
        <SelectTrigger size="sm" className="h-6 w-auto gap-1.5 px-2 text-xs">
          {addM.isPending ? <Loader2 className="size-3 animate-spin" /> : <Link2 className="size-3" />}
          <SelectValue placeholder="Link a service" />
        </SelectTrigger>
        <SelectContent searchPlaceholder="Find a service…">
          {candidates.length === 0 ? (
            <div className="px-2 py-1.5 text-xs text-muted-foreground">
              {facets.isLoading ? "Reading services…" : "No other service shipped logs in the last 7 days"}
            </div>
          ) : (
            candidates.map((b) => (
              <SelectItem key={b.value} value={b.value}>
                {b.value}
                <span className="ml-2 text-muted-foreground tabular-nums">{b.count.toLocaleString()} lines</span>
              </SelectItem>
            ))
          )}
        </SelectContent>
      </Select>

      <span className="basis-full text-[11px] text-fg-subtle sm:basis-auto">
        {links.some((l) => l.manual)
          ? `Linked for ${environment?.name ?? "every environment"} — also on the relationship map.`
          : "Empty? The service that writes this app's logs may not carry its id — link it."}
      </span>
    </div>
  );
}
