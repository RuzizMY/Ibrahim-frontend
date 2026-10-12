"use client";

// Datasets Lab — a join without the join editor.
//
// The dataset's own Joins tab is a declaration form: target, kind, key pairs,
// columns to expose. Every one of those is a question a reader who "just wants
// orders with the customer's name" cannot answer. Here the two clicks ARE the
// question — open a dataset, press Combine on another — and the rows decide
// the rest (`lib/dataset-lab.ts`). Nothing new is stored in a new shape: a
// combine is the same `dataset_joins` row and the same planned fields the
// editor would have made, so Explore, charts and policies see it unchanged.

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  ArrowRight,
  BarChart3,
  Check,
  FlaskConical,
  Hash,
  LayoutDashboard,
  Link2,
  Loader2,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  Table2,
  Trash2,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { toast } from "@/components/api/toast";
import { QueryState } from "@/components/api/QueryState";
import { REFUSAL_TITLES } from "@/components/analytics/QueryExplorer";
import { SaveAsPanelDialog } from "@/components/analytics/SaveAsPanelDialog";
import { NewDatasetButton } from "@/components/datasets/DatasetEditorDialog";
import { EmptyState, Eyebrow, FilterChips, Meta, Notice, Pill } from "@/components/ops";
import { PanelRenderer } from "@/components/viz/PanelRenderer";
import { suggestVizTypes } from "@/components/viz/suggest";
import {
  useCreateDatasetJoin,
  useCreateSemanticField,
  useDatasetJoins,
  useDeleteDatasetJoin,
  useDeleteSemanticField,
  usePreviewAnalyticsQuery,
  useSemanticFields,
} from "@/hooks/api/useAnalytics";
import { useDataSources } from "@/hooks/api/useDataSources";
import { useDatasetRows, useDatasets, useLoadDatasetRows } from "@/hooks/api/useDatasets";
import { isApiError } from "@/lib/api";
import type {
  AnalyticsQuery,
  AnalyticsResult,
  DatasetJoin,
  DatasetJoinKind,
  FilterOperator,
  SemanticAgg,
  SemanticField,
} from "@/lib/api/endpoints/analytics";
import type { Dataset } from "@/lib/api/endpoints/datasets";
import { COLUMN_RE, matchKeys, planJoinFields } from "@/lib/dataset-join-plan";
import { suggestJoinPairs, type JoinCandidate } from "@/lib/dataset-lab";
import { toVizDataset } from "@/lib/viz-adapt";
import { cn } from "@/lib/utils";

/** The query model's own ceilings (`analytics/schemas.ts`). */
const MAX_TEXT_COLUMNS = 8;
const MAX_NUMBER_COLUMNS = 11; // 12, less the record count
/** Shown when a dataset is opened — enough to recognise it, not all of it. */
const DEFAULT_COLUMNS = 6;
/** Columns of the other dataset made available by a combine. */
const BROUGHT_ACROSS = 12;
const ROW_LIMIT = 500;
const NONE = "__none";
const COUNT_ALIAS = "record_count";
const NUMBER_TYPES = new Set(["number", "currency", "percentage"]);

const NUMBERS_AS: { value: SemanticAgg; label: string; word: string }[] = [
  { value: "sum", label: "Added up", word: "total" },
  { value: "avg", label: "Averaged", word: "average" },
  { value: "min", label: "Smallest", word: "smallest" },
  { value: "max", label: "Largest", word: "largest" },
];

const FILTER_OPS: { value: FilterOperator; label: string; valueless?: boolean }[] = [
  { value: "equals", label: "is" },
  { value: "not_equals", label: "is not" },
  { value: "contains", label: "contains" },
  { value: "gt", label: "is more than" },
  { value: "lt", label: "is less than" },
  { value: "is_null", label: "is empty", valueless: true },
  { value: "is_not_null", label: "has a value", valueless: true },
];

interface FilterRow {
  field: string;
  operator: FilterOperator;
  value: string;
}

/** The "which column connects them" question, when the rows could not answer it alone. */
interface MatchQuestion {
  targetId: string;
  /** more than one when no single column identifies a row (store + date, say) */
  pairs: KeyPair[];
  kind: DatasetJoinKind;
  candidates: JoinCandidate[];
  /** set when an existing combine is being changed rather than a new one made */
  replacing?: DatasetJoin;
}

interface KeyPair {
  left: string;
  right: string;
}

/** The server takes at most this many matching columns per join. */
const MAX_PAIRS = 8;

/** The three joins, as what a reader gets rather than what SQL calls them. */
const KEEP: { value: DatasetJoinKind; label: (a: string, b: string) => string; hint: (a: string, b: string) => string }[] = [
  {
    value: "left",
    label: (a) => `Every row of ${a}`,
    hint: (a, b) => `All of ${a}, with ${b}'s details where a match exists. Rows without one stay, with blanks.`,
  },
  {
    value: "inner",
    label: () => "Only rows found in both",
    hint: (a, b) => `A row of ${a} with no match in ${b} is left out.`,
  },
  {
    value: "full",
    label: () => "Everything from both",
    hint: (a, b) =>
      `Rows only ${a} has, rows only ${b} has, and the matches — with a column saying which is which. Use it to find what one side is missing.`,
  },
];

/**
 * A number can only be totalled, never listed: the planner refuses a metric as
 * a grouping. A joined column is stored as a dimension whatever it holds, so
 * its semantic type is what says it is a number.
 */
const isNumber = (field: SemanticField) => field.kind === "metric" || NUMBER_TYPES.has(field.semanticType);

function sourceHint(dataset: Dataset, connectionName?: string): string {
  if (connectionName) return connectionName;
  if (dataset.source?.kind === "file") return dataset.source.filename;
  if (dataset.source?.kind === "object_storage") return dataset.source.uri;
  if (dataset.source?.kind === "google_drive") return dataset.source.fileName;
  return "connection";
}

