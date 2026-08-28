"use client";

import { Suspense, useMemo, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { useQuery } from "@tanstack/react-query";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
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
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { QueryState } from "@/components/api/QueryState";
import { ChartRenderer } from "@/components/viz/ChartRenderer";
import { toast } from "@/components/api/toast";
import { api, isApiError } from "@/lib/api";
import {
  useDashboards,
  useDashboard,
  useCreateDashboard,
  useUpdateDashboard,
  useDeleteDashboard,
  useShareDashboard,
  useVisualization,
  useVisualizations,
} from "@/hooks/api";
import { toVizDataset } from "@/lib/viz-adapt";
import type { Dashboard, Panel } from "@/lib/api/endpoints/dashboards";
import type { RelativeRangeValue } from "@/lib/api/types";
import type { ChartType, CompareMode, GraphMapping } from "@/lib/viz-types";
import {
  ArrowLeft,
  Copy,
  LayoutDashboard,
  Loader2,
  MoreVertical,
  Pencil,
  Plus,
  RefreshCw,
  Share2,
  Trash2,
} from "lucide-react";

// ── Config narrowing ─────────────────────────────────────────────────────────

const CHART_TYPES: ChartType[] = [
  "line", "area", "bar", "stacked-bar", "pie", "donut", "scatter",
  "radar", "radial", "treemap", "funnel", "heatmap", "graph",
];
const COMPARE_MODES: CompareMode[] = ["overlay", "side-by-side", "normalized"];

interface PanelChartConfig {
  type: ChartType;
  xKey: string;
  seriesKeys: string[];
  compare: CompareMode;
  graph?: GraphMapping;
}

function asChartType(v: unknown): ChartType {
  return typeof v === "string" && (CHART_TYPES as string[]).includes(v) ? (v as ChartType) : "bar";
}
function asCompare(v: unknown): CompareMode {
  return typeof v === "string" && (COMPARE_MODES as string[]).includes(v) ? (v as CompareMode) : "overlay";
}
function asStringArray(v: unknown): string[] {
  return Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : [];
}
function asGraph(v: unknown): GraphMapping | undefined {
  if (!v || typeof v !== "object") return undefined;
  const o = v as Record<string, unknown>;
  if (typeof o.sourceKey === "string" && typeof o.targetKey === "string") {
    return {
      sourceKey: o.sourceKey,
      targetKey: o.targetKey,
      labelKey: typeof o.labelKey === "string" ? o.labelKey : undefined,
      valueKey: typeof o.valueKey === "string" ? o.valueKey : undefined,
    };
  }
  return undefined;
}

const RANGE_LABEL: Record<RelativeRangeValue, string> = {
  "15m": "Last 15 minutes",
  "1h": "Last 1 hour",
  "6h": "Last 6 hours",
  "24h": "Last 24 hours",
  "7d": "Last 7 days",
};

function timeRangeLabel(d: Dashboard): string {
  if (d.timeRange.type === "relative") return RANGE_LABEL[d.timeRange.value] ?? d.timeRange.value;
  return `${d.timeRange.from} → ${d.timeRange.to}`;
}

// ── Individual panel (own data query, own config) ────────────────────────────

function DashboardPanel({
  dashId,
  panel,
  onRemove,
}: {
  dashId: string;
  panel: Panel;
  onRemove: (panelId: string) => void;
}) {
  const dataQuery = useQuery({
    queryKey: ["panel-data", dashId, panel.id],
    queryFn: () => api.dashboards.panelData(dashId, panel.id),
  });
  const vizQuery = useVisualization(panel.vizId ?? "");

  const dataset = useMemo(
    () =>
      dataQuery.data
        ? toVizDataset(
            { id: panel.id, label: panel.title ?? "", sourceId: "", query: "" },
            dataQuery.data,
          )
        : undefined,
    [dataQuery.data, panel.id, panel.title],
  );

  const config: PanelChartConfig = useMemo(() => {
    let cfg: PanelChartConfig;
    if (panel.vizId && vizQuery.data) {
      const v = vizQuery.data;
      cfg = {
        type: v.type,
        xKey: v.xKey,
        seriesKeys: v.seriesKeys,
        compare: v.compare,
        graph: v.graph ?? undefined,
      };
    } else {
      const inline = panel.inline;
      cfg = {
        type: asChartType(inline?.type),
        xKey: typeof inline?.xKey === "string" ? inline.xKey : "",
        seriesKeys: asStringArray(inline?.seriesKeys),
        compare: asCompare(inline?.compare),
        graph: asGraph(inline?.graph),
      };
    }
    // Fill missing axes from the live dataset so sparse panels still render.
    if (dataset) {
      if (!cfg.xKey) {
        const dim = dataset.fields.find((f) => f.kind === "dimension");
        cfg.xKey = dim?.key ?? dataset.fields[0]?.key ?? "";
      }
      if (cfg.seriesKeys.length === 0) {
        cfg.seriesKeys = dataset.fields.filter((f) => f.kind === "metric").map((f) => f.key);
      }
    }
    return cfg;
  }, [panel.vizId, panel.inline, vizQuery.data, dataset]);

  const span = Math.min(Math.max(panel.layout.w, 1), 12);
  const chartHeight = Math.max(panel.layout.h * 26, 200);
  const loading = dataQuery.isLoading || (!!panel.vizId && vizQuery.isLoading);
  const failed = dataQuery.isError || (!!panel.vizId && vizQuery.isError);

  return (
    <div style={{ gridColumn: `span ${span}` }} className="min-w-0">
      <Card className="h-full">
        <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
          <CardTitle className="truncate text-sm font-medium">
            {panel.title || vizQuery.data?.name || "Untitled panel"}
          </CardTitle>
          <DropdownMenu>
            <DropdownMenuTrigger className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-muted hover:text-foreground outline-none focus-visible:ring-1 focus-visible:ring-ring">
              <MoreVertical className="h-4 w-4" />
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem onClick={() => dataQuery.refetch()}>
                <RefreshCw className="mr-2 h-4 w-4" />
                Refresh
              </DropdownMenuItem>
              <DropdownMenuItem variant="destructive" onClick={() => onRemove(panel.id)}>
                <Trash2 className="mr-2 h-4 w-4" />
                Remove
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </CardHeader>
        <CardContent>
          {loading ? (
            <div
              className="flex items-center justify-center rounded-md bg-muted/50"
              style={{ height: chartHeight }}
            >
              <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
            </div>
          ) : failed || !dataset ? (
            <div
              className="flex items-center justify-center rounded-md bg-muted/50"
              style={{ height: chartHeight }}
            >
              <span className="text-xs text-muted-foreground">panel data unavailable</span>
            </div>
          ) : (
            <ChartRenderer
              type={config.type}
              datasetId=""
              dataset={dataset}
              xKey={config.xKey}
              seriesKeys={config.seriesKeys}
              compare={config.compare}
              graph={config.graph}
              height={chartHeight}
            />
          )}
        </CardContent>
      </Card>
    </div>
  );
}

// ── Add-panel dialog (pick a saved visualization) ────────────────────────────

function AddPanelDialog({
  open,
  onOpenChange,
  onAdd,
  busy,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  onAdd: (vizId: string, title: string) => void;
  busy: boolean;
}) {
  const vizQuery = useVisualizations();
  const items = vizQuery.data?.items ?? [];

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Add panel</DialogTitle>
          <DialogDescription>Pick a saved visualization to place on this dashboard.</DialogDescription>
        </DialogHeader>
        <div className="max-h-80 space-y-2 overflow-y-auto py-1">
          <QueryState
            isLoading={vizQuery.isLoading}
            isError={vizQuery.isError}
            error={vizQuery.error}
            isEmpty={items.length === 0}
            emptyTitle="No visualizations to add"
            emptyText="Create a visualization first, then add it here."
          >
            {items.map((v) => (
              <button
                key={v.id}
                disabled={busy}
                onClick={() => onAdd(v.id, v.name)}
                className="flex w-full items-center justify-between gap-3 rounded-md border border-border px-3 py-2 text-left transition-colors hover:bg-muted disabled:opacity-50"
              >
                <div className="min-w-0">
                  <p className="truncate text-sm font-medium text-foreground">{v.name}</p>
                  {v.description && (
                    <p className="truncate text-xs text-muted-foreground">{v.description}</p>
                  )}
                </div>
                <Badge variant="outline" className="shrink-0 text-xs capitalize">
                  {v.type.replace("-", " ")}
                </Badge>
              </button>
            ))}
          </QueryState>
        </div>
      </DialogContent>
    </Dialog>
  );
}

