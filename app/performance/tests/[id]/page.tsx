"use client";

// K6_TESTING L0 — one performance test: edit it, choose where it runs, run it,
// and see every run it has had.
import { useMemo, useState } from "react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { ArrowLeft, Bell, Loader2, Play, Save, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Frame, Notice, PageHeader, Panel, confirmAction } from "@/components/ops";
import { toast } from "@/components/api/toast";
import { isApiError } from "@/lib/api/errors";
import { useWorkspaceSlug } from "@/lib/auth-store";
import {
  useDeleteLoadTest,
  useLoadTest,
  useLoadTestLimits,
  useLoadTestRunners,
  useLoadTestRuns,
  useRunLoadTest,
  useUpdateLoadTest,
  useValidateLoadTest,
} from "@/hooks/api/useLoadTests";
import type { LoadTest, LoadTestGeneratorChoice, LoadTestValidation } from "@/lib/api/endpoints/loadtests";
import { GeneratorsEditor, generatorsProblem } from "@/components/performance/GeneratorsEditor";
import { AlertRuleSheetHost } from "@/components/alerts/AlertRuleLauncher";
import { TestEditor, type TestDraft } from "@/components/performance/TestEditor";
import { RunStatusPill, describeLoad, estimateRequests, fmtCount, fmtDuration, fmtMs, fmtRate, profilePeak, profileSeconds } from "@/components/performance/shared";
import { goalSentence } from "@/components/performance/verdict";

const message = (err: unknown, fallback: string): string => (isApiError(err) ? err.message : fallback);


export default function PerformanceTestPage() {
  const { id } = useParams<{ id: string }>();
  const { data: test, error } = useLoadTest(id);
  if (!test) {
    return <div className="p-6 text-xs text-fg-subtle">{error ? message(error, "Could not load the test") : "Loading…"}</div>;
  }
  // keyed by the saved copy: a save replaces the draft with what the server stored
  return <TestScreen key={`${test.id}:${test.updatedAt}`} test={test} />;
}

