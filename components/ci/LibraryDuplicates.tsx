"use client";

// docs/CI_GAPS.md G8 — "these pipelines repeat the same steps; make one item?"
//
// Read from the stored pipelines by the backend (`library-suggest.ts`): copies
// that match in every place except a few values, those values becoming the
// item's inputs. Making the item and swapping it in are one action, but the
// swap happens only in the pipelines ticked here — and each is re-read and
// re-checked server-side, so one edited since this page loaded is reported
// rather than overwritten.

import { useState } from "react";
import { Copy, Loader2 } from "lucide-react";
import { Pill, StatusPill, confirmAction } from "@/components/ops";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { toast } from "@/components/api/toast";
import { useApplyLibraryDuplicate, useLibraryDuplicates } from "@/hooks/api/usePipelines";
import { isApiError } from "@/lib/api";
import type { LibraryDuplicate, LibraryItem } from "@/lib/api/endpoints/pipelines";
import { describeStep } from "@/lib/pipeline-words";

export function LibraryDuplicates({ canWrite, onCreated }: { canWrite: boolean; onCreated?: (item: LibraryItem) => void }) {
  const dupQ = useLibraryDuplicates();
  const list = dupQ.data?.data ?? [];
  if (dupQ.isLoading || dupQ.isError || list.length === 0) return null;
  return (
    <div className="space-y-3">
      <div className="flex items-center gap-2">
        <Copy className="size-3.5 text-fg-subtle" />
        <div>
          <p className="text-xs font-medium text-foreground">Repeated in your pipelines</p>
          <p className="text-[11px] text-fg-subtle">
            The same steps, written more than once. Make them one library item and every copy changes in one place.
          </p>
        </div>
      </div>
      <ul className="space-y-2">
        {list.map((d) => (
          <DuplicateCard key={d.id} dup={d} canWrite={canWrite} onCreated={onCreated} />
        ))}
      </ul>
    </div>
  );
}

/** A name the server will take: lowercase words and dashes, from the steps' own names. */
function suggestName(d: LibraryDuplicate): string {
  const base = d.steps
    .filter((s) => s.run !== undefined)
    .map((s) => (s.name ?? "").toLowerCase())
    .filter(Boolean)
    .slice(0, 2)
    .join("-");
  return (base || "shared-steps").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 40) || "shared-steps";
}

