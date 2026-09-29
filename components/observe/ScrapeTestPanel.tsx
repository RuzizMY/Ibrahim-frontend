"use client";

// "Test connection" for the service form: one scrape of the target, nothing stored.
// Two answers, kept apart because they are fixed in different places — can the
// SERVER reach the target (egress allow-list, firewall, port, credentials), and does
// what comes back carry the series the mapping names (wrong template or version).

import Link from "next/link";
import { CheckCircle2, Loader2, PlugZap, XCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Notice, StatusPill } from "@/components/ops";
import { useTestScrape } from "@/hooks/api/useObserve";
import { isApiError, validationIssues } from "@/lib/api";
import type { ScrapeConfigInput, ScrapeTestResult } from "@/lib/api/endpoints/observe";

const VERDICT = {
  ok: { tone: "ok", label: "reading" },
  pending: { tone: "info", label: "next scrape" },
  missing: { tone: "warn", label: "not found" },
} as const;

const fmtValue = (v: number) =>
  Math.abs(v) >= 1e6 || (Math.abs(v) > 0 && Math.abs(v) < 0.01)
    ? v.toExponential(2)
    : v.toLocaleString(undefined, { maximumFractionDigits: 2 });

/** What to do next, per failure — the error message says what happened, not where to fix it. */
function nextStep(result: ScrapeTestResult) {
  const code = result.error?.code ?? "";
  if (code === "ssrf_blocked" && /private or reserved/.test(result.error?.message ?? "")) {
    return (
      <>
        Allow this host under{" "}
        <Link href="/settings?tab=egress" className="underline underline-offset-2">
          Settings → Server Egress
        </Link>
        , then test again.
      </>
    );
  }
  if (code === "econnrefused") return "Nothing is listening on that port — check the port and that the service binds beyond localhost.";
  if (code === "timeout") return "Check the firewall or security group between the platform and this host.";
  if (code === "enotfound") return "The hostname does not resolve from the platform's network.";
  if (code === "not_exposition") return "This URL serves a page, but not metrics. Check the path (often /metrics).";
  return null;
}

export function ScrapeTestPanel({
  buildScrape,
  serviceId,
  disabled,
}: {
  /** reads the form at click time, so the test always matches what Save would send */
  buildScrape: () => ScrapeConfigInput;
  serviceId?: string;
  disabled?: boolean;
}) {
  const test = useTestScrape();
  const result = test.data;
  const counts = result
    ? {
        ok: result.metrics.filter((m) => m.status === "ok").length,
        pending: result.metrics.filter((m) => m.status === "pending").length,
        missing: result.metrics.filter((m) => m.status === "missing").length,
      }
    : null;

  return (
    <div className="space-y-2.5">
      <div className="flex flex-wrap items-center gap-3">
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={disabled || test.isPending}
          onClick={() => test.mutate({ scrape: buildScrape(), ...(serviceId ? { serviceId } : {}) })}
        >
          {test.isPending ? <Loader2 className="size-3.5 animate-spin" /> : <PlugZap className="size-3.5" />}
          Test connection
        </Button>
        {result?.target && (
          <span className="text-[11px] tabular-nums text-fg-subtle">
            HTTP {result.target.status} · {result.target.latencyMs} ms
            {result.seriesOnPage != null && ` · ${result.seriesOnPage.toLocaleString()} series on the page`}
          </span>
        )}
      </div>

      {test.isError && (
        <Notice tone="error" icon={<XCircle />}>
          {isApiError(test.error) ? test.error.message : "The test could not run."}
          {validationIssues(test.error).map((line) => (
            <span key={line} className="mt-0.5 block font-mono text-[11px]">
              {line}
            </span>
          ))}
        </Notice>
      )}

      {result && !result.ok && result.error && (
        <Notice tone="error" icon={<XCircle />}>
          <p>{result.error.message}</p>
          {nextStep(result) && <p className="mt-1 text-muted-foreground">{nextStep(result)}</p>}
        </Notice>
      )}

      {result?.ok && counts && (
        <Notice tone={counts.missing > 0 ? "warn" : "ok"} icon={<CheckCircle2 />}>
          <p>
            Reached the target.{" "}
            <span className="tabular-nums">
              {counts.ok} reading now
              {counts.pending > 0 && `, ${counts.pending} on the next scrape`}
              {counts.missing > 0 && `, ${counts.missing} not found`}
            </span>
            .
          </p>
          {counts.missing > 0 && (
            <p className="mt-1 text-muted-foreground">
              &ldquo;Not found&rdquo; means nothing on the target matches. That can be a wrong template or version, or an event
              that has not happened yet (no 5xx, no logins).
            </p>
          )}
        </Notice>
      )}

      {result && result.metrics.length > 0 && (
        <div className="max-h-64 overflow-y-auto rounded-md border border-border">
          {result.metrics.map((m) => (
            <div
              key={m.key}
              className="flex h-8 items-center gap-3 border-b border-border px-2.5 text-xs last:border-b-0"
            >
              <span className="min-w-0 flex-1 truncate">
                <span className="text-foreground">{m.label ?? m.key}</span>
                {m.label && <span className="ml-2 text-fg-subtle">{m.key}</span>}
              </span>
              <span className="w-24 text-right tabular-nums text-muted-foreground">
                {m.value != null ? fmtValue(m.value) : "—"}
              </span>
              <StatusPill status={VERDICT[m.status].tone} className="w-[86px] justify-center">
                {VERDICT[m.status].label}
              </StatusPill>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
