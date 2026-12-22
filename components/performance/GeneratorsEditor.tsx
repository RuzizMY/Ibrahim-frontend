"use client";

// K6_TESTING L4 — where a test's load comes from: one load generator, or
// several sharing the run with a weight each.
import { Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { FilterChips, Notice } from "@/components/ops";
import type { LoadTestGeneratorChoice, LoadTestRunner } from "@/lib/api/endpoints/loadtests";
import { RunnerPicker } from "./shared";

const keyOf = (g: LoadTestGeneratorChoice): string => g.runnerId ?? "platform";

/** What stops this list from being run, in words. Null when nothing does. */
export function generatorsProblem(generators: LoadTestGeneratorChoice[], max: number): string | null {
  if (generators.length === 0) return null;
  if (generators.length === 1) return "Add a second traffic source, or switch back to one.";
  if (generators.length > max) return `A test can be spread across at most ${max} traffic sources.`;
  if (new Set(generators.map(keyOf)).size !== generators.length) {
    return "The same traffic source is listed twice — give it a larger weight instead.";
  }
  return null;
}

export function GeneratorsEditor({
  runnerId,
  onRunner,
  generators,
  onGenerators,
  runners,
  platformLabel,
  max,
}: {
  /** the single choice; null follows the workspace default */
  runnerId: string | null;
  onRunner: (runnerId: string | null) => void;
  /** empty = one generator, chosen by `runnerId` */
  generators: LoadTestGeneratorChoice[];
  onGenerators: (generators: LoadTestGeneratorChoice[]) => void;
  runners: LoadTestRunner[];
  platformLabel: string;
  max: number;
}) {
  const several = generators.length > 0;
  const total = generators.reduce((sum, g) => sum + g.weight, 0);
  const problem = generatorsProblem(generators, max);

  const setAt = (i: number, patch: Partial<LoadTestGeneratorChoice>) =>
    onGenerators(generators.map((g, at) => (at === i ? { ...g, ...patch } : g)));

  const startSeveral = () => {
    // begin from what was chosen, plus the first host not already in the list
    const first: LoadTestGeneratorChoice = { runnerId, weight: 1 };
    const other = [null, ...runners.map((r) => r.id)].find((id) => id !== first.runnerId);
    onGenerators(other === undefined ? [first] : [first, { runnerId: other, weight: 1 }]);
  };

  const addRow = () => {
    const taken = new Set(generators.map(keyOf));
    const free = [null, ...runners.map((r) => r.id)].find((id) => !taken.has(id ?? "platform"));
    onGenerators([...generators, { runnerId: free === undefined ? null : free, weight: 1 }]);
  };

  return (
    <div className="space-y-3">
      <FilterChips
        className="border-b-0 px-0 py-0 sm:px-0"
        value={several ? "several" : "one"}
        onChange={(next) => (next === "several" ? startSeveral() : onGenerators([]))}
        options={[
          { value: "one", label: "One machine" },
          { value: "several", label: "Several traffic sources" },
        ]}
      />

      {!several ? (
        <RunnerPicker className="w-72" value={runnerId} onChange={onRunner} runners={runners} platformLabel={platformLabel} />
      ) : (
        <>
          <div className="space-y-1.5">
            {generators.map((g, i) => (
              <div key={i} className="flex flex-wrap items-center gap-2">
                <RunnerPicker
                  className="w-72"
                  value={g.runnerId}
                  onChange={(id) => setAt(i, { runnerId: id })}
                  runners={runners}
                  platformLabel={platformLabel}
                  // in a list a row names a host; "follow the default" would hide which one
                  followLabel={platformLabel}
                />
                <span className="text-xs text-fg-subtle">weight</span>
                <Input
                  className="h-8 w-16 text-xs tabular-nums"
                  inputMode="numeric"
                  value={String(g.weight)}
                  onChange={(e) => setAt(i, { weight: Math.min(100, Math.max(1, Number(e.target.value.replace(/\D/g, "")) || 1)) })}
                />
                <span className="w-12 text-xs tabular-nums text-muted-foreground">{total > 0 ? Math.round((g.weight / total) * 100) : 0}%</span>
                <Button variant="ghost" size="icon" title="Remove" onClick={() => onGenerators(generators.filter((_, at) => at !== i))}>
                  <Trash2 className="size-4" />
                </Button>
              </div>
            ))}
          </div>
          <Button variant="outline" size="sm" onClick={addRow} disabled={generators.length >= max || generators.length > runners.length}>
            <Plus className="mr-1 size-3.5" />
            Add a traffic source
          </Button>
          {problem && <Notice tone="warn">{problem}</Notice>}
          <p className="text-xs text-fg-subtle">
            Each traffic source takes its share of the visitors and of the request-rate cap, and they start together. The limits
            are for the whole run, not per machine. If one stops early the others are stopped: part of a test is not a result.
          </p>
        </>
      )}
    </div>
  );
}
