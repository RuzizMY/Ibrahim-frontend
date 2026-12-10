"use client";

import { Suspense, useEffect, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { Button } from "@/components/ui/button";
import { EmptyState, GlowCard, Meta, Pill, StatusPill, confirmAction } from "@/components/ops";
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
import { AddPanelDialog } from "@/components/dashboards/AddPanelDialog";
import { DashboardFilterBar } from "@/components/dashboards/DashboardFilterBar";
import { DashboardGrid } from "@/components/dashboards/DashboardGrid";
import { DashboardInteractionProvider } from "@/components/dashboards/DashboardInteraction";
import { FilterEditor } from "@/components/dashboards/FilterEditor";
import { VersionHistorySheet } from "@/components/dashboards/VersionHistorySheet";
import { NewDashboardDialog } from "@/components/dashboards/NewDashboardDialog";
import { PageTabs } from "@/components/dashboards/PageTabs";
import { PanelFrame } from "@/components/dashboards/PanelFrame";
import { PanelInspector } from "@/components/dashboards/PanelInspector";
import { ShareDialog } from "@/components/dashboards/ShareDialog";
import { useDashboardEditor } from "@/components/dashboards/useDashboardEditor";
import { toast } from "@/components/api/toast";
import { isApiError } from "@/lib/api";
import {
  useDashboards,
  useDashboard,
  useCreateDashboard,
  useUpdateDashboard,
  useDeleteDashboard,
  useShareDashboard,
} from "@/hooks/api";
import { useMe, useUpdateUserPreferences } from "@/hooks/api/useAuth";
import type { Dashboard } from "@/lib/api/endpoints/dashboards";
import type { RelativeRangeValue } from "@/lib/api/types";
import {
  ArrowLeft,
  ClipboardPaste,
  Copy,
  Eye,
  Filter,
  History,
  Home,
  LayoutDashboard,
  Loader2,
  MoreVertical,
  Pencil,
  Plus,
  Redo2,
  RefreshCw,
  Share2,
  Trash2,
  Undo2,
} from "lucide-react";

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

/**
 * Which dashboard opens as the first page, and how to change it.
 *
 * The choice is made HERE, on the dashboards screen, and never on the first
 * page itself: a reader looking at the overview is reading it, not configuring
 * it, and a picker sitting above the numbers would be a control the page has to
 * carry forever. It is a per-user preference, so two people sharing a workspace
 * can open different first pages.
 *
 * Nothing is resolved eagerly. A dashboard that was deleted, or that a grant
 * later stopped this reader from opening, simply 404s when the first page asks
 * for it and the built-in overview is shown instead — the same answer, without
 * this screen having to know about grants.
 */
function useFirstPageDashboard() {
  const me = useMe();
  const updatePreferences = useUpdateUserPreferences();

  // While a change is in flight the pending value wins, so the badge moves the
  // moment it is clicked rather than after the round trip.
  const pending = updatePreferences.variables?.firstPageDashboard;
  const saved = me.data?.user.preferences?.firstPageDashboard;
  const effective = updatePreferences.isPending ? pending : saved;

  return {
    firstPageId: effective?.dashboardId ?? null,
    saving: updatePreferences.isPending,
    async setFirstPage(dashboardId: string | null) {
      try {
        await updatePreferences.mutateAsync({
          firstPageDashboard: dashboardId ? { dashboardId } : null,
        });
        toast.success(dashboardId ? "This is now your first page" : "First page back to the overview");
      } catch (err) {
        toast.error(isApiError(err) ? err.message : "Could not update your first page");
      }
    },
  };
}

// ── Dashboard detail — viewer and studio are the same screen in two modes ─────

function DashboardDetail({ id, onBack }: { id: string; onBack: () => void }) {
  const query = useDashboard(id);
  const updateDash = useUpdateDashboard();
  const deleteDash = useDeleteDashboard();
  const shareDash = useShareDashboard();
  const firstPage = useFirstPageDashboard();

  const [editing, setEditing] = useState(false);
  // PLAN_12 D6 — history is a drawer rather than a tab: it is consulted, not
  // worked in, and a dashboard should not lose its canvas to show a list.
  const [historyOpen, setHistoryOpen] = useState(false);
  const [renameOpen, setRenameOpen] = useState(false);
  const [renameValue, setRenameValue] = useState("");
  const [addOpen, setAddOpen] = useState(false);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [shareOpen, setShareOpen] = useState(false);
  const [shareUrl, setShareUrl] = useState<string | null>(null);

  // The editor owns the document while editing; view mode reads the same draft,
  // which is the server's copy until something changes it.
  const editor = useDashboardEditor(query.data, editing);
  const dashboard = editor.draft;

  // A pinned widget links here with `?panel=`: open the page that panel is on,
  // once — after that the reader is free to move to another page.
  const focusPanelId = useSearchParams().get("panel");
  const focusedPanel = useRef<string | null>(null);
  const { pages, setActivePage } = editor;
  useEffect(() => {
    if (!focusPanelId || focusedPanel.current === focusPanelId) return;
    const page = pages.find((p) => p.panels.some((panel) => panel.id === focusPanelId));
    if (!page) return;
    focusedPanel.current = focusPanelId;
    setActivePage(page.id);
  }, [focusPanelId, pages, setActivePage]);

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

  async function handleTimeRange(value: RelativeRangeValue) {
    await persist({ timeRange: { type: "relative", value } }, "Time range updated");
  }

  async function handleDelete() {
    if (!dashboard) return;
    if (
      !(await confirmAction({
        title: `Delete dashboard "${dashboard.name}"?`,
        description: "The dashboard and its panels are removed, and any share link stops working.",
        confirmLabel: "Delete dashboard",
        tone: "danger",
      }))
    )
      return;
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

  /** Leaving edit mode flushes the debounce, so nothing is lost on the way out. */
  async function stopEditing() {
    await editor.saveNow();
    editor.select(null);
    setEditing(false);
  }

  // PLAN_12 D4 — the server already intersected the role with the grant, so the
  // studio offers exactly what would not be refused.
  const access = query.data?.access ?? "admin";
  const canEdit = access === "edit" || access === "admin";
  const canManage = access === "admin";

  const relativeValue =
    dashboard?.timeRange.type === "relative" ? dashboard.timeRange.value : undefined;

  const isFirstPage = !!dashboard && firstPage.firstPageId === dashboard.id;

  return (
    // PLAN_12 D3 — filter values, cross-filter clicks and per-panel drill state
    // live here for the life of the view. None of it is saved: a reload puts the
    // dashboard back the way its author arranged it.
    <DashboardInteractionProvider filters={editor.filters}>
    <div className="space-y-5 p-3 sm:p-4">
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
                  className="-ml-2 w-fit text-fg-subtle"
                  onClick={onBack}
                >
                  <ArrowLeft className="mr-1 size-3.5" />
                  All dashboards
                </Button>
                <div>
                  <h1 className="text-2xl font-semibold tracking-tight">{dashboard.name}</h1>
                  {dashboard.description && (
                    <p className="mt-1 text-[13px] text-muted-foreground">{dashboard.description}</p>
                  )}
                </div>
                {(dashboard.tags.length > 0 || dashboard.shared || isFirstPage) && (
                  <div className="flex flex-wrap items-center gap-1.5">
                    {dashboard.shared && <StatusPill status="info">shared</StatusPill>}
                    {isFirstPage && (
                      <Pill className="gap-1 text-[11px]">
                        <Home className="size-3 text-fg-subtle" />
                        first page
                      </Pill>
                    )}
                    {dashboard.tags.map((t) => (
                      <Pill key={t} className="text-[11px]">
                        {t}
                      </Pill>
                    ))}
                  </div>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {!editing ? (
                  <>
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
                    {canManage && (
                      <Button variant="outline" onClick={() => setShareOpen(true)}>
                        <Share2 className="mr-2 h-4 w-4" />
                        Share
                      </Button>
                    )}
                    {canEdit ? (
                      <Button onClick={() => setEditing(true)}>
                        <Pencil className="mr-2 h-4 w-4" />
                        Edit
                      </Button>
                    ) : (
                      // PLAN_12 D4 — a viewer is told they are one, rather than
                      // being offered a button that refuses them.
                      <Pill className="h-8 px-3">view only</Pill>
                    )}
                  </>
                ) : (
                  <>
                    <span className="mr-1 tabular-nums text-[11px] text-fg-subtle">
                      {editor.saving ? "Saving…" : editor.dirty ? "Unsaved changes" : "All changes saved"}
                    </span>
                    <Button
                      variant="outline"
                      size="icon"
                      title="Undo (⌘Z)"
                      disabled={!editor.canUndo}
                      onClick={editor.undo}
                    >
                      <Undo2 className="h-4 w-4" />
                    </Button>
                    <Button
                      variant="outline"
                      size="icon"
                      title="Redo (⇧⌘Z)"
                      disabled={!editor.canRedo}
                      onClick={editor.redo}
                    >
                      <Redo2 className="h-4 w-4" />
                    </Button>
                    <Button
                      variant="outline"
                      size="icon"
                      title="Paste panel (⌘V)"
                      disabled={!editor.hasClipboard}
                      onClick={editor.pastePanel}
                    >
                      <ClipboardPaste className="h-4 w-4" />
                    </Button>
                    <Button variant="outline" onClick={() => setFiltersOpen(true)}>
                      <Filter className="mr-2 h-4 w-4" />
                      Filters
                      {editor.filters.length > 0 && (
                        <span className="ml-2 tabular-nums text-[11px] text-fg-subtle">
                          {editor.filters.length}
                        </span>
                      )}
                    </Button>
                    <Button variant="outline" onClick={() => setAddOpen(true)}>
                      <Plus className="mr-2 h-4 w-4" />
                      Add panel
                    </Button>
                    <Button onClick={stopEditing}>
                      <Eye className="mr-2 h-4 w-4" />
                      Done
                    </Button>
                  </>
                )}
                <DropdownMenu>
                  <DropdownMenuTrigger className="inline-flex size-9 items-center justify-center rounded-md border border-border-strong text-fg-subtle outline-none transition-colors duration-200 hover:bg-elev-2 hover:text-foreground focus-visible:ring-1 focus-visible:ring-ring">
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
                    <DropdownMenuItem
                      onClick={() =>
                        void firstPage.setFirstPage(isFirstPage ? null : dashboard.id)
                      }
                      disabled={firstPage.saving}
                    >
                      <Home className="mr-2 h-4 w-4" />
                      {isFirstPage ? "Stop using as first page" : "Set as first page"}
                    </DropdownMenuItem>
                    <DropdownMenuItem onClick={() => setHistoryOpen(true)}>
                      <History className="mr-2 h-4 w-4" />
                      History
                      {dashboard.publishedVersion !== null && (
                        <StatusPill status="ok" className="ml-2 tabular-nums">
                          v{dashboard.publishedVersion} published
                        </StatusPill>
                      )}
                    </DropdownMenuItem>
                    {canManage && (
                      <DropdownMenuItem variant="destructive" onClick={handleDelete}>
                        <Trash2 className="mr-2 h-4 w-4" />
                        Delete
                      </DropdownMenuItem>
                    )}
                  </DropdownMenuContent>
                </DropdownMenu>
              </div>
            </div>


            <VersionHistorySheet
              dashboardId={dashboard.id}
              open={historyOpen}
              onOpenChange={setHistoryOpen}
              canPublish={canManage}
            />

            <PageTabs
              pages={editor.pages}
              activePageId={editor.activePageId}
              editing={editing}
              onSelect={editor.setActivePage}
              onAdd={editor.addPage}
              onRename={editor.renamePage}
              onRemove={editor.removePage}
              onMove={editor.movePage}
            />

            <DashboardFilterBar
              dashboardId={dashboard.id}
              filters={editor.filters}
              pageId={editor.activePageId}
            />

            <div className={editing ? "flex flex-col gap-4 xl:flex-row" : undefined}>
              <div className="min-w-0 flex-1">
                {editor.panels.length === 0 ? (
                  <div className="surface-highlight rounded-xl border border-border bg-card">
                    <EmptyState
                      icon={<LayoutDashboard />}
                      title="No panels yet"
                      description="Add a chart, a KPI or a platform rollup to this page."
                      action={
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => {
                            setEditing(true);
                            setAddOpen(true);
                          }}
                        >
                          <Plus className="mr-2 size-3.5" />
                          Add a chart
                        </Button>
                      }
                    />
                  </div>
                ) : (
                  <DashboardGrid
                    panels={editor.panels}
                    editing={editing}
                    selectedId={editor.selectedId}
                    onSelect={editor.select}
                    onLayoutChange={editor.updateLayouts}
                    // A drag or resize is one undo step: the stack is pushed when
                    // the gesture starts, not on every intermediate layout event.
                    onGestureStart={editor.pushHistory}
                    focusId={focusPanelId}
                    renderPanel={(panel) => (
                      <PanelFrame
                        dashId={dashboard.id}
                        panel={panel}
                        editing={editing}
                        saved={editor.savedPanelIds.has(panel.id)}
                        onGoToPage={editor.setActivePage}
                        onRemove={editor.removePanel}
                        onDuplicate={editor.duplicatePanel}
                        onCopy={editor.copyPanel}
                        onToggleLock={(panelId) =>
                          editor.updatePanel(panelId, {
                            locked: !editor.panels.find((p) => p.id === panelId)?.locked,
                          })
                        }
                      />
                    )}
                  />
                )}
              </div>

              {editing && (
                <div className="w-full shrink-0 xl:w-72">
                  <PanelInspector
                    panel={editor.selected}
                    pages={editor.pages}
                    onChange={(patch) =>
                      editor.selectedId && editor.updatePanel(editor.selectedId, patch)
                    }
                    onRemove={() => editor.selectedId && editor.removePanel(editor.selectedId)}
                  />
                </div>
              )}
            </div>
          </>
        )}
      </QueryState>

      <AddPanelDialog
        open={addOpen}
        onOpenChange={setAddOpen}
        onAdd={editor.addPanel}
        onAddMany={editor.addPanels}
      />

      <ShareDialog
        open={shareOpen}
        onOpenChange={setShareOpen}
        dashboardId={id}
        workspaceId={dashboard?.workspaceId ?? ""}
        shareUrl={shareUrl}
        sharing={shareDash.isPending}
        onShare={(rotate) => void handleShare(rotate)}
      />

      <FilterEditor
        open={filtersOpen}
        onOpenChange={setFiltersOpen}
        filters={editor.filters}
        pages={editor.pages}
        onSave={editor.setFilters}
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
    </DashboardInteractionProvider>
  );
}

// ── Dashboard list ───────────────────────────────────────────────────────────

function DashboardList({ onOpen }: { onOpen: (id: string) => void }) {
  const query = useDashboards();
  const firstPage = useFirstPageDashboard();

  const [createOpen, setCreateOpen] = useState(false);

  const items = query.data?.items ?? [];

  return (
    <div className="space-y-5 p-3 sm:p-4">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Dashboards</h1>
          <p className="mt-1 text-[13px] text-muted-foreground">
            Visualize your data with customizable dashboards. Make one of them the first page you see
            when you open the platform.
          </p>
        </div>
        {/* the one brand CTA on this screen */}
        <Button className="cta" onClick={() => setCreateOpen(true)}>
          <Plus className="mr-2 size-4" />
          Create dashboard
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
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-3">
          {items.map((d) => {
            const isFirstPage = firstPage.firstPageId === d.id;
            return (
              // A div, not a button: the card carries its own "first page"
              // action, and a button inside a button is not something a browser
              // agrees to render.
              <GlowCard
                key={d.id}
                role="button"
                tabIndex={0}
                onClick={() => onOpen(d.id)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    onOpen(d.id);
                  }
                }}
                className="flex h-full cursor-pointer flex-col p-4 text-left focus-visible:ring-1 focus-visible:ring-ring focus-visible:outline-none [&>div:last-child]:flex [&>div:last-child]:flex-1 [&>div:last-child]:flex-col"
              >
                <div className="flex items-center gap-2">
                  <LayoutDashboard className="size-4 shrink-0 text-fg-subtle" />
                  <span className="truncate text-[13px] font-medium text-foreground">{d.name}</span>
                  <span className="ml-auto flex shrink-0 items-center gap-1.5">
                    {d.publishedVersion !== null && <StatusPill status="ok">published</StatusPill>}
                    {d.shared && <StatusPill status="info">shared</StatusPill>}
                  </span>
                </div>
                {d.description && (
                  <p className="mt-2 line-clamp-2 text-[13px] text-muted-foreground">{d.description}</p>
                )}
                <div className="mt-3 mb-4 flex flex-wrap items-center gap-1.5">
                  <Meta parts={[`${d.panels.length} ${d.panels.length === 1 ? "panel" : "panels"}`]} />
                  {d.tags.slice(0, 3).map((t) => (
                    <Pill key={t} className="text-[11px]">
                      {t}
                    </Pill>
                  ))}
                </div>
                <div className="mt-auto flex items-center justify-between gap-2 border-t border-border pt-3">
                  {isFirstPage ? (
                    <Pill className="gap-1 text-[11px]">
                      <Home className="size-3 text-fg-subtle" />
                      first page
                    </Pill>
                  ) : (
                    <span className="text-[11px] text-fg-subtle">Opens from the sidebar</span>
                  )}
                  <Button
                    variant="ghost"
                    size="sm"
                    disabled={firstPage.saving}
                    onClick={(e) => {
                      e.stopPropagation();
                      void firstPage.setFirstPage(isFirstPage ? null : d.id);
                    }}
                  >
                    <Home className="mr-1.5 size-3.5" />
                    {isFirstPage ? "Unset" : "Set as first page"}
                  </Button>
                </div>
              </GlowCard>
            );
          })}

          <button
            onClick={() => setCreateOpen(true)}
            className="flex min-h-40 cursor-pointer flex-col items-center justify-center rounded-lg border border-dashed border-border-strong bg-transparent text-fg-subtle transition-colors duration-200 hover:bg-elev-2 hover:text-foreground"
          >
            <Plus className="mb-2 size-5" />
            <p className="text-[13px] font-medium">New dashboard</p>
          </button>
        </div>
      </QueryState>

      {/* PLAN_12 D6 — blank, from a template (§24), or from a sentence (§22). */}
      <NewDashboardDialog open={createOpen} onOpenChange={setCreateOpen} onCreated={onOpen} />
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
          <Loader2 className="size-5 animate-spin text-fg-subtle" />
        </div>
      }
    >
      <DashboardsPageInner />
    </Suspense>
  );
}
