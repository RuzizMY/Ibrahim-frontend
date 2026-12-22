"use client";

// docs/ANALYTICS.md R2 — Real users → Sessions: the newest sessions in the range, narrowed
// by what a support or on-call engineer is looking for — "the ones that broke", "the slow
// ones", "this customer's" (`identify()`), "the ones that went through this page". A row
// opens the session's timeline.
//
// A filter selects SESSIONS (any event matching), and each row is then described from all
// of that session's events — the server does this in two steps (es/rum-read.ts).
// `?user=`, `?path=` and `?errors=1` deep-link a filter; they seed the initial state from
// the page's own `searchParams`, so no Suspense boundary is needed.
// R4: "Recorded" keeps the sessions with a session replay; a recorded row carries a mark.

import { use, useState } from "react";
import Link from "next/link";
import { Search, Video, X } from "lucide-react";
import { FilterChips, LedgerCard, ledgerRow, StatusPill, TwoLine } from "@/components/ops";
import { QueryState } from "@/components/api/QueryState";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  PartialNotice,
  RumEmpty,
  RumPage,
  RumReadError,
  fmtCount,
  fmtMs,
  fmtTime,
  fmtVital,
  rumHref,
  vitalTone,
} from "@/components/rum/shared";
import { useRumSessions } from "@/hooks/api/useRum";
import { relativeTime } from "@/lib/infra-format";
import { useRumScope } from "@/lib/rum-scope";

type Kind = "all" | "errors" | "slow" | "replay";

type Search = Record<string, string | string[] | undefined>;
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? "";

export default function RumSessionsPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<Search>;
}) {
  const { id } = use(params);
  const sp = use(searchParams);
  const scope = useRumScope(id);
  const [kind, setKind] = useState<Kind>(one(sp.errors) === "1" ? "errors" : one(sp.replay) === "1" ? "replay" : "all");
  const [userInput, setUserInput] = useState(one(sp.user));
  const [userId, setUserId] = useState(one(sp.user));
  const [path, setPath] = useState(one(sp.path));

  const q = useRumSessions(id, {
    ...scope,
    hasError: kind === "errors",
    slowLcp: kind === "slow",
    hasReplay: kind === "replay",
    userId: userId || undefined,
    path: path || undefined,
    limit: 100,
  });
  const items = q.data?.items ?? [];
  const narrowed = kind !== "all" || !!userId || !!path;

  return (
    <RumPage
      appId={id}
      title="Sessions"
      empty={!q.isLoading && !q.isError && !narrowed && items.length === 0}
      description="One visit in one browser tab: it ends after 30 minutes idle, 4 hours, or when the tab closes. Newest activity first."
    >
      {q.isError ? (
        <RumReadError error={q.error} onRetry={() => q.refetch()} />
      ) : (
        <>
          <PartialNotice data={q.data} />
          <LedgerCard
            title="Sessions"
            description={`last ${scope.rangeLabel} · up to 100`}
            toolbar={
              <>
                <FilterChips
                  className="border-b-0 p-0 sm:p-0"
                  options={[
                    { value: "all" as const, label: "All" },
                    { value: "errors" as const, label: "With errors" },
                    { value: "slow" as const, label: "Slow first paint (LCP ≥ 4 s)" },
                    { value: "replay" as const, label: "Recorded" },
                  ]}
                  value={kind}
                  onChange={setKind}
                />
                <form
                  className="ml-auto flex items-center gap-2"
                  onSubmit={(e) => {
                    e.preventDefault();
                    setUserId(userInput.trim());
                  }}
                >
                  <div className="relative">
                    <Search className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground" />
                    <Input
                      value={userInput}
                      onChange={(e) => setUserInput(e.target.value)}
                      placeholder="User id (from identify)"
                      className="h-8 w-56 pl-8 text-xs"
                      aria-label="Find sessions by user id"
                    />
                  </div>
                </form>
                {path && (
                  <Button size="sm" variant="outline" className="h-8 text-xs" onClick={() => setPath("")}>
                    page {path} <X />
                  </Button>
                )}
              </>
            }
          >
            <QueryState
              isLoading={q.isLoading}
              isEmpty={items.length === 0}
              skeleton={<div className="p-6 text-sm text-muted-foreground">Loading…</div>}
              emptyTitle={narrowed ? "No session matches" : undefined}
              emptyText={narrowed ? "Nothing in this range matches the filter. Widen the range or clear the filter." : undefined}
            >
              {items.length === 0 && !narrowed ? (
                <RumEmpty appId={id} what="sessions" />
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-sm">
                    <thead>
                      <tr className="border-b border-border text-left text-xs text-muted-foreground [&>th]:px-4 [&>th]:py-2 [&>th]:font-medium">
                        <th>Session</th>
                        <th>Started</th>
                        <th className="text-right">Length</th>
                        <th className="text-right">Pages</th>
                        <th className="text-right">Errors</th>
                        <th className="text-right">LCP (worst)</th>
                        <th>Browser</th>
                        <th>Version</th>
                      </tr>
                    </thead>
                    <tbody>
                      {items.map((s) => (
                        <tr key={s.id} className={ledgerRow}>
                          <td className="max-w-72">
                            <Link href={`${rumHref(id, `sessions/${encodeURIComponent(s.id)}`)}?range=${scope.rangeLabel}`} className="block hover:underline">
                              <TwoLine
                                primary={
                                  <span className="inline-flex items-center gap-1.5">
                                    {s.userId ?? <span className="text-muted-foreground">anonymous</span>}
                                    {s.hasReplay && (
                                      <Video className="size-3.5 text-muted-foreground" aria-label="Recorded" />
                                    )}
                                  </span>
                                }
                                secondary={s.entryPath ? `entered on ${s.entryPath}` : s.id.slice(0, 12)}
                              />
                            </Link>
                          </td>
                          <td className="whitespace-nowrap text-xs text-muted-foreground" title={fmtTime(s.start)}>
                            {relativeTime(s.start)}
                          </td>
                          <td className="text-right tabular-nums">{fmtMs(s.durationMs)}</td>
                          <td className="text-right tabular-nums">{fmtCount(s.views)}</td>
                          <td className="text-right">
                            {s.errors ? (
                              <StatusPill status="error">{fmtCount(s.errors)}</StatusPill>
                            ) : (
                              <span className="text-muted-foreground">0</span>
                            )}
                          </td>
                          <td className="text-right">
                            {s.lcpMaxMs == null ? (
                              <span className="text-muted-foreground">—</span>
                            ) : (
                              <StatusPill status={vitalTone("LCP", s.lcpMaxMs)}>{fmtVital("LCP", s.lcpMaxMs)}</StatusPill>
                            )}
                          </td>
                          <td className="whitespace-nowrap text-xs text-muted-foreground">
                            {[s.browser, s.os, s.device, s.country].filter(Boolean).join(" · ") || "—"}
                          </td>
                          <td className="whitespace-nowrap text-xs text-muted-foreground">{s.version ?? "—"}</td>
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
