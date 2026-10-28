"use client";

// PLAN_6 A0 — the application dashboard (§5). One card per Application, plus the
// adoption path: every CI project / deploy service a user already has can be
// wrapped without moving a row, so this page is useful on day one rather than
// after a migration.

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { LayoutGrid, Link2, Plus, Rocket, Search, Settings } from "lucide-react";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { QueryState } from "@/components/api/QueryState";
import {
  Eyebrow,
  FilterChips,
  Frame,
  Meta,
  StatusDot,
} from "@/components/ops";
import { toast } from "@/components/api/toast";
import { AppCard } from "@/components/apps/AppCard";
import { InfrastructureCard } from "@/components/apps/InfrastructureCard";
import { DeploymentsTab } from "@/components/deployments/panels";
import { InfrastructurePanel } from "@/components/deployments/InfrastructurePanel";
import {
  useAdoptApplication,
  useAdoptableSources,
  useApplications,
  useDeleteApplication,
} from "@/hooks/api/useApplications";
import type { Application, AppStatus } from "@/lib/api/endpoints/applications";
import { useAuthStore } from "@/lib/auth-store";

const STATUS_FILTERS: { value: AppStatus | "all"; label: string }[] = [
  { value: "all", label: "All" },
  { value: "healthy", label: "Running" },
  { value: "deploying", label: "Deploying" },
  { value: "failed", label: "Failed" },
  { value: "never_deployed", label: "Not deployed" },
];

type AppsTab = "apps" | "activity" | "settings";

