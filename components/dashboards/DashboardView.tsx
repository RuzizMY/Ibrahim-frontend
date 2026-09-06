"use client";

// A dashboard rendered read-only, outside the dashboards screen.
//
// It is the SAME grid, the same panel frame and the same interaction provider
// the studio's view mode uses — one rendering path, so a dashboard set as
// somebody's first page looks exactly like the dashboard they arranged. Only
// the chrome differs: no edit button, no ⋮ menu on a panel, no page-tab
// editing, because this is not the screen where a dashboard is worked on.
//
// Failure is the caller's decision, not this component's. A dashboard that was
// deleted, or that a grant stopped this reader from opening, resolves to a 404
// and `onUnavailable` fires — the first page uses that to fall back to the
// built-in overview rather than showing an error where an overview belongs.

import { useEffect } from "react";
import { Card } from "@/components/ui/card";
import { Loader2 } from "lucide-react";
import { DashboardFilterBar } from "./DashboardFilterBar";
import { DashboardGrid } from "./DashboardGrid";
import { DashboardInteractionProvider } from "./DashboardInteraction";
import { PageTabs } from "./PageTabs";
import { PanelFrame } from "./PanelFrame";
import { useDashboardEditor } from "./useDashboardEditor";
import { useDashboard } from "@/hooks/api";

export function DashboardView({
  id,
  onUnavailable,
}: {
  id: string;
  /** the dashboard could not be read — deleted, or not shared with this reader */
  onUnavailable?: () => void;
}) {
  const query = useDashboard(id);
  // `editing: false` — the hook is the document reader here, not an editor. It
  // schedules no save because nothing mutates it.
  const editor = useDashboardEditor(query.data, false);
  const dashboard = editor.draft;

  const failed = query.isError;
  useEffect(() => {
    if (failed) onUnavailable?.();
  }, [failed, onUnavailable]);

  if (query.isLoading) {
    return (
      <div className="flex items-center justify-center py-24">
        <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
      </div>
    );
  }

  if (!dashboard) return null;

  return (
    <DashboardInteractionProvider filters={editor.filters}>
      <div className="space-y-4">
        <PageTabs
          pages={editor.pages}
          activePageId={editor.activePageId}
          editing={false}
          onSelect={editor.setActivePage}
          onAdd={() => {}}
          onRename={() => {}}
          onRemove={() => {}}
          onMove={() => {}}
        />

        <DashboardFilterBar
          dashboardId={dashboard.id}
          filters={editor.filters}
          pageId={editor.activePageId}
        />

        {editor.panels.length === 0 ? (
          <Card className="flex h-40 items-center justify-center border-2 border-dashed bg-transparent text-sm text-muted-foreground shadow-none">
            This dashboard has no panels yet.
          </Card>
        ) : (
          <DashboardGrid
            panels={editor.panels}
            editing={false}
            selectedId={null}
            onSelect={() => {}}
            onLayoutChange={() => {}}
            onGestureStart={() => {}}
            renderPanel={(panel) => (
              <PanelFrame
                dashId={dashboard.id}
                panel={panel}
                editing={false}
                saved
                readOnly
                onGoToPage={editor.setActivePage}
              />
            )}
          />
        )}
      </div>
    </DashboardInteractionProvider>
  );
}
