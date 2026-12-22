"use client";

// K6_TESTING — the load testing landing page. It answers "can my app cope?"
// from the most recent result before offering anything to build: the answer,
// how it was reached, and the next thing to do. Building starts from an intent
// (a launch, a spike, the limit) rather than an empty test.
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowRight, FlaskConical, Mountain, Play, Rocket, TrendingUp } from "lucide-react";
import { Button } from "@/components/ui/button";
import { EmptyState, Frame, PageHeader, confirmAction } from "@/components/ops";
import { toast } from "@/components/api/toast";
import { isApiError } from "@/lib/api/errors";
import { useWorkspaceSlug } from "@/lib/auth-store";
import { relativeTime } from "@/lib/infra-format";
import { isActiveRunStatus, useLoadTestRuns, useRunLoadTest } from "@/hooks/api/useLoadTests";
import type { LoadTestRunBrief } from "@/lib/api/endpoints/loadtests";
import { RunStatusPill, fmtCount } from "@/components/performance/shared";
import { AnswerCard, goalResults, runAnswer, runVerdict, type RunAnswer } from "@/components/performance/verdict";

const GOALS: Array<{ intent: string; title: string; body: string; icon: typeof Rocket }> = [
  {
    intent: "launch",
    title: "Test before a launch",
    body: "Simulate the traffic you expect on launch day and check it against your goals.",
    icon: Rocket,
  },
  {
    intent: "spike",
    title: "Prepare for a traffic spike",
    body: "See how the app behaves when lots of visitors arrive at once — a sale, a post, a newsletter.",
    icon: TrendingUp,
  },
  {
    intent: "limit",
    title: "Find the breaking point",
    body: "Add visitors step by step until the app starts to struggle, so you know how much it can take.",
    icon: Mountain,
  },
];

/** The latest result, phrased about the app rather than about the run. */
function headline(run: LoadTestRunBrief, answer: RunAnswer): RunAnswer {
  const v = runVerdict(run.status);
  const title =
    v === "ready"
      ? answer.title.startsWith("Finished")
        ? `${run.testName} finished its last test — no goals were set`
        : `${run.testName} is ready for this much traffic`
      : v === "attention"
        ? `${run.testName} needs attention — it missed a traffic goal`
        : v === "incomplete"
          ? `${run.testName}'s last test did not finish`
          : `${run.testName} is being tested now`;
  // the attention answer's first line is "At N visitors:", already said in the meta
  return { ...answer, title, lines: answer.lines.filter((l) => !l.startsWith("At ") && !l.startsWith("Tested with")) };
}

