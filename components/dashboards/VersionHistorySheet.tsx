"use client";

// PLAN_12 D6 §25 — dashboard history, diff and rollback.
//
// A version is cut deliberately: a snapshot, a publish, or the automatic one
// taken just before a restore overwrites the row. The studio's autosave does
// NOT cut one — a history with forty entries between lunch and dinner is a
// history nobody reads, and undo already covers a working session.
//
// The diff is structural rather than textual. "Three lines of JSON changed"
// tells a reader nothing; "Revenue moved to the Finance page and its layout
// changed" is what they came to find out.

import { useState } from "react";
import {
  ArrowUpRight,
  Camera,
  Clock,
  Globe,
  Loader2,
  RotateCcw,
} from "lucide-react";
import { Meta, StatusPill } from "@/components/ops";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { QueryState } from "@/components/api/QueryState";
import { toast } from "@/components/api/toast";
import {
  useDashboardVersionDiff,
  useDashboardVersions,
  usePublishDashboard,
  useRestoreDashboardVersion,
  useSnapshotDashboard,
  useUnpublishDashboard,
} from "@/hooks/api/useDashboards";
import { isApiError } from "@/lib/api";
import type { DashboardDiff } from "@/lib/api/endpoints/dashboards";

/** Reads the diff out loud. An empty diff says so rather than rendering nothing. */
function DiffSummary({ diff }: { diff: DashboardDiff }) {
  const lines: string[] = [
    ...diff.fields.map((f) => `${f.key} changed`),
    ...diff.pages.added.map((id) => `page "${id}" added`),
    ...diff.pages.removed.map((id) => `page "${id}" removed`),
    ...diff.pages.renamed.map((p) => `page renamed ${p.from} → ${p.to}`),
    ...diff.panels.added.map((p) => `panel "${p.title}" added`),
    ...diff.panels.removed.map((p) => `panel "${p.title}" removed`),
    ...diff.panels.moved.map((p) => `panel moved ${p.from} → ${p.to}`),
    ...diff.panels.changed.map((p) => `"${p.title}": ${p.changes.join(", ")}`),
    ...diff.filters.added.map((id) => `filter "${id}" added`),
    ...diff.filters.removed.map((id) => `filter "${id}" removed`),
    ...diff.filters.changed.map((id) => `filter "${id}" changed`),
  ];

  if (lines.length === 0) {
    return <p className="text-[13px] text-muted-foreground">Identical to the dashboard as it stands now.</p>;
  }
  return (
    <ul className="space-y-1 text-[13px]">
      {lines.map((line, i) => (
        <li key={i} className="flex items-start gap-2 text-muted-foreground">
          <ArrowUpRight className="mt-0.5 size-3.5 shrink-0 text-fg-subtle" />
          <span>{line}</span>
        </li>
      ))}
    </ul>
  );
}

