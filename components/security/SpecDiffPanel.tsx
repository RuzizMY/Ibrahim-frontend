"use client";

// BURPSUITE Phase 7 — what the latest specification change did to security:
// the current version measured from the one before it.
import { ArrowRight } from "lucide-react";
import { Notice } from "@/components/ops";
import { useSecuritySpecDiff } from "@/hooks/api/useSecurity";
import { isApiError } from "@/lib/api/errors";
import type { SecuritySpecChange } from "@/lib/api/endpoints/security";
import { EndpointLabel, SeverityPill, day } from "./shared";

/** `changes` given = render those (a gate's own record); otherwise read the target's live diff. */
export function SpecChangeList({ changes }: { changes: Array<SecuritySpecChange & { blocking?: boolean }> }) {
  return (
    <ul className="divide-y divide-border">
      {changes.map((change, i) => (
        <li key={`${change.kind}:${change.method}:${change.path}:${i}`} className="flex items-start gap-3 px-3 py-2.5 sm:px-4">
          {change.regression ? <SeverityPill severity={change.severity} /> : <span className="w-[66px] shrink-0 pt-0.5 text-center text-[11px] text-fg-subtle">note</span>}
          <div className="min-w-0 flex-1">
            <p className="text-xs text-foreground">
              {change.title}
              {change.blocking && <span className="ml-2 rounded bg-error/12 px-1.5 py-0.5 text-[10px] text-error">blocks</span>}
            </p>
            <p className="mt-0.5 text-xs text-muted-foreground">{change.detail}</p>
            {change.path && <EndpointLabel method={change.method} path={change.path} className="text-[11px]" />}
          </div>
        </li>
      ))}
    </ul>
  );
}

export function SpecDiffPanel({ targetId }: { targetId: string }) {
  const { data, isLoading, error } = useSecuritySpecDiff({ targetId });
  if (isLoading) return <p className="p-4 text-xs text-fg-subtle">Comparing versions…</p>;
  if (error || !data) return <p className="p-4 text-xs text-error">{isApiError(error) ? error.message : "Could not compare specification versions"}</p>;
  if (!data.from) return <p className="p-4 text-xs text-fg-subtle">This API has one specification version ({data.to.version}). Import another to see what a change does.</p>;

  return (
    <div>
      <div className="flex flex-wrap items-center gap-2 border-b border-border px-3 py-2.5 text-xs sm:px-4">
        <span className="font-mono text-muted-foreground">{data.from.version}</span>
        <ArrowRight className="size-3 text-fg-subtle" />
        <span className="font-mono text-foreground">{data.to.version}</span>
        <span className="text-fg-subtle">imported {day(data.to.createdAt)}</span>
        <span className="ml-auto tabular-nums text-fg-subtle">
          {data.summary.regressions} weakened · {data.changes.length - data.summary.regressions} other
        </span>
      </div>
      {data.changes.length === 0 ? (
        <p className="p-4 text-xs text-fg-subtle">Nothing about security changed between these two versions.</p>
      ) : (
        <>
          {data.summary.regressions > 0 && (
            <div className="px-3 pt-3 sm:px-4">
              <Notice tone="warn">
                {data.summary.regressions} change{data.summary.regressions === 1 ? "" : "s"} in this version weaken{data.summary.regressions === 1 ? "s" : ""} security. Only paths inside the
                target&apos;s scope are compared.
              </Notice>
            </div>
          )}
          <SpecChangeList changes={data.changes} />
        </>
      )}
    </div>
  );
}
