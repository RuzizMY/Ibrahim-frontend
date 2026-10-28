"use client";

// K6_TESTING L0 — performance tests: build one, run it from a Docker host you
// choose, read what happened. Tests · Runs · Load generators.
import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Gauge, Loader2, OctagonX, Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { EmptyState, FilterChips, Frame, PageHeader } from "@/components/ops";
import { toast } from "@/components/api/toast";
import { isApiError } from "@/lib/api/errors";
import { useWorkspaceSlug } from "@/lib/auth-store";
import {
  isActiveRunStatus,
  useCancelAllLoadTestRuns,
  useCreateLoadTest,
  useLoadTestRuns,
  useLoadTests,
} from "@/hooks/api/useLoadTests";
import { RunnerPanel } from "@/components/performance/RunnerPanel";
import { TargetsPanel } from "@/components/performance/TargetsPanel";
import {
  RunStatusPill,
  STARTER_SCRIPT,
  blankDefinition,
  describeLoad,
  fmtCount,
  fmtMs,
  fmtRate,
  runHeadline,
} from "@/components/performance/shared";

type Tab = "tests" | "runs" | "runners" | "targets";

const when = (iso: string | null): string => (iso ? new Date(iso).toLocaleString() : "—");

function NewTestDialog({ onClose }: { onClose: () => void }) {
  const router = useRouter();
  const create = useCreateLoadTest();
  const [name, setName] = useState("");
  const [baseUrl, setBaseUrl] = useState("");
  const [mode, setMode] = useState<"builder" | "script">("builder");

  const submit = async () => {
    try {
      const test = await create.mutateAsync({
        name: name.trim(),
        mode,
        definition: blankDefinition(baseUrl.trim()),
        script: mode === "script" ? STARTER_SCRIPT : "",
      });
      router.push(`/performance/tests/${test.id}`);
    } catch (err) {
      toast.error(isApiError(err) ? err.message : "Could not create the test");
    }
  };

  return (
    <Dialog open onOpenChange={(next) => !next && onClose()}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>New performance test</DialogTitle>
          <DialogDescription>Starts as 10 users for one minute. Everything is editable on the next screen.</DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          <div className="space-y-1.5">
            <Label>Name</Label>
            <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="Checkout load test" autoFocus />
          </div>
          <div className="space-y-1.5">
            <Label>What to test</Label>
            <Input className="font-mono text-xs" value={baseUrl} onChange={(e) => setBaseUrl(e.target.value)} placeholder="https://staging.example.com" />
          </div>
          <FilterChips
            className="border-b-0 px-0 py-0 sm:px-0"
            value={mode}
            onChange={setMode}
            options={[
              { value: "builder", label: "List the requests" },
              { value: "script", label: "Write a script" },
            ]}
          />
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button onClick={submit} disabled={!name.trim() || create.isPending}>
            {create.isPending && <Loader2 className="mr-1.5 size-3.5 animate-spin" />}
            Create
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function TestsTab({ onNew }: { onNew: () => void }) {
  const { data, isLoading, error } = useLoadTests();
  const items = data?.items ?? [];
  if (isLoading) return <p className="p-4 text-xs text-fg-subtle">Loading…</p>;
  if (error) return <p className="p-4 text-xs text-error">{isApiError(error) ? error.message : "Could not load tests"}</p>;
  if (items.length === 0) {
    return (
      <EmptyState
        icon={<Gauge />}
        title="No performance tests yet"
        description="Describe what one user does, say how many users, and see how the system holds up."
        action={
          <Button onClick={onNew} className="cta">
            <Plus className="mr-1 size-4" />
            New test
          </Button>
        }
      />
    );
  }
  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead>Test</TableHead>
          <TableHead>Target</TableHead>
          <TableHead>Load</TableHead>
          <TableHead>Last run</TableHead>
          <TableHead className="text-right">p95</TableHead>
          <TableHead className="text-right">Errors</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {items.map((test) => (
          <TableRow key={test.id}>
            <TableCell>
              <Link href={`/performance/tests/${test.id}`} className="font-medium text-foreground hover:underline">
                {test.name}
              </Link>
              <p className="text-xs text-fg-subtle">
                {test.definition.environment} · {test.mode === "builder" ? `${test.definition.steps.length} step${test.definition.steps.length === 1 ? "" : "s"}` : "script"}
              </p>
            </TableCell>
            <TableCell className="max-w-[260px] truncate font-mono text-xs text-muted-foreground">{test.definition.target.baseUrl || "—"}</TableCell>
            <TableCell className="text-xs tabular-nums text-muted-foreground">{test.mode === "builder" ? describeLoad(test.definition.load) : "set by the script"}</TableCell>
            <TableCell>
              {test.lastRun ? (
                <Link href={`/performance/runs/${test.lastRun.id}`} className="inline-flex items-center gap-2">
                  <RunStatusPill status={test.lastRun.status} />
                  <span className="text-xs tabular-nums text-fg-subtle">#{test.lastRun.number}</span>
                </Link>
              ) : (
                <span className="text-xs text-fg-subtle">never run</span>
              )}
            </TableCell>
            <TableCell className="text-right text-xs tabular-nums">{fmtMs(test.lastRun?.summary?.latency.p95)}</TableCell>
            <TableCell className="text-right text-xs tabular-nums">{fmtRate(test.lastRun?.summary?.failedRate)}</TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}

function RunsTab() {
  const [filter, setFilter] = useState<"all" | "active" | "completed" | "failed">("all");
  const { data, isLoading, error } = useLoadTestRuns(filter === "all" ? undefined : { status: filter });
  const items = data?.items ?? [];
  return (
    <>
      <FilterChips
        value={filter}
        onChange={setFilter}
        options={[
          { value: "all", label: "All" },
          { value: "active", label: "Running" },
          { value: "completed", label: "Passed" },
          { value: "failed", label: "Failed" },
        ]}
      />
      {isLoading && <p className="p-4 text-xs text-fg-subtle">Loading…</p>}
      {error && <p className="p-4 text-xs text-error">{isApiError(error) ? error.message : "Could not load runs"}</p>}
      {!isLoading && !error && items.length === 0 && (
        <EmptyState icon={<Gauge />} title="No runs here" description="Open a test and press Run." />
      )}
      {items.length > 0 && (
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Run</TableHead>
              <TableHead>Status</TableHead>
              <TableHead>Result</TableHead>
              <TableHead className="text-right">Requests</TableHead>
              <TableHead>Ran on</TableHead>
              <TableHead>Started</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {items.map((run) => (
              <TableRow key={run.id}>
                <TableCell>
                  <Link href={`/performance/runs/${run.id}`} className="font-medium text-foreground hover:underline">
                    {run.testName} <span className="tabular-nums text-fg-subtle">#{run.number}</span>
                  </Link>
                </TableCell>
                <TableCell>
                  <RunStatusPill status={run.status} />
                </TableCell>
                <TableCell className="max-w-[360px] truncate text-xs tabular-nums text-muted-foreground">{runHeadline(run) || "—"}</TableCell>
                <TableCell className="text-right text-xs tabular-nums">{fmtCount(run.summary?.requests)}</TableCell>
                <TableCell className="text-xs text-muted-foreground">{run.runnerLabel}</TableCell>
                <TableCell className="text-xs tabular-nums text-fg-subtle">{when(run.startedAt ?? run.createdAt)}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
    </>
  );
}

export default function PerformancePage() {
  const slug = useWorkspaceSlug();
  const [tab, setTab] = useState<Tab>("tests");
  const [creating, setCreating] = useState(false);
  const active = useLoadTestRuns({ status: "active" });
  const cancelAll = useCancelAllLoadTestRuns();
  const running = (active.data?.items ?? []).filter((r) => isActiveRunStatus(r.status)).length;

  const stopAll = async () => {
    if (!window.confirm(`Stop ${running} running test${running === 1 ? "" : "s"}? Load stops immediately; a stopped run has no final report.`)) return;
    try {
      const result = await cancelAll.mutateAsync();
      toast.info(`${result.cancelled} run${result.cancelled === 1 ? "" : "s"} stopping`);
    } catch (err) {
      toast.error(isApiError(err) ? err.message : "Could not stop the runs");
    }
  };

  return (
    <div className="@container mx-auto w-full max-w-7xl space-y-5 p-4 lg:p-6">
      <PageHeader
        eyebrow="monitoring · performance"
        title="Performance"
        description="Send load at a system and see how it holds up. Tests run in an isolated container on a Docker host you choose."
        actions={
          <>
            {running > 0 && (
              <Button variant="outline" onClick={stopAll} disabled={cancelAll.isPending}>
                <OctagonX className="mr-1.5 size-4 text-error" />
                Stop all ({running})
              </Button>
            )}
            <Button onClick={() => setCreating(true)} className="cta">
              <Plus className="mr-1 size-4" />
              New test
            </Button>
          </>
        }
      />
      <Frame crumbs={[slug, "performance", tab === "runners" ? "load generators" : tab]} bodyClassName="p-0 space-y-0 sm:p-0">
        <FilterChips
          value={tab}
          onChange={setTab}
          options={[
            { value: "tests", label: "Tests" },
            { value: "runs", label: "Runs", count: running || undefined },
            { value: "runners", label: "Load generators" },
            { value: "targets", label: "Targets" },
          ]}
        />
        {tab === "tests" && <TestsTab onNew={() => setCreating(true)} />}
        {tab === "runs" && <RunsTab />}
        {tab === "runners" && (
          <div className="p-3 sm:p-4">
            <RunnerPanel />
          </div>
        )}
        {tab === "targets" && (
          <div className="p-3 sm:p-4">
            <TargetsPanel />
          </div>
        )}
      </Frame>
      {creating && <NewTestDialog onClose={() => setCreating(false)} />}
    </div>
  );
}