function TestScreen({ test }: { test: LoadTest }) {
  const id = test.id;
  const router = useRouter();
  const slug = useWorkspaceSlug();
  const { data: limits } = useLoadTestLimits();
  const { data: runnerList } = useLoadTestRunners();
  const runs = useLoadTestRuns({ testId: id, limit: 25 });
  const update = useUpdateLoadTest();
  const remove = useDeleteLoadTest();
  const validate = useValidateLoadTest();
  const run = useRunLoadTest();

  const [name, setName] = useState(test.name);
  const [draft, setDraft] = useState<TestDraft>({ mode: test.mode, definition: test.definition, script: test.script });
  const [runnerId, setRunnerId] = useState<string | null>(test.runnerId);
  const [generators, setGenerators] = useState<LoadTestGeneratorChoice[]>(test.generators ?? []);
  const [secrets, setSecrets] = useState<Record<string, string | null>>({});
  const [report, setReport] = useState<LoadTestValidation | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [typed, setTyped] = useState("");
  const [alerting, setAlerting] = useState(false);

  const dirty = useMemo(() => {
    return (
      name !== test.name ||
      runnerId !== test.runnerId ||
      JSON.stringify(generators) !== JSON.stringify(test.generators ?? []) ||
      draft.mode !== test.mode ||
      draft.script !== test.script ||
      JSON.stringify(draft.definition) !== JSON.stringify(test.definition) ||
      Object.keys(secrets).length > 0
    );
  }, [test, draft, name, runnerId, generators, secrets]);

  const maxGenerators = limits?.maxGenerators ?? 5;
  // L5: what a browser measured cannot be merged across machines, so it runs on one
  const drivesBrowser =
    draft.mode === "script"
      ? /['"]k6\/(experimental\/)?browser['"]/.test(draft.script)
      : (draft.definition.browser?.steps.length ?? 0) > 0;
  const generatorProblem =
    generatorsProblem(generators, maxGenerators) ??
    (drivesBrowser && generators.length > 1 ? "A test that drives a browser runs on one load generator. Switch to one, or remove the browser steps." : null);

  const production = draft.definition.environment === "production";
  const host = (() => {
    try {
      return new URL(draft.definition.target.baseUrl).host;
    } catch {
      return "";
    }
  })();

  const save = async (): Promise<boolean> => {
    try {
      await update.mutateAsync({
        id,
        body: {
          name: name.trim(),
          mode: draft.mode,
          definition: draft.definition,
          script: draft.script,
          runnerId,
          generators,
          ...(Object.keys(secrets).length > 0 ? { secrets } : {}),
        },
      });
      return true;
    } catch (err) {
      toast.error(message(err, "Could not save"));
      return false;
    }
  };

  const check = async () => {
    try {
      const result = await validate.mutateAsync({ id, body: { mode: draft.mode, definition: draft.definition, script: draft.script } });
      setReport(result);
      if (result.ok) toast.success("The setup looks right — ready to start");
    } catch (err) {
      toast.error(message(err, "Could not review the setup"));
    }
  };

  const start = async (confirmProduction: boolean) => {
    // what runs is what is saved — never a draft the run record could not reproduce
    if (dirty && !(await save())) return;
    try {
      // several generators are the test's own list, just saved; one is named here
      const started = await run.mutateAsync({
        id,
        body: generators.length > 0 ? { generators, confirmProduction } : { runnerId, confirmProduction },
      });
      router.push(`/performance/runs/${started.id}`);
    } catch (err) {
      if (isApiError(err) && err.code === "test_invalid") {
        const problems = (err.details as { problems?: LoadTestValidation["problems"] } | undefined)?.problems;
        if (problems && limits) setReport({ ok: false, problems, script: "", requirements: null, limits: limits.default });
      }
      toast.error(message(err, "Could not start the test"));
    }
  };

  const onRun = () => {
    if (production) {
      setTyped("");
      setConfirming(true);
    } else {
      void start(false);
    }
  };

  const onDelete = async () => {
    if (
      !(await confirmAction({
        title: `Delete load test "${test.name}"?`,
        description: "All of its results are deleted with it.",
        confirmLabel: "Delete test",
        tone: "danger",
        typed: test.name,
      }))
    )
      return;
    try {
      await remove.mutateAsync(id);
      router.push("/performance/tests");
    } catch (err) {
      toast.error(message(err, "Could not delete"));
    }
  };

  const history = runs.data?.items ?? [];

  return (
    <div className="@container w-full space-y-5 p-3 sm:p-4">
      <PageHeader
        eyebrow={
          <Link href="/performance/tests" className="inline-flex items-center gap-1 hover:text-foreground">
            <ArrowLeft className="size-3" />
            load testing · saved tests
          </Link>
        }
        title={
          <Input
            value={name}
            onChange={(e) => setName(e.target.value)}
            className="h-8 max-w-xl border-transparent bg-transparent px-0 text-lg font-semibold tracking-tight hover:border-border focus-visible:px-2 md:text-lg"
          />
        }
        actions={
          <>
            <Button variant="ghost" size="icon" title="Delete test" onClick={onDelete} disabled={remove.isPending}>
              <Trash2 className="size-4" />
            </Button>
            <Button variant="ghost" size="icon" title="Alert on this test" onClick={() => setAlerting(true)}>
              <Bell className="size-4" />
            </Button>
            <Button variant="outline" onClick={check} disabled={validate.isPending}>
              {validate.isPending && <Loader2 className="mr-1.5 size-3.5 animate-spin" />}
              Review setup
            </Button>
            <Button
              variant="outline"
              onClick={() => void save().then((ok) => ok && toast.success("Saved"))}
              disabled={!dirty || update.isPending || !!generatorProblem}
            >
              <Save className="mr-1.5 size-4" />
              Save
            </Button>
            <Button onClick={onRun} disabled={run.isPending || update.isPending || !!generatorProblem} className="cta">
              {run.isPending ? <Loader2 className="mr-1.5 size-4 animate-spin" /> : <Play className="mr-1.5 size-4" />}
              Start test
            </Button>
          </>
        }
      >
        <p className="text-[13px] text-muted-foreground">{`Version ${test.version} · ${draft.mode === "builder" ? describeLoad(draft.definition.load) : "load set by the script"}${drivesBrowser ? " · drives a browser" : ""}`}</p>
      </PageHeader>

      {report && !report.ok && (
        <Notice tone="error">
          <p className="font-medium">This test cannot start yet</p>
          <ul className="mt-1 list-disc space-y-0.5 pl-4">
            {report.problems.map((p, i) => (
              <li key={i}>{p.message}</li>
            ))}
          </ul>
        </Notice>
      )}

      <Frame crumbs={[slug, "load testing", test.name]}>
        <TestEditor draft={draft} onChange={setDraft} limits={limits} secretKeys={test.secretKeys} secrets={secrets} onSecrets={setSecrets} />

        <Panel
          title="Where the traffic comes from"
          meta={generators.length > 0 ? `${generators.length} traffic sources, sharing the visitors` : "one machine"}
        >
          <GeneratorsEditor
            runnerId={runnerId}
            onRunner={setRunnerId}
            generators={generators}
            onGenerators={setGenerators}
            runners={runnerList?.items ?? []}
            platformLabel={runnerList?.platform.label ?? "Platform Docker host"}
            max={maxGenerators}
          />
          {drivesBrowser && generators.length > 1 && (
            <Notice tone="warn" className="mt-2">
              A test that drives a browser runs on one load generator. Switch to one, or remove the browser steps.
            </Notice>
          )}
          <p className="mt-2 text-xs text-fg-subtle">
            The traffic comes from {generators.length > 0 ? "these machines" : "this machine"}. Add your own under{" "}
            <Link href="/performance/sources" className="underline underline-offset-2">
              Load testing → Where traffic comes from
            </Link>
            .
          </p>
        </Panel>

        <Panel title="Results" meta={history.length ? `${history.length} most recent` : undefined}>
          {history.length === 0 ? (
            <p className="text-xs text-fg-subtle">Not tested yet.</p>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Result</TableHead>
                  <TableHead>Outcome</TableHead>
                  <TableHead className="text-right">Visitors</TableHead>
                  <TableHead className="text-right">Requests</TableHead>
                  <TableHead className="text-right" title="95 out of every 100 requests finished within this time">
                    Typical worst-case
                  </TableHead>
                  <TableHead className="text-right">Failed requests</TableHead>
                  <TableHead>Test machine</TableHead>
                  <TableHead>Started</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {history.map((r) => (
                  <TableRow key={r.id}>
                    <TableCell>
                      <Link href={`/performance/runs/${r.id}`} className="font-medium tabular-nums text-foreground hover:underline">
                        #{r.number}
                      </Link>
                      <span className="ml-2 text-xs text-fg-subtle">v{r.testVersion}</span>
                    </TableCell>
                    <TableCell>
                      <RunStatusPill status={r.status} />
                    </TableCell>
                    <TableCell className="text-right text-xs tabular-nums">{fmtCount(r.summary?.vusMax)}</TableCell>
                    <TableCell className="text-right text-xs tabular-nums">{fmtCount(r.summary?.requests)}</TableCell>
                    <TableCell className="text-right text-xs tabular-nums">{fmtMs(r.summary?.latency.p95)}</TableCell>
                    <TableCell className="text-right text-xs tabular-nums">{fmtRate(r.summary?.failedRate)}</TableCell>
                    <TableCell className="text-xs text-muted-foreground">{r.runnerLabel}</TableCell>
                    <TableCell className="text-xs tabular-nums text-fg-subtle">{new Date(r.startedAt ?? r.createdAt).toLocaleString()}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </Panel>
      </Frame>

      <AlertRuleSheetHost target={alerting ? { loadTest: true, testId: id } : null} open={alerting} onOpenChange={setAlerting} />

      {confirming && (
        <Dialog open onOpenChange={(next) => !next && setConfirming(false)}>
          <DialogContent className="max-w-md">
            <DialogHeader>
              <DialogTitle>Test the live app?</DialogTitle>
              <DialogDescription>Review what this test will do before it starts.</DialogDescription>
            </DialogHeader>
            <dl className="grid grid-cols-[120px_minmax(0,1fr)] gap-x-3 gap-y-1.5 rounded-lg border border-border bg-elev-2 p-3 text-xs">
              <dt className="text-fg-subtle">Destination</dt>
              <dd className="truncate font-mono text-foreground">{host || "the target"} · production</dd>
              {draft.mode === "builder" ? (
                <>
                  <dt className="text-fg-subtle">Expected peak</dt>
                  <dd className="tabular-nums text-foreground">{fmtCount(profilePeak(draft.definition.load))} simulated visitors</dd>
                  <dt className="text-fg-subtle">Duration</dt>
                  <dd className="tabular-nums text-foreground">{fmtDuration(profileSeconds(draft.definition.load))}</dd>
                  <dt className="text-fg-subtle">Requests</dt>
                  <dd className="tabular-nums text-foreground">roughly up to {fmtCount(estimateRequests(draft.definition.load, draft.definition.steps))}</dd>
                  <dt className="text-fg-subtle">Ready if</dt>
                  <dd className="text-foreground">
                    {draft.definition.thresholds.length ? draft.definition.thresholds.map(goalSentence).join("; ") : "no goals set"}
                  </dd>
                </>
              ) : (
                <>
                  <dt className="text-fg-subtle">Traffic</dt>
                  <dd className="text-foreground">set by the script</dd>
                </>
              )}
            </dl>
            <Notice tone="error">This may affect real users: they share the app&apos;s capacity while the test runs.</Notice>
            {limits && (
              <Notice tone="warn">
                Held to {limits.production.maxVus} visitors, {Math.round(limits.production.maxDurationSeconds / 60)} minutes and{" "}
                {limits.production.maxRps} requests a second. You can stop it at any time from the result page.
              </Notice>
            )}
            <div className="space-y-1.5 text-xs">
              <p className="text-muted-foreground">
                Type <span className="font-mono text-foreground">{host || "production"}</span> to confirm.
              </p>
              <Input value={typed} onChange={(e) => setTyped(e.target.value)} className="font-mono text-xs" autoFocus />
            </div>
            <DialogFooter>
              <Button variant="outline" onClick={() => setConfirming(false)}>
                Cancel
              </Button>
              <Button
                disabled={typed.trim() !== (host || "production") || run.isPending}
                onClick={() => {
                  setConfirming(false);
                  void start(true);
                }}
              >
                Start test on production
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      )}
    </div>
  );
}
