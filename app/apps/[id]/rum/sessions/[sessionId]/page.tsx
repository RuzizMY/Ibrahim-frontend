"use client";

// docs/ANALYTICS.md R2 — one session's timeline: every page view, action, error, vital and
// slow request in the order the browser saw them, with the offset from the session start.
//
// Every string here was scrubbed at ingest and is rendered as TEXT — React escapes it, and
// nothing in this file uses dangerouslySetInnerHTML (§5.2: stored XSS through events).
// R3: anything carrying a trace links to it — a slow request (the traceparent rum.js sent),
// and the page view + Web Vitals of a hard navigation (the trace the server named in
// Server-Timing). The side panel lists the support cases filed from this session.
// R4: when the session was recorded, the player sits above the timeline; a row's offset
// seeks the player there, and the row the playhead is in is marked.

import { use, useRef, useState } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  LifeBuoy,
  ArrowLeft,
  ArrowRightLeft,
  Gauge,
  LogOut,
  MousePointerClick,
  ScrollText,
  UserRound,
  type LucideIcon,
} from "lucide-react";
import { EmptyState, Frame, Meta, Notice, Panel, StatusPill, statusTone, type Status } from "@/components/ops";
import { Button } from "@/components/ui/button";
import {
  RumPage,
  RumReadError,
  fmtCount,
  fmtMs,
  fmtTime,
  fmtVital,
  rumHref,
  vitalTone,
} from "@/components/rum/shared";
import { ReplayPlayer, type ReplayHandle } from "@/components/rum/ReplayPlayer";
import { useRumSession } from "@/hooks/api/useRum";
import { isApiError } from "@/lib/api/errors";
import type { RumTimelineEvent } from "@/lib/api/endpoints/rum";
import { useRumScope } from "@/lib/rum-scope";

const ICON: Record<string, LucideIcon> = {
  page_view: ScrollText,
  view_end: LogOut,
  action: MousePointerClick,
  error: AlertTriangle,
  vital: Gauge,
  resource: ArrowRightLeft,
  identify: UserRound,
  session_end: LogOut,
};

function offset(ms: number): string {
  const s = Math.max(0, Math.round(ms / 1000));
  const m = Math.floor(s / 60);
  const h = Math.floor(m / 60);
  const pad = (n: number) => String(n).padStart(2, "0");
  return h ? `+${h}:${pad(m % 60)}:${pad(s % 60)}` : `+${m}:${pad(s % 60)}`;
}

function tone(e: RumTimelineEvent): Status {
  if (e.type === "error") return "error";
  if (e.type === "vital" && e.vital) return vitalTone(e.vital.name, e.vital.value);
  if (e.type === "resource" && e.resource) {
    const st = e.resource.status ?? 0;
    return st === 0 || st >= 500 ? "error" : st >= 400 ? "warn" : "neutral";
  }
  return "neutral";
}

function TraceLink({ id }: { id?: string }) {
  if (!id) return null;
  return (
    <Link href={`/traces/${id}`} className="text-xs text-info hover:underline">
      Backend trace
    </Link>
  );
}

