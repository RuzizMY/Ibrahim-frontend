"use client";

// PLAN_6 A7 §10/§11 — the pipeline builder.
//
// The config surface for someone who outgrew Magic Deploy. Four templates
// generate the pipeline; the canvas edits the generated one; the YAML tab edits
// the SAME stored definition as text (components/apps/PipelineYamlEditor.tsx —
// rendered and parsed by the server, comments kept). A pipeline defined by a
// repository file is read-only here until somebody presses "Manage in Ibrahim",
// which copies it in after a preview — a committed file is never converted
// silently, and the take-over can be undone.
//
// Switching a template PREVIEWS first. Regenerating over a hand-edited canvas is
// destructive, so the diff is shown and the apply is a second, deliberate click.

import { use, useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  ArrowDown,
  ArrowUp,
  BookOpen,
  PackagePlus,
  FileCode2,
  GitBranch,
  Loader2,
  Gauge,
  Plus,
  Save,
  ShieldCheck,
  Sparkles,
  Trash2,
  Undo2,
  X,
} from "lucide-react";
import { FilterChips, Frame, GlowCard, Meta, Notice, PageHeader, Panel, Pill, StatusPill, statusTone } from "@/components/ops";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { QueryState } from "@/components/api/QueryState";
import { useLoadTests } from "@/hooks/api/useLoadTests";
import { toast } from "@/components/api/toast";
import { AppTabs } from "@/components/apps/AppTabs";
import { PipelineSuggestions } from "@/components/ci/PipelineSuggestions";
import { PipelineDiffList } from "@/components/apps/PipelineDiffList";
import { PipelineCanvas } from "@/components/apps/PipelineCanvas";
import { PipelineYamlEditor } from "@/components/apps/PipelineYamlEditor";
import { PipelineStory } from "@/components/apps/PipelineStory";
import { AddFromLibraryDialog, LibraryStepSettings } from "@/components/apps/LibraryStepPicker";
import { ExtractLibraryDialog } from "@/components/apps/ExtractLibraryDialog";
import {
  useAppPipeline,
  useApplication,
  useReturnPipelineToRepository,
  useSaveAppPipeline,
  useSwitchTemplate,
  useTakeOverPipeline,
} from "@/hooks/api/useApplications";
import { isApiError } from "@/lib/api";
import type {
  PipelineDefinition,
  PipelineStepDef,
  PipelineTakeOver,
  PipelineTemplate,
  TemplateSwitchResult,
} from "@/lib/api/endpoints/applications";
import { useAuthStore } from "@/lib/auth-store";
import { describeStep, humanize, isLibraryRef, parseLibraryRef } from "@/lib/pipeline-words";
import { cn } from "@/lib/utils";

/**
 * PLAN_11 §20 — the server refuses `continueOnError` on these; the checkbox is
 * disabled rather than hidden, so the rule is visible where someone looks for it.
 */
const SHIPPING_STEPS = new Set(["deploy", "docker-push"]);

/**
 * PLAN_11 R2 §12 — a scan that gates cannot be excused either. An advisory scan
 * (`failOn: "none"`) is a different thing and may be.
 */
const isGatingScan = (step: { uses?: string; with?: Record<string, unknown> }): boolean =>
  step.uses === "scan" && (step.with?.failOn ?? "high") !== "none";

type EditorMode = "visual" | "yaml";

