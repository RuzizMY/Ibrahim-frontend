"use client";

// Cloud — one page for everything about where the platform runs and what it
// costs: provider accounts, their live inventory, the service graph, and spend.
// Each was its own route before; they share the same accounts, so they share a page.

import { useEffect, useState } from "react";
import { Cloud, Plus, RefreshCw, Server } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { QueryState } from "@/components/api/QueryState";
import { useCloudAccounts } from "@/hooks/api/useCloudAccounts";
import { AccountPicker, CLOUD_PROVIDERS, NoCloudAccounts } from "@/components/cloud/shared";
import { CloudAccountRow, CloudAccountsModal } from "@/components/cloud/CloudAccountsModal";
import { AccountResourcesView } from "@/components/cloud/CloudResources";
import { TopologyCanvas } from "@/components/cloud/TopologyCanvas";
import { CloudSpend } from "@/components/cloud/CostViews";

const TAB_IDS = ["accounts", "resources", "topology", "cost"] as const;
type TabId = (typeof TAB_IDS)[number];

export default function CloudPage() {
  const [connectOpen, setConnectOpen] = useState(false);
  const [tab, setTab] = useState<TabId>("accounts");
  const [account, setAccount] = useState("");
  const accountsQuery = useCloudAccounts();
  const accounts = accountsQuery.data?.items ?? [];
  const connectedCount = accounts.filter((a) => a.status === "connected").length;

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

  return (
    <div className="p-6 space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="space-y-1">
          <h1 className="text-3xl font-bold tracking-tight">Cloud</h1>
          <p className="text-muted-foreground">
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
            <RefreshCw className="h-4 w-4" />
          </Button>
          <Button onClick={() => setConnectOpen(true)}>
            <Plus className="h-4 w-4" />
            Connect account
          </Button>
        </div>
      </div>

      <Tabs value={tab} onValueChange={(v) => setTab((v as TabId) ?? "accounts")} className="space-y-6">
        <TabsList>
          <TabsTrigger value="accounts">
            Accounts{accounts.length > 0 ? ` (${connectedCount}/${accounts.length})` : ""}
          </TabsTrigger>
          <TabsTrigger value="resources">Resources</TabsTrigger>
          <TabsTrigger value="topology">Topology</TabsTrigger>
          <TabsTrigger value="cost">Cost</TabsTrigger>
        </TabsList>

        <TabsContent value="accounts">
          <Card>
            <CardContent className="p-0">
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
                <div className="divide-y divide-border">
                  {accounts.map((account) => (
                    <CloudAccountRow key={account.id} account={account} />
                  ))}
                </div>
              </QueryState>
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="resources">
          <ResourcesTab onConnect={() => setConnectOpen(true)} initialAccountId={account} />
        </TabsContent>

        {/* The canvas fills a flex parent, so it needs an explicit height here. */}
        <TabsContent value="topology">
          <div className="flex h-[calc(100vh-16rem)] min-h-[28rem] flex-col overflow-hidden rounded-xl border border-border">
            <TopologyCanvas />
          </div>
        </TabsContent>

        <TabsContent value="cost">
          <CloudSpend onConnect={() => setConnectOpen(true)} initialAccountId={account} />
        </TabsContent>
      </Tabs>

      {connectOpen && <CloudAccountsModal onClose={() => setConnectOpen(false)} />}
    </div>
  );
}

function ResourcesTab({ onConnect, initialAccountId }: { onConnect: () => void; initialAccountId?: string }) {
  const { data, isLoading } = useCloudAccounts();
  const accounts = data?.items ?? [];
  const [selId, setSelId] = useState("");
  const selectedId = selId || initialAccountId || accounts[0]?.id || "";
  const selected = accounts.find((a) => a.id === selectedId);

  if (isLoading) {
    return (
      <Card>
        <CardContent className="flex h-40 items-center justify-center text-muted-foreground">
          <Server className="h-5 w-5 animate-pulse" />
        </CardContent>
      </Card>
    );
  }

  if (accounts.length === 0) {
    return (
      <Card>
        <CardContent className="p-0">
          <NoCloudAccounts
            hint="Connect an account to enumerate its live resources."
            onConnect={onConnect}
          />
        </CardContent>
      </Card>
    );
  }

  return (
    <div className="space-y-4">
      <AccountPicker accounts={accounts} selectedId={selectedId} onSelect={setSelId} />
      {selected && (
        <Card>
          <CardContent className="p-4">
            <AccountResourcesView account={selected} />
          </CardContent>
        </Card>
      )}
    </div>
  );
}
