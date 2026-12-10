"use client";

// Cloud — one "understand, investigate, optimise" workspace (docs/CLOUD.md).
// Tabs follow the order people ask: is it healthy (Overview), what does it
// cost (Costs), what is there (Resources), how is it wired (Architecture),
// what would it cost elsewhere (Plan — instance comparison + IaC estimate).
// Which account is in view is the topbar switcher's job (CloudCrumb).

import { useEffect, useState } from "react";
import { FileCode2, Info, Plus, Scale, Search, Server } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useInfraCloudAccounts } from "@/hooks/api/useCloudAccounts";
import { useCloudOverview, useCloudSearch } from "@/hooks/api/useCloud";
import { Input } from "@/components/ui/input";
import { NoCloudAccounts } from "@/components/cloud/shared";
import { CloudAccountsModal } from "@/components/cloud/CloudAccountsModal";
import { AccountResourcesView } from "@/components/cloud/CloudResources";
import { TopologyCanvas } from "@/components/cloud/TopologyCanvas";
import { CloudSpend } from "@/components/cloud/CostViews";
import { CloudOverview, type AreaChip, type CloudTabTarget } from "@/components/cloud/CloudOverview";
import { ComparePlan } from "@/components/cloud/ComparePlan";
import { CostEstimate } from "@/components/cloud/CostEstimate";
import type { CloudFilter } from "@/lib/api/endpoints/cloud";
import { ChoiceGrid, ChoiceTile, Frame, Notice, StatusPill, statusTone } from "@/components/ops";
import { useCloudScope } from "@/lib/cloud-scope";

const TAB_IDS = ["overview", "costs", "resources", "architecture", "plan"] as const;
type TabId = (typeof TAB_IDS)[number];
type PlanMode = "compare" | "estimate";

/** Links written before the restructure still land somewhere sensible. */
const LEGACY_TABS: Record<string, TabId> = { topology: "architecture", cost: "costs", compare: "plan", estimate: "plan" };

