"use client";

// The pipeline as sentences — what a build does, in order, for someone who has
// never read a CI file. Same definition the canvas draws (the DRAFT, so an
// unsaved edit reads here too); every line opens that step's settings below,
// which is the "Change" for it. Nothing here edits on its own.

import { BookOpen, ChevronRight, ListChecks } from "lucide-react";
import { Panel, StatusPill, statusTone } from "@/components/ops";
import type { PipelineDefinition, PipelineJobView } from "@/lib/api/endpoints/applications";
import { describeJob, describeStep, describeTriggers, waves } from "@/lib/pipeline-words";
import { cn } from "@/lib/utils";

export function PipelineStory({
  definition,
  environmentName,
  lastRunJobs,
  selected,
  onSelect,
}: {
  definition: PipelineDefinition;
  environmentName?: string;
  /** the last run, so a line can say it failed there */
  lastRunJobs?: PipelineJobView[];
  selected: string | null;
  onSelect: (key: string) => void;
}) {
  const stages = waves(definition.jobs);
  // one running number across the whole build, in the order the stages read
  const numbers = new Map<string, number>();
  for (const job of stages.flat()) job.steps.forEach((_, i) => numbers.set(`${job.id}:${i}`, numbers.size + 1));

  return (
    <Panel
      title="What happens on each build"
      description="In plain words. Click a line to change it."
      icon={<ListChecks />}
    >
      <p className="text-[13px] text-foreground">{describeTriggers(definition)}</p>

      <ol className="mt-3 space-y-4">
        {stages.map((wave, w) => (
          <li key={w} className="space-y-2">
            <p className="text-[11px] text-fg-subtle">
              {w === 0 ? "First" : "Then"}
              {wave.length > 1 ? ", at the same time:" : ""}
            </p>
            <div className={cn("grid gap-3", wave.length > 1 && "md:grid-cols-2")}>
              {wave.map((job) => {
                const ran = lastRunJobs?.find((j) => j.id === job.id);
                const jobNotes = describeJob(job);
                return (
                  <div key={job.id} className="rounded-lg border border-border bg-elev-2 p-3">
                    <div className="flex items-center justify-between gap-2">
                      <p className="text-[13px] font-medium text-foreground">{job.name}</p>
                      {ran?.status && (
                        <StatusPill status={statusTone(ran.status)}>{ran.status === "success" ? "passed" : ran.status}</StatusPill>
                      )}
                    </div>
                    {jobNotes.length > 0 && (
                      <p className="mt-0.5 text-[11px] text-fg-subtle">{jobNotes.join(" · ")}</p>
                    )}
                    {job.steps.length === 0 && !job.uses && (
                      <p className="mt-2 text-xs text-muted-foreground">Nothing to do yet.</p>
                    )}
                    {job.uses && job.steps.length === 0 && (
                      <button
                        type="button"
                        onClick={() => onSelect(`${job.id}:0`)}
                        className={cn(
                          "mt-2 flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-xs text-foreground transition-colors hover:bg-muted/40",
                          selected === `${job.id}:0` && "bg-elev-3",
                        )}
                      >
                        <BookOpen className="size-3 text-fg-subtle" />
                        Its steps come from your library — open to change what it is given
                      </button>
                    )}
                    <ul className="mt-2 space-y-0.5">
                      {job.steps.map((step, i) => {
                        const words = describeStep(step, environmentName);
                        const key = `${job.id}:${i}`;
                        const failed = ran?.steps[i]?.status === "failed" || ran?.steps[i]?.status === "error";
                        return (
                          <li key={key}>
                            <button
                              type="button"
                              onClick={() => onSelect(key)}
                              className={cn(
                                "group flex w-full items-start gap-2 rounded-md px-2 py-1.5 text-left text-xs transition-colors hover:bg-muted/40",
                                selected === key && "bg-elev-3",
                              )}
                            >
                              <span className="w-4 shrink-0 text-right tabular-nums text-fg-subtle">{numbers.get(key)}.</span>
                              <span className="min-w-0 flex-1">
                                <span className={cn("text-foreground", failed && "text-error")}>
                                  {words.text}
                                  {failed && " — failed last time"}
                                </span>
                                {words.kind === "library" && (
                                  <BookOpen className="ml-1.5 inline size-3 text-fg-subtle" aria-label="from your library" />
                                )}
                                {words.notes.length > 0 && (
                                  <span className="block text-[11px] text-fg-subtle">{words.notes.join(" · ")}</span>
                                )}
                              </span>
                              <ChevronRight className="mt-0.5 size-3 shrink-0 text-fg-subtle opacity-0 transition-opacity group-hover:opacity-100" />
                            </button>
                          </li>
                        );
                      })}
                    </ul>
                  </div>
                );
              })}
            </div>
          </li>
        ))}
      </ol>
    </Panel>
  );
}
