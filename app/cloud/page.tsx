"use client";

// Cloud — one "understand, investigate, optimise" workspace (docs/CLOUD.md).
// Overview answers "is the platform healthy, what needs attention, what costs
// are changing" first; Architecture, Resources, Costs and Compare & plan hold
// the evidence. Accounts are connection management, so they live behind the
// Accounts button instead of occupying the default view.

import { useEffect, useState } from "react";
import { Plus, Search, Server, Settings2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useInfraCloudAccounts } from "@/hooks/api/useCloudAccounts";
import { useCloudOverview, useCloudSearch, useCloudViews } from "@/hooks/api/useCloud";
import { Input } from "@/components/ui/input";
import { NoCloudAccounts } from "@/components/cloud/shared";
import { CloudAccountsModal } from "@/components/cloud/CloudAccountsModal";
import { AccountResourcesView } from "@/components/cloud/CloudResources";
import { TopologyCanvas } from "@/components/cloud/TopologyCanvas";
import { CloudSpend } from "@/components/cloud/CostViews";
import { CloudOverview, type CloudTabTarget } from "@/components/cloud/CloudOverview";
import { ComparePlan } from "@/components/cloud/ComparePlan";
import { CostEstimate } from "@/components/cloud/CostEstimate";
import { CloudViewBar } from "@/components/cloud/CloudViews";
import type { CloudFilter, CloudSavedView } from "@/lib/api/endpoints/cloud";
import { Frame, StatusPill, statusTone } from "@/components/ops";
import { useWorkspaceSlug } from "@/lib/auth-store";
import { useCloudScope } from "@/lib/cloud-scope";

const TAB_IDS = ["overview", "architecture", "resources", "costs", "compare", "estimate"] as const;
type TabId = (typeof TAB_IDS)[number];

/** Links written before the restructure still land somewhere sensible. */
const LEGACY_TABS: Record<string, TabId> = { topology: "architecture", cost: "costs" };

