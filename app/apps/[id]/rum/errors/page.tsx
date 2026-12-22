"use client";

// docs/ANALYTICS.md R2 — Real users → Errors: JavaScript errors people hit, grouped. A group
// is `error.group` — the error type plus the first line of the message with numbers, ids
// and quoted values folded (modules/rum/scrub.ts → errorGroup), so one bug is one row.
// Selecting a group shows its newest occurrence: the message, the stack (scrubbed at
// ingest), where it happened and the session it happened in.
//
// `?group=` opens one group (seeded from the page's own `searchParams`).

import { use, useState } from "react";
import Link from "next/link";
import { Bug } from "lucide-react";
import { EmptyState, FocusRow, Frame, Meta, Panel } from "@/components/ops";
import { Button } from "@/components/ui/button";
import {
  PartialNotice,
  RumEmpty,
  RumPage,
  RumReadError,
  fmtCount,
  fmtTime,
  rumHref,
} from "@/components/rum/shared";
import { useRumErrors } from "@/hooks/api/useRum";
import { relativeTime } from "@/lib/infra-format";
import { useRumScope } from "@/lib/rum-scope";

export default function RumErrorsPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ group?: string | string[] }>;
}) {
  const { id } = use(params);
  const { group } = use(searchParams);
  const scope = useRumScope(id);
  const q = useRumErrors(id, { ...scope, limit: 100 });
  const items = q.data?.items ?? [];
  const [selected, setSelected] = useState<string | null>((Array.isArray(group) ? group[0] : group) ?? null);

  const current = items.find((e) => e.group === selected) ?? items[0] ?? null;

  return (
    <RumPage
      appId={id}
      title="Errors"
      empty={!q.isLoading && !q.isError && items.length === 0}
      description="Errors thrown in visitors' browsers, one row per bug. Messages and stacks were scrubbed of emails, tokens and card numbers before they were stored."
    >
      {q.isError ? (
        <RumReadError error={q.error} onRetry={() => q.refetch()} />
      ) : !q.isLoading && items.length === 0 ? (
        <Frame crumbs={["real users", "Errors"]}>
          {q.data?.total === 0 ? (
            <EmptyState icon={<Bug />} title="No errors in this range" description={`Nothing thrown in the last ${scope.rangeLabel}.`} />
          ) : (
            <RumEmpty appId={id} what="errors" />
          )}
        </Frame>
      ) : (
        <>
          <PartialNotice data={q.data} />
          <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)]">
            <Panel
              title="Error groups"
              meta={<Meta parts={[`${fmtCount(q.data?.total)} errors`, `${items.length} groups`, `last ${scope.rangeLabel}`]} />}
            >
              {q.isLoading ? (
                <p className="text-sm text-muted-foreground">Loading…</p>
              ) : (
                <div className="-mx-2 space-y-0.5">
                  {items.map((e) => (
                    <FocusRow
                      key={e.group}
                      status="error"
                      name={<span title={e.group}>{e.group}</span>}
                      secondary={`${fmtCount(e.count)} times · ${fmtCount(e.sessions)} sessions · last ${relativeTime(e.lastSeen)}`}
                      active={current?.group === e.group}
                      onSelect={() => setSelected(e.group)}
                    />
                  ))}
                </div>
              )}
            </Panel>

            {current && (
              <Panel title={current.type ?? "Error"} meta={<Meta parts={[`first ${relativeTime(current.firstSeen)}`, `last ${relativeTime(current.lastSeen)}`]} />}>
                <div className="space-y-4 text-sm">
                  <div>
                    <div className="text-xs text-muted-foreground">Newest message</div>
                    <p className="mt-1 break-words font-medium">{current.sample?.message ?? current.group}</p>
                  </div>

                  <dl className="grid grid-cols-[7rem_minmax(0,1fr)] gap-x-3 gap-y-2">
                    <dt className="text-muted-foreground">Occurrences</dt>
                    <dd className="tabular-nums">{fmtCount(current.count)}</dd>
                    <dt className="text-muted-foreground">Sessions</dt>
                    <dd className="tabular-nums">{fmtCount(current.sessions)}</dd>
                    <dt className="text-muted-foreground">Versions</dt>
                    <dd>{current.versions.length ? current.versions.join(", ") : "not reported"}</dd>
                    <dt className="text-muted-foreground">Pages</dt>
                    <dd className="min-w-0">
                      {current.pages.length
                        ? current.pages.map((p) => (
                            <Link key={p} href={`${rumHref(id, "sessions")}?path=${encodeURIComponent(p)}&errors=1`} className="mr-2 inline-block truncate hover:underline">
                              {p}
                            </Link>
                          ))
                        : "—"}
                    </dd>
                    <dt className="text-muted-foreground">Caught by</dt>
                    <dd>{current.sample?.source ?? "—"}</dd>
                    <dt className="text-muted-foreground">Newest in</dt>
                    <dd>
                      {[current.sample?.browser, fmtTime(current.sample?.at)].filter(Boolean).join(" · ")}
                    </dd>
                  </dl>

                  {current.sample?.stack ? (
                    <div>
                      <div className="text-xs text-muted-foreground">Stack (newest occurrence)</div>
                      <pre className="mt-1 max-h-80 overflow-auto rounded-md border border-border bg-elev-2/40 p-3 font-mono text-[11px] leading-relaxed whitespace-pre-wrap">
                        {current.sample.stack}
                      </pre>
                    </div>
                  ) : (
                    <p className="text-xs text-muted-foreground">No stack was sent with this error.</p>
                  )}

                  {current.sample?.sessionId && (
                    <Button
                      variant="outline"
                      size="sm"
                      render={
                        <Link
                          href={`${rumHref(id, `sessions/${encodeURIComponent(current.sample.sessionId)}`)}?range=${scope.rangeLabel}`}
                        />
                      }
                    >
                      Open the session it happened in
                    </Button>
                  )}
                </div>
              </Panel>
            )}
          </div>
        </>
      )}
    </RumPage>
  );
}
