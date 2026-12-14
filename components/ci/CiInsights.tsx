"use client";

// docs/CI.md — CI health, as one component: the workspace page (`/ci`) mounts it
// across every pipeline, an application's CI tab mounts it with `projectId`
// pinned. Tabs: Overview · Jobs · Executions · Tests · Runners · Library. Settings
// (runner cost, auto-retry, PR comments) live in /settings → CI.

import { useEffect, useState } from "react";
import { useLayoutStore } from "@/lib/store";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useProjects } from "@/hooks/api/usePipelines";
import { useAuthStore } from "@/lib/auth-store";
import type { CiExecution, CiJobRow } from "@/lib/api/endpoints/ci";
import { CiOverview } from "./CiOverview";
import Link from "next/link";
import { Settings2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { CiRetriesPanel } from "./CiSettingsPanel";
import { ExecutionDetail, ExecutionsTable } from "./Executions";
import { JobDetail, JobsTable } from "./JobsTable";
import { RunnersTable } from "./RunnersTable";
import { StepLibrary } from "./StepLibrary";
import { TestsTable } from "./TestsTable";
import { RangePicker, windowFor, type CiRange } from "./shared";

const TABS = ["overview", "jobs", "executions", "tests", "runners", "library"] as const;
type Tab = (typeof TABS)[number];

export function CiInsights({ projectId }: { projectId?: string }) {
  const [tab, setTab] = useState<Tab>("overview");
  const [range, setRange] = useState<CiRange>("7d");
  const [project, setProject] = useState<string>("all");
  const [jobFilter, setJobFilter] = useState<{ projectId: string; jobId: string } | null>(null);
  const [runnerFilter, setRunnerFilter] = useState<string | null>(null);
  const { setRightPanel } = useLayoutStore();
  const workspaces = useAuthStore((s) => s.workspaces);
  const activeId = useAuthStore((s) => s.activeWorkspaceId);
  const role = workspaces.find((w) => w.id === activeId)?.role;
  const isAdmin = role === "admin" || role === "owner";
  const canWrite = isAdmin || role === "editor";
  const projects = useProjects(projectId ? undefined : { limit: 100 });

  // `?tab=` deep link, read after mount (no Suspense boundary needed)
  useEffect(() => {
    const raw = new URLSearchParams(window.location.search).get("tab");
    // the Settings tab moved to /settings → CI
    if (raw === "settings" && !projectId) {
      window.location.replace("/settings?tab=ci");
      return;
    }
    // eslint-disable-next-line react-hooks/set-state-in-effect -- one-time hydration from the URL
    if (raw && (TABS as readonly string[]).includes(raw)) setTab(raw as Tab);
  }, [projectId]);

  const changeTab = (next: Tab) => {
    setTab(next);
    const url = new URL(window.location.href);
    url.searchParams.set("tab", next);
    window.history.replaceState(null, "", url);
  };

  const scopedProject = projectId ?? (project === "all" ? undefined : project);
  const q = { ...windowFor(range), projectId: scopedProject };

  const openJob = (row: CiJobRow) =>
    setRightPanel(
      row.jobName,
      <div>
        <JobDetail row={row} canWrite={canWrite} />
        <div className="px-4 pb-4">
          <button
            type="button"
            className="text-xs text-info hover:underline"
            onClick={() => {
              setJobFilter({ projectId: row.projectId, jobId: row.jobId });
              setRunnerFilter(null);
              changeTab("executions");
            }}
          >
            Show this job’s executions →
          </button>
        </div>
      </div>,
    );
  const openExecution = (e: CiExecution) => setRightPanel(`${e.jobName} · #${e.runNumber}`, <ExecutionDetail e={e} />);

  const execQ = jobFilter ? { ...q, projectId: jobFilter.projectId } : q;

  return (
    <Tabs value={tab} onValueChange={(v) => changeTab((v as Tab) ?? "overview")} className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <TabsList>
          <TabsTrigger value="overview">
            Overview
          </TabsTrigger>
          <TabsTrigger value="jobs">
            Jobs
          </TabsTrigger>
          <TabsTrigger value="executions">
            Executions
          </TabsTrigger>
          <TabsTrigger value="tests">
            Tests
          </TabsTrigger>
          <TabsTrigger value="runners">
            Runners
          </TabsTrigger>
          {/* docs/CI_GAPS.md G8 — workspace-wide, so not on an application's CI tab */}
          {!projectId && (
            <TabsTrigger value="library">
              Library
            </TabsTrigger>
          )}
        </TabsList>
        <div className="ml-auto flex flex-wrap items-center gap-2">
          {!projectId && (
            <Select value={project} onValueChange={(v) => setProject(v ?? "all")}>
              <SelectTrigger size="sm" className="h-8 w-[200px]">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All pipelines</SelectItem>
                {(projects.data?.items ?? []).map((p) => (
                  <SelectItem key={p.id} value={p.id}>
                    {p.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          )}
          <RangePicker value={range} onChange={setRange} />
          {!projectId && (
            <Button variant="ghost" size="icon" title="CI settings" aria-label="CI settings" render={<Link href="/settings?tab=ci" />}>
              <Settings2 />
            </Button>
          )}
        </div>
      </div>

      <TabsContent value="overview" className="space-y-3">
        <CiOverview q={q} />
        <JobsTable q={q} scoped={!!projectId} onOpenJob={openJob} />
      </TabsContent>
      <TabsContent value="jobs" className="space-y-3">
        <JobsTable q={q} scoped={!!projectId} onOpenJob={openJob} />
        <CiRetriesPanel q={q} />
      </TabsContent>
      <TabsContent value="executions" className="space-y-2">
        {(jobFilter || runnerFilter) && (
          <button
            type="button"
            className="text-xs text-info hover:underline"
            onClick={() => {
              setJobFilter(null);
              setRunnerFilter(null);
            }}
          >
            ← All executions
          </button>
        )}
        <ExecutionsTable
          key={`${jobFilter?.jobId ?? ""}:${runnerFilter ?? ""}`}
          q={execQ}
          jobId={jobFilter?.jobId}
          runner={runnerFilter ?? undefined}
          onOpen={openExecution}
        />
      </TabsContent>
      {!projectId && (
        <TabsContent value="library">
          <StepLibrary canWrite={canWrite} />
        </TabsContent>
      )}
      <TabsContent value="tests">
        <TestsTable q={q} />
      </TabsContent>
      <TabsContent value="runners">
        <RunnersTable
          q={q}
          onOpenRunner={(host) => {
            setRunnerFilter(host);
            setJobFilter(null);
            changeTab("executions");
          }}
        />
      </TabsContent>
    </Tabs>
  );
}
