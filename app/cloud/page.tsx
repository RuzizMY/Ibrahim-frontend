"use client";

// Cloud — one page for everything about where the platform runs and what it
// costs: provider accounts, their live inventory, the service graph, and spend.
// Each was its own route before; they share the same accounts, so they share a page.

import { useEffect, useState } from "react";
import { Cloud, Plus, RefreshCw, Server } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { QueryState } from "@/components/api/QueryState";
import { useCloudAccounts } from "@/hooks/api/useCloudAccounts";
import { AccountPicker, CLOUD_PROVIDERS, NoCloudAccounts } from "@/components/cloud/shared";
import { CloudAccountRow, CloudAccountsModal } from "@/components/cloud/CloudAccountsModal";
import { AccountResourcesView } from "@/components/cloud/CloudResources";
import { TopologyCanvas } from "@/components/cloud/TopologyCanvas";
import { CloudSpend } from "@/components/cloud/CostViews";
import { Eyebrow, Frame, KpiRow, KpiTile, Meta } from "@/components/ops";
import { useWorkspaceSlug } from "@/lib/auth-store";

const TAB_IDS = ["accounts", "resources", "topology", "cost"] as const;
type TabId = (typeof TAB_IDS)[number];

export default function CloudPage() {
  const [connectOpen, setConnectOpen] = useState(false);
  const [tab, setTab] = useState<TabId>("accounts");
  const [account, setAccount] = useState("");
  const accountsQuery = useCloudAccounts();
  const accounts = accountsQuery.data?.items ?? [];
  const connectedCount = accounts.filter((a) => a.status === "connected").length;
  const workspaceSlug = useWorkspaceSlug();

  // `?tab=cost&account=<id>` — every pointer at a bill (an assistant citation, a
  // link out of an analysis) has to land on the account it is about, not on the
  // first one in the list. Read after mount rather than through
  // `useSearchParams`, which would force this page behind a Suspense boundary.
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const wanted = params.get("tab") as TabId | null;
    if (wanted && TAB_IDS.includes(wanted)) setTab(wanted);
    const wantedAccount = params.get("account");
    if (wantedAccount) setAccount(wantedAccount);
  }, []);

  const erroredCount = accounts.filter((a) => a.status === "error").length;
  const providerCount = new Set(accounts.map((a) => a.provider)).size;

  return (
    <div className="@container mx-auto w-full max-w-7xl space-y-5 p-4 lg:p-6">
      <div className="flex flex-wrap items-end justify-between gap-3 pb-3">
        <div className="min-w-0">
          <Eyebrow>platform · cloud</Eyebrow>
          <h1 className="mt-1.5 text-2xl font-semibold tracking-tight">Cloud</h1>
          <p className="mt-1 text-[13px] text-muted-foreground">
            Provider accounts, the resources they expose, how they connect, and what they cost.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button
            variant="outline"
            size="icon"
            aria-label="Refresh accounts"
            onClick={() => accountsQuery.refetch()}
          >
            <RefreshCw className="size-4" />
          </Button>
          {/* the one brand CTA on this screen */}
          <Button className="cta" onClick={() => setConnectOpen(true)}>
            <Plus className="size-4" />
            Connect account
          </Button>
        </div>
      </div>

      <KpiRow>
        <KpiTile
          label="Accounts"
          status={accounts.length > 0 ? "ok" : "neutral"}
          value={accountsQuery.isLoading ? "…" : accounts.length}
          hint={`${providerCount} provider${providerCount === 1 ? "" : "s"}`}
        />
        <KpiTile
          label="Connected"
          status={connectedCount > 0 ? "ok" : "neutral"}
          value={accountsQuery.isLoading ? "…" : connectedCount}
          unit={accounts.length > 0 ? `/ ${accounts.length}` : undefined}
          hint="credentials verified"
        />
        <KpiTile
          label="Errored"
          status={erroredCount > 0 ? "error" : "ok"}
          value={accountsQuery.isLoading ? "…" : erroredCount}
          hint={erroredCount > 0 ? "test the account to see why" : "none failing"}
        />
        <KpiTile
          label="Untested"
          status={accounts.length - connectedCount - erroredCount > 0 ? "warn" : "neutral"}
          value={accountsQuery.isLoading ? "…" : accounts.length - connectedCount - erroredCount}
          hint="status unknown"
        />
      </KpiRow>

      <Tabs value={tab} onValueChange={(v) => setTab((v as TabId) ?? "accounts")} className="space-y-3">
        <TabsList>
          <TabsTrigger value="accounts">
            Accounts
            {accounts.length > 0 && (
              <span className="ml-1.5 tabular-nums text-[11px] text-fg-subtle">
                {connectedCount}/{accounts.length}
              </span>
            )}
          </TabsTrigger>
          <TabsTrigger value="resources">Resources</TabsTrigger>
          <TabsTrigger value="topology">Topology</TabsTrigger>
          <TabsTrigger value="cost">Cost</TabsTrigger>
        </TabsList>

        <TabsContent value="accounts">
          <Frame
            crumbs={[workspaceSlug, "cloud", "accounts"]}
            right={<Meta parts={[`${accounts.length} accounts`, `${connectedCount} connected`]} />}
          >
            <QueryState
              isLoading={accountsQuery.isLoading}
              isError={accountsQuery.isError}
              error={accountsQuery.error}
              isEmpty={accounts.length === 0}
              emptyIcon={Cloud}
              emptyTitle="No cloud account connected"
              emptyText={`Connect ${CLOUD_PROVIDERS.map((p) => p.label).slice(0, 3).join(", ")} or another provider to enumerate resources and pull spend.`}
              onRetry={() => accountsQuery.refetch()}
            >
              <div className="space-y-3">
                {accounts.map((account) => (
                  <CloudAccountRow key={account.id} account={account} />
                ))}
              </div>
            </QueryState>
          </Frame>
        </TabsContent>

        <TabsContent value="resources">
          <ResourcesTab
            onConnect={() => setConnectOpen(true)}
            initialAccountId={account}
            workspaceSlug={workspaceSlug}
          />
        </TabsContent>

        {/* The canvas fills a flex parent, so it needs an explicit height here. */}
        <TabsContent value="topology">
          <Frame
            crumbs={[workspaceSlug, "cloud", "topology"]}
            className="flex h-[calc(100vh-16rem)] min-h-[28rem] flex-col"
            bodyClassName="flex min-h-0 flex-1 flex-col space-y-0 p-0 sm:p-0"
          >
            <TopologyCanvas />
          </Frame>
        </TabsContent>

        <TabsContent value="cost">
          <CloudSpend onConnect={() => setConnectOpen(true)} initialAccountId={account} />
        </TabsContent>
      </Tabs>

      {connectOpen && <CloudAccountsModal onClose={() => setConnectOpen(false)} />}
    </div>
  );
}

function ResourcesTab({
  onConnect,
  initialAccountId,
  workspaceSlug,
}: {
  onConnect: () => void;
  initialAccountId?: string;
  workspaceSlug: string;
}) {
  const { data, isLoading } = useCloudAccounts();
  const accounts = data?.items ?? [];
  const [selId, setSelId] = useState("");
  const selectedId = selId || initialAccountId || accounts[0]?.id || "";
  const selected = accounts.find((a) => a.id === selectedId);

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
          <div className="border-b border-border px-3 py-2.5 sm:px-4">
            <AccountPicker accounts={accounts} selectedId={selectedId} onSelect={setSelId} />
          </div>
          {selected && (
            <div className="p-3 sm:p-4">
              <AccountResourcesView account={selected} />
            </div>
          )}
        </>
      )}
    </Frame>
  );
}