function coerce(raw: string): string | number {
  const trimmed = raw.trim();
  return trimmed !== "" && !Number.isNaN(Number(trimmed)) ? Number(trimmed) : trimmed;
}

function formatCell(value: unknown): string {
  if (value === null || value === undefined || value === "") return "—";
  if (typeof value === "number") return value.toLocaleString();
  if (typeof value === "object") return JSON.stringify(value);
  return String(value);
}

function ColumnChip({
  field,
  active,
  disabled,
  onToggle,
}: {
  field: SemanticField;
  active: boolean;
  disabled: boolean;
  onToggle: () => void;
}) {
  return (
    <button
      type="button"
      aria-pressed={active}
      disabled={disabled}
      title={disabled ? "That is as many columns as one question can hold" : field.description || undefined}
      onClick={onToggle}
      className={cn(
        "inline-flex cursor-pointer items-center gap-1 rounded-md border px-2 py-1 text-xs transition-colors duration-200 disabled:cursor-not-allowed disabled:opacity-40",
        active
          ? "border-border-strong bg-elev-3 text-foreground"
          : "border-border text-fg-subtle hover:text-foreground",
      )}
    >
      {isNumber(field) ? <Hash className="size-3" /> : active ? <Check className="size-3" /> : null}
      {field.label}
    </button>
  );
}

