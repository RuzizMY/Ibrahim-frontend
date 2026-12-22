"use client";

// docs/CI_GAPS.md G8 on the canvas — the workspace library without YAML.
//
// A library item already declares typed `inputs` (string · number · boolean,
// required, default, description), so its settings are a FORM, and what it will
// do is its own steps with those inputs filled in, read out as sentences. The
// step that lands on the canvas is the same `uses: ws/<name>@<N>` + `with` the
// YAML tier writes; the server still expands and checks it on save.

import { useMemo, useState } from "react";
import Link from "next/link";
import { BookOpen, Loader2, Search } from "lucide-react";
import { EmptyState, Notice, Pill } from "@/components/ops";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { usePipelineLibrary, usePipelineLibraryItem } from "@/hooks/api/usePipelines";
import type { PipelineStepDef } from "@/lib/api/endpoints/applications";
import type { LibraryInput, LibraryItem, LibraryKind } from "@/lib/api/endpoints/pipelines";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { describeStep, expandLibrarySteps, humanize, parseLibraryRef } from "@/lib/pipeline-words";
import { LibraryStarters, StartersHeading } from "@/components/ci/LibraryStarters";
import { cn } from "@/lib/utils";

/** Values a form starts with: each input's default, nothing for the rest. */
function defaults(inputs: LibraryInput[]): Record<string, unknown> {
  return Object.fromEntries(inputs.filter((i) => i.default !== undefined).map((i) => [i.name, i.default]));
}

/** Inputs that are required and still empty — the form says so, and Add waits for them. */
export function missingInputs(inputs: LibraryInput[], values: Record<string, unknown>): string[] {
  return inputs
    .filter((i) => i.required && i.default === undefined && (values[i.name] === undefined || values[i.name] === ""))
    .map((i) => i.name);
}

export function LibraryInputsForm({
  inputs,
  values,
  onChange,
}: {
  inputs: LibraryInput[];
  values: Record<string, unknown>;
  onChange: (next: Record<string, unknown>) => void;
}) {
  if (inputs.length === 0) return <p className="text-xs text-muted-foreground">Nothing to fill in — it works as it is.</p>;
  const set = (name: string, value: unknown) => {
    const next = { ...values };
    if (value === undefined || value === "") delete next[name];
    else next[name] = value;
    onChange(next);
  };
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      {inputs.map((input) => {
        const value = values[input.name];
        const label = (
          <Label className="text-xs">
            {humanize(input.name)}
            {input.required && input.default === undefined && <span className="ml-1 text-fg-subtle">(needed)</span>}
          </Label>
        );
        if (input.type === "boolean") {
          return (
            <label key={input.name} className="flex items-start gap-2 text-xs sm:col-span-2">
              <input
                type="checkbox"
                className="mt-0.5 accent-primary"
                checked={(value ?? input.default) === true}
                onChange={(e) => set(input.name, e.target.checked)}
              />
              <span>
                {humanize(input.name)}
                {input.description && <span className="block text-[11px] text-fg-subtle">{input.description}</span>}
              </span>
            </label>
          );
        }
        return (
          <div key={input.name} className="space-y-1.5">
            {label}
            <Input
              type={input.type === "number" ? "number" : "text"}
              className="text-xs"
              value={value === undefined ? "" : String(value)}
              placeholder={input.default !== undefined ? `${input.default} (default)` : ""}
              onChange={(e) => {
                const raw = e.target.value;
                if (input.type === "number") set(input.name, raw === "" || !Number.isFinite(Number(raw)) ? undefined : Number(raw));
                else set(input.name, raw);
              }}
            />
            {input.description && <p className="text-[11px] text-fg-subtle">{input.description}</p>}
          </div>
        );
      })}
    </div>
  );
}

/** "What it will do" — the library item's own steps, inputs filled in, as sentences. */
export function LibraryStepPreview({
  itemId,
  version,
  values,
}: {
  itemId: string;
  version: number;
  values: Record<string, unknown>;
}) {
  const item = usePipelineLibraryItem(itemId);
  const v = item.data?.versions.find((x) => x.version === version);
  if (item.isLoading) return <Loader2 className="size-3.5 animate-spin text-fg-subtle" />;
  if (!v) return <p className="text-xs text-fg-subtle">Could not read version {version} of this item.</p>;
  const steps = expandLibrarySteps(v.definition, { ...defaults(v.inputs), ...values });
  return (
    <ol className="space-y-1">
      {steps.map((step, i) => {
        const words = describeStep(step);
        return (
          <li key={i} className="flex gap-2 text-xs">
            <span className="w-4 shrink-0 text-right tabular-nums text-fg-subtle">{i + 1}.</span>
            <span className="min-w-0">
              <span className="text-foreground">{words.text}</span>
              {step.run && (
                <code className="mt-0.5 block truncate font-mono text-[11px] text-fg-subtle">{step.run.split("\n")[0]}</code>
              )}
            </span>
          </li>
        );
      })}
    </ol>
  );
}