export default function CloudPage() {
  // the account comes from the topbar switcher (CloudCrumb), shared through the scope store
  const { accountId: scopedAccount, setAccountId: setAccount, accountsOpen: connectOpen, setAccountsOpen: setConnectOpen } =
    useCloudScope();
  const [tab, setTab] = useState<TabId>("overview");
  const [filter, setFilter] = useState<CloudFilter>({});
  const [viewId, setViewId] = useState<string | null>(null);
  const [wantedViewId, setWantedViewId] = useState<string | null>(null);
  const accountsQuery = useInfraCloudAccounts();
  const views = useCloudViews();
  const accounts = accountsQuery.data?.items ?? [];
  // a stale id (the account was removed, or is an edge provider) reads as "all accounts"
  const account =
    !accountsQuery.data || accounts.some((a) => a.id === scopedAccount) ? scopedAccount : "";
  // The switcher narrows the overview too, unless a saved view already names accounts.
  const scopedFilter: CloudFilter =
    account && !filter.accountIds?.length ? { ...filter, accountIds: [account] } : filter;
  const overview = useCloudOverview(scopedFilter);
  const connectedCount = accounts.filter((a) => a.status === "connected").length;
  const workspaceSlug = useWorkspaceSlug();
  const attention = overview.data?.findings.filter((f) => f.severity !== "info").length ?? 0;

  // `?tab=costs&account=<id>` — every pointer at a bill (an assistant citation, a
  // link out of an analysis) has to land on the account it is about. Read after
  // mount rather than through `useSearchParams`, which would force a Suspense
  // boundary. `?tab=accounts` opens the account manager.
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const raw = params.get("tab");
    /* eslint-disable react-hooks/set-state-in-effect -- one-time hydration from the URL */
    if (raw === "accounts") setConnectOpen(true);
    const wanted = (raw && LEGACY_TABS[raw]) || raw;
    if (wanted && (TAB_IDS as readonly string[]).includes(wanted)) setTab(wanted as TabId);
    const wantedAccount = params.get("account");
    if (wantedAccount) setAccount(wantedAccount);
    setWantedViewId(params.get("view"));
    /* eslint-enable react-hooks/set-state-in-effect */
  }, [setAccount, setConnectOpen]);

  // `?account=` stays the shareable link to the account on screen.
  useEffect(() => {
    const url = new URL(window.location.href);
    if (account) url.searchParams.set("account", account);
    else url.searchParams.delete("account");
    window.history.replaceState(null, "", url);
  }, [account]);

  // the dialog is page state in the store; leaving the page must not leave it open
  useEffect(() => () => setConnectOpen(false), [setConnectOpen]);

  const applyView = (view: CloudSavedView | null) => {
    setViewId(view?.id ?? null);
    setFilter(view?.filters ?? {});
    if (view) setTab(view.tab);
    if (view?.filters.accountIds?.length === 1) setAccount(view.filters.accountIds[0]!);
    // `?view=` is the shareable link to a view; keep it in step without a navigation
    const url = new URL(window.location.href);
    if (view) url.searchParams.set("view", view.id);
    else url.searchParams.delete("view");
    window.history.replaceState(null, "", url);
  };

  // `?view=<id>` opens a saved view once the list has loaded — adjusted during
  // render (React's "state from a previous render" pattern), not in an effect.
  if (wantedViewId && views.data) {
    const view = views.data.items.find((v) => v.id === wantedViewId);
    setWantedViewId(null);
    if (view) {
      setViewId(view.id);
      setFilter(view.filters);
      setTab(view.tab);
    }
  }

  // A filter naming one account is also "the account" every tab opens on.
  const focusAccount = filter.accountIds?.length === 1 ? filter.accountIds[0]! : account;

  const navigate = (target: CloudTabTarget, accountId?: string) => {
    if (accountId) setAccount(accountId);
    setTab(target);
  };

  return (
    <div className="@container w-full space-y-5 p-3 sm:p-4">
      <div className="flex flex-wrap items-end justify-between gap-3 pb-3">
        <div className="min-w-0">
          <h1 className="text-2xl font-semibold tracking-tight">Cloud</h1>
          <p className="mt-1 text-[13px] text-muted-foreground">
            Is the platform healthy, what needs attention, what it costs — and what to do next.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button variant="outline" onClick={() => setConnectOpen(true)}>
            <Settings2 className="size-4" />
            Accounts
            {accounts.length > 0 && (
              <span className="tabular-nums text-[11px] text-fg-subtle">
                {connectedCount}/{accounts.length}
              </span>
            )}
          </Button>
          {/* the one brand CTA on this screen */}
          <Button className="cta" onClick={() => setConnectOpen(true)}>
            <Plus className="size-4" />
            Connect account
          </Button>
        </div>
      </div>

      <CloudViewBar
        tab={tab === "estimate" ? "compare" : tab}
        filter={filter}
        onFilter={(f) => setFilter(f)}
        activeViewId={viewId}
        onApplyView={applyView}
      />

      <Tabs value={tab} onValueChange={(v) => setTab((v as TabId) ?? "overview")} className="space-y-3">
        <TabsList>
          <TabsTrigger value="overview">
            Overview
            {attention > 0 && <span className="ml-1.5 tabular-nums text-[11px] text-warn">{attention}</span>}
          </TabsTrigger>
          <TabsTrigger value="architecture">Architecture</TabsTrigger>
          <TabsTrigger value="resources">Resources</TabsTrigger>
          <TabsTrigger value="costs">Costs &amp; optimisation</TabsTrigger>
          <TabsTrigger value="compare">Compare &amp; plan</TabsTrigger>
          <TabsTrigger value="estimate">Estimate IaC</TabsTrigger>
        </TabsList>

        <TabsContent value="overview">
          <CloudOverview filter={scopedFilter} onNavigate={navigate} onConnect={() => setConnectOpen(true)} />
        </TabsContent>

        {/* The canvas fills a flex parent, so it needs an explicit height here. */}
        <TabsContent value="architecture">
          <Frame
            crumbs={[workspaceSlug, "cloud", "Architecture"]}
            className="flex h-[calc(100dvh-5rem)] min-h-[36rem] flex-col"
            bodyClassName="flex min-h-0 flex-1 flex-col space-y-0 p-0 sm:p-0"
          >
            <TopologyCanvas
              initialAccountId={focusAccount}
              hideAccountPicker
              problemsOnly={!!filter.problemsOnly}
              onProblemsOnlyChange={(v) => setFilter((f) => ({ ...f, problemsOnly: v || undefined }))}
            />
          </Frame>
        </TabsContent>

        <TabsContent value="resources">
          <ResourcesTab
            onConnect={() => setConnectOpen(true)}
            accountId={focusAccount}
            onPickAccount={setAccount}
            workspaceSlug={workspaceSlug}
            filter={filter}
          />
        </TabsContent>

        <TabsContent value="costs">
          <CloudSpend onConnect={() => setConnectOpen(true)} accountId={focusAccount} />
        </TabsContent>

        <TabsContent value="compare">
          <ComparePlan initialAccountId={focusAccount} />
        </TabsContent>

        {/* docs/CCC.md — Terraform/OpenTofu estimate, cost diff, cross-cloud candidates */}
        <TabsContent value="estimate">
          <CostEstimate />
        </TabsContent>
      </Tabs>

      {connectOpen && <CloudAccountsModal onClose={() => setConnectOpen(false)} />}
    </div>
  );
}

