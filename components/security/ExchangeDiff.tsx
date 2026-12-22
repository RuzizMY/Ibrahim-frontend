"use client";

// BURPSUITE Phase 6 — what changed between two sends of a request: first what
// the tester changed, then what the server did differently because of it.
import type { ReactNode } from "react";
import { Notice } from "@/components/ops";
import { useSecurityExchangeDiff } from "@/hooks/api/useSecurity";
import { isApiError } from "@/lib/api/errors";
import type { SecurityHeaderDiff, SecurityTextDiff } from "@/lib/api/endpoints/security";
import { cn } from "@/lib/utils";

/** Lines of unchanged text kept either side of a change. */
const CONTEXT = 3;

type Row = { kind: "line"; op: "equal" | "add" | "remove"; text: string } | { kind: "gap"; hidden: number };

/** The changed lines with a little of what surrounds them; long unchanged stretches fold to a count. */
function foldUnchanged(lines: SecurityTextDiff["lines"]): Row[] {
  const keep = new Array<boolean>(lines.length).fill(false);
  lines.forEach((line, i) => {
    if (line.op === "equal") return;
    for (let j = Math.max(0, i - CONTEXT); j <= Math.min(lines.length - 1, i + CONTEXT); j++) keep[j] = true;
  });
  const rows: Row[] = [];
  let hidden = 0;
  lines.forEach((line, i) => {
    if (!keep[i]) {
      hidden++;
      return;
    }
    if (hidden > 0) rows.push({ kind: "gap", hidden });
    hidden = 0;
    rows.push({ kind: "line", ...line });
  });
  if (hidden > 0) rows.push({ kind: "gap", hidden });
  return rows;
}

function BodyDiff({ diff, empty }: { diff: SecurityTextDiff; empty: string }) {
  if (diff.identical) return <p className="text-xs text-fg-subtle">{empty}</p>;
  return (
    <div>
      <p className="text-[11px] tabular-nums text-fg-subtle">
        <span className="text-ok">+{diff.added}</span> <span className="text-error">−{diff.removed}</span>
        {diff.truncated && " · only the start of a long body was compared"}
      </p>
      <pre className="mt-1.5 max-h-80 overflow-auto rounded-md bg-background p-2 font-mono text-[11px] leading-relaxed">
        {foldUnchanged(diff.lines).map((row, i) =>
          row.kind === "gap" ? (
            <div key={i} className="select-none text-fg-subtle">
              {"  "}⋯ {row.hidden} unchanged line{row.hidden === 1 ? "" : "s"}
            </div>
          ) : (
            <div key={i} className={cn(row.op === "add" && "bg-ok/12 text-ok", row.op === "remove" && "bg-error/12 text-error", row.op === "equal" && "text-muted-foreground")}>
              {row.op === "add" ? "+ " : row.op === "remove" ? "− " : "  "}
              {row.text}
            </div>
          ),
        )}
      </pre>
    </div>
  );
}

function HeaderDiff({ diff }: { diff: SecurityHeaderDiff }) {
  const rows: Array<{ name: string; op: "add" | "remove" | "change"; from?: string; to?: string }> = [
    ...Object.entries(diff.changed).map(([name, v]) => ({ name, op: "change" as const, from: v.from, to: v.to })),
    ...Object.entries(diff.added).map(([name, to]) => ({ name, op: "add" as const, to })),
    ...Object.entries(diff.removed).map(([name, from]) => ({ name, op: "remove" as const, from })),
  ];
  if (rows.length === 0) return <p className="text-xs text-fg-subtle">Same headers ({diff.unchanged}).</p>;
  return (
    <dl className="space-y-1 font-mono text-[11px]">
      {rows.map((row) => (
        <div key={`${row.op}:${row.name}`} className="grid grid-cols-[minmax(0,180px)_1fr] gap-x-3">
          <dt className="truncate text-fg-subtle">{row.name}</dt>
          <dd className="min-w-0 break-all">
            {row.from !== undefined && <span className="text-error">− {row.from}</span>}
            {row.from !== undefined && row.to !== undefined && <br />}
            {row.to !== undefined && <span className="text-ok">+ {row.to}</span>}
          </dd>
        </div>
      ))}
    </dl>
  );
}

const Section = ({ title, children }: { title: string; children: ReactNode }) => (
  <div>
    <p className="mb-1.5 text-[11px] text-fg-subtle">{title}</p>
    {children}
  </div>
);

export function ExchangeDiff({ id, against }: { id: string; against: string }) {
  const { data, isLoading, error } = useSecurityExchangeDiff(id, against);
  if (isLoading) return <p className="text-xs text-fg-subtle">Comparing…</p>;
  if (error || !data) return <p className="text-xs text-error">{isApiError(error) ? error.message : "Could not compare the two exchanges"}</p>;
  const { diff } = data;
  const requestSame = !diff.method.changed && !diff.url.changed && diff.request.body.identical && Object.keys({ ...diff.request.headers.added, ...diff.request.headers.removed, ...diff.request.headers.changed }).length === 0;

  return (
    <div className="space-y-4">
      {diff.sameResponse ? (
        <Notice tone="neutral">The server answered the same: same status, same body. Only headers that change on every response differ.</Notice>
      ) : (
        <Notice tone={diff.status.changed ? "warn" : "info"}>
          {diff.status.changed ? (
            <>
              Status changed from <span className="font-mono">{diff.status.from ?? "no answer"}</span> to <span className="font-mono">{diff.status.to ?? "no answer"}</span>.
            </>
          ) : (
            <>Same status ({diff.status.to ?? "no answer"}), different response.</>
          )}
        </Notice>
      )}

      <Section title="What was changed in the request">
        {requestSame ? (
          <p className="text-xs text-fg-subtle">Nothing — the same request, sent again.</p>
        ) : (
          <div className="space-y-2">
            {(diff.method.changed || diff.url.changed) && (
              <div className="break-all font-mono text-[11px]">
                <div className="text-error">
                  − {diff.method.from} {diff.url.from}
                </div>
                <div className="text-ok">
                  + {diff.method.to} {diff.url.to}
                </div>
              </div>
            )}
            <HeaderDiff diff={diff.request.headers} />
            {!diff.request.body.identical && <BodyDiff diff={diff.request.body} empty="" />}
          </div>
        )}
      </Section>

      <Section title="Response headers">
        <HeaderDiff diff={diff.response.headers} />
      </Section>
      <Section title="Response body">
        <BodyDiff diff={diff.response.body} empty="Same body." />
      </Section>
    </div>
  );
}