export default function LoadTestingPage() {
  const slug = useWorkspaceSlug();
  const router = useRouter();
  const runs = useLoadTestRuns({ limit: 10 });
  const rerun = useRunLoadTest();
  const items = runs.data?.items ?? [];
  const live = items.find((r) => isActiveRunStatus(r.status));
  const latest = live ?? items[0];

  const runAgain = async (run: LoadTestRunBrief) => {
    // production asks for a typed confirmation, which lives on the test page
    if (run.environment === "production") {
      router.push(`/performance/tests/${run.testId}`);
      return;
    }
    if (
      !(await confirmAction({
        title: `Run ${run.testName} again on ${run.environment}?`,
        description: "Simulated visitors start sending traffic to the app straight away.",
        confirmLabel: "Run test",
      }))
    )
      return;
    try {
      const started = await rerun.mutateAsync({ id: run.testId });
      router.push(`/performance/runs/${started.id}`);
    } catch (err) {
      toast.error(isApiError(err) ? err.message : "Could not start the test");
    }
  };

  return (
    <div className="@container w-full space-y-5 p-3 sm:p-4">
      <PageHeader
        title="Can your app handle busy traffic?"
        description="Simulate visitors before a launch, promotion or release — without affecting real customers."
        empty={!runs.isLoading && !runs.error && items.length === 0}
        actions={
          <Button onClick={() => router.push("/performance/new")} className="cta">
            <FlaskConical className="mr-1.5 size-4" />
            Test an app
          </Button>
        }
      />

      {runs.isLoading ? (
        <p className="text-xs text-fg-subtle">Loading…</p>
      ) : latest ? (
        (() => {
          const answer = headline(latest, runAnswer(latest, goalResults(latest)));
          const s = latest.summary;
          const meta = `Last tested ${relativeTime(latest.finishedAt ?? latest.startedAt ?? latest.createdAt)}${
            s ? ` with ${fmtCount(s.vusMax)} simulated visitor${s.vusMax === 1 ? "" : "s"}` : ""
          } · ${latest.environment}`;
          return (
            <AnswerCard
              answer={answer}
              meta={meta}
              actions={
                <>
                  <Button variant="outline" size="sm" render={<Link href={`/performance/runs/${latest.id}`} />}>
                    {live ? "Watch it run" : "View result"}
                  </Button>
                  {!live && (
                    <Button variant="outline" size="sm" onClick={() => void runAgain(latest)} disabled={rerun.isPending}>
                      <Play className="mr-1.5 size-3.5" />
                      Run again
                    </Button>
                  )}
                </>
              }
            />
          );
        })()
      ) : (
        <EmptyState
          icon={<FlaskConical />}
          title="You haven't tested an app yet"
          description="Pick an app, say how many visitors to expect, and we'll tell you whether it copes — and what to fix if it doesn't."
          action={
            <Button onClick={() => router.push("/performance/new")} className="cta">
              Test an app
            </Button>
          }
        />
      )}

      <section className="space-y-2">
        <h2 className="text-sm font-medium text-foreground">What would you like to check?</h2>
        <div className="grid gap-3 md:grid-cols-3">
          {GOALS.map((goal) => {
            const Icon = goal.icon;
            return (
              <Link
                key={goal.intent}
                href={`/performance/new?intent=${goal.intent}`}
                className="surface-highlight group flex flex-col gap-2 rounded-lg border border-border bg-card p-4 transition-colors duration-200 hover:border-border-strong"
              >
                <Icon className="size-5 text-fg-subtle group-hover:text-foreground" />
                <span className="text-[13px] font-medium text-foreground">{goal.title}</span>
                <span className="text-xs text-muted-foreground">{goal.body}</span>
                <span className="mt-auto inline-flex items-center gap-1 pt-1 text-xs text-fg-subtle group-hover:text-foreground">
                  Start <ArrowRight className="size-3" />
                </span>
              </Link>
            );
          })}
        </div>
      </section>

      {items.length > 0 && (
        <Frame
          crumbs={[slug, "load testing", "Recent results"]}
          right={
            <Link href="/performance/runs" className="text-fg-subtle hover:text-foreground">
              All results
            </Link>
          }
          bodyClassName="p-0 space-y-0 sm:p-0"
        >
          <ul className="divide-y divide-border">
            {items.slice(0, 5).map((run) => {
              const answer = runAnswer(run, goalResults(run));
              return (
                <li key={run.id}>
                  <Link
                    href={`/performance/runs/${run.id}`}
                    className="flex items-center gap-3 px-4 py-2.5 text-xs transition-colors duration-200 hover:bg-muted/40"
                  >
                    <RunStatusPill status={run.status} />
                    <span className="w-48 shrink-0 truncate font-medium text-foreground">
                      {run.testName} <span className="tabular-nums text-fg-subtle">#{run.number}</span>
                    </span>
                    <span className="min-w-0 flex-1 truncate text-muted-foreground">{answer.lines.join(" ") || answer.title}</span>
                    <span className="shrink-0 tabular-nums text-fg-subtle">{relativeTime(run.finishedAt ?? run.startedAt ?? run.createdAt)}</span>
                  </Link>
                </li>
              );
            })}
          </ul>
        </Frame>
      )}
    </div>
  );
}