function ResourcesTab({
  onConnect,
  accountId,
  onPickAccount,
  workspaceSlug,
  filter,
}: {
  onConnect: () => void;
  /** the topbar switcher's account; "" = all, which shows the first */
  accountId: string;
  onPickAccount: (id: string) => void;
  workspaceSlug: string;
  filter: CloudFilter;
}) {
  const { data, isLoading } = useInfraCloudAccounts();
  const accounts = data?.items ?? [];
  const [q, setQ] = useState("");
  const search = useCloudSearch(q, filter);
  const searching = q.trim().length >= 2;
  const selected = accounts.find((a) => a.id === accountId) ?? accounts[0];

  return (
    <Frame
      crumbs={[workspaceSlug, "cloud", "resources", ...(selected ? [selected.name] : [])]}
      bodyClassName="p-0 sm:p-0 space-y-0"
    >
      {isLoading ? (
        <div className="flex h-40 items-center justify-center text-fg-subtle">
          <Server className="size-5 animate-pulse" />
        </div>
      ) : accounts.length === 0 ? (
        <NoCloudAccounts
          hint="Connect an account to enumerate its live resources."
          onConnect={onConnect}
        />
      ) : (
        <>
          <div className="flex flex-wrap items-center gap-3 border-b border-border px-3 py-2.5 sm:px-4">
            <div className="relative">
              <Search className="pointer-events-none absolute top-1/2 left-2 size-3.5 -translate-y-1/2 text-muted-foreground" />
              <Input
                className="h-8 w-64 pl-7 text-sm"
                placeholder="Search every account — name, id, type, tag=value"
                value={q}
                onChange={(e) => setQ(e.target.value)}
              />
            </div>
          </div>
          {searching ? (
            <div className="p-3 sm:p-4">
              {search.isLoading ? (
                <div className="flex h-24 items-center justify-center text-fg-subtle">
                  <Server className="size-5 animate-pulse" />
                </div>
              ) : (
                <div className="space-y-2">
                  <p className="text-xs text-muted-foreground">
                    {search.data?.total ?? 0} match{search.data?.total === 1 ? "" : "es"}
                    {search.data && search.data.total > search.data.items.length && ` · first ${search.data.items.length} shown`}
                    {" "}· searched the cached inventory, not the providers directly
                  </p>
                  {search.data?.unreadable.map((u) => (
                    <p key={u.accountId} className="text-xs text-warn">
                      {u.name} could not be searched: {u.error}
                    </p>
                  ))}
                  <ul className="divide-y divide-border rounded-lg border border-border bg-card">
                    {search.data?.items.map((h) => (
                      <li key={`${h.accountId}:${h.resource.id}`}>
                        <button
                          type="button"
                          className="flex w-full items-center gap-3 px-3 py-2 text-left text-sm hover:bg-muted/40"
                          onClick={() => {
                            onPickAccount(h.accountId);
                            setQ("");
                          }}
                        >
                          <StatusPill status={statusTone(h.resource.status)} className="w-[86px] justify-center">
                            {h.resource.status}
                          </StatusPill>
                          <span className="min-w-0 flex-1 truncate text-foreground">{h.resource.name}</span>
                          <span className="hidden truncate text-xs text-muted-foreground sm:inline">
                            {String(h.resource.metadata?.service ?? h.resource.type)} · {h.resource.region}
                          </span>
                          <span className="text-xs text-muted-foreground">{h.accountName}</span>
                          <span className="text-[11px] text-fg-subtle">matched {h.matched}</span>
                        </button>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          ) : selected && (
            <div className="p-3 sm:p-4">
              <AccountResourcesView account={selected} />
            </div>
          )}
        </>
      )}
    </Frame>
  );
}
