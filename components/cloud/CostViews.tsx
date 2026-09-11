"use client";

// The spend view rendered by the Cost tab of /cloud:
//   CloudSpend · real provider billing per connected account

import { useState } from "react";
import { Loader2 } from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { useCloudAccounts } from "@/hooks/api/useCloudAccounts";
import { AccountPicker, NoCloudAccounts } from "@/components/cloud/shared";
import { AccountCostView } from "@/components/cloud/CloudCost";

export function CloudSpend({
  onConnect,
  initialAccountId,
}: {
  onConnect?: () => void;
  /** from `?account=` — a link at one bill must not open somebody else's */
  initialAccountId?: string;
}) {
  const { data, isLoading } = useCloudAccounts();
  const accounts = data?.items ?? [];
  const [selId, setSelId] = useState("");
  const selectedId = selId || initialAccountId || accounts[0]?.id || "";
  const selected = accounts.find((a) => a.id === selectedId);

  if (isLoading) {
    return (
      <Card>
        <CardContent className="flex h-40 items-center justify-center text-muted-foreground">
          <Loader2 className="h-5 w-5 animate-spin" />
        </CardContent>
      </Card>
    );
  }

  if (accounts.length === 0) {
    return (
      <Card>
        <CardContent className="p-0">
          <NoCloudAccounts
            hint="Connect an account under Accounts to pull live billing and budgets."
            onConnect={onConnect}
          />
        </CardContent>
      </Card>
    );
  }

  return (
    <div className="space-y-4">
      <div>
        <h2 className="text-lg font-semibold">Cloud spend</h2>
        <p className="text-sm text-muted-foreground">Live provider billing per connected account.</p>
      </div>
      <AccountPicker accounts={accounts} selectedId={selectedId} onSelect={setSelId} />
      {selected && (
        <Card>
          <CardContent className="p-4">
            <AccountCostView account={selected} />
          </CardContent>
        </Card>
      )}
    </div>
  );
}
