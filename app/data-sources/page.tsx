"use client";

import { Fragment, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Plus,
  Database,
  Server,
  Globe,
  Bell,
  Loader2,
  CheckCircle2,
  XCircle,
  Trash2,
  Zap,
  Activity,
  Link2,
  CircleAlert,
  Clock,
  MoreHorizontal,
  Pencil,
  Search,
  GitBranch,
  ListTodo,
  Puzzle,
} from "lucide-react";
import { cn } from "@/lib/utils";
import {
  EmptyState,
  HealthStrip,
  IconTile,
  LedgerCard,
  LedgerClear,
  LedgerFilters,
  LedgerSearch,
  Panel,
  SortHead,
  StatusDot,
  StatusMix,
  StatusPill,
  TwoLine,
  FocusRow,
  ledgerRow,
  statusTone,
  useSort,
  type Status,
  confirmAction,
} from "@/components/ops";
import { QueryState } from "@/components/api/QueryState";
import { ExplainWithAssistant } from "@/components/assistant/ExplainWithAssistant";
import { QueryHelpButton } from "@/components/query-help/QueryHelpButton";
import { toast } from "@/components/api/toast";
import {
  useDataSources,
  useDeleteDataSource,
  useTestDataSource,
} from "@/hooks/api/useDataSources";
import { useDatasets } from "@/hooks/api/useDatasets";
import { useMembers } from "@/hooks/api/useWorkspaces";
import { useAuthStore } from "@/lib/auth-store";
import { useLayoutStore } from "@/lib/store";
import { relativeTime } from "@/lib/infra-format";
import type { Source } from "@/lib/api/endpoints/data-sources";
import type { Dataset } from "@/lib/api/endpoints/datasets";
import type { ConnectorType, SourceStatus } from "@/lib/api/types";
import { isApiError } from "@/lib/api";

// Colour means state only (STYLING.md §1) — the connector type is told by
// its icon and name, not by a hue.
const TYPE_ICON: Partial<Record<ConnectorType, React.ElementType>> = {
  elasticsearch: Database,
  postgresql: Server,
  mysql: Server,
  mariadb: Server,
  cockroachdb: Server,
  timescaledb: Server,
  mssql: Server,
  oracle: Server,
  firebird: Server,
  sql_account: Server,
  mongodb: Database,
  bearer: Globe,
  telegram: Bell,
};

const CATEGORY: Record<string, { label: string; icon: React.ElementType; order: number }> = {
  data: { label: "Databases", icon: Database, order: 0 },
  notification: { label: "Notifications", icon: Bell, order: 1 },
  tracker: { label: "Trackers", icon: ListTodo, order: 2 },
  git: { label: "Git", icon: GitBranch, order: 3 },
  integration: { label: "Integrations", icon: Puzzle, order: 4 },
};
const categoryOf = (c: string) => CATEGORY[c] ?? { label: c || "Other", icon: Globe, order: 9 };

/** A check older than this is stale: the stored status may no longer be true. */
const STALE_MS = 24 * 60 * 60 * 1000;

const isStale = (s: Source) =>
  s.lastCheckedAt == null || Date.now() - new Date(s.lastCheckedAt).getTime() > STALE_MS;

/** Worst first: failing, untested, stale, healthy. */
function rank(s: Source): number {
  if (s.status === "error") return 0;
  if (s.status === "unknown") return 1;
  return isStale(s) ? 2 : 3;
}

const STATUS_LABEL: Record<SourceStatus, string> = {
  connected: "healthy",
  error: "failing",
  unknown: "untested",
};

