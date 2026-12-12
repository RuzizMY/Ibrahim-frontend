"use client";

// PLAN_6 A0 — the application dashboard (§5). One card per Application, plus the
// adoption path: every CI project / deploy service a user already has can be
// wrapped without moving a row, so this page is useful on day one rather than
// after a migration.

import { useEffect, useMemo, useState } from "react";
import { TeamFilter } from "@/components/teams/TeamFilter";
import Link from "next/link";
import { LayoutGrid, Link2, Plus, Rocket, Settings } from "lucide-react";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { QueryState } from "@/components/api/QueryState";
import {
  confirmAction,
  LedgerCard,
  LedgerClear,
  LedgerFilters,
  LedgerSearch,
  StatusDot,
} from "@/components/ops";
import { toast } from "@/components/api/toast";
import { AppTable } from "@/components/apps/AppTable";
import { InfrastructureCard } from "@/components/apps/InfrastructureCard";
import { DeployActivity } from "@/components/deployments/DeployActivity";
import { InfrastructurePanel } from "@/components/deployments/InfrastructurePanel";
import {
  useAdoptApplication,
  useAdoptableSources,
  useApplications,
  useDeleteApplication,
} from "@/hooks/api/useApplications";
import type { Application, AppStatus } from "@/lib/api/endpoints/applications";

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


  const [ownerTeam, setOwnerTeam] = useState<string | undefined>(undefined);
  const appsQuery = useApplications(ownerTeam ? { team: ownerTeam } : undefined);
  const adoptableQuery = useAdoptableSources();
  const adoptM = useAdoptApplication();
  const deleteM = useDeleteApplication();

  const removeApp = async (a: Application) => {
    const ok = await confirmAction({
      title: `Delete “${a.name}”?`,
      description:
        "This deletes the application, its environments and its pipeline with its build history and build secrets. It cannot be undone. Running instances are not stopped by this.",
      confirmLabel: "Delete application",
      tone: "danger",
      typed: a.name,
    });
    if (!ok) return;
    deleteM.mutate(a.id, {
      onSuccess: () => toast.success("Application deleted"),
      onError: (err) => toast.error(err instanceof Error ? err.message : "Delete failed"),
    });
  };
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
    <div className="@container w-full space-y-5 p-3 sm:p-4">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">My Apps</h1>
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
            Applications
          </TabsTrigger>
          {/* PLAN_13 S2 — the workspace-wide deploy feed. It used to be a page of
              its own beside this one, which meant deploy history had two homes. */}
          <TabsTrigger value="activity">
            Activity
          </TabsTrigger>
          {/* Deploy targets + shared secrets: what every application here deploys onto */}
          <TabsTrigger value="settings">
            Settings
          </TabsTrigger>
        </TabsList>

        <TabsContent value="settings">
          <InfrastructurePanel />
        </TabsContent>

        <TabsContent value="activity">
          <DeployActivity />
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

          <LedgerCard
            title="Applications"
            description={
              visible.length === items.length
                ? `${items.length} applications · source, environments and the last deploy`
                : `${visible.length} of ${items.length} shown`
            }
            toolbar={
              <>
                <LedgerFilters
                  facets={[
                    {
                      label: "Status",
                      value: statusFilter,
                      onChange: (v) => setStatusFilter(v as AppStatus | "all"),
                      options: STATUS_FILTERS.map((f) => ({ value: f.value, label: f.label, count: counts[f.value] ?? 0 })),
                    },
                  ]}
                />
                <LedgerSearch field="Application" value={search} onChange={setSearch} />
                {/* docs/TEAMS.md §8 — by owning team, filtered server-side */}
                <TeamFilter value={ownerTeam} onChange={setOwnerTeam} />
                <LedgerClear
                  disabled={!search && statusFilter === "all" && !ownerTeam}
                  onClick={() => {
                    setSearch("");
                    setStatusFilter("all");
                    setOwnerTeam(undefined);
                  }}
                />
              </>
            }
          >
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
              className="p-4"
            >
              <AppTable apps={visible} onDelete={removeApp} />
            </QueryState>
          </LedgerCard>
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