export default function ApplicationsPage() {
  const [tab, setTab] = useState<AppsTab>("apps");
  const [statusFilter, setStatusFilter] = useState<AppStatus | "all">("all");
  const [search, setSearch] = useState("");
  const [adoptOpen, setAdoptOpen] = useState(false);
  const [pendingDelete, setPendingDelete] = useState<Application | null>(null);

  const workspace = useAuthStore((st) => st.workspaces.find((w) => w.id === st.activeWorkspaceId) ?? null);
  const appsQuery = useApplications();
  const adoptableQuery = useAdoptableSources();
  const adoptM = useAdoptApplication();
  const deleteM = useDeleteApplication();

  const items = useMemo(() => appsQuery.data?.items ?? [], [appsQuery.data]);
  const adoptableCount =
    (adoptableQuery.data?.projects.length ?? 0) + (adoptableQuery.data?.services.length ?? 0);

  const visible = useMemo(() => {
    const needle = search.trim().toLowerCase();
    return items.filter((app) => {
      if (statusFilter !== "all" && app.status !== statusFilter) return false;
      if (!needle) return true;
      return (
        app.name.toLowerCase().includes(needle) ||
        app.slug.toLowerCase().includes(needle) ||
        (app.repo?.repo ?? "").toLowerCase().includes(needle)
      );
    });
  }, [items, search, statusFilter]);

  // PLAN_13 S2 — `?tab=activity` is where `/deployments` now lands, `?tab=settings`
  // where every "create a deploy target" pointer does. Read after mount rather
  // than through `useSearchParams`, which would force this page behind a
  // Suspense boundary for one parameter.
  useEffect(() => {
    const wanted = new URLSearchParams(window.location.search).get("tab");
    if (wanted === "activity" || wanted === "settings") setTab(wanted);
  }, []);

  const counts = useMemo(() => {
    const acc: Record<string, number> = { all: items.length };
    for (const app of items) acc[app.status] = (acc[app.status] ?? 0) + 1;
    return acc;
  }, [items]);

  return (
    <div className="@container mx-auto w-full max-w-7xl space-y-5 p-4 lg:p-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <Eyebrow>delivery · applications</Eyebrow>
          <h1 className="mt-1.5 text-2xl font-semibold tracking-tight">My Apps</h1>
          <p className="mt-1 text-[13px] text-muted-foreground">
            Everything you run — source, builds, environments and deployments in one place.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button variant="outline" size="sm" onClick={() => setAdoptOpen(true)}>
            <Link2 className="size-3.5" />
            Import existing
            {adoptableCount > 0 && (
              <span className="ml-0.5 tabular-nums text-[11px] text-fg-subtle">{adoptableCount}</span>
            )}
          </Button>
          {/* The one brand CTA on this screen. */}
          <Button size="sm" className="cta" render={<Link href="/apps/new" />}>
            <Plus className="size-3.5" />
            New Application
          </Button>
        </div>
      </div>

      <Tabs value={tab} onValueChange={(v) => setTab((v as AppsTab) ?? "apps")}>
        <TabsList>
          <TabsTrigger value="apps">
            <LayoutGrid className="size-3.5" />
            Applications
          </TabsTrigger>
          {/* PLAN_13 S2 — the workspace-wide deploy feed. It used to be a page of
              its own beside this one, which meant deploy history had two homes. */}
          <TabsTrigger value="activity">
            <Rocket className="size-3.5" />
            Activity
          </TabsTrigger>
          {/* Deploy targets + shared secrets: what every application here deploys onto */}
          <TabsTrigger value="settings">
            <Settings className="size-3.5" />
            Settings
          </TabsTrigger>
        </TabsList>

        <TabsContent value="settings">
          <InfrastructurePanel />
        </TabsContent>

        <TabsContent value="activity">
          <DeploymentsTab />
        </TabsContent>

        <TabsContent value="apps" className="space-y-3">
          {/* A6 §20 — what everything runs on, one screen, click-through to depth */}
          <InfrastructureCard />

          {/* Existing pipelines/services that no Application wraps yet — the upgrade
              path is a banner, not a migration script. */}
          {adoptableCount > 0 && items.length > 0 && (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border bg-elev-2 px-3.5 py-3">
              <div className="flex items-center gap-2.5 text-[13px] text-muted-foreground">
                <StatusDot status="info" />
                <span>
                  <span className="tabular-nums font-medium text-foreground">{adoptableCount}</span> existing{" "}
                  {adoptableCount === 1 ? "pipeline or deploy service" : "pipelines and deploy services"} are
                  not part of an application yet.
                </span>
              </div>
              <Button size="sm" variant="outline" onClick={() => setAdoptOpen(true)}>
                Review them
              </Button>
            </div>
          )}

          <Frame
            crumbs={[workspace?.slug ?? "workspace", "apps", "applications"]}
            right={
              <Meta
                parts={[
                  visible.length === items.length
                    ? `${items.length} applications`
                    : `${visible.length} of ${items.length} shown`,
                ]}
              />
            }
            bodyClassName="space-y-0 p-0 sm:p-0"
          >
            <FilterChips
              className="flex-wrap"
              value={statusFilter}
              onChange={setStatusFilter}
              options={STATUS_FILTERS.map((f) => ({ value: f.value, label: f.label, count: counts[f.value] }))}
              right={
                <div className="relative w-56">
                  <Search className="pointer-events-none absolute left-2 top-1/2 size-3.5 -translate-y-1/2 text-fg-subtle" />
                  <Input
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    placeholder="Search applications…"
                    className="h-7 pl-7 text-xs"
                  />
                </div>
              }
            />

            <div className="p-3 sm:p-4">
              <QueryState
                isLoading={appsQuery.isLoading}
                isError={appsQuery.isError}
                error={appsQuery.error}
                isEmpty={visible.length === 0}
                emptyIcon={LayoutGrid}
                emptyTitle={items.length === 0 ? "No applications yet" : "Nothing matches that filter"}
                emptyText={
                  items.length === 0
                    ? "Create one from a git repository, or import a pipeline you already run."
                    : undefined
                }
                onRetry={() => appsQuery.refetch()}
              >
                <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 min-[1400px]:grid-cols-5">
                  {visible.map((app) => (
                    <AppCard key={app.id} app={app} onDelete={setPendingDelete} />
                  ))}
                </div>
              </QueryState>
            </div>
          </Frame>
        </TabsContent>
      </Tabs>

      {adoptOpen && (
        <AdoptDialog
          projects={adoptableQuery.data?.projects ?? []}
          services={adoptableQuery.data?.services ?? []}
          isLoading={adoptableQuery.isLoading}
          pending={adoptM.isPending}
          onClose={() => setAdoptOpen(false)}
          onAdopt={(body) =>
            adoptM.mutate(body, {
              onSuccess: (app) => toast.success(`Imported "${app.name}"`),
              onError: (err) => toast.error(err instanceof Error ? err.message : "Import failed"),
            })
          }
        />
      )}

      {pendingDelete && (
        <Dialog open onOpenChange={(open) => !open && setPendingDelete(null)}>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>Remove “{pendingDelete.name}”?</DialogTitle>
            </DialogHeader>
            <p className="text-[13px] text-muted-foreground">
              This removes the application view only. The pipeline, deploy service, deployments and
              environment variables behind it keep running untouched.
            </p>
            <DialogFooter>
              <Button variant="outline" size="sm" onClick={() => setPendingDelete(null)}>
                Cancel
              </Button>
              <Button
                size="sm"
                variant="outline"
                className="border-error/40 text-error hover:bg-error/12"
                disabled={deleteM.isPending}
                onClick={() =>
                  deleteM.mutate(pendingDelete.id, {
                    onSuccess: () => setPendingDelete(null),
                    onError: (err) =>
                      toast.error(err instanceof Error ? err.message : "Failed to remove"),
                  })
                }
              >
                Remove
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      )}
    </div>
  );
}