export function DatasetLab() {
  const datasetsQuery = useDatasets({ limit: 200 });
  const sourcesQuery = useDataSources({ limit: 100 });
  const loadRows = useLoadDatasetRows();
  const preview = usePreviewAnalyticsQuery();
  const createJoin = useCreateDatasetJoin();
  const deleteJoin = useDeleteDatasetJoin();
  const createField = useCreateSemanticField();
  const deleteField = useDeleteSemanticField();

  const [primaryId, setPrimaryId] = useState("");
  const [search, setSearch] = useState("");
  // null ⇒ the default columns; an array ⇒ the reader has chosen.
  const [picked, setPicked] = useState<string[] | null>(null);
  const [numbersAs, setNumbersAs] = useState<SemanticAgg>("sum");
  const [countRecords, setCountRecords] = useState(false);
  const [filters, setFilters] = useState<FilterRow[]>([]);
  const [view, setView] = useState<"table" | "chart">("table");
  const [busyWith, setBusyWith] = useState<string | null>(null);
  const [question, setQuestion] = useState<MatchQuestion | null>(null);
  const [removing, setRemoving] = useState<DatasetJoin | null>(null);
  const [saving, setSaving] = useState(false);

  const [result, setResult] = useState<AnalyticsResult | null>(null);
  // The query behind `result` — what a saved panel must ask, not what the chips say now.
  const [ranQuery, setRanQuery] = useState<AnalyticsQuery | null>(null);
  const [refusal, setRefusal] = useState<{ code: string; message: string } | null>(null);
  const [running, setRunning] = useState(false);

  const fieldsQuery = useSemanticFields(primaryId);
  const joinsQuery = useDatasetJoins(primaryId);
  const ownRows = useDatasetRows(primaryId, !!question);
  const targetRows = useDatasetRows(question?.targetId ?? "", !!question);

  const datasets = useMemo(() => datasetsQuery.data?.items ?? [], [datasetsQuery.data]);
  const byId = useMemo(() => new Map(datasets.map((d) => [d.id, d])), [datasets]);
  const sourceName = useMemo(
    () => new Map((sourcesQuery.data?.items ?? []).map((s) => [s.id, s.name])),
    [sourcesQuery.data],
  );
  const primary = byId.get(primaryId);
  const joins = useMemo(() => joinsQuery.data?.items ?? [], [joinsQuery.data]);
  const joinByTarget = useMemo(() => new Map(joins.map((j) => [j.targetDatasetId, j])), [joins]);

  // `/datasets/lab?dataset=<id>` — the door from a dataset's own page.
  useEffect(() => {
    const id = new URLSearchParams(window.location.search).get("dataset");
    if (id) setPrimaryId(id);
  }, []);

  const fields = useMemo(() => (fieldsQuery.data?.items ?? []).filter((f) => !f.hidden), [fieldsQuery.data]);
  const byKey = useMemo(() => new Map(fields.map((f) => [f.key, f])), [fields]);

  /** Which dataset each field came from: a field reading `_jN.` belongs to that join. */
  const groups = useMemo(() => {
    const readers = joins.map((join) => ({ join, reads: new RegExp(`\\b${join.alias}\\s*\\.`) }));
    const own: SemanticField[] = [];
    const joined = new Map<string, SemanticField[]>(joins.map((j) => [j.id, []]));
    for (const field of fields) {
      const owner = field.derived ? undefined : readers.find((r) => r.reads.test(field.expression));
      if (owner) joined.get(owner.join.id)!.push(field);
      else own.push(field);
    }
    return { own, joined };
  }, [fields, joins]);

  const defaults = useMemo(() => {
    const text = groups.own.filter((f) => !isNumber(f)).slice(0, DEFAULT_COLUMNS);
    return (text.length > 0 ? text : groups.own.slice(0, 3)).map((f) => f.key);
  }, [groups.own]);
  const selected = useMemo(
    () => (picked ?? defaults).filter((key) => byKey.has(key)),
    [picked, defaults, byKey],
  );
  const selectedText = selected.filter((key) => !isNumber(byKey.get(key)!));
  const selectedNumbers = selected.filter((key) => isNumber(byKey.get(key)!));
  // Counting needs a column to count; the first one a row always has.
  const countField = joins[0]?.on[0]?.left && byKey.has(joins[0].on[0].left) ? joins[0].on[0].left : groups.own[0]?.key;

  const query = useMemo((): AnalyticsQuery | null => {
    if (!primaryId || (selected.length === 0 && !countRecords)) return null;
    const metrics = [
      ...selectedNumbers.map((field) => ({ field, agg: numbersAs })),
      ...(countRecords && countField ? [{ field: countField, agg: "count" as const, alias: COUNT_ALIAS }] : []),
    ];
    if (selectedText.length === 0 && metrics.length === 0) return null;
    return {
      datasetId: primaryId,
      dimensions: selectedText.map((field) => ({ field })),
      metrics,
      filters: filters
        .filter((f) => f.field && (FILTER_OPS.find((op) => op.value === f.operator)?.valueless || f.value.trim() !== ""))
        .map((f) => ({
          field: f.field,
          operator: f.operator,
          ...(FILTER_OPS.find((op) => op.value === f.operator)?.valueless ? {} : { value: coerce(f.value) }),
        })),
      limit: ROW_LIMIT,
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the two lists are derived from `selected`
  }, [primaryId, selected, numbersAs, countRecords, countField, filters, byKey]);

  // There is no Run button: the answer follows the question. A newer question
  // makes an older answer still in flight worthless, so it is dropped on arrival.
  const sequence = useRef(0);
  const queryText = query ? JSON.stringify(query) : "";
  const [refresh, setRefresh] = useState(0);
  useEffect(() => {
    if (!query) {
      sequence.current += 1;
      setResult(null);
      setRanQuery(null);
      setRefusal(null);
      setRunning(false);
      return;
    }
    const mine = (sequence.current += 1);
    setRunning(true);
    const timer = setTimeout(async () => {
      try {
        const answer = await preview.mutateAsync(query);
        if (mine !== sequence.current) return;
        setResult(answer);
        setRanQuery(query);
        setRefusal(null);
      } catch (err) {
        if (mine !== sequence.current) return;
        setResult(null);
        setRanQuery(null);
        setRefusal(
          isApiError(err)
            ? { code: err.code, message: err.message }
            : { code: "unreachable", message: "The question could not be sent." },
        );
      } finally {
        if (mine === sequence.current) setRunning(false);
      }
    }, 350);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- keyed by the question's text, not its identity
  }, [queryText, refresh]);

  const open = (id: string) => {
    if (id === primaryId) return;
    setPrimaryId(id);
    setPicked(null);
    setFilters([]);
    setCountRecords(false);
    setNumbersAs("sum");
    setQuestion(null);
    setResult(null);
    setRanQuery(null);
    setRefusal(null);
    setView("table");
  };

  const toggle = (key: string) =>
    setPicked(selected.includes(key) ? selected.filter((k) => k !== key) : [...selected, key]);

  /** Declare the join and expose the other side's columns — what the editor's dialog does, unasked. */
  const join = async (target: Dataset, pairs: KeyPair[], kind: DatasetJoinKind, replacing?: DatasetJoin) => {
    if (!primary) return;
    // There is no "edit a join": changing one is its columns and the join out,
    // then the new one in under the same alias, so the columns keep their names.
    const replaced = replacing ? (groups.joined.get(replacing.id) ?? []) : [];
    if (replacing) {
      for (const field of replaced) {
        if (field.id) await deleteField.mutateAsync({ datasetId: primary.id, fieldId: field.id });
      }
      await deleteJoin.mutateAsync({ datasetId: primary.id, joinId: replacing.id });
    }
    const taken = new Set(joins.filter((j) => j.id !== replacing?.id).map((j) => j.alias));
    let alias = replacing?.alias ?? "_j0";
    for (let n = 0; n < 100 && taken.has(alias); n += 1) alias = `_j${n + 1}`;

    await createJoin.mutateAsync({
      datasetId: primary.id,
      body: { targetDatasetId: target.id, alias, kind, on: pairs },
    });

    // The target's columns as it returns them; its declared ones when it would not run.
    const rows = await loadRows(target.id).catch(() => null);
    const keys = new Set(pairs.map((pair) => pair.right));
    const columns = (target.fields.length ? target.fields : (rows?.fields ?? []))
      .filter((column) => COLUMN_RE.test(column.key) && !keys.has(column.key))
      .slice(0, BROUGHT_ACROSS);
    const gone = new Set(replaced.map((f) => f.key));
    const plan = planJoinFields({
      alias,
      kind,
      pairs,
      columns,
      ownColumns: primary.fields.map((f) => f.key),
      datasetLabel: primary.label,
      targetLabel: target.label,
      takenKeys: (fieldsQuery.data?.items ?? []).map((f) => f.key).filter((key) => !gone.has(key)),
      // A full join is a reconciliation: say where the two sides disagree too.
      compare: kind === "full",
    });
    // One at a time: a field the server refuses must not take the others with it.
    const made = new Set<string>();
    for (const field of plan.fields) {
      try {
        await createField.mutateAsync({ datasetId: primary.id, body: field });
        made.add(field.key);
      } catch {
        // the join stands; this column is simply not offered
      }
    }

    // Show the result of the combine, not a longer list of chips to go and tick.
    const across = plan.fields.filter((f) => plan.columnFields.includes(f.key) && made.has(f.key));
    const text = across.filter((f) => f.semanticType === "text");
    // A full join leads with which side each row came from — that is the answer it exists for.
    const lead = [plan.driftField ? plan.keyField : null, plan.driftField].filter(
      (key): key is string => !!key && made.has(key),
    );
    const show = [...lead, ...(text.length > 0 ? text : across).slice(0, 4).map((f) => f.key)];
    const keep = selectedText.filter((key) => !gone.has(key) && !show.includes(key)).slice(0, MAX_TEXT_COLUMNS - show.length);
    setPicked([...keep, ...selectedNumbers.filter((key) => !gone.has(key)), ...show]);
    setFilters((prev) => prev.filter((f) => !gone.has(f.field) || made.has(f.field)));
    setQuestion(null);
    toast.success(
      `${replacing ? "Changed the combine" : "Combined"} with ${target.label} — matched ${pairs
        .map((pair) => `${pair.left} to ${pair.right}`)
        .join(", ")}.`,
    );
  };

  /** The second click. The rows of both sides decide; only a real doubt becomes a question. */
  const combine = async (target: Dataset) => {
    if (!primary || busyWith) return;
    setBusyWith(target.id);
    try {
      // A side that will not run cannot be compared — that is a question, not a failure.
      const sides = await Promise.all([loadRows(primary.id), loadRows(target.id)]).catch(() => null);
      if (!sides) {
        setQuestion({ targetId: target.id, pairs: [{ left: "", right: "" }], kind: "left", candidates: [] });
        return;
      }
      const [own, other] = sides;
      const suggestion = suggestJoinPairs({
        leftRows: own.rows,
        rightRows: other.rows,
        leftColumns: (primary.fields.length ? primary.fields : own.fields).map((f) => f.key),
        rightColumns: (target.fields.length ? target.fields : other.fields).map((f) => f.key),
        leftLabel: primary.label,
        rightLabel: target.label,
      });
      if (suggestion.best && suggestion.confident) {
        await join(target, [{ left: suggestion.best.left, right: suggestion.best.right }], "left");
      } else {
        setQuestion({
          targetId: target.id,
          pairs: [{ left: suggestion.best?.left ?? "", right: suggestion.best?.right ?? "" }],
          kind: "left",
          candidates: suggestion.candidates,
        });
      }
    } catch (err) {
      toast.error(isApiError(err) ? err.message : "The two datasets could not be combined.");
    } finally {
      setBusyWith(null);
    }
  };

  // Half-filled rows are ignored rather than refused: the reader is mid-thought.
  const answerPairs = (question?.pairs ?? []).filter((pair) => pair.left && pair.right);

  const answer = async () => {
    const target = question ? byId.get(question.targetId) : undefined;
    if (!question || !target || answerPairs.length === 0) return;
    setBusyWith(target.id);
    try {
      await join(target, answerPairs, question.kind, question.replacing);
    } catch (err) {
      toast.error(isApiError(err) ? err.message : "The two datasets could not be combined.");
    } finally {
      setBusyWith(null);
    }
  };

  /** Undo a combine: its columns go first, because the server keeps a join something still reads. */
  const separate = async () => {
    if (!removing || !primary) return;
    const columns = groups.joined.get(removing.id) ?? [];
    setBusyWith(removing.targetDatasetId);
    try {
      for (const field of columns) {
        if (field.id) await deleteField.mutateAsync({ datasetId: primary.id, fieldId: field.id });
      }
      await deleteJoin.mutateAsync({ datasetId: primary.id, joinId: removing.id });
      const gone = new Set(columns.map((f) => f.key));
      setPicked(selected.filter((key) => !gone.has(key)));
      setFilters((prev) => prev.filter((f) => !gone.has(f.field)));
      setRemoving(null);
    } catch (err) {
      toast.error(isApiError(err) ? err.message : "The combine could not be undone.");
    } finally {
      setBusyWith(null);
    }
  };

  const shown = datasets.filter((d) => d.label.toLowerCase().includes(search.trim().toLowerCase()));
  const questionTarget = question ? byId.get(question.targetId) : undefined;
  const ownColumns = primary?.fields.length ? primary.fields : (ownRows.data?.fields ?? []);
  const targetColumns = (
    questionTarget?.fields.length ? questionTarget.fields : (targetRows.data?.fields ?? [])
  ).filter((column) => COLUMN_RE.test(column.key));
  const keyMatch =
    answerPairs.length > 0 && ownRows.data && targetRows.data
      ? matchKeys(ownRows.data.rows, targetRows.data.rows, answerPairs)
      : null;
  const setPair = (index: number, patch: Partial<KeyPair>) =>
    setQuestion((prev) =>
      prev ? { ...prev, pairs: prev.pairs.map((pair, i) => (i === index ? { ...pair, ...patch } : pair)) } : prev,
    );

  const filterable = fields.filter((f) => f.kind === "dimension");
  const textFull = selectedText.length >= MAX_TEXT_COLUMNS;
  const numbersFull = selectedNumbers.length >= MAX_NUMBER_COLUMNS;
  const chipDisabled = (field: SemanticField) =>
    !selected.includes(field.key) && (isNumber(field) ? numbersFull : textFull);

  // A chart needs something measured against something named.
  const chart = useMemo(() => {
    if (!result || !ranQuery) return null;
    const dimensions = ranQuery.dimensions ?? [];
    const metrics = ranQuery.metrics ?? [];
    if (dimensions.length === 0 || metrics.length === 0) return null;
    const first = dimensions[0];
    const suggestion = suggestVizTypes({
      dimensions: dimensions.length,
      metrics: metrics.length,
      timeSeries: ["date", "datetime"].includes(byKey.get(first.field)?.semanticType ?? ""),
      categories: result.truncated ? null : new Set(result.rows.map((row) => String(row[first.field]))).size,
    }).find((s) => s.def.group === "chart");
    if (!suggestion) return null;
    return {
      def: suggestion.def,
      dataset: toVizDataset({ id: "lab", label: primary?.label ?? "", sourceId: "" }, result),
      xKey: first.alias ?? first.field,
      seriesKeys: metrics.map((m) => m.alias ?? m.field),
    };
  }, [result, ranQuery, byKey, primary]);
  const showChart = view === "chart" && !!chart;

  const numbersWord = NUMBERS_AS.find((n) => n.value === numbersAs)?.word ?? "total";
  const header = (key: string, label: string) => {
    if (key === COUNT_ALIAS) return "Records";
    return selectedNumbers.includes(key) ? `${label} · ${numbersWord}` : label;
  };

  return (
    <div className="flex h-full min-h-0 flex-col overflow-hidden">
      <div className="flex shrink-0 flex-wrap items-end justify-between gap-3 px-4 pt-4">
        <div className="min-w-0">
          <Eyebrow>
            <Link href="/datasets" className="hover:underline">
              analytics · datasets
            </Link>
          </Eyebrow>
          <h1 className="mt-1.5 text-2xl font-semibold tracking-tight">Datasets Lab</h1>
          <p className="mt-1 text-[13px] text-muted-foreground">
            Open a dataset, press Combine on another. The matching columns are worked out for you.
          </p>
        </div>
        {primary && (
          <Button variant="outline" size="sm" render={<Link href={`/datasets/${primary.id}`} />}>
            More options
            <ArrowRight className="size-3.5" />
          </Button>
        )}
      </div>

      <div className="flex min-h-0 flex-1 gap-3 p-4 max-md:flex-col">
        {/* ── the datasets ── */}
        <aside className="flex w-72 shrink-0 flex-col overflow-hidden rounded-lg border border-border bg-card max-md:max-h-56 max-md:w-full">
          <div className="relative shrink-0 border-b border-border p-2">
            <Search className="pointer-events-none absolute left-4 top-1/2 size-3.5 -translate-y-1/2 text-fg-subtle" />
            <Input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Find a dataset"
              className="h-8 pl-7 text-xs"
            />
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto p-1.5">
            <QueryState
              isLoading={datasetsQuery.isLoading}
              isError={datasetsQuery.isError}
              error={datasetsQuery.error}
              isEmpty={datasets.length === 0}
              emptyIcon={Table2}
              emptyTitle="No datasets yet"
              emptyText="A dataset is a table, a query or a file you have named."
              emptyAction={<NewDatasetButton />}
              onRetry={() => datasetsQuery.refetch()}
              className="py-8"
            >
              {shown.length === 0 && <p className="px-2 py-3 text-xs text-fg-subtle">Nothing matches “{search}”.</p>}
              {shown.map((dataset) => {
                const isPrimary = dataset.id === primaryId;
                const combined = joinByTarget.get(dataset.id);
                const busy = busyWith === dataset.id;
                return (
                  <div
                    key={dataset.id}
                    className={cn(
                      "group flex items-center gap-1 rounded-md pr-1.5 transition-colors duration-200",
                      isPrimary ? "bg-elev-3" : "hover:bg-elev-2",
                    )}
                  >
                    <button
                      type="button"
                      onClick={() => open(dataset.id)}
                      aria-current={isPrimary}
                      className="flex min-w-0 flex-1 cursor-pointer items-center gap-2.5 px-2 py-2 text-left"
                    >
                      <Table2 className={cn("size-3.5 shrink-0", isPrimary ? "text-primary" : "text-fg-subtle")} />
                      <span className="min-w-0">
                        <span className="block truncate text-[13px] text-foreground">{dataset.label}</span>
                        <span className="block truncate text-[11px] text-fg-subtle">
                          {sourceHint(dataset, dataset.sourceId ? sourceName.get(dataset.sourceId) : undefined)}
                        </span>
                      </span>
                    </button>
                    {isPrimary ? (
                      <Pill className="shrink-0 px-2 text-[11px]">open</Pill>
                    ) : combined ? (
                      <Pill className="shrink-0 px-2 text-[11px] text-foreground">combined</Pill>
                    ) : primary ? (
                      <Button
                        variant="outline"
                        size="xs"
                        className="shrink-0"
                        disabled={!!busyWith}
                        onClick={() => combine(dataset)}
                        title={`Add ${dataset.label}'s columns to ${primary.label}`}
                      >
                        {busy ? <Loader2 className="animate-spin" /> : <Plus />}
                        Combine
                      </Button>
                    ) : null}
                  </div>
                );
              })}
            </QueryState>
          </div>
        </aside>

        {/* ── the question, then the answer ── */}
        <section className="flex min-h-0 min-w-0 flex-1 flex-col gap-3">
          {!primary ? (
            <div className="flex flex-1 items-center justify-center rounded-lg border border-border bg-card">
              <EmptyState
                icon={<FlaskConical />}
                title="Pick a dataset to start"
                description="Its rows show straight away. Then press Combine on any other dataset to see the two side by side."
              />
            </div>
          ) : (
            <>
              <div className="max-h-[46%] shrink-0 space-y-3 overflow-y-auto rounded-lg border border-border bg-card p-3">
                {/* what is on the table, in a sentence */}
                <div className="flex flex-wrap items-center gap-1.5 text-[13px]">
                  <span className="font-medium text-foreground">{primary.label}</span>
                  {joins.map((j) => (
                    <span
                      key={j.id}
                      className="inline-flex items-center gap-1.5 rounded-md border border-border bg-elev-2 py-0.5 pl-2 pr-0.5 text-xs text-muted-foreground"
                    >
                      <Link2 className="size-3 text-fg-subtle" />
                      <span className="text-foreground">{byId.get(j.targetDatasetId)?.label ?? "another dataset"}</span>
                      <span className="text-fg-subtle">
                        by {j.on.map((pair) => (pair.left === pair.right ? pair.left : `${pair.left} = ${pair.right}`)).join(", ")}
                        {j.kind === "inner" && " · only matches"}
                        {j.kind === "full" && " · everything from both"}
                      </span>
                      <Button
                        variant="ghost"
                        size="icon-xs"
                        className="text-fg-subtle hover:text-foreground"
                        aria-label="Change how these are combined"
                        title="Change how these are combined"
                        disabled={!!busyWith}
                        onClick={() =>
                          setQuestion({
                            targetId: j.targetDatasetId,
                            pairs: j.on.map((pair) => ({ ...pair })),
                            kind: j.kind,
                            candidates: [],
                            replacing: j,
                          })
                        }
                      >
                        <Pencil />
                      </Button>
                      <Button
                        variant="ghost"
                        size="icon-xs"
                        className="text-fg-subtle hover:text-foreground"
                        aria-label="Undo this combine"
                        title="Undo this combine"
                        onClick={() => setRemoving(j)}
                      >
                        <X />
                      </Button>
                    </span>
                  ))}
                  {joins.length === 0 && !question && (
                    <span className="text-xs text-fg-subtle">— press Combine on another dataset to bring its columns in</span>
                  )}
                </div>

                {question && questionTarget && (
                  <div className="space-y-2.5 rounded-md border border-border-strong bg-elev-2 p-3">
                    <p className="text-[13px] text-foreground">
                      {question.replacing
                        ? `How ${primary.label} and ${questionTarget.label} are combined`
                        : `Which column says a row of ${primary.label} belongs to a row of ${questionTarget.label}?`}
                    </p>
                    {question.candidates.length > 0 && (
                      <div className="flex flex-wrap gap-1.5">
                        {question.candidates.map((c) => {
                          const active = question.pairs[0]?.left === c.left && question.pairs[0]?.right === c.right;
                          return (
                            <button
                              key={`${c.left}:${c.right}`}
                              type="button"
                              aria-pressed={active}
                              onClick={() => setPair(0, { left: c.left, right: c.right })}
                              className={cn(
                                "cursor-pointer rounded-md border px-2 py-1 text-xs tabular-nums transition-colors duration-200",
                                active
                                  ? "border-border-strong bg-elev-3 text-foreground"
                                  : "border-border text-fg-subtle hover:text-foreground",
                              )}
                            >
                              {c.left} = {c.right} · {c.matched.toLocaleString()} match
                            </button>
                          );
                        })}
                      </div>
                    )}
                    {question.pairs.map((pair, index) => (
                      <div key={index} className="grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)_auto] items-center gap-2">
                        <Select
                          value={pair.left || NONE}
                          onValueChange={(v) => setPair(index, { left: v === NONE || v === null ? "" : v })}
                        >
                          <SelectTrigger className="h-8 w-full text-xs">
                            <SelectValue placeholder={`in ${primary.label}`} />
                          </SelectTrigger>
                          <SelectContent>
                            <SelectItem value={NONE}>— a column of {primary.label} —</SelectItem>
                            {ownColumns.map((column) => (
                              <SelectItem key={column.key} value={column.key}>
                                {column.label}
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                        <span className="text-xs text-fg-subtle">{index === 0 ? "=" : "and"}</span>
                        <Select
                          value={pair.right || NONE}
                          onValueChange={(v) => setPair(index, { right: v === NONE || v === null ? "" : v })}
                        >
                          <SelectTrigger className="h-8 w-full text-xs">
                            <SelectValue placeholder={`in ${questionTarget.label}`} />
                          </SelectTrigger>
                          <SelectContent>
                            <SelectItem value={NONE}>— a column of {questionTarget.label} —</SelectItem>
                            {targetColumns.map((column) => (
                              <SelectItem key={column.key} value={column.key}>
                                {column.label}
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                        <Button
                          variant="ghost"
                          size="icon-sm"
                          className="text-fg-subtle hover:text-foreground"
                          aria-label="Remove this matching column"
                          disabled={question.pairs.length === 1}
                          onClick={() => setQuestion({ ...question, pairs: question.pairs.filter((_, i) => i !== index) })}
                        >
                          <Trash2 />
                        </Button>
                      </div>
                    ))}
                    <Button
                      variant="ghost"
                      size="sm"
                      disabled={question.pairs.length >= MAX_PAIRS}
                      title="For when one column is not enough to tell rows apart — a store and a date, say"
                      onClick={() => setQuestion({ ...question, pairs: [...question.pairs, { left: "", right: "" }] })}
                    >
                      <Plus />
                      Must also match on…
                    </Button>

                    <div className="space-y-1.5">
                      <p className="text-[11px] text-fg-subtle">Keep</p>
                      <div className="flex flex-wrap gap-1.5">
                        {KEEP.map((option) => (
                          <button
                            key={option.value}
                            type="button"
                            aria-pressed={question.kind === option.value}
                            onClick={() => setQuestion({ ...question, kind: option.value })}
                            className={cn(
                              "cursor-pointer rounded-md border px-2 py-1 text-xs transition-colors duration-200",
                              question.kind === option.value
                                ? "border-border-strong bg-elev-3 text-foreground"
                                : "border-border text-fg-subtle hover:text-foreground",
                            )}
                          >
                            {option.label(primary.label, questionTarget.label)}
                          </button>
                        ))}
                      </div>
                      <p className="text-[11px] text-muted-foreground">
                        {KEEP.find((option) => option.value === question.kind)?.hint(primary.label, questionTarget.label)}
                      </p>
                    </div>
                    {(ownRows.isFetching || targetRows.isFetching) && (
                      <p className="flex items-center gap-1.5 text-[11px] text-fg-subtle">
                        <Loader2 className="size-3 animate-spin" /> reading both datasets
                      </p>
                    )}
                    {keyMatch && keyMatch.leftKeys > 0 && (
                      <p className={cn("text-[11px] tabular-nums", keyMatch.matched === 0 ? "text-warn" : "text-muted-foreground")}>
                        {keyMatch.matched === 0
                          ? "None of the values match — these columns do not line up."
                          : `${keyMatch.matched.toLocaleString()} of ${keyMatch.leftKeys.toLocaleString()} values in ${primary.label} are found in ${questionTarget.label}.`}
                      </p>
                    )}
                    {(ownRows.isError || targetRows.isError) && (
                      <p className="text-[11px] text-fg-subtle">
                        One of the datasets did not run, so the match could not be checked. You can still combine them.
                      </p>
                    )}
                    <div className="flex gap-2">
                      <Button size="sm" disabled={answerPairs.length === 0 || !!busyWith} onClick={answer}>
                        {busyWith && <Loader2 className="animate-spin" />}
                        {question.replacing ? "Save" : "Combine"}
                      </Button>
                      <Button variant="outline" size="sm" onClick={() => setQuestion(null)}>
                        Cancel
                      </Button>
                    </div>
                  </div>
                )}

                {/* columns — a tick is the whole query language */}
                <QueryState
                  isLoading={fieldsQuery.isLoading}
                  isError={fieldsQuery.isError}
                  error={fieldsQuery.error}
                  isEmpty={fields.length === 0}
                  emptyIcon={Table2}
                  emptyTitle="This dataset has no columns yet"
                  emptyText="Open it and run a preview once, so its columns are known."
                  onRetry={() => fieldsQuery.refetch()}
                  className="py-6"
                >
                  <div className="space-y-2.5">
                    {[
                      { id: "own", label: primary.label, items: groups.own },
                      ...joins.map((j) => ({
                        id: j.id,
                        label: byId.get(j.targetDatasetId)?.label ?? "Combined",
                        items: groups.joined.get(j.id) ?? [],
                      })),
                    ]
                      .filter((group) => group.items.length > 0)
                      .map((group) => (
                        <div key={group.id} className="space-y-1.5">
                          <p className="text-[11px] text-fg-subtle">{group.label}</p>
                          <div className="flex flex-wrap gap-1.5">
                            {group.items.map((field) => (
                              <ColumnChip
                                key={field.key}
                                field={field}
                                active={selected.includes(field.key)}
                                disabled={chipDisabled(field)}
                                onToggle={() => toggle(field.key)}
                              />
                            ))}
                          </div>
                        </div>
                      ))}
                  </div>
                </QueryState>

                {/* the two things a reader asks next: how many, and only which */}
                <div className="flex flex-wrap items-center gap-2 border-t border-border pt-3">
                  <button
                    type="button"
                    aria-pressed={countRecords}
                    onClick={() => setCountRecords((prev) => !prev)}
                    className={cn(
                      "inline-flex cursor-pointer items-center gap-1 rounded-md border px-2 py-1 text-xs transition-colors duration-200",
                      countRecords
                        ? "border-border-strong bg-elev-3 text-foreground"
                        : "border-border text-fg-subtle hover:text-foreground",
                    )}
                  >
                    <Hash className="size-3" />
                    Count the records
                  </button>
                  {selectedNumbers.length > 0 && (
                    <label className="flex items-center gap-1.5 text-xs text-fg-subtle">
                      Numbers are
                      <Select value={numbersAs} onValueChange={(v) => setNumbersAs((v as SemanticAgg | null) ?? "sum")}>
                        <SelectTrigger className="h-7 w-32 text-xs">
                          <SelectValue>
                            {(value) => NUMBERS_AS.find((n) => n.value === value)?.label ?? null}
                          </SelectValue>
                        </SelectTrigger>
                        <SelectContent>
                          {NUMBERS_AS.map((n) => (
                            <SelectItem key={n.value} value={n.value}>
                              {n.label}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </label>
                  )}
                  <Button
                    variant="ghost"
                    size="sm"
                    disabled={filterable.length === 0}
                    onClick={() => setFilters((prev) => [...prev, { field: "", operator: "equals", value: "" }])}
                  >
                    <Plus />
                    Only rows where…
                  </Button>
                </div>

                {filters.map((row, index) => {
                  const op = FILTER_OPS.find((o) => o.value === row.operator);
                  const set = (patch: Partial<FilterRow>) =>
                    setFilters((prev) => prev.map((r, i) => (i === index ? { ...r, ...patch } : r)));
                  return (
                    <div key={index} className="grid grid-cols-[minmax(0,1fr)_9rem_minmax(0,1fr)_auto] items-center gap-2">
                      <Select
                        value={row.field || NONE}
                        onValueChange={(v) => set({ field: v === NONE || v === null ? "" : v, value: "" })}
                      >
                        <SelectTrigger className="h-8 w-full text-xs">
                          <SelectValue placeholder="Column">
                            {(value) => (value === NONE ? null : (byKey.get(String(value))?.label ?? null))}
                          </SelectValue>
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value={NONE}>— pick a column —</SelectItem>
                          {filterable.map((field) => (
                            <SelectItem key={field.key} value={field.key}>
                              {field.label}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                      <Select
                        value={row.operator}
                        onValueChange={(v) => set({ operator: (v as FilterOperator | null) ?? "equals" })}
                      >
                        <SelectTrigger className="h-8 w-full text-xs">
                          <SelectValue>{(value) => FILTER_OPS.find((o) => o.value === value)?.label ?? null}</SelectValue>
                        </SelectTrigger>
                        <SelectContent>
                          {FILTER_OPS.map((o) => (
                            <SelectItem key={o.value} value={o.value}>
                              {o.label}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                      {op?.valueless ? (
                        <span />
                      ) : (
                        <Input
                          value={row.value}
                          onChange={(e) => set({ value: e.target.value })}
                          placeholder="value"
                          className="h-8 text-xs"
                        />
                      )}
                      <Button
                        variant="ghost"
                        size="icon-sm"
                        className="text-fg-subtle hover:text-foreground"
                        aria-label="Remove this condition"
                        onClick={() => setFilters((prev) => prev.filter((_, i) => i !== index))}
                      >
                        <Trash2 />
                      </Button>
                    </div>
                  );
                })}

                {(selectedNumbers.length > 0 || countRecords) && selectedText.length > 0 && (
                  <p className="text-[11px] text-fg-subtle">
                    One row per {selectedText.map((key) => byKey.get(key)?.label ?? key).join(" + ")}
                    {selectedNumbers.length > 0 && `, with the ${numbersWord} of each number`}.
                  </p>
                )}
              </div>

              {/* ── the answer ── */}
              <div className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-lg border border-border bg-card">
                <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-border px-3 py-2">
                  <div className="flex items-center gap-2">
                    {chart ? (
                      <FilterChips
                        className="border-0 p-0 sm:p-0"
                        value={showChart ? "chart" : "table"}
                        onChange={setView}
                        options={[
                          { value: "table", label: "Table" },
                          { value: "chart", label: chart.def.label },
                        ]}
                      />
                    ) : (
                      <span className="text-xs text-foreground">Result</span>
                    )}
                    {running ? (
                      <Loader2 className="size-3.5 animate-spin text-fg-subtle" />
                    ) : (
                      result && (
                        <Meta
                          parts={[
                            `${result.rowCount.toLocaleString()} ${result.rowCount === 1 ? "row" : "rows"}`,
                            `${result.elapsedMs}ms`,
                            ...(result.truncated ? [`first ${ROW_LIMIT.toLocaleString()} shown`] : []),
                          ]}
                        />
                      )
                    )}
                  </div>
                  <div className="flex items-center gap-2">
                    <Button
                      variant="ghost"
                      size="icon-sm"
                      className="text-fg-subtle hover:text-foreground"
                      aria-label="Ask again"
                      title="Ask again"
                      disabled={!query || running}
                      onClick={() => setRefresh((n) => n + 1)}
                    >
                      <RefreshCw />
                    </Button>
                    <Button size="sm" className="cta" disabled={!result || !ranQuery} onClick={() => setSaving(true)}>
                      <LayoutDashboard />
                      Save as panel
                    </Button>
                  </div>
                </div>

                <div className="min-h-0 flex-1 overflow-auto">
                  {refusal ? (
                    <div className="p-3">
                      <Notice tone="error" icon={<AlertTriangle />}>
                        <p className="font-medium">{REFUSAL_TITLES[refusal.code] ?? "That question could not be answered"}</p>
                        <p className="mt-0.5">{refusal.message}</p>
                      </Notice>
                    </div>
                  ) : !query ? (
                    <EmptyState icon={<Table2 />} title="Tick a column to see rows" />
                  ) : !result ? (
                    <div className="flex h-full items-center justify-center text-xs text-fg-subtle">
                      <Loader2 className="mr-2 size-3.5 animate-spin" /> reading rows
                    </div>
                  ) : result.rows.length === 0 ? (
                    <EmptyState
                      icon={<Table2 />}
                      title="No rows"
                      description={filters.length > 0 ? "Nothing matches the conditions above." : "The dataset returned nothing."}
                    />
                  ) : showChart && chart ? (
                    <div className="p-3">
                      <PanelRenderer
                        type={chart.def.type}
                        dataset={chart.dataset}
                        config={chart.def.defaults}
                        xKey={chart.xKey}
                        seriesKeys={chart.seriesKeys}
                        compare="overlay"
                        height={320}
                      />
                    </div>
                  ) : (
                    <table className="w-full border-collapse text-xs">
                      <thead className="sticky top-0 z-10 bg-elev-2">
                        <tr>
                          {result.fields.map((field) => (
                            <th
                              key={field.key}
                              className={cn(
                                "whitespace-nowrap border-b border-border px-3 py-2 font-normal text-fg-subtle",
                                field.kind === "metric" ? "text-right" : "text-left",
                              )}
                            >
                              {header(field.key, field.label)}
                            </th>
                          ))}
                        </tr>
                      </thead>
                      <tbody>
                        {result.rows.map((row, index) => (
                          <tr key={index} className="border-b border-border hover:bg-elev-3">
                            {result.fields.map((field, column) => (
                              <td
                                key={field.key}
                                title={formatCell(row[field.key])}
                                className={cn(
                                  "max-w-72 truncate px-3 py-1.5 tabular-nums",
                                  field.kind === "metric" ? "text-right" : "text-left",
                                  column === 0 ? "text-foreground" : "text-muted-foreground",
                                )}
                              >
                                {formatCell(row[field.key])}
                              </td>
                            ))}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  )}
                </div>
              </div>
            </>
          )}
        </section>
      </div>

      {result && ranQuery && (
        <SaveAsPanelDialog
          open={saving}
          onOpenChange={setSaving}
          query={ranQuery}
          result={result}
          fields={byKey}
          datasetLabel={primary?.label}
        />
      )}

      <Dialog open={!!removing} onOpenChange={(next) => !next && setRemoving(null)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>
              Undo the combine with {removing ? (byId.get(removing.targetDatasetId)?.label ?? "this dataset") : ""}?
            </DialogTitle>
            <DialogDescription>
              Its {removing ? (groups.joined.get(removing.id)?.length ?? 0) : 0} columns leave {primary?.label}. A chart or
              dashboard panel already built on one of them will stop drawing. Neither dataset&apos;s data is touched.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" size="sm" onClick={() => setRemoving(null)}>
              Keep it
            </Button>
            <Button variant="destructive" size="sm" disabled={!!busyWith} onClick={separate}>
              {busyWith && <Loader2 className="animate-spin" />}
              Undo combine
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