/** Human-readable endpoint pulled from the source config. */
function endpointOf(source: Source): string {
  const c = source.config ?? {};
  const s = (k: string) => (c[k] == null ? "" : String(c[k]));
  switch (source.type) {
    case "elasticsearch":
      return s("url");
    case "postgresql":
    case "mysql":
    case "mariadb":
    case "cockroachdb":
    case "timescaledb":
    case "mssql":
      return [s("host"), s("port")].filter(Boolean).join(":") + (s("database") ? `/${s("database")}` : "");
    case "oracle":
      return [s("host"), s("port")].filter(Boolean).join(":") + (s("serviceName") ? `/${s("serviceName")}` : "");
    // the database is a file path on the server; its name is the part worth showing
    case "firebird":
    case "sql_account":
      return [s("host"), s("port")].filter(Boolean).join(":") + (s("database") ? ` · ${s("database").split(/[\\/]/).pop()}` : "");
    // the host may be blank (derived from the project ref) or a pooler in another region
    case "supabase":
      return s("host") ? [s("host"), s("port")].filter(Boolean).join(":") : s("projectUrl");
    case "mongodb":
      return s("uri") || s("host") || s("database");
    case "bearer":
      return s("baseUrl");
    case "telegram":
      return s("chatId") ? `chat ${s("chatId")}` : "telegram bot";
    default:
      return source.slug;
  }
}

/** The connector a dataset reads through, if any — a connection, or a Drive connector. */
function datasetSourceId(d: Dataset): string | undefined {
  if (d.source?.kind === "connection") return d.source.sourceId;
  if (d.source?.kind === "google_drive") return d.source.connectorId;
  return d.sourceId;
}

const initials = (name: string) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]!.toUpperCase())
    .join("");

// ─── Actions ─────────────────────────────────────────────────────────────────

function useSourceActions(source: Source) {
  const test = useTestDataSource();
  const del = useDeleteDataSource();
  const [result, setResult] = useState<"ok" | "fail" | null>(null);

  const runTest = async () => {
    setResult(null);
    try {
      const res = await test.mutateAsync(source.id);
      setResult(res.ok ? "ok" : "fail");
      if (res.ok) toast.success(`${source.name} is reachable.`);
      else toast.error(res.message ?? "Connection failed.", source.name);
    } catch (err) {
      setResult("fail");
      toast.error(isApiError(err) ? err.message : "Test failed.", source.name);
    }
  };

  const remove = async () => {
    if (
      !(await confirmAction({
        title: `Delete data source "${source.name}"?`,
        description: "The connection and its stored credentials are removed. This cannot be undone.",
        confirmLabel: "Delete data source",
        tone: "danger",
        typed: source.name,
      }))
    )
      return false;
    try {
      await del.mutateAsync(source.id);
      toast.success(`Deleted ${source.name}.`);
      return true;
    } catch (err) {
      toast.error(isApiError(err) ? err.message : "Delete failed.", source.name);
      return false;
    }
  };

  return { runTest, testing: test.isPending, result, remove, removing: del.isPending };
}

function TestIcon({ testing, result }: { testing: boolean; result: "ok" | "fail" | null }) {
  if (testing) return <Loader2 className="size-3.5 animate-spin" />;
  if (result === "ok") return <CheckCircle2 className="size-3.5 text-ok" />;
  if (result === "fail") return <XCircle className="size-3.5 text-error" />;
  return <Zap className="size-3.5" />;
}

// ─── Detail (right panel) ────────────────────────────────────────────────────

