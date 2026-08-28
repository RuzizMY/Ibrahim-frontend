"use client";

// PLAN_6 A7 §10/§11 — the pipeline builder.
//
// The config surface for someone who outgrew Magic Deploy but should still never
// see YAML. Four templates generate the pipeline; the canvas edits the generated
// one; a YAML project is shown read-only because round-tripping YAML ↔ visual is
// out of scope (§9) and silently converting a committed file would be worse than
// refusing.
//
// Switching a template PREVIEWS first. Regenerating over a hand-edited canvas is
// destructive, so the diff is shown and the apply is a second, deliberate click.

import { use, useEffect, useState } from "react";
import Link from "next/link";
import {
  ArrowLeft,
  FileCode2,
  GitBranch,
  Loader2,
  Minus,
  Plus,
  Save,
  ShieldCheck,
  Sparkles,
  Trash2,
} from "lucide-react";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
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
import { toast } from "@/components/api/toast";
import { AppTabs } from "@/components/apps/AppTabs";
import { PipelineDiffList } from "@/components/apps/PipelineDiffList";
import { BuildRuns } from "@/components/apps/BuildRuns";
import { PipelineCanvas } from "@/components/apps/PipelineCanvas";
import {
  useAppPipeline,
  useApplication,
  useSaveAppPipeline,
  useSwitchTemplate,
} from "@/hooks/api/useApplications";
import { isApiError } from "@/lib/api";
import type {
  PipelineDefinition,
  PipelineTemplate,
  TemplateSwitchResult,
} from "@/lib/api/endpoints/applications";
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

