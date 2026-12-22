"use client";

// docs/CI_GAPS.md B5 — changes the last 30 days of builds say this pipeline
// should make. Each one carries the evidence that produced it and the YAML diff;
// "Apply" sends only the suggestion's id and the definition version it was shown
// against — the server recomputes the change and its validator decides whether
// it may be stored, so a step that ships or gates is never touched.

import { useState } from "react";
import { Loader2, Wand2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Meta, Notice, Panel, Pill, confirmAction } from "@/components/ops";
import { toast } from "@/components/api/toast";
import { isApiError } from "@/lib/api";
import { useApplyCiSuggestion, useCiSuggestions } from "@/hooks/api/useCi";
import type { CiSuggestion } from "@/lib/api/endpoints/ci";
import type { Application } from "@/lib/api/endpoints/applications";
import { TryStandaloneButton } from "@/components/apps/TryStandalone";
import { cn } from "@/lib/utils";

const KIND_LABEL: Record<CiSuggestion["kind"], string> = {
  retry_flaky_step: "flaky step",
  ignore_docs_pushes: "path filter",
  step_timeout: "hang",
  split_tests: "slow tests",
  next_standalone: "image size",
};

function Diff({ lines }: { lines: NonNullable<CiSuggestion["diff"]> }) {
  return (
    <pre className="mt-2 max-h-60 overflow-auto rounded-md border border-border bg-background p-2 font-mono text-[11px] leading-relaxed">
      {lines.map((l, i) => (
        <div key={i} className={cn(l.op === "+" ? "bg-ok/10 text-ok" : l.op === "-" ? "bg-error/10 text-error" : "text-muted-foreground")}>
          {l.op === " " ? " " : l.op} {l.text}
        </div>
      ))}
    </pre>
  );
}

export function PipelineSuggestions({
  projectId,
  canvasDirty,
  app,
}: {
  projectId: string;
  canvasDirty: boolean;
  /** the application wrapping this pipeline — the standalone suggestion acts on it, not on the pipeline */
  app?: Application;
}) {
  const q = useCiSuggestions(projectId);
  const apply = useApplyCiSuggestion();
  const [open, setOpen] = useState<string | null>(null);
  const report = q.data;
  if (q.isError || !report || report.items.length === 0) return null;

  const onApply = async (s: CiSuggestion) => {
    if (!report.hash) return;
    if (
      !(await confirmAction({
        title: `Apply "${s.title}" to the pipeline?`,
        description: "The stored pipeline is changed; the next build runs with it.",
        confirmLabel: "Apply",
      }))
    )
      return;
    apply.mutate(
      { projectId, suggestionId: s.id, hash: report.hash },
      {
        onSuccess: () => toast.success(`Applied: ${s.title}`),
        onError: (err) => toast.error(isApiError(err) ? err.message : "Could not apply"),
      },
    );
  };

  return (
    <Panel
      title="Suggested from your builds"
      icon={<Wand2 />}
      meta={<Meta parts={[`${report.runsRead} builds`, `last ${report.windowDays} days`]} />}
    >
      <div className="space-y-3">
        {!report.applicable && report.reason && <Notice>{report.reason}</Notice>}
        {canvasDirty && report.applicable && <Notice>Save or discard the canvas edits first — a suggestion changes the stored pipeline.</Notice>}
        {report.items.map((s) => (
          <div key={s.id} className="rounded-lg border border-border bg-elev-2 p-3">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <p className="text-[13px] font-medium text-foreground">{s.title}</p>
                  <Pill className="px-2 py-0 text-[11px]">{KIND_LABEL[s.kind]}</Pill>
                </div>
                <p className="mt-1 text-xs text-muted-foreground">{s.why}</p>
                {s.savesMinutes !== null && s.savesMinutes > 0 && (
                  <p className="mt-1 tabular-nums text-[11px] text-fg-subtle">Would have saved ~{s.savesMinutes} runner min in this window</p>
                )}
              </div>
              <div className="flex shrink-0 items-center gap-1.5">
                {s.diff && (
                  <Button size="xs" variant="outline" onClick={() => setOpen(open === s.id ? null : s.id)}>
                    {open === s.id ? "Hide change" : "Show change"}
                  </Button>
                )}
                {s.kind === "next_standalone" && app && <TryStandaloneButton app={app} />}
                {s.patch && report.applicable && (
                  <Button size="xs" disabled={canvasDirty || apply.isPending} onClick={() => void onApply(s)}>
                    {apply.isPending && apply.variables?.suggestionId === s.id && <Loader2 className="size-3 animate-spin" />}
                    Apply
                  </Button>
                )}
              </div>
            </div>
            {open === s.id && s.diff && <Diff lines={s.diff} />}
          </div>
        ))}
      </div>
    </Panel>
  );
}