export function VersionHistorySheet({
  dashboardId,
  open,
  onOpenChange,
  canPublish,
}: {
  dashboardId: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** publishing decides what people outside the workspace see — an admin act */
  canPublish: boolean;
}) {
  const versions = useDashboardVersions(dashboardId);
  const snapshot = useSnapshotDashboard();
  const restore = useRestoreDashboardVersion();
  const publish = usePublishDashboard();
  const unpublish = useUnpublishDashboard();

  const [note, setNote] = useState("");
  const [compare, setCompare] = useState<number | null>(null);
  const diff = useDashboardVersionDiff(dashboardId, compare, "current");

  const publishedVersion = versions.data?.publishedVersion ?? null;

  const guard = async (run: () => Promise<unknown>, ok: string, fail: string) => {
    try {
      await run();
      toast.success(ok);
    } catch (err) {
      toast.error(isApiError(err) ? err.message : fail);
    }
  };

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent className="w-full overflow-y-auto sm:max-w-lg">
        <SheetHeader className="pr-12">
          <SheetTitle>History</SheetTitle>
          <SheetDescription>
            Snapshots you took, and what was published. Autosaves are not versions — take a snapshot when
            the dashboard reaches a state worth coming back to.
          </SheetDescription>
        </SheetHeader>

        <div className="space-y-6 px-4 pb-6">
          <div className="space-y-2">
            <Label className="text-xs font-medium text-foreground">Snapshot the current state</Label>
            <div className="flex gap-2">
              <Input
                value={note}
                onChange={(e) => setNote(e.target.value)}
                placeholder="What changed, in a few words"
              />
              <Button
                onClick={() =>
                  guard(
                    async () => {
                      await snapshot.mutateAsync({ id: dashboardId, note });
                      setNote("");
                    },
                    "Snapshot taken",
                    "Could not take a snapshot",
                  )
                }
                disabled={snapshot.isPending}
              >
                {snapshot.isPending ? (
                  <Loader2 className="size-4 animate-spin" />
                ) : (
                  <Camera className="size-4" />
                )}
              </Button>
            </div>
          </div>

          {canPublish && (
            <div className="space-y-2 rounded-lg border border-border bg-elev-2 p-3.5">
              <div className="flex items-center gap-2 text-xs font-medium text-foreground">
                <Globe className="size-4 text-fg-subtle" />
                Published
              </div>
              <p className="text-[11px] text-fg-subtle">
                Share links and signed embeds serve the published version. Everyone inside the workspace
                always sees the live dashboard, so publishing never hides work in progress from your team.
              </p>
              {publishedVersion === null ? (
                <Button
                  size="sm"
                  onClick={() =>
                    guard(
                      () => publish.mutateAsync({ id: dashboardId, note: "published" }),
                      "Published",
                      "Could not publish",
                    )
                  }
                  disabled={publish.isPending}
                >
                  Publish this dashboard
                </Button>
              ) : (
                <div className="flex items-center gap-2">
                  <StatusPill status="ok" className="tabular-nums">
                    v{publishedVersion} is live
                  </StatusPill>
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() =>
                      guard(
                        () => publish.mutateAsync({ id: dashboardId, note: "published" }),
                        "Published the current state",
                        "Could not publish",
                      )
                    }
                    disabled={publish.isPending}
                  >
                    Publish current
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() =>
                      guard(
                        () => unpublish.mutateAsync({ id: dashboardId }),
                        "External readers now see the live dashboard",
                        "Could not unpublish",
                      )
                    }
                  >
                    Unpublish
                  </Button>
                </div>
              )}
            </div>
          )}

          <QueryState
            isLoading={versions.isLoading}
            isError={versions.isError}
            error={versions.error}
            isEmpty={(versions.data?.items.length ?? 0) === 0}
            emptyIcon={Clock}
            emptyTitle="No versions yet"
            emptyText="Take a snapshot to record the dashboard as it stands, so you can come back to it."
          >
            <div className="space-y-2">
              {(versions.data?.items ?? []).map((version) => (
                <div key={version.id} className="rounded-lg border border-border bg-elev-2 p-3.5">
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="tabular-nums text-xs font-medium text-foreground">v{version.version}</span>
                        {/* published = ok; draft / archived are not states worth a colour */}
                        <StatusPill status={version.status === "published" ? "ok" : "neutral"}>
                          {version.status}
                        </StatusPill>
                      </div>
                      <Meta
                        className="mt-0.5 block"
                        parts={[version.note || "no note", new Date(version.createdAt).toLocaleString()]}
                      />
                    </div>
                    <div className="flex gap-1">
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() => setCompare(compare === version.version ? null : version.version)}
                      >
                        {compare === version.version ? "Hide" : "Compare"}
                      </Button>
                      <Button
                        size="sm"
                        variant="outline"
                        title="Restores this state; the current one is recorded first"
                        onClick={() =>
                          guard(
                            () => restore.mutateAsync({ id: dashboardId, version: version.version }),
                            `Restored v${version.version}`,
                            "Could not restore",
                          )
                        }
                        disabled={restore.isPending}
                      >
                        <RotateCcw className="mr-1.5 size-3.5" />
                        Restore
                      </Button>
                    </div>
                  </div>
                  {compare === version.version && (
                    <div className="mt-3 border-t border-border pt-3">
                      <p className="mb-2 tabular-nums text-[11px] text-fg-subtle">
                        v{version.version} → now
                      </p>
                      {diff.isLoading ? (
                        <Loader2 className="size-4 animate-spin text-fg-subtle" />
                      ) : diff.data ? (
                        <DiffSummary diff={diff.data.diff} />
                      ) : null}
                    </div>
                  )}
                </div>
              ))}
            </div>
          </QueryState>
        </div>
      </SheetContent>
    </Sheet>
  );
}