function EventBody({ e }: { e: RumTimelineEvent }) {
  const path = e.page?.path;
  switch (e.type) {
    case "page_view":
      return (
        <div>
          <span className="font-medium">Opened {path ?? "a page"}</span>
          {e.page?.referrer && <span className="text-muted-foreground"> · from {e.page.referrer}</span>}
          {e.page?.query && <span className="text-muted-foreground"> · ?{e.page.query}</span>}
          {e.traceId && (
            <>
              {" "}
              <TraceLink id={e.traceId} />
            </>
          )}
        </div>
      );
    case "view_end":
      return (
        <div className="text-muted-foreground">
          Left {path ?? "the page"} after {fmtMs(e.view?.duration_ms)}
        </div>
      );
    case "action":
      return (
        <div>
          <span className="font-medium">{e.name ?? "Action"}</span>
          {e.action?.target && <span className="text-muted-foreground"> · {e.action.target}</span>}
        </div>
      );
    case "identify":
      return <div>Identified as <span className="font-medium">{e.userId}</span></div>;
    case "vital":
      return e.vital ? (
        <div className="flex flex-wrap items-center gap-2">
          <span className="font-medium">{e.vital.name}</span>
          <StatusPill status={vitalTone(e.vital.name, e.vital.value)}>{fmtVital(e.vital.name, e.vital.value)}</StatusPill>
          {path && <span className="text-muted-foreground">on {path}</span>}
          <TraceLink id={e.traceId} />
        </div>
      ) : null;
    case "resource":
      return e.resource ? (
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <StatusPill status={tone(e)}>{e.resource.status ? e.resource.status : "failed"}</StatusPill>
            <span className="font-medium">{e.resource.method ?? "GET"}</span>
            <span className="tabular-nums text-muted-foreground">{fmtMs(e.resource.duration_ms)}</span>
            <TraceLink id={e.traceId} />
          </div>
          <div className="mt-0.5 truncate text-xs text-muted-foreground" title={e.resource.url}>
            {e.resource.url}
          </div>
        </div>
      ) : null;
    case "error":
      return e.error ? (
        <div className="min-w-0">
          <div className="font-medium text-error">
            {e.error.type ? `${e.error.type}: ` : ""}
            {e.error.message}
          </div>
          <div className="text-xs text-muted-foreground">
            {[e.error.source, path ? `on ${path}` : null].filter(Boolean).join(" · ")}
          </div>
          {e.error.stack && (
            <details className="mt-1.5">
              <summary className="cursor-pointer text-xs text-muted-foreground hover:text-foreground">Stack</summary>
              <pre className="mt-1 max-h-64 overflow-auto rounded-md border border-border bg-elev-2/40 p-2 font-mono text-[11px] leading-relaxed whitespace-pre-wrap">
                {e.error.stack}
              </pre>
            </details>
          )}
        </div>
      ) : null;
    case "session_end":
      return <div className="text-muted-foreground">Session ended</div>;
    default:
      return <div className="text-muted-foreground">{e.type}</div>;
  }
}