function SourceDetail({ source, datasets, owner }: { source: Source; datasets: Dataset[]; owner?: string }) {
  const router = useRouter();
  const closeRightPanel = useLayoutStore((s) => s.closeRightPanel);
  const { runTest, testing, result, remove, removing } = useSourceActions(source);
  const Icon = TYPE_ICON[source.type] ?? Globe;

  return (
    <div className="space-y-4 p-4 text-sm">
      <div className="flex items-center gap-3">
        <IconTile status={source.status === "error" ? "error" : undefined}>
          <Icon />
        </IconTile>
        <TwoLine primary={source.name} secondary={<span className="capitalize">{source.type}</span>} />
      </div>

      <div className="flex items-center gap-2">
        <StatusPill status={statusTone(source.status)}>{STATUS_LABEL[source.status]}</StatusPill>
        <span className="text-xs tabular-nums text-muted-foreground">checked {relativeTime(source.lastCheckedAt)}</span>
      </div>

      {source.statusMessage && source.status !== "connected" && (
        <p className="rounded-md border border-error/15 bg-error/10 px-2.5 py-2 text-xs text-error">
          {source.statusMessage}
        </p>
      )}

      <dl className="space-y-2 text-xs">
        <div>
          <dt className="text-muted-foreground">Endpoint</dt>
          <dd className="mt-0.5 break-all rounded-md border border-border bg-elev-2 px-2 py-1.5 tabular-nums text-foreground">
            {endpointOf(source) || "—"}
          </dd>
        </div>
        <div className="flex justify-between gap-2">
          <dt className="text-muted-foreground">Owner</dt>
          <dd className="text-foreground">{owner ?? "—"}</dd>
        </div>
        <div className="flex justify-between gap-2">
          <dt className="text-muted-foreground">Created</dt>
          <dd className="tabular-nums text-foreground">{relativeTime(source.createdAt)}</dd>
        </div>
      </dl>

      <div>
        <p className="mb-1.5 text-xs text-muted-foreground">Datasets ({datasets.length})</p>
        {datasets.length === 0 ? (
          <p className="text-xs text-fg-subtle">No dataset reads through this source yet.</p>
        ) : (
          <ul className="space-y-1">
            {datasets.map((d) => (
              <li key={d.id}>
                <button
                  type="button"
                  onClick={() => router.push(`/datasets/${d.id}`)}
                  className="flex w-full items-center justify-between gap-2 rounded-md px-2 py-1.5 text-left text-xs hover:bg-muted/40"
                >
                  <span className="truncate text-foreground">{d.label}</span>
                  <span className="shrink-0 tabular-nums text-muted-foreground">{d.fields.length} fields</span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>

      <div className="flex flex-wrap gap-2">
        <Button variant="outline" size="sm" onClick={runTest} disabled={testing}>
          <TestIcon testing={testing} result={result} />
          Test
        </Button>
        <Button variant="outline" size="sm" onClick={() => router.push("/settings")}>
          <Pencil className="size-3.5" />
          Edit
        </Button>
        <ExplainWithAssistant
          variant="outline"
          label="Explain"
          scope={{ kind: "datasource", id: source.id, label: source.name }}
          seed={source.status === "connected" ? undefined : "Why is this connector failing?"}
        />
        <Button
          variant="ghost"
          size="sm"
          className="text-fg-subtle hover:text-error"
          disabled={removing}
          onClick={async () => {
            if (await remove()) closeRightPanel();
          }}
        >
          <Trash2 className="size-3.5" />
          Delete
        </Button>
      </div>
    </div>
  );
}

// ─── Table row ───────────────────────────────────────────────────────────────

function SourceRow({
  source,
  datasets,
  owner,
  onOpen,
}: {
  source: Source;
  datasets: Dataset[];
  owner?: string;
  onOpen: () => void;
}) {
  const router = useRouter();
  const { runTest, testing, result, remove, removing } = useSourceActions(source);
  const Icon = TYPE_ICON[source.type] ?? Globe;
  const tone = statusTone(source.status);
  const stale = source.status === "connected" && isStale(source);

  return (
    <tr
      className={cn(ledgerRow, "cursor-pointer")}
      onClick={onOpen}
      onKeyDown={(e) => e.key === "Enter" && onOpen()}
      tabIndex={0}
    >
      <td>
        <div className="flex min-w-0 items-center gap-3">
          <IconTile status={source.status === "error" ? "error" : undefined}>
            <Icon />
          </IconTile>
          <TwoLine
            className="max-w-[300px]"
            primary={source.name}
            secondary={
              <>
                <span className="capitalize">{source.type}</span>
                <span className="mx-1.5 text-fg-subtle">•</span>
                <span className="tabular-nums">{endpointOf(source) || "—"}</span>
              </>
            }
          />
        </div>
      </td>
      <td>
        <StatusPill status={tone} className="w-[74px] justify-center">
          {STATUS_LABEL[source.status]}
        </StatusPill>
      </td>
      <td className="max-w-[220px]">
        {datasets.length === 0 ? (
          <span className="text-xs text-fg-subtle">—</span>
        ) : (
          <span className="flex min-w-0 items-center gap-1.5 text-[13px]">
            <span className="truncate text-foreground">{datasets[0]!.label}</span>
            {datasets.length > 1 && (
              <span className="shrink-0 rounded-sm bg-elev-2 px-1 text-[11px] tabular-nums text-muted-foreground">
                +{datasets.length - 1}
              </span>
            )}
          </span>
        )}
      </td>
      <td className="text-[13px] tabular-nums text-foreground">{datasets.length}</td>
      <td>
        <span className="inline-flex items-center gap-2 whitespace-nowrap text-[13px] tabular-nums text-foreground">
          <StatusDot status={source.status === "error" ? "error" : stale || source.status === "unknown" ? "warn" : "ok"} />
          {source.status === "error" ? (
            <span className="text-error">Failed {relativeTime(source.lastCheckedAt)}</span>
          ) : (
            relativeTime(source.lastCheckedAt)
          )}
        </span>
      </td>
      <td>
        {owner ? (
          <span className="inline-flex items-center gap-2 text-[13px] text-foreground">
            <span className="flex size-6 shrink-0 items-center justify-center rounded-full border border-border bg-elev-2 text-[10px] font-medium text-muted-foreground">
              {initials(owner)}
            </span>
            <span className="truncate">{owner}</span>
          </span>
        ) : (
          <span className="text-xs text-fg-subtle">—</span>
        )}
      </td>
      <td className="!pl-0 text-right" onClick={(e) => e.stopPropagation()} onKeyDown={(e) => e.stopPropagation()}>
        <div className="inline-flex items-center gap-0.5">
          <Button variant="ghost" size="icon" className="size-7" onClick={runTest} disabled={testing} title="Test connection">
            <TestIcon testing={testing} result={result} />
          </Button>
          {/* PLAN_9 N7 — most useful on a connector that is failing: the drawer reads
              its status and config (never its credentials) before answering */}
          <ExplainWithAssistant
            iconOnly
            variant="ghost"
            label="Ask the assistant about this connector"
            scope={{ kind: "datasource", id: source.id, label: source.name }}
            seed={source.status === "connected" ? undefined : "Why is this connector failing?"}
          />
          {/* How this kind of source is asked — nothing for a connector that takes no query. */}
          <QueryHelpButton type={source.type} context="dataset" iconOnly />
          <DropdownMenu>
            <DropdownMenuTrigger
              render={<Button variant="ghost" size="icon" className="size-7" aria-label="More actions" />}
            >
              <MoreHorizontal className="size-4" />
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-40">
              <DropdownMenuItem onClick={onOpen}>
                <Search className="size-3.5" />
                Details
              </DropdownMenuItem>
              <DropdownMenuItem onClick={() => router.push("/settings")}>
                <Pencil className="size-3.5" />
                Edit
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem variant="destructive" disabled={removing} onClick={() => void remove()}>
                <Trash2 className="size-3.5" />
                Delete
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </td>
    </tr>
  );
}

// ─── Page ────────────────────────────────────────────────────────────────────

type StatusFilter = "all" | SourceStatus;

export default function DataSourcesPage() {
  const router = useRouter();
  const setRightPanel = useLayoutStore((s) => s.setRightPanel);
  const workspaceId = useAuthStore((st) => st.activeWorkspaceId) ?? "";

  const query = useDataSources({ limit: 200 });
  const datasetsQ = useDatasets({ limit: 200 });
  const membersQ = useMembers(workspaceId);
  const test = useTestDataSource();

  const sources = useMemo(() => query.data?.items ?? [], [query.data]);
  const allDatasets = useMemo(() => datasetsQ.data?.items ?? [], [datasetsQ.data]);

  const bySource = useMemo(() => {
    const m = new Map<string, Dataset[]>();
    for (const d of allDatasets) {
      const id = datasetSourceId(d);
      if (!id) continue;
      m.set(id, [...(m.get(id) ?? []), d]);
    }
    return m;
  }, [allDatasets]);
  const datasetsOf = (s: Source) => bySource.get(s.id) ?? [];

  const ownerName = useMemo(() => {
    const m = new Map<string, string>();
    for (const mem of membersQ.data?.items ?? []) m.set(mem.userId, mem.name || mem.email);
    return m;
  }, [membersQ.data]);

  const [statusFilter, setStatusFilter] = useState<StatusFilter>("all");
  const [categoryFilter, setCategoryFilter] = useState("all");
  const [search, setSearch] = useState("");
  const [testingAll, setTestingAll] = useState(false);

  const counts = useMemo(() => {
    const acc = { total: sources.length, connected: 0, error: 0, unknown: 0, stale: 0 };
    for (const s of sources) {
      acc[s.status] += 1;
      if (s.status === "connected" && isStale(s)) acc.stale += 1;
    }
    return acc;
  }, [sources]);

  const categories = useMemo(() => {
    const m = new Map<string, Source[]>();
    for (const s of sources) m.set(s.category, [...(m.get(s.category) ?? []), s]);
    return [...m.entries()].sort((a, b) => categoryOf(a[0]).order - categoryOf(b[0]).order);
  }, [sources]);

  // Only a data connector can back a dataset; a Telegram bot being "unlinked" is not news.
  const dataSources = sources.filter((s) => s.category === "data");
  const linked = dataSources.filter((s) => (bySource.get(s.id)?.length ?? 0) > 0).length;
  const linkedDatasets = allDatasets.filter((d) => {
    const id = datasetSourceId(d);
    return id != null && sources.some((s) => s.id === id);
  }).length;

  const attention = useMemo(
    () => sources.filter((s) => rank(s) < 3).sort((a, b) => rank(a) - rank(b) || a.name.localeCompare(b.name)),
    [sources],
  );

  const q = search.trim().toLowerCase();
  const filtered = sources.filter(
    (s) =>
      (statusFilter === "all" || s.status === statusFilter) &&
      (categoryFilter === "all" || s.category === categoryFilter) &&
      (!q || s.name.toLowerCase().includes(q) || s.type.includes(q) || endpointOf(s).toLowerCase().includes(q)),
  );
  const narrowed = statusFilter !== "all" || categoryFilter !== "all" || q !== "";
  const clear = () => {
    setStatusFilter("all");
    setCategoryFilter("all");
    setSearch("");
  };

  // `filtered` is a new array every render, so useSort re-sorts with these each time.
  const accessors = {
    name: (r: Source) => r.name.toLowerCase(),
    status: (r: Source) => rank(r),
    checked: (r: Source) => (r.lastCheckedAt ? new Date(r.lastCheckedAt).getTime() : null),
    datasets: (r: Source) => bySource.get(r.id)?.length ?? 0,
    owner: (r: Source) => ownerName.get(r.createdBy) ?? null,
  };
  const { sorted, sort, toggle } = useSort(filtered, accessors, { key: "status", dir: "asc" });
  const groups = useMemo(() => {
    const m = new Map<string, Source[]>();
    for (const s of sorted) m.set(s.category, [...(m.get(s.category) ?? []), s]);
    return [...m.entries()].sort((a, b) => categoryOf(a[0]).order - categoryOf(b[0]).order);
  }, [sorted]);

  const open = (s: Source) =>
    setRightPanel(
      s.name,
      <SourceDetail source={s} datasets={datasetsOf(s)} owner={ownerName.get(s.createdBy)} />,
    );

  const testAll = async () => {
    setTestingAll(true);
    const results = await Promise.allSettled(sources.map((s) => test.mutateAsync(s.id)));
    setTestingAll(false);
    const ok = results.filter((r) => r.status === "fulfilled" && r.value.ok).length;
    if (ok === sources.length) toast.success(`All ${ok} sources are reachable.`);
    else toast.error(`${sources.length - ok} of ${sources.length} sources failed their check.`);
  };

  const loading = query.isLoading;
  const n = (v: number) => (loading ? "…" : v);
  const healthTone = counts.error > 0 ? "error" : counts.unknown > 0 ? "warn" : counts.total > 0 ? "ok" : "neutral";

  return (
    <div className="@container w-full space-y-5 p-3 sm:p-4">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Sources</h1>
          <p className="mt-1 text-[13px] text-muted-foreground">
            Every connection the platform reads from or delivers to — its health, and what is built on it.
          </p>
        </div>
        {/* The one brand CTA on this screen. */}
        <Button size="sm" className="cta" onClick={() => router.push("/settings")}>
          <Plus className="size-3.5" />
          New source
        </Button>
      </div>

      <HealthStrip
        title="Source health"
        cells={[
          {
            icon: <Activity />,
            label: "Healthy",
            value: n(counts.connected),
            unit: `/ ${counts.total}`,
            tone: healthTone,
            chip: counts.error > 0 ? `${counts.error} failing` : counts.total > 0 ? "all reachable" : null,
            note: `${counts.unknown} untested`,
          },
          {
            icon: <Link2 />,
            label: "Linked datasets",
            value: n(linked),
            unit: `/ ${dataSources.length}`,
            tone: "neutral",
            chip: dataSources.length - linked > 0 ? `${dataSources.length - linked} unlinked` : null,
            chipTone: "neutral",
            note: `${linkedDatasets} ${linkedDatasets === 1 ? "dataset" : "datasets"} built on them`,
          },
          {
            icon: <CircleAlert />,
            label: "Failing",
            value: n(counts.error),
            tone: counts.error > 0 ? "error" : "neutral",
            note: attention[0]?.status === "error" ? `worst: ${attention[0].name}` : "nothing failing",
          },
          {
            icon: <Clock />,
            label: "Stale checks",
            value: n(counts.stale),
            tone: counts.stale > 0 ? "warn" : "neutral",
            note: "healthy, but not tested in 24h",
          },
        ]}
        sentence={
          counts.total === 0
            ? "No sources yet — add one to start querying."
            : `${counts.connected} of ${counts.total} sources answered their last check.`
        }
        action={
          counts.total > 0 && (
            <Button variant="outline" size="sm" className="h-7" onClick={testAll} disabled={testingAll}>
              {testingAll ? <Loader2 className="size-3.5 animate-spin" /> : <Zap className="size-3.5" />}
              Test all
            </Button>
          )
        }
      />

      {sources.length > 0 && (
        <div className="grid gap-4 lg:grid-cols-[1.5fr_1fr]">
          <Panel
            title="Needs attention"
            meta={
              <span className="text-xs tabular-nums text-muted-foreground">
                {attention.length} {attention.length === 1 ? "item" : "items"}, worst first
              </span>
            }
          >
            {attention.length === 0 ? (
              <p className="flex items-center gap-2 py-1 text-[13px] text-muted-foreground">
                <CheckCircle2 className="size-4 text-ok" />
                Every source answered a check in the last 24 hours.
              </p>
            ) : (
              <div className="-m-2 max-h-[220px] overflow-y-auto">
                {attention.map((s) => {
                  const r = rank(s);
                  const status: Status = r === 0 ? "error" : "warn";
                  return (
                    <FocusRow
                      key={s.id}
                      status={status}
                      name={s.name}
                      secondary={
                        r === 0
                          ? (s.statusMessage ?? `failed ${relativeTime(s.lastCheckedAt)}`)
                          : r === 1
                            ? "never tested"
                            : `checked ${relativeTime(s.lastCheckedAt)}`
                      }
                      chip={r === 0 ? "failing" : r === 1 ? "untested" : "stale"}
                      onSelect={() => open(s)}
                    />
                  );
                })}
              </div>
            )}
          </Panel>

          <Panel
            title="By category"
            meta={<span className="text-xs tabular-nums text-muted-foreground">{categories.length} kinds</span>}
          >
            <div className="space-y-4">
              {categories.map(([cat, list]) => {
                const c = categoryOf(cat);
                const CatIcon = c.icon;
                const err = list.filter((s) => s.status === "error").length;
                const unk = list.filter((s) => s.status === "unknown").length;
                return (
                  <div key={cat}>
                    <div className="mb-1.5 flex items-center justify-between text-[13px]">
                      <span className="inline-flex items-center gap-2 text-foreground">
                        <CatIcon className="size-3.5 text-muted-foreground" />
                        {c.label}
                      </span>
                      <span className="tabular-nums text-muted-foreground">{list.length}</span>
                    </div>
                    <StatusMix
                      segments={[
                        { status: "ok", label: "healthy", value: list.length - err - unk },
                        { status: "error", label: "failing", value: err },
                        { status: "neutral", label: "untested", value: unk },
                      ]}
                    />
                  </div>
                );
              })}
            </div>
          </Panel>
        </div>
      )}

      <LedgerCard
        title="All sources"
        description={
          filtered.length === sources.length
            ? `${sources.length} sources · ${counts.error + counts.unknown} unhealthy · grouped by category, worst first`
            : `${filtered.length} of ${sources.length} shown`
        }
        toolbar={
          <>
            <LedgerFilters
              facets={[
                {
                  label: "Status",
                  value: statusFilter,
                  onChange: (v) => setStatusFilter(v as StatusFilter),
                  options: [
                    { value: "all", label: "All", count: counts.total },
                    { value: "connected", label: "Healthy", count: counts.connected },
                    { value: "error", label: "Failing", count: counts.error },
                    { value: "unknown", label: "Untested", count: counts.unknown },
                  ],
                },
                {
                  label: "Category",
                  value: categoryFilter,
                  onChange: setCategoryFilter,
                  options: [
                    { value: "all", label: "All", count: counts.total },
                    ...categories.map(([cat, list]) => ({
                      value: cat,
                      label: categoryOf(cat).label,
                      count: list.length,
                    })),
                  ],
                },
              ]}
            />
            <LedgerSearch field="Source" value={search} onChange={setSearch} />
            <LedgerClear onClick={clear} disabled={!narrowed} />
          </>
        }
      >
        <QueryState
          isLoading={query.isLoading}
          isError={query.isError}
          error={query.error}
          isEmpty={sources.length === 0}
          emptyIcon={Database}
          emptyTitle="No data sources yet"
          emptyText="Connect a database, search cluster, or API to get started."
          onRetry={() => query.refetch()}
          className="p-4"
        >
          {filtered.length === 0 ? (
            <div className="p-4">
              <EmptyState
                icon={<Database />}
                title="No sources match your filters"
                description="Try adjusting the search or filter criteria."
              />
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[1000px] text-sm">
                <thead>
                  <tr>
                    <SortHead label="Source" sortKey="name" sort={sort} onSort={toggle} className="w-[30%]" />
                    <SortHead label="Status" sortKey="status" sort={sort} onSort={toggle} />
                    <SortHead label="Datasets" />
                    <SortHead label="Linked" sortKey="datasets" sort={sort} onSort={toggle} />
                    <SortHead label="Last check" sortKey="checked" sort={sort} onSort={toggle} />
                    <SortHead label="Owner" sortKey="owner" sort={sort} onSort={toggle} />
                    <th className="w-[140px] border-b border-border" aria-label="Actions" />
                  </tr>
                </thead>
                <tbody>
                  {groups.map(([cat, list]) => (
                    <Fragment key={cat}>
                      <tr className="border-b border-border bg-muted/30">
                        <td colSpan={7} className="px-4 py-1.5 text-xs text-muted-foreground">
                          <span className="font-medium text-foreground">{categoryOf(cat).label}</span>
                          <span className="ml-2 tabular-nums">{list.length}</span>
                        </td>
                      </tr>
                      {list.map((s) => (
                        <SourceRow
                          key={s.id}
                          source={s}
                          datasets={datasetsOf(s)}
                          owner={ownerName.get(s.createdBy)}
                          onOpen={() => open(s)}
                        />
                      ))}
                    </Fragment>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </QueryState>
      </LedgerCard>
    </div>
  );
}
