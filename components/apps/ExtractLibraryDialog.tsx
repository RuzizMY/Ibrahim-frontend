"use client";

// docs/CI_GAPS.md G8 — "Save as library item" from the canvas. Most library
// items start as steps somebody already wrote, so this starts there: pick a run
// of steps in one stage, and the server proposes the item — comparing them with
// the same steps in the workspace's other pipelines, so the values that differ
// between apps (a folder, a flag) become inputs. Creating it publishes v1 and
// swaps the steps on THIS canvas for the reference; the pipeline is saved by
// the normal Save, so nothing here writes to a pipeline behind anybody's back.

import { useEffect, useMemo, useState } from "react";
import { Loader2, PackagePlus } from "lucide-react";
import { Notice } from "@/components/ops";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { toast } from "@/components/api/toast";
import { useCreateLibraryItem, useExtractLibraryItem } from "@/hooks/api/usePipelines";
import { isApiError } from "@/lib/api";
import type { PipelineJobDef, PipelineStepDef } from "@/lib/api/endpoints/applications";
import { describeStep, humanize, isLibraryRef } from "@/lib/pipeline-words";

const slug = (s: string) =>
  s
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 40);

export function ExtractLibraryDialog({
  job,
  startIndex,
  projectId,
  onClose,
  onExtracted,
}: {
  /** null = closed */
  job: PipelineJobDef | null;
  startIndex: number;
  projectId?: string;
  onClose: () => void;
  /** replace steps `from..to` (inclusive) of the job with this one */
  onExtracted: (from: number, to: number, step: PipelineStepDef) => void;
}) {
  const extract = useExtractLibraryItem();
  const create = useCreateLibraryItem();
  // the parent remounts this per job + step (`key`), so state starts from the props
  const [from, setFrom] = useState(startIndex);
  const [to, setTo] = useState(startIndex);
  // derived from the steps' names until somebody types one
  const [typedName, setTypedName] = useState<string | null>(null);

  const selected = useMemo(() => job?.steps.slice(from, to + 1) ?? [], [job, from, to]);
  const hasRef = selected.some((s) => isLibraryRef(s.uses));
  const { mutate: runExtract, reset } = extract;

  useEffect(() => {
    if (!job || selected.length === 0 || hasRef) {
      reset();
      return;
    }
    runExtract({ steps: selected, projectId });
  }, [job, selected, hasRef, projectId, runExtract, reset]);

  const name =
    typedName ?? (slug(selected.map((s) => s.name ?? s.uses ?? "").filter(Boolean).slice(0, 2).join(" ")) || "my-steps");

  const preview = extract.data;
  const stepLabel = (s: PipelineStepDef, i: number) => `${i + 1}. ${describeStep(s).text}`;

  const save = async () => {
    if (!preview || !job) return;
    try {
      const item = await create.mutateAsync({
        name,
        kind: "step",
        description: `Saved from ${job.name}`,
        inputs: preview.inputs,
        definition: { steps: preview.steps },
        changelog: "Saved from a pipeline",
      });
      onExtracted(from, to, {
        name: humanize(item.name),
        uses: `${item.ref}@1`,
        ...(Object.keys(preview.values).length ? { with: preview.values } : {}),
      });
      toast.success(`Saved ${item.ref}@1 — press Save to use it in this pipeline`);
      onClose();
    } catch (err) {
      toast.error(isApiError(err) ? err.message : "Could not save to the library");
    }
  };

  return (
    <Dialog open={!!job} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <PackagePlus className="size-4 text-fg-subtle" />
            Save as a library item
          </DialogTitle>
          <DialogDescription>
            Turn steps from {job?.name ?? "this stage"} into one item every pipeline in the workspace can use. They are
            replaced here by a reference to it.
          </DialogDescription>
        </DialogHeader>

        {job && (
          <div className="max-h-[65vh] space-y-4 overflow-y-auto pr-1">
            <div className="grid gap-3 sm:grid-cols-2">
              {(
                [
                  ["From", from, (v: number) => { setFrom(v); if (to < v) setTo(v); }],
                  ["To", to, (v: number) => { setTo(v); if (from > v) setFrom(v); }],
                ] as const
              ).map(([label, value, set]) => (
                <div key={label} className="space-y-1.5">
                  <Label className="text-xs">{label}</Label>
                  <Select value={String(value)} onValueChange={(v) => set(Number(v ?? value))}>
                    <SelectTrigger className="w-full text-xs">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {job.steps.map((s, i) => (
                        <SelectItem key={i} value={String(i)} className="text-xs">
                          {stepLabel(s, i)}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              ))}
            </div>

            {hasRef ? (
              <Notice tone="warn">A step that already comes from the library cannot go into another item — leave it out.</Notice>
            ) : extract.isPending ? (
              <Loader2 className="size-4 animate-spin text-fg-subtle" />
            ) : extract.isError ? (
              <Notice tone="error">{isApiError(extract.error) ? extract.error.message : "Could not read these steps"}</Notice>
            ) : (
              preview && (
                <>
                  <section className="space-y-2">
                    <p className="text-xs font-medium text-foreground">Inputs</p>
                    {preview.inputs.length === 0 ? (
                      <p className="text-xs text-muted-foreground">
                        Nothing differs, so nothing to fill in — every pipeline gets exactly these steps.
                      </p>
                    ) : (
                      <table className="w-full text-xs">
                        <thead>
                          <tr className="text-left text-[11px] text-fg-subtle">
                            <th className="py-1 pr-3 font-normal">Input</th>
                            <th className="py-1 pr-3 font-normal">Here</th>
                            <th className="py-1 font-normal">Why</th>
                          </tr>
                        </thead>
                        <tbody>
                          {preview.inputs.map((i) => (
                            <tr key={i.name} className="border-t border-border">
                              <td className="py-1 pr-3 font-mono text-[11px] text-foreground">{i.name}</td>
                              <td className="py-1 pr-3 font-mono text-[11px] text-muted-foreground">{String(preview.values[i.name] ?? "")}</td>
                              <td className="py-1 text-[11px] text-fg-subtle">{i.description}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    )}
                  </section>

                  <section className="space-y-1.5 rounded-lg border border-border bg-elev-2 p-3">
                    <p className="text-xs font-medium text-foreground">The item</p>
                    <ol className="space-y-1">
                      {preview.steps.map((s, i) => (
                        <li key={i} className="text-xs">
                          <span className="text-foreground">{describeStep(s).text}</span>
                          {s.run && <code className="block truncate font-mono text-[11px] text-fg-subtle">{s.run.split("\n")[0]}</code>}
                        </li>
                      ))}
                    </ol>
                  </section>

                  {preview.matches.length > 0 && (
                    <p className="text-[11px] text-fg-subtle">
                      The same steps are also in {preview.matches.map((m) => `${m.projectName} (${m.jobName})`).join(", ")} — swap
                      those under CI health → Library → Repeated in your pipelines, once this is saved.
                    </p>
                  )}
                  {preview.problem && <Notice tone="error">{preview.problem}</Notice>}

                  <div className="space-y-1.5">
                    <Label className="text-xs">Library name</Label>
                    <div className="flex items-center gap-1">
                      <span className="font-mono text-xs text-fg-subtle">ws/</span>
                      <Input
                        value={name}
                        onChange={(e) => setTypedName(e.target.value.toLowerCase())}
                        className="font-mono text-xs"
                      />
                      <span className="font-mono text-xs text-fg-subtle">@1</span>
                    </div>
                  </div>
                </>
              )
            )}
          </div>
        )}

        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button disabled={!preview || !!preview.problem || !name || hasRef || create.isPending} onClick={save}>
            {create.isPending && <Loader2 className="size-3.5 animate-spin" />}
            Save to library
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