export default function CloudPage() {
  // the account comes from the topbar switcher (CloudCrumb), shared through the scope store
  const { accountId: scopedAccount, setAccountId: setAccount, accountsOpen: connectOpen, setAccountsOpen: setConnectOpen } =
    useCloudScope();
  const [tab, setTab] = useState<TabId>("overview");
  const [planMode, setPlanMode] = useState<PlanMode>("compare");
  const [findingsChip, setFindingsChip] = useState<AreaChip>("all");
  const [problemsOnly, setProblemsOnly] = useState(false);
  const accountsQuery = useInfraCloudAccounts();
  const accounts = accountsQuery.data?.items ?? [];
  // a stale id (the account was removed, or is an edge provider) reads as "all accounts"
  const account =
    !accountsQuery.data || accounts.some((a) => a.id === scopedAccount) ? scopedAccount : "";
  // The switcher narrows the overview too; "all accounts" reads every one.
  const scopedFilter: CloudFilter = account ? { accountIds: [account] } : {};
  const overview = useCloudOverview(scopedFilter);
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
    if (raw === "estimate") setPlanMode("estimate");
    const wantedAccount = params.get("account");
    if (wantedAccount) setAccount(wantedAccount);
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

  const navigate = (target: CloudTabTarget, accountId?: string) => {
    if (accountId) setAccount(accountId);
    if (target === "plan") setPlanMode("compare");
    setTab(target);
  };
  // Resources, Costs and Architecture read ONE account; with "All accounts"
  // picked they show the first — say so instead of letting it pass silently.
  const fallbackName = !account && accounts.length > 1 ? accounts[0]?.name : null;
  const fallbackNote = fallbackName && (
    <Notice tone="info" icon={<Info />}>
      Showing <span className="font-medium text-foreground">{fallbackName}</span>. This view reads one account at a
      time — pick another in the account switcher at the top.
    </Notice>
  );

  return (
    <div className="@container w-full space-y-5 p-3 sm:p-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="min-w-0">
          <h1 className="text-2xl font-semibold tracking-tight">Cloud</h1>
          <p className="mt-1 text-[13px] text-muted-foreground">
            Health, spend and resources across your connected cloud accounts.
          </p>
        </div>
        {/* the one brand CTA on this screen */}
        <Button className="cta" onClick={() => setConnectOpen(true)}>
          <Plus className="size-4" />
          Connect account
        </Button>
      </div>

      <Tabs value={tab} onValueChange={(v) => setTab((v as TabId) ?? "overview")} className="space-y-4">
        <TabsList>
          <TabsTrigger value="overview">
            Overview
            {attention > 0 && <span className="ml-1.5 tabular-nums text-[11px] text-warn">{attention}</span>}
          </TabsTrigger>
          <TabsTrigger value="costs">Costs</TabsTrigger>
          <TabsTrigger value="resources">Resources</TabsTrigger>
          <TabsTrigger value="architecture">Architecture</TabsTrigger>
          <TabsTrigger value="plan">Plan</TabsTrigger>
        </TabsList>

        <TabsContent value="overview">
          <CloudOverview
            filter={scopedFilter}
            onNavigate={navigate}
            onScope={setAccount}
            onConnect={() => setConnectOpen(true)}
            chip={findingsChip}
            onChipChange={setFindingsChip}
          />
        </TabsContent>

        <TabsContent value="costs" className="space-y-3">
          {fallbackNote}
          <CloudSpend
            onConnect={() => setConnectOpen(true)}
            accountId={account}
            onOpenSavings={() => {
              // the bill is one account's — narrow the findings to it too
              if (!account && accounts[0]) setAccount(accounts[0].id);
              setFindingsChip("optimisation");
              setTab("overview");
            }}
          />
        </TabsContent>

        <TabsContent value="resources" className="space-y-3">
          {fallbackNote}
          <ResourcesTab
            onConnect={() => setConnectOpen(true)}
            accountId={account}
            onPickAccount={setAccount}
          />
        </TabsContent>

        {/* The canvas fills a flex parent, so it needs an explicit height here. */}
        <TabsContent value="architecture" className="space-y-3">
          {fallbackNote}
          <Frame
            className="flex h-[calc(100dvh-5rem)] min-h-[36rem] flex-col"
            bodyClassName="flex min-h-0 flex-1 flex-col space-y-0 p-0 sm:p-0"
          >
            <TopologyCanvas
              initialAccountId={account}
              hideAccountPicker
              problemsOnly={problemsOnly}
              onProblemsOnlyChange={setProblemsOnly}
            />
          </Frame>
        </TabsContent>

        <TabsContent value="plan" className="space-y-3">
          <ChoiceGrid label="What to plan">
            <ChoiceTile
              selected={planMode === "compare"}
              onSelect={() => setPlanMode("compare")}
              title="Compare instance prices"
              icon={<Scale />}
              hint="List prices across AWS, Azure and Google Cloud, and cheaper options for what you run."
            />
            <ChoiceTile
              selected={planMode === "estimate"}
              onSelect={() => setPlanMode("estimate")}
              title="Estimate Terraform"
              icon={<FileCode2 />}
              hint="Monthly cost of a Terraform or OpenTofu change before it is applied."
            />
          </ChoiceGrid>
          {/* docs/CCC.md — Terraform/OpenTofu estimate, cost diff, cross-cloud candidates */}
          {planMode === "compare" ? <ComparePlan initialAccountId={account} /> : <CostEstimate />}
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
}: {
  onConnect: () => void;
  /** the topbar switcher's account; "" = all, which shows the first */
  accountId: string;
  onPickAccount: (id: string) => void;
}) {
  const { data, isLoading } = useInfraCloudAccounts();
  const accounts = data?.items ?? [];
  const [q, setQ] = useState("");
  const search = useCloudSearch(q, {});
  const searching = q.trim().length >= 2;
  const selected = accounts.find((a) => a.id === accountId) ?? accounts[0];

  return (
    <Frame
      crumbs={[searching ? "Search results" : selected ? `${selected.name} resources` : "Resources"]}
      right={
        accounts.length > 0 && (
          <div className="relative">
            <Search className="pointer-events-none absolute top-1/2 left-2 size-3.5 -translate-y-1/2 text-muted-foreground" />
            <Input
              className="h-8 w-72 pl-7 text-sm"
              placeholder="Search every account — name, id, type, tag=value"
              value={q}
              onChange={(e) => setQ(e.target.value)}
            />
          </div>
        )
      }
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
