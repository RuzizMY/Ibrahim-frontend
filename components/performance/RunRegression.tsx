"use client";

// K6_TESTING L2 — this run against its test's baseline: the headline numbers,
// then each step's p95, worst regression first.
import Link from "next/link";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Notice, Panel, StatusPill, type Status } from "@/components/ops";
import type { LoadTestRun, LoadTestRunBrief } from "@/lib/api/endpoints/loadtests";
import { compareCaveats, compareSteps, compareSummaries, type CompareRow, type Verdict } from "@/lib/loadtest-compare";
import { fmtMs, fmtRate } from "./shared";

const TONE: Record<Verdict, Status> = { better: "ok", same: "neutral", worse: "error", unknown: "neutral" };
const WORD: Record<Verdict, string> = { better: "better", same: "same", worse: "worse", unknown: "no data" };

const value = (row: CompareRow, v: number | null): string => {
  if (v == null) return "—";
  if (row.unit === "ms") return fmtMs(v);
  if (row.unit === "rate") return fmtRate(v);
  return `${v.toFixed(1)}/s`;
};

/** A rise from zero has no percentage; say "new" rather than print infinity. */
const delta = (row: CompareRow): string => {
  if (row.base == null || row.now == null) return "—";
  if (row.change == null) return row.now === row.base ? "0%" : "new";
  const pct = row.change * 100;
  return `${pct > 0 ? "+" : ""}${Math.abs(pct) < 10 ? pct.toFixed(1) : Math.round(pct)}%`;
};

function Rows({ rows }: { rows: CompareRow[] }) {
  return (
    <>
      {rows.map((row) => (
        <TableRow key={row.key}>
          <TableCell className="font-medium">{row.label}</TableCell>
          <TableCell className="text-right text-xs tabular-nums text-muted-foreground">{value(row, row.base)}</TableCell>
          <TableCell className="text-right text-xs tabular-nums">{value(row, row.now)}</TableCell>
          <TableCell className="text-right text-xs tabular-nums text-muted-foreground">{delta(row)}</TableCell>
          <TableCell>
            <StatusPill status={TONE[row.verdict]} className="w-[74px] justify-center">
              {WORD[row.verdict]}
            </StatusPill>
          </TableCell>
        </TableRow>
      ))}
    </>
  );
}

export function RunRegression({ run, baseline }: { run: LoadTestRun; baseline: LoadTestRunBrief }) {
  if (!run.summary || !baseline.summary) return null;
  const rows = compareSummaries(baseline.summary, run.summary);
  const steps = compareSteps(baseline.summary, run.summary);
  const caveats = compareCaveats(baseline, run);
  const worse = [...rows, ...steps].filter((r) => r.verdict === "worse").length;
  return (
    <Panel
      title="Against your comparison result"
      meta={
        <span>
          {worse > 0 ? `${worse} worse · ` : ""}
          <Link href={`/performance/runs/${baseline.id}`} className="underline underline-offset-2">
            result #{baseline.number}
          </Link>
        </span>
      }
    >
      {caveats.length > 0 && (
        <Notice tone="warn" className="mb-3">
          Not like for like: {caveats.join("; ")}. Read the differences below with that in mind.
        </Notice>
      )}
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>Measure</TableHead>
            <TableHead className="text-right">Baseline</TableHead>
            <TableHead className="text-right">This run</TableHead>
            <TableHead className="text-right">Change</TableHead>
            <TableHead />
          </TableRow>
        </TableHeader>
        <TableBody>
          <Rows rows={rows} />
          {steps.length > 0 && (
            <TableRow>
              <TableCell colSpan={5} className="pt-4 text-[11px] text-fg-subtle">
                p95 by step
              </TableCell>
            </TableRow>
          )}
          <Rows rows={steps} />
        </TableBody>
      </Table>
      <p className="mt-2 text-[11px] text-fg-subtle">
        Latency counts as changed past 10% and 5 ms together, the error rate past half a percentage point, throughput past 10%.
      </p>
    </Panel>
  );
}