export default function ApplicationPipelinePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const appQuery = useApplication(id);
  const workspace = useAuthStore((st) => st.workspaces.find((w) => w.id === st.activeWorkspaceId) ?? null);
  const [environmentId, setEnvironmentId] = useState<string | undefined>(undefined);
  const pipelineQuery = useAppPipeline(id, environmentId);
  const switchM = useSwitchTemplate();
  const saveM = useSaveAppPipeline();

  const [draft, setDraft] = useState<PipelineDefinition | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [preview, setPreview] = useState<TemplateSwitchResult | null>(null);
  // Visual | YAML — one stored pipeline, two editors; `?mode=yaml` deep-links
  const [mode, setModeState] = useState<EditorMode>("visual");
  const [yamlDirty, setYamlDirty] = useState(false);
  // a switch that would leave unsaved edits behind waits here for a decision
  const [pendingMode, setPendingMode] = useState<EditorMode | null>(null);
  const [takeOver, setTakeOver] = useState<PipelineTakeOver | null>(null);
  const [confirmReturn, setConfirmReturn] = useState(false);
  const takeOverM = useTakeOverPipeline();
  // docs/CI_GAPS.md G8 — the job a ready-made library step is being added to
  const [libraryFor, setLibraryFor] = useState<string | null>(null);
  // a whole stage from a job template
  const [stageDialog, setStageDialog] = useState(false);
  // "Save as library item" — the stage and the step it was opened on
  const [extractAt, setExtractAt] = useState<{ jobId: string; index: number } | null>(null);
  const returnM = useReturnPipelineToRepository();

  // read after mount rather than through `useSearchParams` (the /apps precedent),
  // which would put the page behind a Suspense boundary for one parameter
  useEffect(() => {
    if (new URLSearchParams(window.location.search).get("mode") === "yaml") setModeState("yaml");
  }, []);
  const commitMode = (next: EditorMode) => {
    setModeState(next);
    setPendingMode(null);
    const url = new URL(window.location.href);
    if (next === "yaml") url.searchParams.set("mode", "yaml");
    else url.searchParams.delete("mode");
    window.history.replaceState(null, "", url);
  };
  const onYamlDirty = useCallback((d: boolean) => setYamlDirty(d), []);
  // K6_TESTING L3 — a `load-test` step names a saved test (names are unique per workspace)
  const loadTestNames = (useLoadTests({ limit: 100 }).data?.items ?? []).map((t) => t.name);

  const view = pipelineQuery.data;
  const environments = appQuery.data?.environments ?? [];

  // the canvas edits a copy; the server's definition is re-seeded whenever it
  // changes underneath (a template switch, another tab saving)
  useEffect(() => {
    if (view?.definition) setDraft(structuredClone(view.definition));
    else setDraft(null);
  }, [view?.definition]);

  const dirty = !!draft && !!view?.definition && JSON.stringify(draft) !== JSON.stringify(view.definition);

  const setMode = (next: EditorMode) => {
    if (next === mode) return;
    if ((next === "yaml" && dirty) || (next === "visual" && yamlDirty)) setPendingMode(next);
    else commitMode(next);
  };

  const discardCanvas = () => setDraft(view?.definition ? structuredClone(view.definition) : null);

  const previewTakeOver = () =>
    takeOverM.mutate(
      { id, body: {} },
      {
        onSuccess: setTakeOver,
        onError: (err) => toast.error(isApiError(err) ? err.message : "Could not read the pipeline file"),
      },
    );

  const applyTakeOver = () =>
    takeOver &&
    takeOverM.mutate(
      { id, body: { apply: true, expectedSourceHash: takeOver.sourceHash } },
      {
        onSuccess: () => {
          setTakeOver(null);
          toast.success("The pipeline is managed here now — edit it on the canvas or as YAML");
        },
        onError: (err) => toast.error(isApiError(err) ? err.message : "Could not take the pipeline over"),
      },
    );

  const returnToRepository = () =>
    returnM.mutate(id, {
      onSuccess: (res) => {
        setConfirmReturn(false);
        toast.success(`Builds read ${res.path} from the repository again`);
      },
      onError: (err) => toast.error(isApiError(err) ? err.message : "Could not switch back to the repository file"),
    });

  // the canvas shows last-run status from the server view; while editing, the
  // draft's steps are what matters, so they are merged for display
  const jobs = (draft?.jobs ?? []).map((job) => {
    const executed = view?.jobs.find((j) => j.id === job.id);
    return {
      id: job.id,
      name: job.name,
      runsOn: job.runsOn,
      needs: job.needs,
      // PLAN_11 §18 — services live on the draft, so the canvas shows what the
      // editor is actually about to save rather than what last ran
      services: (job.services ?? []).map((service) => ({
        id: service.id,
        image: service.image,
        ports: service.ports ?? [],
      })),
      resources: job.resources ?? null,
      // G5/G6 — a matrix / parallel job runs as copies; the card says how many
      matrix: job.matrix,
      parallelism: job.parallelism,
      copies: executed?.copies,
      status: executed?.status ?? null,
      // G8 — a stage from a job template has no steps of its own; one card stands for it
      steps: (job.uses && job.steps.length === 0
        ? [{ name: `From library: ${humanize(parseLibraryRef(job.uses)?.name ?? job.uses)}`, uses: job.uses, with: job.with } as PipelineStepDef]
        : job.steps
      ).map((step, index) => {
        const ran = executed?.steps[index];
        return {
          name: step.name ?? step.uses ?? "step",
          uses: step.uses ?? null,
          run: step.run ?? null,
          with: step.with ?? {},
          always: step.always ?? false,
          // PLAN_11 R1 §43 — the controls come off the DRAFT, so the canvas shows
          // what is about to be saved; the attempt count comes off the run, which
          // is the only thing that knows what actually happened
          timeoutSeconds: step.timeoutSeconds ?? null,
          retry: step.retry ? { attempts: step.retry.attempts ?? 1, backoffSeconds: step.retry.backoffSeconds ?? 0 } : null,
          continueOnError: step.continueOnError ?? false,
          status: ran?.status ?? null,
          durationMs: ran?.durationMs ?? null,
          image: ran?.image ?? null,
          tests: ran?.tests ?? null,
          checks: ran?.checks ?? null,
          scan: ran?.scan ?? null,
          attempts: ran?.attempts ?? null,
          tolerated: ran?.tolerated ?? false,
        };
      }),
    };
  });

  const applyTemplate = (template: PipelineTemplate, apply: boolean) =>
    switchM.mutate(
      { id, body: { template, environmentId: view?.approval?.environmentId, apply } },
      {
        onSuccess: (result) => {
          if (result.applied) {
            setPreview(null);
            toast.success(`Switched to the ${template} pipeline`);
          } else {
            setPreview(result);
          }
        },
        onError: (err) => toast.error(isApiError(err) ? err.message : "Could not switch template"),
      },
    );

  const save = (after?: () => void) => {
    if (!draft) return;
    saveM.mutate(
      { id, definition: draft },
      {
        onSuccess: () => {
          toast.success("Pipeline saved");
          after?.();
        },
        onError: (err) => toast.error(isApiError(err) ? err.message : "Could not save the pipeline"),
      },
    );
  };

  const updateStep = (jobId: string, index: number, patch: Record<string, unknown>) =>
    setDraft((prev) =>
      prev
        ? {
            ...prev,
            jobs: prev.jobs.map((job) =>
              job.id === jobId
                ? { ...job, steps: job.steps.map((step, i) => (i === index ? { ...step, ...patch } : step)) }
                : job,
            ),
          }
        : prev,
    );

  const updateJob = (jobId: string, patch: Record<string, unknown>) =>
    setDraft((prev) =>
      prev ? { ...prev, jobs: prev.jobs.map((job) => (job.id === jobId ? { ...job, ...patch } : job)) } : prev,
    );

  // moves a step to `to` and keeps the selection on it, so a second click on an
  // arrow moves the same step again instead of moving its old neighbour back
  const reorderStep = (jobId: string, from: number, to: number) => {
    const job = draft?.jobs.find((j) => j.id === jobId);
    if (!job || from === to || to < 0 || to >= job.steps.length) return;
    setDraft((prev) =>
      prev
        ? {
            ...prev,
            jobs: prev.jobs.map((j) => {
              if (j.id !== jobId) return j;
              const next = [...j.steps];
              const [moved] = next.splice(from, 1);
              next.splice(to, 0, moved!);
              return { ...j, steps: next };
            }),
          }
        : prev,
    );
    if (selected === `${jobId}:${from}`) setSelected(`${jobId}:${to}`);
  };

  const removeStep = (jobId: string, index: number) => {
    setSelected(null);
    setDraft((prev) =>
      prev
        ? {
            ...prev,
            jobs: prev.jobs.map((job) =>
              job.id === jobId ? { ...job, steps: job.steps.filter((_, i) => i !== index) } : job,
            ),
          }
        : prev,
    );
  };

  // G8 — "Save as library item": steps from..to (inclusive) become one reference
  const replaceSteps = (jobId: string, from: number, to: number, step: PipelineStepDef) => {
    setDraft((prev) =>
      prev
        ? {
            ...prev,
            jobs: prev.jobs.map((job) =>
              job.id === jobId ? { ...job, steps: [...job.steps.slice(0, from), step, ...job.steps.slice(to + 1)] } : job,
            ),
          }
        : prev,
    );
    setSelected(`${jobId}:${from}`);
  };

  // G8 — a stage from a job template: its body comes from the library, the caller owns id + needs
  const addStage = (step: PipelineStepDef, after: string[]) => {
    if (!draft || !step.uses) return;
    const base = parseLibraryRef(step.uses)?.name ?? "stage";
    let id = base;
    for (let n = 2; draft.jobs.some((j) => j.id === id); n++) id = `${base}-${n}`;
    setDraft({
      ...draft,
      jobs: [...draft.jobs, { id, name: step.name ?? humanize(base), runsOn: "node-20", needs: after, uses: step.uses, with: step.with, steps: [] }],
    });
    setSelected(`${id}:0`);
  };

  const removeJob = (jobId: string) => {
    setSelected(null);
    setDraft((prev) =>
      prev
        ? {
            ...prev,
            // and out of every `needs` — a dangling need is a refusal on save
            jobs: prev.jobs.filter((j) => j.id !== jobId).map((j) => ({ ...j, needs: j.needs.filter((n) => n !== jobId) })),
          }
        : prev,
    );
  };

  // a new step lands right after the selected one when it is in this job —
  // otherwise at the end — and is selected, so it can be edited straight away
  const insertStep = (
    jobId: string,
    step: PipelineStepDef,
    { atEnd = false }: { atEnd?: boolean } = {},
  ) => {
    const job = draft?.jobs.find((j) => j.id === jobId);
    if (!job) return;
    const [selJob, selIdx] = (selected ?? "").split(":");
    const at = !atEnd && selJob === jobId && selIdx !== undefined && Number.isInteger(Number(selIdx)) ? Number(selIdx) + 1 : job.steps.length;
    setDraft((prev) =>
      prev
        ? {
            ...prev,
            jobs: prev.jobs.map((j) =>
              j.id === jobId ? { ...j, steps: [...j.steps.slice(0, at), step, ...j.steps.slice(at)] } : j,
            ),
          }
        : prev,
    );
    setSelected(`${jobId}:${at}`);
  };

  const addLoadTestStep = (jobId: string) =>
    insertStep(jobId, { name: "Performance test", uses: "load-test", with: { test: "" } }, { atEnd: true });

  const addStep = (jobId: string) => insertStep(jobId, { name: "New step", run: "echo hello" });

  const [selectedJobId, selectedIndexRaw] = (selected ?? "").split(":");
  const selectedIndex = Number(selectedIndexRaw);
  const selectedStep =
    draft && selectedJobId && Number.isInteger(selectedIndex)
      ? (draft.jobs.find((j) => j.id === selectedJobId)?.steps[selectedIndex] ?? null)
      : null;
  // a stage built from a job template — selected through its one card
  const selectedStage = draft?.jobs.find((j) => j.id === selectedJobId && !!j.uses) ?? null;
  // a stage from a job template has no steps of its own to add to or reorder
  const lockedJobs = useMemo(() => (draft?.jobs ?? []).filter((j) => !!j.uses).map((j) => j.id), [draft?.jobs]);

  return (
    <div className="@container w-full space-y-5 p-3 pt-2 sm:p-4 sm:pt-2">
      <AppTabs appId={id} />

      <PageHeader
        title="Pipeline"
        actions={
          environments.length > 0 && (
            <FilterChips
              className="flex-wrap border-b-0 p-0 sm:p-0"
              options={environments.map((env) => ({ value: env.id, label: env.name }))}
              value={environmentId ?? view?.approval?.environmentId ?? ""}
              onChange={(v) => setEnvironmentId(v)}
            />
          )
        }
      />

      <QueryState
        isLoading={pipelineQuery.isLoading}
        isError={pipelineQuery.isError}
        error={pipelineQuery.error}
        onRetry={() => pipelineQuery.refetch()}
      >
        {view && (
          <div className="space-y-6">
            {/* §11 — the four templates */}
            <section className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-3 text-xs">
                <span className="font-medium text-foreground">How this application ships</span>
                <span className="text-[11px] text-fg-subtle">Pick the amount of ceremony the release needs</span>
              </div>
              <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-4">
                {view.templates.map((template) => (
                  <GlowCard
                    key={template.id}
                    role="button"
                    tabIndex={0}
                    onClick={() => applyTemplate(template.id, false)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" || e.key === " ") {
                        e.preventDefault();
                        applyTemplate(template.id, false);
                      }
                    }}
                    className={cn("cursor-pointer p-4", template.current && "border-border-strong bg-elev-2")}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <p className="text-[13px] font-medium text-foreground">{template.title}</p>
                      {template.current && <Pill className="px-2 py-0 text-[11px]">current</Pill>}
                    </div>
                    <p className="mt-1 text-xs text-muted-foreground">{template.summary}</p>
                    <p className="mt-2 text-[11px] text-fg-subtle">{template.audience}</p>
                  </GlowCard>
                ))}
              </div>
            </section>

            {view.sourceType !== "none" && (
              <FilterChips
                className="border-b-0 p-0 sm:p-0"
                options={[
                  { value: "visual" as const, label: "Visual" },
                  { value: "yaml" as const, label: "YAML" },
                ]}
                value={mode}
                onChange={setMode}
              />
            )}

            {view.sourceType === "yaml" && mode === "visual" && (
              <Panel title="Defined in the repository" icon={<FileCode2 />}>
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <p className="text-[13px] text-muted-foreground">
                    This pipeline comes from <code className="font-mono text-xs text-foreground">{view.yamlPath}</code>.
                    Edit it there, or manage it here to change it on the canvas and as YAML.
                  </p>
                  <Button size="xs" disabled={takeOverM.isPending} onClick={previewTakeOver}>
                    {takeOverM.isPending && <Loader2 className="size-3 animate-spin" />}
                    Manage in Ibrahim
                  </Button>
                </div>
              </Panel>
            )}

            {mode === "yaml" && view.sourceType !== "none" && (
              <PipelineYamlEditor
                appId={id}
                canvasDirty={dirty}
                onSaveCanvas={() => save()}
                onDirtyChange={onYamlDirty}
                onManage={previewTakeOver}
                onReturnToRepository={() => setConfirmReturn(true)}
              />
            )}

            {view.sourceType === "none" && (
              <Panel title="No repository connected">
                <p className="text-[13px] text-muted-foreground">
                  This application deploys a container image, so there is no build pipeline to draw. A template still
                  sets its deploy rules.
                </p>
              </Panel>
            )}

            {/* the same draft in sentences — a line opens that step's settings below */}
            {draft && mode === "visual" && (
              <PipelineStory
                definition={draft}
                environmentName={view.approval?.environmentName}
                lastRunJobs={view.jobs}
                selected={selected}
                onSelect={(key) => {
                  setSelected(key);
                  requestAnimationFrame(() =>
                    document.getElementById("step-settings")?.scrollIntoView({ behavior: "smooth", block: "nearest" }),
                  );
                }}
              />
            )}

            {/* canvas left, the selected step's settings right (below on a narrow screen) */}
            <div
              className={cn(
                "grid gap-5",
                mode === "visual" && (selectedStep || selectedStage) && "@5xl:grid-cols-[minmax(0,1fr)_420px]",
              )}
            >
            <div className="min-w-0 space-y-5">
            {draft && mode === "visual" && (
              <Frame
                crumbs={[workspace?.slug ?? "workspace", "apps", appQuery.data?.name ?? "application", "Pipeline"]}
                right={
                  <>
                    {view.approval?.required && <StatusPill status="warn">approval required</StatusPill>}
                    <Button size="xs" disabled={!dirty || saveM.isPending} onClick={() => save()}>
                      {saveM.isPending ? <Loader2 className="size-3 animate-spin" /> : <Save className="size-3" />}
                      Save
                    </Button>
                  </>
                }
                bodyClassName="space-y-4"
              >
                <div className="flex flex-wrap items-center gap-2 text-[11px] text-fg-subtle">
                  {view.lastRun ? (
                    <>
                      <StatusPill status={statusTone(view.lastRun.status)}>{view.lastRun.status}</StatusPill>
                      <Meta
                        parts={[`Last run #${view.lastRun.number}`, view.lastRun.branch ?? null]}
                      />
                    </>
                  ) : (
                    <span>Not run yet — each card fills in with its status once it does</span>
                  )}
                </div>
                  <PipelineCanvas
                    jobs={jobs}
                    approval={view.approval}
                    selected={selected}
                    onSelect={setSelected}
                    onReorder={reorderStep}
                    onAddStep={addStep}
                    onAddLibraryStep={setLibraryFor}
                    lockedJobs={lockedJobs}
                  />

                  <div className="flex flex-wrap items-center gap-2">
                    <Button variant="outline" size="xs" onClick={() => setStageDialog(true)}>
                      <BookOpen className="size-3" />
                      Ready-made stage
                    </Button>
                    {/* K6_TESTING L3 — a saved performance test as a gate; it goes last, after the deploy it tests */}
                    {draft.jobs.length > 0 && (
                      <Button variant="ghost" size="xs" onClick={() => addLoadTestStep(draft.jobs[draft.jobs.length - 1].id)}>
                        <Gauge className="size-3" />
                        Performance test in {draft.jobs[draft.jobs.length - 1].name}
                      </Button>
                    )}
                    <span className="ml-auto text-[11px] text-fg-subtle">
                      Click a step to edit it · drag a step to move it · drag the background to look around
                    </span>
                    <span className="inline-flex items-center gap-1 text-[11px] text-fg-subtle">
                      <GitBranch className="size-3" />
                      {draft.triggers.push ? `runs on ${draft.triggers.push.branches.join(", ")}` : "no push trigger"}
                    </span>
                  </div>

                  {/* PLAN_11 R1 §16 — how much of the runner each job may take.
                      A request, not a grant: the runner clamps it to the host
                      ceiling and writes the clamp into the build log. */}
                  <details className="rounded-lg border border-border bg-elev-2">
                    <summary className="cursor-pointer px-3.5 py-2.5 text-xs text-muted-foreground transition-colors hover:text-foreground">
                      Advanced — how much machine each job gets
                    </summary>
                    <div className="space-y-3 border-t border-border p-3.5">
                      {draft.jobs.map((job) => (
                        <div key={job.id} className="grid gap-3 sm:grid-cols-4 sm:items-end">
                          <div className="text-xs">
                            <p className="font-medium text-foreground">{job.name}</p>
                            <p className="text-[11px] text-fg-subtle">{job.runsOn}</p>
                          </div>
                          {(
                            [
                              { key: "cpus", label: "CPUs", step: "0.5", placeholder: "shared" },
                              { key: "memoryMb", label: "Memory (MB)", step: "256", placeholder: "unlimited" },
                              { key: "diskMb", label: "Disk (MB)", step: "1024", placeholder: "unlimited" },
                            ] as const
                          ).map((field) => (
                            <div key={field.key} className="space-y-1.5">
                              <Label className="text-[11px] font-normal text-fg-subtle">{field.label}</Label>
                              <Input
                                type="number"
                                min={0}
                                step={field.step}
                                placeholder={field.placeholder}
                                className="text-xs tabular-nums"
                                value={job.resources?.[field.key] ?? ""}
                                onChange={(e) => {
                                  const value = Number(e.target.value);
                                  const next = {
                                    ...(job.resources ?? {}),
                                    [field.key]:
                                      e.target.value === "" || !Number.isFinite(value) || value <= 0
                                        ? undefined
                                        : field.key === "cpus"
                                          ? value
                                          : Math.round(value),
                                  };
                                  const empty = Object.values(next).every((v) => v === undefined);
                                  updateJob(job.id, { resources: empty ? undefined : next });
                                }}
                              />
                            </div>
                          ))}
                        </div>
                      ))}
                      <p className="text-[11px] text-fg-subtle">
                        Left blank, a job shares the runner with everything else on it. A disk limit needs a runner
                        whose storage driver can enforce quotas — where it cannot, the job still runs and the build
                        log says so.
                      </p>
                    </div>
                  </details>
              </Frame>
            )}

            </div>
            {mode === "visual" && (selectedStep || selectedStage) && (
            <div className="@container min-w-0 space-y-5 @5xl:sticky @5xl:top-3 @5xl:max-h-[calc(100dvh-7rem)] @5xl:self-start @5xl:overflow-y-auto">
            {/* G8 — a stage from a job template: its form, version and wiring */}
            {selectedStage && mode === "visual" && (
              <Frame
                id="step-settings"
                crumbs={[appQuery.data?.name ?? "application", "pipeline", selectedStage.name]}
                right={
                  <>
                  <Button variant="ghost" size="icon-xs" aria-label="Close stage settings" onClick={() => setSelected(null)}>
                    <X className="size-3.5" />
                  </Button>
                  <Button
                    variant="ghost"
                    size="icon-xs"
                    aria-label="Remove stage"
                    className="text-fg-subtle hover:text-error"
                    onClick={() => removeJob(selectedStage.id)}
                  >
                    <Trash2 className="size-3.5" />
                  </Button>
                  </>
                }
                bodyClassName="space-y-3"
              >
                <div className="grid gap-3 @md:grid-cols-2">
                  <div className="space-y-1.5">
                    <Label className="text-xs">Name</Label>
                    <Input
                      value={selectedStage.name}
                      className="text-xs"
                      onChange={(e) => updateJob(selectedStage.id, { name: e.target.value })}
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label className="text-xs">Starts</Label>
                    <Select
                      value={selectedStage.needs[0] ?? "start"}
                      onValueChange={(v) => updateJob(selectedStage.id, { needs: !v || v === "start" ? [] : [v] })}
                    >
                      <SelectTrigger className="w-full text-xs">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="start">At the start of the build</SelectItem>
                        {draft!.jobs
                          .filter((j) => j.id !== selectedStage.id)
                          .map((j) => (
                            <SelectItem key={j.id} value={j.id}>
                              After {j.name} passes
                            </SelectItem>
                          ))}
                      </SelectContent>
                    </Select>
                  </div>
                </div>
                <LibraryStepSettings
                  step={{ uses: selectedStage.uses, with: selectedStage.with }}
                  onChange={(patch) => updateJob(selectedStage.id, patch)}
                />
              </Frame>
            )}

            {/* the step configuration panel — §10's add / configure / reorder */}
            {selectedStep && selectedJobId && mode === "visual" && (
              <Frame
                id="step-settings"
                crumbs={[
                  appQuery.data?.name ?? "application",
                  "pipeline",
                  selectedJobId,
                  selectedStep.name ?? selectedStep.uses ?? "Step",
                ]}
                right={
                  <>
                    {!isLibraryRef(selectedStep.uses) && (
                      <Button variant="ghost" size="xs" onClick={() => setExtractAt({ jobId: selectedJobId, index: selectedIndex })}>
                        <PackagePlus className="size-3" />
                        Save as library item
                      </Button>
                    )}
                    <Button variant="ghost" size="xs" onClick={() => addStep(selectedJobId)}>
                      <Plus className="size-3" />
                      Step below
                    </Button>
                    <Button
                      variant="ghost"
                      size="icon-xs"
                      aria-label="Move step up"
                      disabled={selectedIndex === 0}
                      onClick={() => reorderStep(selectedJobId, selectedIndex, selectedIndex - 1)}
                    >
                      <ArrowUp className="size-3.5" />
                    </Button>
                    <Button
                      variant="ghost"
                      size="icon-xs"
                      aria-label="Move step down"
                      disabled={selectedIndex >= (draft?.jobs.find((j) => j.id === selectedJobId)?.steps.length ?? 0) - 1}
                      onClick={() => reorderStep(selectedJobId, selectedIndex, selectedIndex + 1)}
                    >
                      <ArrowDown className="size-3.5" />
                    </Button>
                    <Button
                      variant="ghost"
                      size="icon-xs"
                      aria-label="Remove step"
                      className="text-fg-subtle hover:text-error"
                      onClick={() => removeStep(selectedJobId, selectedIndex)}
                    >
                      <Trash2 className="size-3.5" />
                    </Button>
                    <Button variant="ghost" size="icon-xs" aria-label="Close step settings" onClick={() => setSelected(null)}>
                      <X className="size-3.5" />
                    </Button>
                  </>
                }
              >
                  <p className="text-[11px] text-fg-subtle">
                    {isLibraryRef(selectedStep.uses)
                      ? "Ready-made step from your library"
                      : selectedStep.uses
                        ? `Built-in: ${describeStep(selectedStep).text}`
                        : "A command you wrote"}
                  </p>
                  <div className="space-y-1.5">
                    <Label className="text-xs">Name</Label>
                    <Input
                      value={selectedStep.name ?? ""}
                      className="text-xs"
                      onChange={(e) => updateStep(selectedJobId, selectedIndex, { name: e.target.value })}
                    />
                  </div>
                  {selectedStep.run !== undefined && (
                    <div className="space-y-1.5">
                      <Label className="text-xs">Command</Label>
                      <Textarea
                        value={selectedStep.run ?? ""}
                        rows={4}
                        className="font-mono text-xs"
                        onChange={(e) => updateStep(selectedJobId, selectedIndex, { run: e.target.value })}
                      />
                    </div>
                  )}
                  {/* PLAN_11 §17 — a report step's path is its own setting, not
                      something the app's build config can imply */}
                  {selectedStep.uses === "test-report" && (
                    <div className="space-y-1.5">
                      <Label className="text-xs">Report files</Label>
                      <Input
                        value={String(selectedStep.with?.path ?? "")}
                        placeholder="target/surefire-reports/*.xml"
                        className="text-xs"
                        onChange={(e) =>
                          updateStep(selectedJobId, selectedIndex, {
                            with: { ...(selectedStep.with ?? {}), path: e.target.value },
                          })
                        }
                      />
                      <p className="text-[11px] text-fg-subtle">
                        JUnit XML, relative to the repository. Comma-separate several globs. This step runs even
                        when the tests failed — that is when its numbers matter most.
                      </p>
                    </div>
                  )}

                  {/* PLAN_11 R6 §30 — where the built files are, and how many
                      releases of them stay reachable after this one */}
                  {selectedStep.uses === "publish-static" && (
                    <div className="space-y-3">
                      <div className="space-y-1.5">
                        <Label className="text-xs">Files to keep</Label>
                        <Input
                          value={String(selectedStep.with?.path ?? "")}
                          placeholder=".next/static"
                          className="text-xs"
                          onChange={(e) =>
                            updateStep(selectedJobId, selectedIndex, {
                              with: { ...(selectedStep.with ?? {}), path: e.target.value },
                            })
                          }
                        />
                        <p className="text-[11px] text-fg-subtle">
                          The built asset directory, relative to the repository. Its files are served publicly from
                          the application&apos;s asset URL — see Settings → Advanced.
                        </p>
                      </div>
                      <div className="grid gap-3 @md:grid-cols-2">
                        <div className="space-y-1.5">
                          <Label className="text-xs">Served under</Label>
                          <Input
                            value={String(selectedStep.with?.urlPath ?? "")}
                            placeholder="_next/static"
                            className="text-xs"
                            onChange={(e) =>
                              updateStep(selectedJobId, selectedIndex, {
                                with: { ...(selectedStep.with ?? {}), urlPath: e.target.value },
                              })
                            }
                          />
                        </div>
                        <div className="space-y-1.5">
                          <Label className="text-xs">Releases kept</Label>
                          <Input
                            type="number"
                            min={1}
                            max={50}
                            value={String(selectedStep.with?.keep ?? 5)}
                            className="text-xs"
                            onChange={(e) =>
                              updateStep(selectedJobId, selectedIndex, {
                                with: { ...(selectedStep.with ?? {}), keep: Number(e.target.value) || 5 },
                              })
                            }
                          />
                          <p className="text-[11px] text-fg-subtle">
                            How many past releases a browser can still load files from.
                          </p>
                        </div>
                      </div>
                    </div>
                  )}

                  {/* PLAN_11 §19 — the environment being probed */}
                  {selectedStep.uses === "http-test" && (
                    <div className="space-y-1.5">
                      <Label className="text-xs">Base URL</Label>
                      <Input
                        value={String(selectedStep.with?.baseUrl ?? "")}
                        placeholder="https://staging.example.com"
                        className="text-xs"
                        onChange={(e) =>
                          updateStep(selectedJobId, selectedIndex, {
                            with: { ...(selectedStep.with ?? {}), baseUrl: e.target.value },
                          })
                        }
                      />
                      <p className="text-[11px] text-fg-subtle">
                        Tested from the platform, after the deploy. Public hosts only unless the address is on the
                        workspace egress allow-list.
                      </p>
                    </div>
                  )}

                  {/* K6_TESTING L3 — which saved test gates this job */}
                  {selectedStep.uses === "load-test" && (
                    <div className="space-y-2">
                      <div className="space-y-1.5">
                        <Label className="text-xs">Performance test</Label>
                        <Select
                          value={String(selectedStep.with?.test ?? "") || null}
                          onValueChange={(v) =>
                            updateStep(selectedJobId, selectedIndex, { with: { ...(selectedStep.with ?? {}), test: v ?? "" } })
                          }
                        >
                          <SelectTrigger className="text-xs">
                            <SelectValue placeholder={loadTestNames.length ? "Select a test" : "No performance tests yet"} />
                          </SelectTrigger>
                          <SelectContent>
                            {loadTestNames.map((name) => (
                              <SelectItem key={name} value={name} className="text-xs">
                                {name}
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                      </div>
                      {(
                        [
                          ["failOnRegression", "Also fail when it is slower than the test's baseline"],
                          ["confirmProduction", "The test targets production — generate real traffic there"],
                        ] as const
                      ).map(([key, label]) => (
                        <label key={key} className="flex items-center gap-2 text-xs text-muted-foreground">
                          <input
                            type="checkbox"
                            className="size-3.5 cursor-pointer rounded accent-primary"
                            checked={selectedStep.with?.[key] === true}
                            onChange={(e) =>
                              updateStep(selectedJobId, selectedIndex, { with: { ...(selectedStep.with ?? {}), [key]: e.target.checked } })
                            }
                          />
                          {label}
                        </label>
                      ))}
                      <p className="text-[11px] text-fg-subtle">
                        The job fails when a threshold is crossed or the run produces no result. The load comes from the
                        test&apos;s own load generator, under its limits — nothing here can raise them. It cannot be retried:
                        every attempt would generate the load again.
                      </p>
                    </div>
                  )}

                  {/* PLAN_11 R2 §12 — what this scan looks at, and the bar it holds it to */}
                  {selectedStep.uses === "scan" && (
                    <div className="grid gap-3 @md:grid-cols-2">
                      <div className="space-y-1.5">
                        <Label className="text-xs">What to scan</Label>
                        <Select
                          value={String(selectedStep.with?.kind ?? "filesystem")}
                          onValueChange={(v) =>
                            updateStep(selectedJobId, selectedIndex, {
                              with: { ...(selectedStep.with ?? {}), kind: v ?? "filesystem" },
                            })
                          }
                        >
                          <SelectTrigger className="w-full text-xs"><SelectValue /></SelectTrigger>
                          <SelectContent>
                            <SelectItem value="dependencies">Dependencies (lockfiles)</SelectItem>
                            <SelectItem value="container">The image this build makes</SelectItem>
                            <SelectItem value="secrets">Secrets committed to the repo</SelectItem>
                            <SelectItem value="filesystem">Everything in the repository</SelectItem>
                          </SelectContent>
                        </Select>
                      </div>
                      <div className="space-y-1.5">
                        <Label className="text-xs">Stop the build at</Label>
                        <Select
                          value={String(selectedStep.with?.failOn ?? "high")}
                          onValueChange={(v) =>
                            updateStep(selectedJobId, selectedIndex, {
                              with: { ...(selectedStep.with ?? {}), failOn: v ?? "high" },
                            })
                          }
                        >
                          <SelectTrigger className="w-full text-xs"><SelectValue /></SelectTrigger>
                          <SelectContent>
                            <SelectItem value="critical">Critical</SelectItem>
                            <SelectItem value="high">High or worse</SelectItem>
                            <SelectItem value="medium">Medium or worse</SelectItem>
                            <SelectItem value="low">Anything at all</SelectItem>
                            <SelectItem value="none">Nothing — just report</SelectItem>
                          </SelectContent>
                        </Select>
                        <p className="text-[11px] text-fg-subtle">
                          {String(selectedStep.with?.failOn ?? "high") === "none"
                            ? "Findings are recorded and the build carries on."
                            : "A finding at this level or worse fails the build. A scan that gates cannot also be marked continue-on-error."}
                        </p>
                      </div>
                    </div>
                  )}

                  {isLibraryRef(selectedStep.uses) && (
                    <LibraryStepSettings
                      step={selectedStep}
                      onChange={(patch) => updateStep(selectedJobId, selectedIndex, patch)}
                    />
                  )}

                  {selectedStep.uses &&
                    !isLibraryRef(selectedStep.uses) &&
                    selectedStep.uses !== "test-report" &&
                    selectedStep.uses !== "http-test" &&
                    selectedStep.uses !== "load-test" &&
                    selectedStep.uses !== "scan" && (
                    <p className="text-xs text-muted-foreground">
                      Built-in steps are configured by the application&apos;s build settings. Change them under
                      Environment, or switch template to regenerate this pipeline.
                    </p>
                  )}

                  {/* PLAN_11 R1 §43 — what happens when this step goes wrong.
                      One flaky test should cost one step, not the whole run. */}
                  <div className="space-y-3 rounded-lg border border-border bg-elev-2 p-3.5">
                    <p className="text-xs font-medium text-foreground">When this step fails</p>
                    <div className="grid gap-3 @md:grid-cols-3">
                      <div className="space-y-1.5">
                        <Label className="text-xs">Try it</Label>
                        <Input
                          type="number"
                          min={1}
                          max={10}
                          className="text-xs"
                          value={selectedStep.retry?.attempts ?? 1}
                          onChange={(e) => {
                            const attempts = Math.max(1, Math.min(10, Number(e.target.value) || 1));
                            updateStep(selectedJobId, selectedIndex, {
                              retry:
                                attempts <= 1
                                  ? undefined
                                  : { attempts, backoffSeconds: selectedStep.retry?.backoffSeconds ?? 0 },
                            });
                          }}
                        />
                        <p className="text-[11px] text-fg-subtle">time(s) in total</p>
                      </div>
                      <div className="space-y-1.5">
                        <Label className="text-xs">Wait between tries</Label>
                        <Input
                          type="number"
                          min={0}
                          max={3600}
                          className="text-xs"
                          disabled={(selectedStep.retry?.attempts ?? 1) <= 1}
                          value={selectedStep.retry?.backoffSeconds ?? 0}
                          onChange={(e) =>
                            updateStep(selectedJobId, selectedIndex, {
                              retry: {
                                attempts: selectedStep.retry?.attempts ?? 1,
                                backoffSeconds: Math.max(0, Math.min(3600, Number(e.target.value) || 0)),
                              },
                            })
                          }
                        />
                        <p className="text-[11px] text-fg-subtle">seconds</p>
                      </div>
                      <div className="space-y-1.5">
                        <Label className="text-xs">Give up after</Label>
                        <Input
                          type="number"
                          min={0}
                          max={86400}
                          placeholder="no limit"
                          className="text-xs"
                          value={selectedStep.timeoutSeconds ?? ""}
                          onChange={(e) => {
                            const seconds = Number(e.target.value);
                            updateStep(selectedJobId, selectedIndex, {
                              timeoutSeconds:
                                e.target.value === "" || !Number.isFinite(seconds) || seconds <= 0
                                  ? undefined
                                  : Math.min(86400, Math.round(seconds)),
                            });
                          }}
                        />
                        <p className="text-[11px] text-fg-subtle">
                          seconds — otherwise a hung step burns the whole job
                        </p>
                      </div>
                    </div>

                    <label
                      className={cn(
                        "flex items-start gap-2 text-xs",
                        (SHIPPING_STEPS.has(selectedStep.uses ?? "") || isGatingScan(selectedStep)) && "opacity-50",
                      )}
                    >
                      <input
                        type="checkbox"
                        className="mt-0.5 accent-primary"
                        disabled={SHIPPING_STEPS.has(selectedStep.uses ?? "") || isGatingScan(selectedStep)}
                        checked={selectedStep.continueOnError ?? false}
                        onChange={(e) =>
                          updateStep(selectedJobId, selectedIndex, {
                            continueOnError: e.target.checked ? true : undefined,
                          })
                        }
                      />
                      <span>
                        Carry on if it fails
                        <span className="block text-[11px] text-fg-subtle">
                          {SHIPPING_STEPS.has(selectedStep.uses ?? "")
                            ? "Not available on a step that ships — a failed release must never count as a pass."
                            : isGatingScan(selectedStep)
                              ? "Not available on a scan that gates. Set it to just report if it should not stop the build."
                              : "The step is still recorded as failed. Everything after it still runs."}
                        </span>
                      </span>
                    </label>
                  </div>
              </Frame>
            )}

            </div>
            )}
            </div>

            {/* docs/CI_GAPS.md B5 — what the builds themselves say to change */}
            {appQuery.data?.projectId && <PipelineSuggestions projectId={appQuery.data.projectId} canvasDirty={dirty} app={appQuery.data} />}

            {/* Builds are not listed here: a build is an attempt, and every attempt
                — with its commit, timeline, CI and logs — is on Deployments. */}
            <p className="text-xs text-muted-foreground">
              Looking for a build?{" "}
              <Link href={`/apps/${id}/deployments`} className="text-foreground underline-offset-2 hover:underline">
                Every build and deployment is under Deployments
              </Link>
              .
            </p>
          </div>
        )}
      </QueryState>

      <AddFromLibraryDialog
        open={stageDialog}
        onOpenChange={setStageDialog}
        kind="job"
        jobName=""
        stages={(draft?.jobs ?? []).map((j) => ({ id: j.id, name: j.name }))}
        onAdd={addStage}
      />

      <ExtractLibraryDialog
        key={extractAt ? `${extractAt.jobId}:${extractAt.index}` : "closed"}
        job={draft?.jobs.find((j) => j.id === extractAt?.jobId) ?? null}
        startIndex={extractAt?.index ?? 0}
        projectId={appQuery.data?.projectId ?? undefined}
        onClose={() => setExtractAt(null)}
        onExtracted={(from, to, step) => extractAt && replaceSteps(extractAt.jobId, from, to, step)}
      />

      <AddFromLibraryDialog
        open={!!libraryFor}
        onOpenChange={(open) => !open && setLibraryFor(null)}
        jobName={draft?.jobs.find((j) => j.id === libraryFor)?.name ?? "this stage"}
        onAdd={(step) => libraryFor && insertStep(libraryFor, step)}
      />

      {/* §11 — the switch preview: what changes, before it changes */}
      <Dialog open={!!preview} onOpenChange={(open) => !open && setPreview(null)}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Sparkles className="size-4 text-fg-subtle" />
              Switch to the {preview?.template} pipeline?
            </DialogTitle>
            <DialogDescription>This regenerates the pipeline. Anything edited on the canvas is replaced.</DialogDescription>
          </DialogHeader>

          <div className="space-y-3 text-xs">
            <ul className="space-y-1">
              {preview?.notes.map((note) => (
                <li key={note} className="text-muted-foreground">
                  <span className="text-fg-subtle">·</span> {note}
                </li>
              ))}
            </ul>
            {preview && <PipelineDiffList diff={preview.diff} />}
            {preview?.environment.requiresApproval && (
              <p className="flex items-center gap-1.5 text-warn">
                <ShieldCheck className="size-3.5" />
                Deploys to this environment will wait for a human approval.
              </p>
            )}
          </div>

          <DialogFooter>
            <Button variant="outline" onClick={() => setPreview(null)}>
              Cancel
            </Button>
            <Button
              disabled={switchM.isPending}
              onClick={() => preview && applyTemplate(preview.template, true)}
            >
              {switchM.isPending && <Loader2 className="size-4 animate-spin" />}
              Use this pipeline
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* switching editors with unsaved edits — they edit one pipeline, so one side must win */}
      <Dialog open={!!pendingMode} onOpenChange={(open) => !open && setPendingMode(null)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>{pendingMode === "yaml" ? "Save the canvas first?" : "Leave unsaved YAML?"}</DialogTitle>
            <DialogDescription>
              {pendingMode === "yaml"
                ? "The YAML shows the saved pipeline, so the canvas edits would not appear in it."
                : "The canvas shows the saved pipeline. Your YAML edits are not saved and will be lost."}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setPendingMode(null)}>
              Cancel
            </Button>
            {pendingMode === "yaml" ? (
              <>
                <Button
                  variant="outline"
                  onClick={() => {
                    discardCanvas();
                    commitMode("yaml");
                  }}
                >
                  Discard canvas edits
                </Button>
                <Button disabled={saveM.isPending} onClick={() => save(() => commitMode("yaml"))}>
                  {saveM.isPending && <Loader2 className="size-4 animate-spin" />}
                  Save and switch
                </Button>
              </>
            ) : (
              <Button
                onClick={() => {
                  setYamlDirty(false);
                  commitMode("visual");
                }}
              >
                Discard YAML edits
              </Button>
            )}
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* "Manage in Ibrahim" — what taking a repository file over changes, before it does */}
      <Dialog open={!!takeOver} onOpenChange={(open) => !open && setTakeOver(null)}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <FileCode2 className="size-4 text-fg-subtle" />
              Manage {takeOver?.path} in Ibrahim?
            </DialogTitle>
            <DialogDescription>
              A copy of the file on {takeOver?.branch} — comments included — becomes the pipeline, editable on the
              canvas and as YAML.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3 text-xs">
            <ul className="space-y-1">
              {takeOver?.definition.jobs.map((job) => (
                <li key={job.id} className="text-muted-foreground">
                  <span className="text-fg-subtle">·</span> <span className="text-foreground">{job.name ?? job.id}</span>{" "}
                  — {job.steps.length} {job.steps.length === 1 ? "step" : "steps"}
                  {job.needs.length > 0 && <span className="text-fg-subtle"> · after {job.needs.join(", ")}</span>}
                </li>
              ))}
            </ul>
            <Notice tone="warn">
              Builds stop reading {takeOver?.path} from the repository. This copy is used for <b>every</b> branch, so a
              branch with its own version of the file builds with this one instead. The file stays in the repository,
              and you can switch back later.
            </Notice>
            {(takeOver?.warnings.length ?? 0) > 0 && (
              <div className="space-y-1">
                {takeOver?.warnings.slice(0, 5).map((w) => (
                  <p key={`${w.line}:${w.message}`} className="text-warn">
                    {w.line !== null && <span className="tabular-nums">Line {w.line}: </span>}
                    {w.message}
                  </p>
                ))}
              </div>
            )}
            {/* most files taken over are GitHub workflows — say what their spellings became */}
            {(takeOver?.spellings?.length ?? 0) > 0 && (
              <details className="text-muted-foreground">
                <summary className="cursor-pointer text-fg-subtle hover:text-foreground">
                  {takeOver!.spellings!.length} GitHub Actions spellings understood
                </summary>
                <ul className="mt-1 space-y-0.5 pl-3">
                  {takeOver!.spellings!.map((w) => (
                    <li key={`${w.line}:${w.message}`}>
                      {w.line !== null && <span className="tabular-nums text-fg-subtle">Line {w.line}: </span>}
                      {w.message}
                    </li>
                  ))}
                </ul>
              </details>
            )}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setTakeOver(null)}>
              Cancel
            </Button>
            <Button disabled={takeOverM.isPending} onClick={applyTakeOver}>
              {takeOverM.isPending && <Loader2 className="size-4 animate-spin" />}
              Manage in Ibrahim
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={confirmReturn} onOpenChange={setConfirmReturn}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Undo2 className="size-4 text-fg-subtle" />
              Use the repository file again?
            </DialogTitle>
            <DialogDescription>
              Builds go back to reading the file from the repository on each branch. Every change made here since the
              take-over is dropped — copy the YAML first if you want to commit it.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setConfirmReturn(false)}>
              Cancel
            </Button>
            <Button disabled={returnM.isPending} onClick={returnToRepository}>
              {returnM.isPending && <Loader2 className="size-4 animate-spin" />}
              Use the repository file
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
