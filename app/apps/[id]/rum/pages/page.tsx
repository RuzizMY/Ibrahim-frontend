"use client";

// docs/ANALYTICS.md R2 — Real users → Pages: each page by views, with how long people stay,
// how many errors it raised and its Web Vitals at p75. Paths are the SCRUBBED ones —
// ids, emails and tokens were templated at ingest (`/orders/:id`), so one row is one page,
// not one row per order.

import { use } from "react";
import Link from "next/link";
import { LedgerCard, ledgerRow, SortHead, StatusPill, useSort } from "@/components/ops";
import { QueryState } from "@/components/api/QueryState";
import {
  PartialNotice,
  RumEmpty,
  RumPage,
  RumReadError,
  fmtCount,
  fmtMs,
  fmtVital,
  rumHref,
  vitalTone,
} from "@/components/rum/shared";
import { useRumPages } from "@/hooks/api/useRum";
import type { RumPageRow } from "@/lib/api/endpoints/rum";
import { useRumScope } from "@/lib/rum-scope";

type Key = "path" | "views" | "sessions" | "duration" | "errors" | "lcp" | "inp" | "cls";

function Vital({ name, value }: { name: string; value: number | null }) {
  if (value == null) return <span className="text-muted-foreground">—</span>;
  return <StatusPill status={vitalTone(name, value)}>{fmtVital(name, value)}</StatusPill>;
}

const ACCESSORS: Record<Key, (r: RumPageRow) => string | number | null> = {
  path: (r) => r.path,
  views: (r) => r.views,
  sessions: (r) => r.sessions,
  duration: (r) => r.medianDurationMs,
  errors: (r) => r.errors,
  lcp: (r) => r.lcpP75,
  inp: (r) => r.inpP75,
  cls: (r) => r.clsP75,
};

export default function RumPagesPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const scope = useRumScope(id);
  const q = useRumPages(id, { ...scope, limit: 100 });
  const rows = q.data?.items ?? [];
  const { sorted, sort, toggle: onSort } = useSort<RumPageRow, Key>(rows, ACCESSORS, { key: "views", dir: "desc" });
  const head = (label: string, key: Key, right = true) => (
    <SortHead label={label} sortKey={key} sort={sort} onSort={onSort} className={right ? "text-right" : undefined} />
  );

  return (
    <RumPage
      appId={id}
      title="Pages"
      empty={!q.isLoading && !q.isError && rows.length === 0}
      description="Each page people opened, with time on page (median), errors raised on it and its Web Vitals at p75."
    >
      {q.isError ? (
        <RumReadError error={q.error} onRetry={() => q.refetch()} />
      ) : (
        <>
          <PartialNotice data={q.data} />
          <LedgerCard title="Pages" description={`last ${scope.rangeLabel} · top 100 by activity`}>
            <QueryState
              isLoading={q.isLoading}
              isEmpty={false}
              skeleton={<div className="p-6 text-sm text-muted-foreground">Loading…</div>}
            >
              {rows.length === 0 ? (
                <RumEmpty appId={id} what="page views" />
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-sm">
                    <thead>
                      <tr className="border-b border-border">
                        {head("Page", "path", false)}
                        {head("Views", "views")}
                        {head("Sessions", "sessions")}
                        {head("Time on page", "duration")}
                        {head("Errors", "errors")}
                        {head("LCP", "lcp")}
                        {head("INP", "inp")}
                        {head("CLS", "cls")}
                      </tr>
                    </thead>
                    <tbody>
                      {sorted.map((r) => (
                        <tr key={r.path} className={ledgerRow}>
                          <td className="max-w-96">
                            <Link
                              href={`${rumHref(id, "sessions")}?path=${encodeURIComponent(r.path)}`}
                              className="block truncate hover:underline"
                              title={`Sessions that opened ${r.path}`}
                            >
                              {r.path}
                            </Link>
                          </td>
                          <td className="text-right tabular-nums">{fmtCount(r.views)}</td>
                          <td className="text-right tabular-nums">{fmtCount(r.sessions)}</td>
                          <td className="text-right tabular-nums">{fmtMs(r.medianDurationMs)}</td>
                          <td className="text-right tabular-nums">
                            {r.errors ? <StatusPill status="error">{fmtCount(r.errors)}</StatusPill> : <span className="text-muted-foreground">0</span>}
                          </td>
                          <td className="text-right"><Vital name="LCP" value={r.lcpP75} /></td>
                          <td className="text-right"><Vital name="INP" value={r.inpP75} /></td>
                          <td className="text-right"><Vital name="CLS" value={r.clsP75} /></td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </QueryState>
          </LedgerCard>
        </>
      )}
    </RumPage>
  );
}