// ─── Adopt ─────────────────────────────────────────────────────────────────

function AdoptDialog({
  projects,
  services,
  isLoading,
  pending,
  onClose,
  onAdopt,
}: {
  projects: { id: string; name: string; repo: string; framework: string | null }[];
  services: { id: string; name: string; projectId: string | null }[];
  isLoading: boolean;
  pending: boolean;
  onClose: () => void;
  onAdopt: (body: { projectId?: string; serviceId?: string }) => void;
}) {
  // a deploy service that already points at an adoptable project is covered by
  // adopting the project — listing it twice invites two apps over one thing
  const linkedProjectIds = new Set(projects.map((p) => p.id));
  const standaloneServices = services.filter((s) => !s.projectId || !linkedProjectIds.has(s.projectId));

  const empty = projects.length === 0 && standaloneServices.length === 0;

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Import existing work</DialogTitle>
        </DialogHeader>

        <p className="text-[13px] text-muted-foreground">
          Wrap a pipeline or deploy service you already run. Nothing is moved or copied — you get an
          application view over it, and the existing pages keep working.
        </p>

        <div className="max-h-80 space-y-4 overflow-y-auto">
          {isLoading && <p className="text-xs text-fg-subtle">Loading…</p>}

          {!isLoading && empty && (
            <p className="text-xs text-fg-subtle">
              Everything you have is already part of an application.
            </p>
          )}

          {projects.length > 0 && (
            <div className="space-y-2">
              <div className="text-xs font-medium text-fg-subtle">
                Pipelines
              </div>
              {projects.map((p) => (
                <div
                  key={p.id}
                  className="flex items-center justify-between gap-3 rounded-lg border border-border bg-elev-2 p-3"
                >
                  <div className="min-w-0">
                    <div className="truncate text-[13px] text-foreground">{p.name}</div>
                    <div className="truncate text-[11px] text-fg-subtle">
                      {p.repo}
                      {p.framework && <span> · {p.framework}</span>}
                    </div>
                  </div>
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={pending}
                    onClick={() => onAdopt({ projectId: p.id })}
                  >
                    <Rocket className="size-3.5" />
                    Import
                  </Button>
                </div>
              ))}
            </div>
          )}

          {standaloneServices.length > 0 && (
            <div className="space-y-2">
              <div className="text-xs font-medium text-fg-subtle">
                Deploy services
              </div>
              {standaloneServices.map((s) => (
                <div
                  key={s.id}
                  className="flex items-center justify-between gap-3 rounded-lg border border-border bg-elev-2 p-3"
                >
                  <div className="truncate text-[13px] text-foreground">{s.name}</div>
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={pending}
                    onClick={() => onAdopt({ serviceId: s.id })}
                  >
                    <Rocket className="size-3.5" />
                    Import
                  </Button>
                </div>
              ))}
            </div>
          )}
        </div>

        <DialogFooter>
          <Button variant="outline" size="sm" onClick={onClose}>
            Done
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
