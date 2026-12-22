"use client";

// docs/CI_GAPS.md B2 — "is this safe to ship?" as one verdict on a build:
// tests (a known flake does not block), the scan gate, load test against the
// previous release, open incidents and error budget on production. A check the
// server could not answer is shown as "not checked", never as a pass.

import Link from "next/link";
import { ShieldCheck } from "lucide-react";
import { StatusDot, StatusPill, type Status, Skeleton } from "@/components/ops";
import { useCiRunVerdict } from "@/hooks/api/useCi";
import type { CiShipCheckState, CiShipLink, CiShipVerdictWord } from "@/lib/api/endpoints/ci";

const VERDICT: Record<CiShipVerdictWord, { tone: Status; word: string }> = {
  ship: { tone: "ok", word: "ship" },
  caution: { tone: "warn", word: "ship with care" },
  hold: { tone: "error", word: "hold" },
  pending: { tone: "deploy", word: "waiting" },
};

const STATE: Record<CiShipCheckState, Status> = {
  pass: "ok",
  warn: "warn",
  fail: "error",
  running: "deploy",
  unknown: "neutral",
};

/** the card already sits on the build, so a link back to it is left off */
function hrefOf(link: CiShipLink | null, applicationId: string | null): string | null {
  if (!link) return null;
  switch (link.to) {
    case "build":
      return null;
    case "release":
      return applicationId ? `/apps/${applicationId}/deployments?view=releases` : null;
    case "load_test_run":
      return `/performance/runs/${link.runId}`;
    case "case":
      return `/support/cases/${link.caseId}`;
    case "observe_service":
      return `/observe/${link.serviceId}`;
  }
}

export function ShipVerdictCard({ runId }: { runId: string }) {
  const { data, isLoading, error } = useCiRunVerdict(runId);
  if (error) return null;
  return (
    <div className="rounded-lg border border-border bg-elev-2 px-3 py-2.5">
      <div className="mb-1.5 flex items-center gap-1.5 text-[11px] text-fg-subtle">
        <ShieldCheck className="size-3.5" /> Safe to ship?
        {data && (
          <StatusPill status={VERDICT[data.verdict].tone} className="ml-auto">
            {VERDICT[data.verdict].word}
          </StatusPill>
        )}
      </div>
      {isLoading || !data ? (
        <Skeleton className="h-16 rounded-sm" />
      ) : (
        <>
          <p className="mb-2 text-xs text-foreground">{data.headline}</p>
          <ul className="space-y-1">
            {data.checks.map((c) => {
              const href = hrefOf(c.link, data.applicationId);
              return (
                <li key={c.id} className="flex items-start gap-2 text-xs">
                  <StatusDot status={STATE[c.state]} className="mt-1" />
                  <span className="w-24 shrink-0 text-muted-foreground">{c.label}</span>
                  {href ? (
                    <Link href={href} className="min-w-0 text-foreground hover:underline">
                      {c.state === "unknown" ? <span className="text-muted-foreground">Not checked — {c.detail}</span> : c.detail}
                    </Link>
                  ) : (
                    <span className={c.state === "unknown" ? "min-w-0 text-muted-foreground" : "min-w-0 text-foreground"}>
                      {c.state === "unknown" ? `Not checked — ${c.detail}` : c.detail}
                    </span>
                  )}
                </li>
              );
            })}
          </ul>
          {data.environment && (
            <p className="mt-2 text-[11px] text-fg-subtle">Incidents and error budget are read for {data.environment.name}.</p>
          )}
        </>
      )}
    </div>
  );
}