function DuplicateCard({
  dup,
  canWrite,
  onCreated,
}: {
  dup: LibraryDuplicate;
  canWrite: boolean;
  onCreated?: (item: LibraryItem) => void;
}) {
  const apply = useApplyLibraryDuplicate();
  const [open, setOpen] = useState(false);
  const [name, setName] = useState(() => suggestName(dup));
  const projects = [...new Map(dup.occurrences.map((o) => [o.projectId, o.projectName])).entries()];
  const [replace, setReplace] = useState<Set<string>>(() => new Set(projects.map(([id]) => id)));

  const submit = async () => {
    if (
      replace.size > 0 &&
      !(await confirmAction({
        title: `Make ws/${name}@1 and use it in ${replace.size} pipeline${replace.size === 1 ? "" : "s"}?`,
        description: `${replace.size === 1 ? "That pipeline is" : `Those ${replace.size} pipelines are`} saved straight away with the reference in place of their own copy of these steps.`,
        confirmLabel: "Make and use",
      }))
    )
      return;
    try {
      const res = await apply.mutateAsync({ id: dup.id, name, replace: [...replace] });
      const moved = res.results.filter((r) => r.status === "updated");
      toast.success(
        moved.length
          ? `Made ${res.item.ref}@1 and used it in ${moved.map((r) => r.projectName).join(", ")}`
          : `Made ${res.item.ref}@1`,
      );
      for (const r of res.results.filter((x) => x.status === "refused")) toast.error(`${r.projectName}: ${r.reason ?? "not changed"}`);
      onCreated?.(res.item);
    } catch (err) {
      toast.error(isApiError(err) ? err.message : "Could not make the item");
    }
  };

  return (
    <li className="rounded-lg border border-border bg-elev-2 p-3">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="text-[13px] text-foreground">
            {dup.pipelines} pipelines repeat these {dup.steps.length} steps
          </p>
          <p className="mt-0.5 text-[11px] text-fg-subtle">
            {projects.map(([, n]) => n).join(", ")}
            {dup.inputs.length > 0 && ` · differs in ${dup.inputs.map((i) => i.name).join(", ")}`}
          </p>
        </div>
        <Button size="xs" variant="outline" onClick={() => setOpen((o) => !o)}>
          {open ? "Close" : "Review"}
        </Button>
      </div>

      {open && (
        <div className="mt-3 space-y-3 border-t border-border pt-3">
          <ol className="space-y-1">
            {dup.steps.map((step, i) => (
              <li key={i} className="flex gap-2 text-xs">
                <span className="w-4 shrink-0 text-right tabular-nums text-fg-subtle">{i + 1}.</span>
                <span className="min-w-0">
                  <span className="text-foreground">{describeStep(step).text}</span>
                  {step.run && <code className="block truncate font-mono text-[11px] text-fg-subtle">{step.run.split("\n")[0]}</code>}
                </span>
              </li>
            ))}
          </ol>

          {dup.inputs.length > 0 && (
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead>
                  <tr className="text-left text-[11px] text-fg-subtle">
                    <th className="py-1 pr-3 font-normal">Pipeline · stage</th>
                    {dup.inputs.map((i) => (
                      <th key={i.name} className="py-1 pr-3 font-normal">
                        {i.name}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {dup.occurrences.map((o, n) => (
                    <tr key={`${o.projectId}:${o.jobId}:${o.from}`} className="border-t border-border">
                      <td className="py-1 pr-3 text-muted-foreground">
                        {o.projectName} · {o.jobName}
                      </td>
                      {dup.inputs.map((i) => (
                        <td key={i.name} className="py-1 pr-3 font-mono text-[11px] text-foreground">
                          {String(dup.values[n]?.[i.name] ?? "")}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          <div className="grid gap-3 sm:grid-cols-[1fr_auto] sm:items-end">
            <div className="space-y-1.5">
              <p className="text-[11px] text-fg-subtle">Library name</p>
              <div className="flex items-center gap-1">
                <span className="font-mono text-xs text-fg-subtle">ws/</span>
                <Input
                  value={name}
                  onChange={(e) => setName(e.target.value.toLowerCase())}
                  className="font-mono text-xs"
                />
                <span className="font-mono text-xs text-fg-subtle">@1</span>
              </div>
            </div>
          </div>

          <div className="space-y-1">
            <p className="text-[11px] text-fg-subtle">Use it in place of the copies in</p>
            {projects.map(([id, projectName]) => (
              <label key={id} className="flex items-center gap-2 text-xs">
                <input
                  type="checkbox"
                  className="accent-primary"
                  checked={replace.has(id)}
                  onChange={(e) =>
                    setReplace((prev) => {
                      const next = new Set(prev);
                      if (e.target.checked) next.add(id);
                      else next.delete(id);
                      return next;
                    })
                  }
                />
                {projectName}
              </label>
            ))}
            <p className="text-[11px] text-fg-subtle">
              Unticked pipelines keep their own copy. Each ticked one is saved with the reference straight away.
            </p>
          </div>

          <div className="flex items-center justify-end gap-2">
            {!canWrite && <StatusPill status="neutral">editors only</StatusPill>}
            <Pill className="px-2 py-0 text-[11px]">{dup.inputs.length} inputs</Pill>
            <Button size="xs" disabled={!canWrite || !name || apply.isPending} onClick={submit}>
              {apply.isPending && <Loader2 className="size-3 animate-spin" />}
              {replace.size ? `Make item and use it in ${replace.size}` : "Make item only"}
            </Button>
          </div>
        </div>
      )}
    </li>
  );
}
