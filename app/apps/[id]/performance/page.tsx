"use client";

// docs/APPS.md "Security & testing → Performance" — the load tests that watch this
// application, their latest runs against the baseline, and which release each
// run exercised (from the timeline's time correlation). Running one stays on the
// test page, where the target approval and production guard live.

import { use, useState } from "react";
import Link from "next/link";
import { Gauge, Play } from "lucide-react";
import { Button } from "@/components/ui/button";
import { EmptyState, Frame, Meta, StatusPill, statusTone } from "@/components/ops";
import { QueryState } from "@/components/api/QueryState";
import { AppSection } from "@/components/apps/story/AppSection";
import { LoadTestSetupSheet } from "@/components/apps/story/LoadTestSetupSheet";
import { Evidence, useLinkContext } from "@/components/apps/story/Evidence";
import { useScopedRelations } from "@/components/apps/story/useScopedRelations";
import { useAppOverview } from "@/hooks/api/useApplications";
import { useLoadTestRuns } from "@/hooks/api/useLoadTests";
import type { AppRelation } from "@/lib/api/endpoints/applications";
import { useAppScope } from "@/lib/app-context";

export default function AppPerformancePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const scope = useAppScope(id);
  const ctx = useLinkContext(id);
  const overview = useAppOverview(id, { ...(scope.environmentId ? { environmentId: scope.environmentId } : {}), range: scope.range });
  const { query, items } = useScopedRelations(id, "load_test");
  const latest = overview.data?.confidence.find((c) => c.id === "load_test");
  const nudge = overview.data?.recommendations.find((r) => r.id === "run-load-test");

  return (
    <AppSection
      appId={id}
      eyebrow="protect & test · performance"
      title="Performance"
      description="Load tests that put load on this application, their latest results against the baseline, and the release each one exercised."
    >
      {(latest || nudge) && (
        <Frame crumbs={["performance", "latest"]}>
          {latest && (
            <Evidence link={latest.link} ctx={ctx} className="block text-xs text-foreground">
              {latest.detail}
            </Evidence>
          )}
          {nudge && (
            <div className="mt-2 text-xs">
              <Evidence link={nudge.link} ctx={ctx} className="text-foreground">
                {nudge.title}
              </Evidence>
              <div className="text-[11px] text-fg-subtle">{nudge.reason}</div>
            </div>
          )}
        </Frame>
      )}
      <QueryState isLoading={query.isLoading} isError={query.isError} error={query.error}>
        {items.length === 0 ? (
          <EmptyState
            icon={<Gauge />}
            title="No load test watches this application"
            description="Set one up in a minute — the web address and the pages your users open most are filled in for you."
            action={<SetUpLoadTest appId={id} />}
          />
        ) : (
          items.map((t) => <TestRuns key={t.key} test={t} />)
        )}
      </QueryState>
    </AppSection>
  );
}

function SetUpLoadTest({ appId }: { appId: string }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="flex flex-wrap justify-center gap-2">
      <Button size="sm" className="cta" onClick={() => setOpen(true)}>
        Set up a load test
      </Button>
      <Button variant="outline" size="sm" render={<Link href="/performance/new" />}>
        Start from scratch
      </Button>
      <LoadTestSetupSheet appId={appId} open={open} onOpenChange={setOpen} />
    </div>
  );
}

function TestRuns({ test }: { test: AppRelation }) {
  const runs = useLoadTestRuns({ testId: test.entity.id, limit: 8 });
  const rows = runs.data?.items ?? [];
  return (
    <Frame
      crumbs={["performance", test.entity.name]}
      right={
        <Button variant="outline" size="xs" render={<Link href={`/performance/tests/${test.entity.id}`} />}>
          <Play className="size-3" />
          Run before production
        </Button>
      }
    >
      <QueryState
        isLoading={runs.isLoading}
        isError={runs.isError}
        error={runs.error}
        isEmpty={rows.length === 0}
        emptyIcon={Gauge}
        emptyTitle="Never run"
        className="py-6"
      >
        <ul className="-mx-1">
          {rows.map((r) => (
            <li key={r.id} className="flex h-9 items-center gap-3 border-b border-border px-1 text-xs last:border-b-0">
              <StatusPill status={statusTone(r.status)} className="w-[74px] justify-center">
                {r.status}
              </StatusPill>
              <Link href={`/performance/runs/${r.id}`} className="shrink-0 tabular-nums text-foreground hover:underline">
                #{r.number}
              </Link>
              <Meta
                className="min-w-0 flex-1 truncate"
                parts={
                  r.summary
                    ? [
                        r.summary.latency.p95 != null ? `p95 ${Math.round(r.summary.latency.p95)} ms` : "p95 —",
                        `${(r.summary.failedRate * 100).toFixed(1)}% failed`,
                        `${Math.round(r.summary.rps)} req/s`,
                      ]
                    : ["no result yet"]
                }
              />
              <span className="ml-auto shrink-0 tabular-nums text-[11px] text-fg-subtle">
                {new Date(r.createdAt).toLocaleString()}
              </span>
            </li>
          ))}
        </ul>
      </QueryState>
    </Frame>
  );
}