/** "Add from library" — pick a step item, fill its form, read what it does, add it. */
export function AddFromLibraryDialog({
  open,
  onOpenChange,
  jobName,
  kind = "step",
  stages = [],
  onAdd,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  jobName: string;
  /** `step` adds a step to `jobName`; `job` adds a whole stage from a job template */
  kind?: LibraryKind;
  /** for a stage: the stages it may wait for */
  stages?: { id: string; name: string }[];
  onAdd: (step: PipelineStepDef, after: string[]) => void;
}) {
  const library = usePipelineLibrary();
  const [q, setQ] = useState("");
  const [picked, setPicked] = useState<LibraryItem | null>(null);
  const [values, setValues] = useState<Record<string, unknown>>({});
  // "start" = needs nothing; otherwise the stage it waits for
  const [after, setAfter] = useState<string>("start");

  // a step item goes inside a stage, a job template IS a stage — never offer one as the other
  const items = useMemo(
    () =>
      (library.data?.data ?? [])
        .filter((i) => i.kind === kind)
        .filter((i) => !q || `${i.name} ${i.description}`.toLowerCase().includes(q.toLowerCase())),
    [library.data, q, kind],
  );
  const missing = picked ? missingInputs(picked.inputs, values) : [];

  const close = () => {
    onOpenChange(false);
    setPicked(null);
    setValues({});
    setQ("");
    setAfter("start");
  };

  return (
    <Dialog open={open} onOpenChange={(o) => (o ? onOpenChange(true) : close())}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <BookOpen className="size-4 text-fg-subtle" />
            {picked ? humanize(picked.name) : kind === "job" ? "Add a ready-made stage" : `Add a ready-made step to ${jobName}`}
          </DialogTitle>
          <DialogDescription>
            {picked
              ? picked.description || "A step your team saved to the workspace library."
              : kind === "job"
                ? "Whole stages your team saved once, to reuse in every application."
                : "Steps your team saved once, to reuse in every application."}
          </DialogDescription>
        </DialogHeader>

        {!picked ? (
          <div className="space-y-3">
            <div className="relative">
              <Search className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-fg-subtle" />
              <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search the library" className="pl-8 text-xs" />
            </div>
            {library.isLoading ? (
              <Loader2 className="size-4 animate-spin text-fg-subtle" />
            ) : items.length === 0 && q ? (
              <EmptyState icon={<BookOpen />} title="No step matches" description="Try another word." />
            ) : items.length === 0 ? (
              <p className="text-xs text-muted-foreground">Your team has not saved any steps yet — start from one of these, or{" "}
                <Link href="/ci?tab=library" className="text-foreground underline-offset-2 hover:underline">
                  open the library
                </Link>
                .
              </p>
            ) : (
              <ul className="max-h-80 space-y-1 overflow-y-auto">
                {items.map((item) => (
                  <li key={item.id}>
                    <button
                      type="button"
                      onClick={() => {
                        setPicked(item);
                        setValues(defaults(item.inputs));
                      }}
                      className="flex w-full items-start justify-between gap-3 rounded-md border border-border px-3 py-2 text-left transition-colors hover:border-border-strong hover:bg-muted/40"
                    >
                      <span className="min-w-0">
                        <span className="block text-[13px] text-foreground">{humanize(item.name)}</span>
                        {item.description && (
                          <span className="block truncate text-[11px] text-muted-foreground">{item.description}</span>
                        )}
                      </span>
                      <Pill className="shrink-0 px-2 py-0 text-[11px]">v{item.latestVersion}</Pill>
                    </button>
                  </li>
                ))}
              </ul>
            )}
            {!q && (
              <div className="space-y-2 border-t border-border pt-3">
                <StartersHeading />
                <div className="max-h-72 overflow-y-auto">
                  <LibraryStarters
                    kind={kind}
                    hideInstalled
                    addLabel="Add and use"
                    className="md:grid-cols-1"
                    onAdded={(item) => {
                      setPicked(item);
                      setValues(defaults(item.inputs));
                    }}
                  />
                </div>
              </div>
            )}
          </div>
        ) : (
          <div className="space-y-4">
            <section className="space-y-2">
              <p className="text-xs font-medium text-foreground">Fill in</p>
              <LibraryInputsForm inputs={picked.inputs} values={values} onChange={setValues} />
            </section>
            {kind === "job" && stages.length > 0 && (
              <section className="space-y-1.5">
                <Label className="text-xs">Starts</Label>
                <Select value={after} onValueChange={(v) => setAfter(v ?? "start")}>
                  <SelectTrigger className="w-full text-xs">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="start">At the start of the build, beside the others</SelectItem>
                    {stages.map((st) => (
                      <SelectItem key={st.id} value={st.id}>
                        After {st.name} passes
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </section>
            )}
            <section className="space-y-2 rounded-lg border border-border bg-elev-2 p-3">
              <p className="text-xs font-medium text-foreground">What it will do</p>
              <LibraryStepPreview itemId={picked.id} version={picked.latestVersion} values={values} />
            </section>
          </div>
        )}

        <DialogFooter>
          {picked ? (
            <>
              <Button variant="outline" onClick={() => setPicked(null)}>
                Back
              </Button>
              <Button
                disabled={missing.length > 0}
                onClick={() => {
                  onAdd(
                    {
                      name: humanize(picked.name),
                      uses: `${picked.ref}@${picked.latestVersion}`,
                      ...(Object.keys(values).length ? { with: values } : {}),
                    },
                    after === "start" ? [] : [after],
                  );
                  close();
                }}
              >
                {missing.length ? `Fill in ${missing.map(humanize).join(", ")}` : kind === "job" ? "Add stage" : "Add step"}
              </Button>
            </>
          ) : (
            <Button variant="outline" onClick={close}>
              Cancel
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** The step panel for a library step already on the canvas: its form, its version, its preview. */
export function LibraryStepSettings({
  step,
  onChange,
}: {
  step: PipelineStepDef;
  onChange: (patch: Partial<PipelineStepDef>) => void;
}) {
  const library = usePipelineLibrary();
  const ref = parseLibraryRef(step.uses);
  const item = (library.data?.data ?? []).find((i) => ref && i.name === ref.name);
  const detail = usePipelineLibraryItem(item?.id ?? null);
  const pinned = detail.data?.versions.find((v) => v.version === ref?.version);
  const values = step.with ?? {};

  if (!ref) return null;
  if (library.isLoading || detail.isLoading) return <Loader2 className="size-3.5 animate-spin text-fg-subtle" />;
  if (!item) {
    return (
      <Notice tone="error">
        “{ref.name}” is not in this workspace&apos;s library any more, so this pipeline will not save. Remove the step,
        or ask whoever manages the library.
      </Notice>
    );
  }
  const missing = pinned ? missingInputs(pinned.inputs, values) : [];

  return (
    <div className="space-y-3 rounded-lg border border-border bg-elev-2 p-3.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-xs font-medium text-foreground">
          From your library · version {ref.version}
          {item.latestVersion > ref.version && (
            <span className="ml-1.5 font-normal text-fg-subtle">(version {item.latestVersion} is out)</span>
          )}
        </p>
        <div className="flex items-center gap-1.5">
          {item.latestVersion > ref.version && (
            <Button size="xs" variant="outline" onClick={() => onChange({ uses: `${item.ref}@${item.latestVersion}` })}>
              Use version {item.latestVersion}
            </Button>
          )}
          <Button size="xs" variant="ghost" render={<Link href="/ci?tab=library" />}>
            See in library
          </Button>
        </div>
      </div>
      {pinned ? (
        <>
          <LibraryInputsForm
            inputs={pinned.inputs}
            values={values}
            onChange={(next) => onChange({ with: Object.keys(next).length ? next : undefined })}
          />
          {missing.length > 0 && (
            <p className="text-[11px] text-warn">Fill in {missing.map(humanize).join(", ")} before saving.</p>
          )}
          <div className={cn("space-y-1.5 border-t border-border pt-3")}>
            <p className="text-[11px] text-fg-subtle">What it will do</p>
            <LibraryStepPreview itemId={item.id} version={ref.version} values={values} />
          </div>
        </>
      ) : (
        <p className="text-xs text-fg-subtle">Version {ref.version} does not exist for this item.</p>
      )}
    </div>
  );
}