export default function ApplicationPipelinePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const appQuery = useApplication(id);
  const [environmentId, setEnvironmentId] = useState<string | undefined>(undefined);
  const pipelineQuery = useAppPipeline(id, environmentId);
  const switchM = useSwitchTemplate();
  const saveM = useSaveAppPipeline();

  const [draft, setDraft] = useState<PipelineDefinition | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [preview, setPreview] = useState<TemplateSwitchResult | null>(null);

  const view = pipelineQuery.data;
  const environments = appQuery.data?.environments ?? [];

  // the canvas edits a copy; the server's definition is re-seeded whenever it
  // changes underneath (a template switch, another tab saving)
  useEffect(() => {
    if (view?.definition) setDraft(structuredClone(view.definition));
    else setDraft(null);
  }, [view?.definition]);

  const dirty = !!draft && !!view?.definition && JSON.stringify(draft) !== JSON.stringify(view.definition);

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
      status: executed?.status ?? null,
      steps: job.steps.map((step, index) => {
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

  const save = () => {
    if (!draft) return;
    saveM.mutate(
      { id, definition: draft },
      {
        onSuccess: () => toast.success("Pipeline saved"),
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

  const moveStep = (jobId: string, index: number, delta: number) =>
    setDraft((prev) => {
      if (!prev) return prev;
      return {
        ...prev,
        jobs: prev.jobs.map((job) => {
          if (job.id !== jobId) return job;
          const next = [...job.steps];
          const target = index + delta;
          if (target < 0 || target >= next.length) return job;
          [next[index], next[target]] = [next[target]!, next[index]!];
          return { ...job, steps: next };
        }),
      };
    });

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

  const addStep = (jobId: string) =>
    setDraft((prev) =>
      prev
        ? {
            ...prev,
            jobs: prev.jobs.map((job) =>
              job.id === jobId
                ? { ...job, steps: [...job.steps, { name: "New step", run: "echo hello" }] }
                : job,
            ),
          }
        : prev,
    );

  const [selectedJobId, selectedIndexRaw] = (selected ?? "").split(":");
  const selectedIndex = Number(selectedIndexRaw);
  const selectedStep =
    draft && selectedJobId && Number.isInteger(selectedIndex)
      ? (draft.jobs.find((j) => j.id === selectedJobId)?.steps[selectedIndex] ?? null)
      : null;

  return (
    <div className="space-y-6 p-6">
      <Link
        href={`/apps/${id}`}
        className="inline-flex items-center gap-1.5 text-xs text-muted-foreground hover:text-foreground"
      >
        <ArrowLeft className="h-3.5 w-3.5" />
        {appQuery.data?.name ?? "Application"}
      </Link>

      <AppTabs appId={id} />

      <div className="flex flex-wrap items-center gap-2">
        {environments.map((env) => (
          <Button
            key={env.id}
            variant={env.id === (environmentId ?? view?.approval?.environmentId) ? "default" : "outline"}
            size="sm"
            onClick={() => setEnvironmentId(env.id)}
          >
            {env.name}
          </Button>
        ))}
      </div>

      <QueryState
        isLoading={pipelineQuery.isLoading}
        isError={pipelineQuery.isError}
        error={pipelineQuery.error}
        onRetry={() => pipelineQuery.refetch()}
      >
        {view && (
          <div className="space-y-6">
            {/* §11 — the four templates */}
            <Card>
              <CardHeader>
                <CardTitle className="text-sm">How this application ships</CardTitle>
                <CardDescription>Pick the amount of ceremony the release needs</CardDescription>
              </CardHeader>
              <CardContent className="grid gap-3 md:grid-cols-2 xl:grid-cols-4">
                {view.templates.map((template) => (
                  <button
                    key={template.id}
                    type="button"
                    onClick={() => applyTemplate(template.id, false)}
                    className={cn(
                      "rounded-lg border p-3 text-left transition-colors hover:border-primary/60",
                      template.current ? "border-primary bg-primary/5" : "border-border/60",
                    )}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <p className="text-sm font-medium">{template.title}</p>
                      {template.current && (
                        <Badge variant="outline" className="border-primary text-primary">
                          current
                        </Badge>
                      )}
                    </div>
                    <p className="mt-1 text-xs text-muted-foreground">{template.summary}</p>
                    <p className="mt-2 text-[11px] text-muted-foreground/80">{template.audience}</p>
                  </button>
                ))}
              </CardContent>
            </Card>

            {view.sourceType === "yaml" && (
              <Card>
                <CardHeader>
                  <CardTitle className="flex items-center gap-2 text-sm">
                    <FileCode2 className="h-4 w-4" />
                    Defined in the repository
                  </CardTitle>
                  <CardDescription>
                    This pipeline comes from <span className="font-mono">{view.yamlPath}</span>. Edit it there, or pick
                    a template above to manage it here instead.
                  </CardDescription>
                </CardHeader>
              </Card>
            )}

            {view.sourceType === "none" && (
              <Card>
                <CardHeader>
                  <CardTitle className="text-sm">No repository connected</CardTitle>
                  <CardDescription>
                    This application deploys a container image, so there is no build pipeline to draw. A template still
                    sets its deploy rules.
                  </CardDescription>
                </CardHeader>
              </Card>
            )}

            {draft && (
              <Card>
                <CardHeader className="flex-row items-start justify-between gap-3 space-y-0">
                  <div>
                    <CardTitle className="text-sm">Pipeline</CardTitle>
                    <CardDescription>
                      {view.lastRun
                        ? `Last run #${view.lastRun.number} · ${view.lastRun.status}${
                            view.lastRun.branch ? ` · ${view.lastRun.branch}` : ""
                          }`
                        : "Not run yet — each card fills in with its status once it does"}
                    </CardDescription>
                  </div>
                  <div className="flex items-center gap-2">
                    {view.approval?.required && (
                      <Badge variant="outline" className="border-amber-500 text-amber-500">
                        <ShieldCheck className="mr-1 h-3 w-3" />
                        approval required
                      </Badge>
                    )}
                    <Button size="sm" disabled={!dirty || saveM.isPending} onClick={save}>
                      {saveM.isPending ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <Save className="h-3.5 w-3.5" />
                      )}
                      Save
                    </Button>
                  </div>
                </CardHeader>
                <CardContent className="space-y-4">
                  <PipelineCanvas
                    jobs={jobs}
                    approval={view.approval}
                    selected={selected}
                    onSelect={setSelected}
                  />

                  <div className="flex flex-wrap items-center gap-2">
                    {draft.jobs.map((job) => (
                      <Button key={job.id} variant="outline" size="xs" onClick={() => addStep(job.id)}>
                        <Plus className="h-3 w-3" />
                        Step in {job.name}
                      </Button>
                    ))}
                    <span className="text-xs text-muted-foreground">
                      <GitBranch className="mr-1 inline h-3 w-3" />
                      runs on {draft.triggers.push.branches.join(", ")}
                    </span>
                  </div>

                  {/* PLAN_11 R1 §16 — how much of the runner each job may take.
                      A request, not a grant: the runner clamps it to the host
                      ceiling and writes the clamp into the build log. */}
                  <details className="rounded-lg border border-border/60">
                    <summary className="cursor-pointer px-3 py-2 text-xs text-muted-foreground">
                      Advanced — how much machine each job gets
                    </summary>
                    <div className="space-y-3 border-t border-border/60 p-3">
                      {draft.jobs.map((job) => (
                        <div key={job.id} className="grid gap-3 sm:grid-cols-4 sm:items-end">
                          <div className="text-xs">
                            <p className="font-medium">{job.name}</p>
                            <p className="font-mono text-[11px] text-muted-foreground">{job.runsOn}</p>
                          </div>
                          {(
                            [
                              { key: "cpus", label: "CPUs", step: "0.5", placeholder: "shared" },
                              { key: "memoryMb", label: "Memory (MB)", step: "256", placeholder: "unlimited" },
                              { key: "diskMb", label: "Disk (MB)", step: "1024", placeholder: "unlimited" },
                            ] as const
                          ).map((field) => (
                            <div key={field.key} className="space-y-1.5">
                              <Label className="text-xs">{field.label}</Label>
                              <Input
                                type="number"
                                min={0}
                                step={field.step}
                                placeholder={field.placeholder}
                                className="text-xs"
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
                      <p className="text-[11px] text-muted-foreground">
                        Left blank, a job shares the runner with everything else on it. A disk limit needs a runner
                        whose storage driver can enforce quotas — where it cannot, the job still runs and the build
                        log says so.
                      </p>
                    </div>
                  </details>
                </CardContent>
              </Card>
            )}

            {/* the step configuration panel — §10's add / configure / reorder */}
            {selectedStep && selectedJobId && (
              <Card>
                <CardHeader className="flex-row items-center justify-between gap-3 space-y-0">
                  <div>
                    <CardTitle className="text-sm">{selectedStep.name ?? selectedStep.uses}</CardTitle>
                    <CardDescription>
                      {selectedStep.uses ? `Built-in step: ${selectedStep.uses}` : "Shell step"}
                    </CardDescription>
                  </div>
                  <div className="flex items-center gap-1">
                    <Button variant="ghost" size="icon" onClick={() => moveStep(selectedJobId, selectedIndex, -1)}>
                      <Minus className="h-3.5 w-3.5 rotate-90" />
                    </Button>
                    <Button variant="ghost" size="icon" onClick={() => moveStep(selectedJobId, selectedIndex, 1)}>
                      <Plus className="h-3.5 w-3.5 rotate-90" />
                    </Button>
                    <Button
                      variant="ghost"
                      size="icon"
                      className="text-muted-foreground hover:text-destructive"
                      onClick={() => removeStep(selectedJobId, selectedIndex)}
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </Button>
                  </div>
                </CardHeader>
                <CardContent className="space-y-3">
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
                        className="font-mono text-xs"
                        onChange={(e) =>
                          updateStep(selectedJobId, selectedIndex, {
                            with: { ...(selectedStep.with ?? {}), path: e.target.value },
                          })
                        }
                      />
                      <p className="text-[11px] text-muted-foreground">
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
                          className="font-mono text-xs"
                          onChange={(e) =>
                            updateStep(selectedJobId, selectedIndex, {
                              with: { ...(selectedStep.with ?? {}), path: e.target.value },
                            })
                          }
                        />
                        <p className="text-[11px] text-muted-foreground">
                          The built asset directory, relative to the repository. Its files are served publicly from
                          the application&apos;s asset URL — see Settings → Advanced.
                        </p>
                      </div>
                      <div className="grid gap-3 sm:grid-cols-2">
                        <div className="space-y-1.5">
                          <Label className="text-xs">Served under</Label>
                          <Input
                            value={String(selectedStep.with?.urlPath ?? "")}
                            placeholder="_next/static"
                            className="font-mono text-xs"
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
                          <p className="text-[11px] text-muted-foreground">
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
                        className="font-mono text-xs"
                        onChange={(e) =>
                          updateStep(selectedJobId, selectedIndex, {
                            with: { ...(selectedStep.with ?? {}), baseUrl: e.target.value },
                          })
                        }
                      />
                      <p className="text-[11px] text-muted-foreground">
                        Tested from the platform, after the deploy. Public hosts only unless the address is on the
                        workspace egress allow-list.
                      </p>
                    </div>
                  )}

                  {/* PLAN_11 R2 §12 — what this scan looks at, and the bar it holds it to */}
                  {selectedStep.uses === "scan" && (
                    <div className="grid gap-3 sm:grid-cols-2">
                      <div className="space-y-1.5">
                        <Label className="text-xs">What to scan</Label>
                        <select
                          className="h-9 w-full rounded-md border border-border bg-background px-2 text-xs"
                          value={String(selectedStep.with?.kind ?? "filesystem")}
                          onChange={(e) =>
                            updateStep(selectedJobId, selectedIndex, {
                              with: { ...(selectedStep.with ?? {}), kind: e.target.value },
                            })
                          }
                        >
                          <option value="dependencies">Dependencies (lockfiles)</option>
                          <option value="container">The image this build makes</option>
                          <option value="secrets">Secrets committed to the repo</option>
                          <option value="filesystem">Everything in the repository</option>
                        </select>
                      </div>
                      <div className="space-y-1.5">
                        <Label className="text-xs">Stop the build at</Label>
                        <select
                          className="h-9 w-full rounded-md border border-border bg-background px-2 text-xs"
                          value={String(selectedStep.with?.failOn ?? "high")}
                          onChange={(e) =>
                            updateStep(selectedJobId, selectedIndex, {
                              with: { ...(selectedStep.with ?? {}), failOn: e.target.value },
                            })
                          }
                        >
                          <option value="critical">Critical</option>
                          <option value="high">High or worse</option>
                          <option value="medium">Medium or worse</option>
                          <option value="low">Anything at all</option>
                          <option value="none">Nothing — just report</option>
                        </select>
                        <p className="text-[11px] text-muted-foreground">
                          {String(selectedStep.with?.failOn ?? "high") === "none"
                            ? "Findings are recorded and the build carries on."
                            : "A finding at this level or worse fails the build. A scan that gates cannot also be marked continue-on-error."}
                        </p>
                      </div>
                    </div>
                  )}

                  {selectedStep.uses &&
                    selectedStep.uses !== "test-report" &&
                    selectedStep.uses !== "http-test" &&
                    selectedStep.uses !== "scan" && (
                    <p className="text-xs text-muted-foreground">
                      Built-in steps are configured by the application&apos;s build settings. Change them under
                      Environment, or switch template to regenerate this pipeline.
                    </p>
                  )}

                  {/* PLAN_11 R1 §43 — what happens when this step goes wrong.
                      One flaky test should cost one step, not the whole run. */}
                  <div className="space-y-3 rounded-lg border border-border/60 bg-muted/30 p-3">
                    <p className="text-xs font-medium">When this step fails</p>
                    <div className="grid gap-3 sm:grid-cols-3">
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
                        <p className="text-[11px] text-muted-foreground">time(s) in total</p>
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
                        <p className="text-[11px] text-muted-foreground">seconds</p>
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
                        <p className="text-[11px] text-muted-foreground">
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
                        <span className="block text-[11px] text-muted-foreground">
                          {SHIPPING_STEPS.has(selectedStep.uses ?? "")
                            ? "Not available on a step that ships — a failed release must never count as a pass."
                            : isGatingScan(selectedStep)
                              ? "Not available on a scan that gates. Set it to just report if it should not stop the build."
                              : "The step is still recorded as failed. Everything after it still runs."}
                        </span>
                      </span>
                    </label>
                  </div>
                </CardContent>
              </Card>
            )}

            {/* build operability — dispatch, cancel, retry, artifacts */}
            {appQuery.data?.projectId && (
              <BuildRuns
                projectId={appQuery.data.projectId}
                defaultBranch={appQuery.data.repo?.defaultBranch}
              />
            )}
          </div>
        )}
      </QueryState>

      {/* §11 — the switch preview: what changes, before it changes */}
      <Dialog open={!!preview} onOpenChange={(open) => !open && setPreview(null)}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Sparkles className="h-4 w-4" />
              Switch to the {preview?.template} pipeline?
            </DialogTitle>
            <DialogDescription>This regenerates the pipeline. Anything edited on the canvas is replaced.</DialogDescription>
          </DialogHeader>

          <div className="space-y-3 text-xs">
            <ul className="space-y-1">
              {preview?.notes.map((note) => (
                <li key={note} className="text-muted-foreground">
                  • {note}
                </li>
              ))}
            </ul>
            {preview && <PipelineDiffList diff={preview.diff} />}
            {preview?.environment.requiresApproval && (
              <p className="flex items-center gap-1.5 text-amber-500">
                <ShieldCheck className="h-3.5 w-3.5" />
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
              {switchM.isPending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              Use this pipeline
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