// ── Dashboard detail (panel grid + builder controls) ─────────────────────────

function DashboardDetail({ id, onBack }: { id: string; onBack: () => void }) {
  const query = useDashboard(id);
  const updateDash = useUpdateDashboard();
  const deleteDash = useDeleteDashboard();
  const shareDash = useShareDashboard();

  const [renameOpen, setRenameOpen] = useState(false);
  const [renameValue, setRenameValue] = useState("");
  const [addOpen, setAddOpen] = useState(false);
  const [shareUrl, setShareUrl] = useState<string | null>(null);

  const dashboard = query.data;
  const panels = useMemo(
    () =>
      [...(dashboard?.panels ?? [])].sort(
        (a, b) => a.layout.y - b.layout.y || a.layout.x - b.layout.x,
      ),
    [dashboard?.panels],
  );

  async function persist(body: Parameters<typeof updateDash.mutateAsync>[0]["body"], msg: string) {
    if (!dashboard) return;
    try {
      await updateDash.mutateAsync({ id: dashboard.id, body });
      toast.success(msg);
    } catch (err) {
      toast.error(isApiError(err) ? err.message : "Failed to update dashboard");
    }
  }

  async function handleRename() {
    const name = renameValue.trim();
    if (!name) return;
    setRenameOpen(false);
    await persist({ name }, "Dashboard renamed");
  }

  async function handleAddPanel(vizId: string, title: string) {
    if (!dashboard) return;
    const maxBottom = dashboard.panels.reduce((m, p) => Math.max(m, p.layout.y + p.layout.h), 0);
    const newPanel: Panel = {
      id: crypto.randomUUID(),
      title,
      vizId,
      layout: { x: 0, y: maxBottom, w: 6, h: 9 },
    };
    setAddOpen(false);
    await persist({ panels: [...dashboard.panels, newPanel] }, "Panel added");
  }

  async function handleRemovePanel(panelId: string) {
    if (!dashboard) return;
    await persist(
      { panels: dashboard.panels.filter((p) => p.id !== panelId) },
      "Panel removed",
    );
  }

  async function handleTimeRange(value: RelativeRangeValue) {
    await persist({ timeRange: { type: "relative", value } }, "Time range updated");
  }

  async function handleDelete() {
    if (!dashboard) return;
    if (!window.confirm(`Delete dashboard "${dashboard.name}"?`)) return;
    try {
      await deleteDash.mutateAsync(dashboard.id);
      toast.success("Dashboard deleted");
      onBack();
    } catch (err) {
      toast.error(isApiError(err) ? err.message : "Failed to delete dashboard");
    }
  }

  async function handleShare(rotate = false) {
    if (!dashboard) return;
    try {
      const res = await shareDash.mutateAsync(dashboard.id);
      setShareUrl(res.url);
      toast.success(rotate ? "Share link rotated" : "Share link created");
    } catch (err) {
      toast.error(isApiError(err) ? err.message : "Failed to create share link");
    }
  }

  function copyShare() {
    if (!shareUrl) return;
    navigator.clipboard?.writeText(shareUrl).then(
      () => toast.success("Link copied to clipboard"),
      () => toast.error("Could not copy link"),
    );
  }

  const relativeValue =
    dashboard?.timeRange.type === "relative" ? dashboard.timeRange.value : undefined;

  return (
    <div className="p-6 space-y-6">
      <QueryState
        isLoading={query.isLoading}
        isError={query.isError}
        error={query.error}
        onRetry={() => query.refetch()}
      >
        {dashboard && (
          <>
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div className="flex flex-col gap-2">
                <Button
                  variant="ghost"
                  size="sm"
                  className="-ml-2 w-fit text-muted-foreground"
                  onClick={onBack}
                >
                  <ArrowLeft className="mr-1 h-4 w-4" />
                  All dashboards
                </Button>
                <h1 className="text-3xl font-bold tracking-tight">{dashboard.name}</h1>
                {dashboard.description && (
                  <p className="text-muted-foreground">{dashboard.description}</p>
                )}
                <div className="flex flex-wrap items-center gap-2">
                  {dashboard.tags.map((t) => (
                    <Badge key={t} variant="outline" className="text-xs">
                      {t}
                    </Badge>
                  ))}
                  {dashboard.shared && (
                    <Badge variant="outline" className="border-emerald-500 text-emerald-500">
                      shared
                    </Badge>
                  )}
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <Select
                  value={relativeValue ?? undefined}
                  onValueChange={(v) => {
                    if (v) void handleTimeRange(v as RelativeRangeValue);
                  }}
                >
                  <SelectTrigger className="w-[170px]">
                    <SelectValue placeholder={timeRangeLabel(dashboard)} />
                  </SelectTrigger>
                  <SelectContent>
                    {(Object.keys(RANGE_LABEL) as RelativeRangeValue[]).map((r) => (
                      <SelectItem key={r} value={r}>
                        {RANGE_LABEL[r]}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <Button variant="outline" onClick={() => handleShare(false)} disabled={shareDash.isPending}>
                  <Share2 className="mr-2 h-4 w-4" />
                  Share
                </Button>
                <Button
                  onClick={() => setAddOpen(true)}
                  disabled={updateDash.isPending}
                >
                  <Plus className="mr-2 h-4 w-4" />
                  Add panel
                </Button>
                <DropdownMenu>
                  <DropdownMenuTrigger className="inline-flex h-9 w-9 items-center justify-center rounded-md border border-border text-muted-foreground transition-colors hover:bg-muted hover:text-foreground outline-none focus-visible:ring-1 focus-visible:ring-ring">
                    <MoreVertical className="h-4 w-4" />
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end">
                    <DropdownMenuItem
                      onClick={() => {
                        setRenameValue(dashboard.name);
                        setRenameOpen(true);
                      }}
                    >
                      <Pencil className="mr-2 h-4 w-4" />
                      Rename
                    </DropdownMenuItem>
                    <DropdownMenuItem variant="destructive" onClick={handleDelete}>
                      <Trash2 className="mr-2 h-4 w-4" />
                      Delete
                    </DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
              </div>
            </div>

            {shareUrl && (
              <Card>
                <CardContent className="flex flex-wrap items-center gap-3 py-4">
                  <Share2 className="h-4 w-4 shrink-0 text-muted-foreground" />
                  <code className="min-w-0 flex-1 truncate rounded bg-muted px-2 py-1 text-xs">
                    {shareUrl}
                  </code>
                  <Button variant="outline" size="sm" onClick={copyShare}>
                    <Copy className="mr-2 h-4 w-4" />
                    Copy
                  </Button>
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => handleShare(true)}
                    disabled={shareDash.isPending}
                  >
                    <RefreshCw className="mr-2 h-4 w-4" />
                    Rotate
                  </Button>
                </CardContent>
              </Card>
            )}

            {panels.length === 0 ? (
              <Card className="flex h-40 flex-col items-center justify-center border-2 border-dashed bg-transparent shadow-none">
                <LayoutDashboard className="mb-2 h-8 w-8 text-muted-foreground" />
                <p className="text-sm font-medium text-muted-foreground">No panels yet</p>
                <Button variant="outline" size="sm" className="mt-3" onClick={() => setAddOpen(true)}>
                  <Plus className="mr-2 h-4 w-4" />
                  Add your first panel
                </Button>
              </Card>
            ) : (
              <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
                {panels.map((panel) => (
                  <DashboardPanel
                    key={panel.id}
                    dashId={dashboard.id}
                    panel={panel}
                    onRemove={handleRemovePanel}
                  />
                ))}
              </div>
            )}
          </>
        )}
      </QueryState>

      <AddPanelDialog
        open={addOpen}
        onOpenChange={setAddOpen}
        onAdd={handleAddPanel}
        busy={updateDash.isPending}
      />

      <Dialog open={renameOpen} onOpenChange={setRenameOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Rename dashboard</DialogTitle>
          </DialogHeader>
          <div className="space-y-2 py-1">
            <Label htmlFor="dash-rename">Name</Label>
            <Input
              id="dash-rename"
              value={renameValue}
              onChange={(e) => setRenameValue(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") void handleRename();
              }}
            />
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setRenameOpen(false)}>
              Cancel
            </Button>
            <Button onClick={handleRename} disabled={!renameValue.trim() || updateDash.isPending}>
              Save
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

// ── Dashboard list ───────────────────────────────────────────────────────────

function DashboardList({ onOpen }: { onOpen: (id: string) => void }) {
  const query = useDashboards();
  const createDash = useCreateDashboard();

  const [createOpen, setCreateOpen] = useState(false);
  const [name, setName] = useState("");

  const items = query.data?.items ?? [];

  async function handleCreate() {
    const trimmed = name.trim();
    if (!trimmed) return;
    try {
      const created = await createDash.mutateAsync({ name: trimmed });
      toast.success("Dashboard created");
      setCreateOpen(false);
      setName("");
      onOpen(created.id);
    } catch (err) {
      toast.error(isApiError(err) ? err.message : "Failed to create dashboard");
    }
  }

  return (
    <div className="p-6 space-y-6">
      <div className="flex items-center justify-between">
        <div className="flex flex-col gap-2">
          <h1 className="text-3xl font-bold tracking-tight">Dashboards</h1>
          <p className="text-muted-foreground">Visualize your data with customizable dashboards.</p>
        </div>
        <Button onClick={() => setCreateOpen(true)}>
          <Plus className="mr-2 h-4 w-4" />
          Create Dashboard
        </Button>
      </div>

      <QueryState
        isLoading={query.isLoading}
        isError={query.isError}
        error={query.error}
        isEmpty={items.length === 0}
        emptyIcon={LayoutDashboard}
        emptyTitle="No dashboards yet"
        emptyText="Create a dashboard to start assembling panels."
        onRetry={() => query.refetch()}
      >
        <div className="grid gap-6 md:grid-cols-2 lg:grid-cols-3">
          {items.map((d) => (
            <button
              key={d.id}
              onClick={() => onOpen(d.id)}
              className="flex flex-col rounded-xl border border-border bg-card p-5 text-left transition-colors hover:bg-muted/50 cursor-pointer"
            >
              <div className="flex items-center gap-2">
                <LayoutDashboard className="h-4 w-4 text-muted-foreground" />
                <span className="truncate font-medium text-foreground">{d.name}</span>
                {d.shared && (
                  <Badge variant="outline" className="ml-auto border-emerald-500 text-emerald-500">
                    shared
                  </Badge>
                )}
              </div>
              {d.description && (
                <p className="mt-2 line-clamp-2 text-sm text-muted-foreground">{d.description}</p>
              )}
              <div className="mt-4 flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                <Badge variant="outline" className="text-xs">
                  {d.panels.length} {d.panels.length === 1 ? "panel" : "panels"}
                </Badge>
                {d.tags.slice(0, 3).map((t) => (
                  <Badge key={t} variant="outline" className="text-xs">
                    {t}
                  </Badge>
                ))}
              </div>
            </button>
          ))}

          <button
            onClick={() => setCreateOpen(true)}
            className="flex min-h-40 flex-col items-center justify-center rounded-xl border-2 border-dashed border-border bg-transparent text-muted-foreground transition-colors hover:bg-muted/50 cursor-pointer"
          >
            <Plus className="mb-2 h-8 w-8" />
            <p className="text-sm font-medium">New dashboard</p>
          </button>
        </div>
      </QueryState>

      <Dialog open={createOpen} onOpenChange={setCreateOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Create dashboard</DialogTitle>
            <DialogDescription>Give your dashboard a name to get started.</DialogDescription>
          </DialogHeader>
          <div className="space-y-2 py-1">
            <Label htmlFor="dash-name">Name</Label>
            <Input
              id="dash-name"
              placeholder="e.g. Production Overview"
              value={name}
              onChange={(e) => setName(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") void handleCreate();
              }}
            />
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setCreateOpen(false)}>
              Cancel
            </Button>
            <Button onClick={handleCreate} disabled={!name.trim() || createDash.isPending}>
              Create
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

// ── Page shell ───────────────────────────────────────────────────────────────

function DashboardsPageInner() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const id = searchParams.get("id");

  const open = (dashId: string) => router.push(`/dashboards?id=${dashId}`);
  const back = () => router.push("/dashboards");

  return id ? <DashboardDetail id={id} onBack={back} /> : <DashboardList onOpen={open} />;
}

export default function DashboardsPage() {
  return (
    <Suspense
      fallback={
        <div className="flex items-center justify-center py-24">
          <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
        </div>
      }
    >
      <DashboardsPageInner />
    </Suspense>
  );
}