export default function RumSessionPage({ params }: { params: Promise<{ id: string; sessionId: string }> }) {
  const { id, sessionId: raw } = use(params);
  const sessionId = decodeURIComponent(raw);
  const scope = useRumScope(id);
  const q = useRumSession(id, sessionId, scope);
  const data = q.data;
  const notFound = isApiError(q.error) && q.error.status === 404;
  const player = useRef<ReplayHandle>(null);
  const [playhead, setPlayhead] = useState<number | null>(null);

  const events = data?.events ?? [];
  const start = events.length ? Date.parse(events[0]!.at) : 0;
  const end = events.length ? Date.parse(events[events.length - 1]!.at) : 0;
  const count = (t: string) => events.filter((e) => e.type === t).length;
  const user = events.find((e) => e.userId)?.userId ?? null;
  // the last event at or before the playhead is "now"
  let current = -1;
  if (playhead != null) for (let i = 0; i < events.length && Date.parse(events[i]!.at) <= playhead; i++) current = i;
  const canSeek = playhead != null;

  const back = (
    <Button variant="outline" size="sm" render={<Link href={rumHref(id, "sessions")} />}>
      <ArrowLeft /> Sessions
    </Button>
  );

  return (
    <RumPage appId={id} title="Session" description={<span className="font-mono text-xs">{sessionId}</span>} filters={false}>
      {notFound ? (
        <Frame crumbs={["real users", "session"]}>
          <EmptyState
            icon={<ScrollText />}
            title="No events for this session in this range"
            description={`Nothing from this session in the last ${scope.rangeLabel}. Widen the range in the bar above — or it has expired, or been erased.`}
            action={back}
          />
        </Frame>
      ) : q.isError ? (
        <RumReadError error={q.error} onRetry={() => q.refetch()} />
      ) : (
        <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_18rem]">
          <div className="min-w-0 space-y-5">
          {data && <ReplayPlayer ref={player} appId={id} sessionId={sessionId} info={data.replay} onTime={setPlayhead} />}
          <Panel
            title="Timeline"
            meta={<Meta parts={[`${fmtCount(events.length)} events`, data?.truncated ? "first 1 000 shown" : ""].filter(Boolean)} />}
          >
            {q.isLoading ? (
              <p className="text-sm text-muted-foreground">Loading…</p>
            ) : (
              <>
                {data?.partial && <Notice tone="warn" className="mb-3">Some shards did not answer — events may be missing.</Notice>}
                <ol className="relative space-y-0">
                  {events.map((e, i) => {
                    const Icon = ICON[e.type] ?? ScrollText;
                    const t = tone(e);
                    const label = (
                      <>
                        {offset(Date.parse(e.at) - start)}
                        {e.clockSkewed && <span title="The browser clock was off; receive time is shown"> *</span>}
                      </>
                    );
                    return (
                      <li
                        key={e.id || e.at}
                        aria-current={i === current ? "true" : undefined}
                        className={`grid grid-cols-[4.5rem_1.75rem_minmax(0,1fr)] gap-2 border-b border-border py-2.5 text-sm last:border-0 ${
                          i === current ? "-mx-2 rounded-md bg-elev-2 px-2" : ""
                        }`}
                      >
                        {canSeek ? (
                          <button
                            type="button"
                            className="self-start pt-0.5 text-left text-xs tabular-nums text-info hover:underline"
                            title={`${fmtTime(e.at)} — show this moment in the recording`}
                            onClick={() => player.current?.seek(Date.parse(e.at))}
                          >
                            {label}
                          </button>
                        ) : (
                          <span className="pt-0.5 text-xs tabular-nums text-muted-foreground" title={fmtTime(e.at)}>
                            {label}
                          </span>
                        )}
                        <span
                          className={
                            t === "error"
                              ? "text-error"
                              : t === "warn"
                                ? "text-warn"
                                : "text-muted-foreground"
                          }
                        >
                          <Icon className="size-4" />
                        </span>
                        <div className="min-w-0">
                          <EventBody e={e} />
                          {e.props && Object.keys(e.props).length > 0 && (
                            <details className="mt-1">
                              <summary className="cursor-pointer text-xs text-muted-foreground hover:text-foreground">
                                {Object.keys(e.props).length} properties
                              </summary>
                              <pre className="mt-1 overflow-auto rounded-md border border-border bg-elev-2/40 p-2 font-mono text-[11px]">
                                {JSON.stringify(e.props, null, 2)}
                              </pre>
                            </details>
                          )}
                        </div>
                      </li>
                    );
                  })}
                </ol>
              </>
            )}
          </Panel>
          </div>

          <div className="space-y-5">
            <Panel title="Session">
              <dl className="grid grid-cols-[6rem_minmax(0,1fr)] gap-x-3 gap-y-2 text-sm">
                {[
                  ["User", user ?? "anonymous"],
                  ["Started", fmtTime(events[0]?.at)],
                  ["Length", events.length ? fmtMs(end - start) : "—"],
                  ["Pages", fmtCount(count("page_view"))],
                  ["Errors", fmtCount(count("error"))],
                  ["Actions", fmtCount(count("action"))],
                  ["Version", data?.context.version ?? "—"],
                  ["Environment", data?.context.env ?? "—"],
                  [
                    "Browser",
                    [data?.context.browser, data?.context.browserVersion].filter(Boolean).join(" ") || "—",
                  ],
                  ["OS", data?.context.os ?? "—"],
                  ["Device", data?.context.device ?? "—"],
                  ["Country", data?.context.country ?? "not reported"],
                ].map(([k, v]) => (
                  <div key={k} className="contents">
                    <dt className="text-muted-foreground">{k}</dt>
                    <dd className="truncate" title={String(v)}>
                      {v}
                    </dd>
                  </div>
                ))}
              </dl>
            </Panel>
            {data?.cases.allowed && data.cases.items.length > 0 && (
              <Panel title="Support cases" meta={<Meta parts={["filed from this session"]} />}>
                <ul className="space-y-2">
                  {data.cases.items.map((c) => (
                    <li key={c.id} className="flex items-start gap-2 text-sm">
                      <LifeBuoy className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
                      <Link href={`/support/cases/${c.id}`} className="min-w-0 flex-1 hover:underline">
                        <span className="text-muted-foreground tabular-nums">SUP-{c.number}</span>{" "}
                        <span className="truncate">{c.title}</span>
                      </Link>
                      <StatusPill status={statusTone(c.status)}>{c.status}</StatusPill>
                    </li>
                  ))}
                </ul>
              </Panel>
            )}
            {user && (
              <Button variant="outline" size="sm" className="w-full" render={<Link href={`${rumHref(id, "sessions")}?user=${encodeURIComponent(user)}`} />}>
                <UserRound /> This user&apos;s other sessions
              </Button>
            )}
            {back}
            <p className="text-xs text-muted-foreground">
              Text in events was scrubbed before it was stored; a recording&apos;s text and inputs were masked in the
              visitor&apos;s browser.
            </p>
          </div>
        </div>
      )}
    </RumPage>
  );
}
