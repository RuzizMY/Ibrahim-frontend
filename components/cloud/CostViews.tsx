"use client";

// The spend view rendered by the Cost tab of /cloud:
//   CloudSpend · real provider billing per connected account

import { useState } from "react";
import { Loader2 } from "lucide-react";
import { Frame, Meta } from "@/components/ops";
import { useWorkspaceSlug } from "@/lib/auth-store";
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

  const workspaceSlug = useWorkspaceSlug();

  return (
    <Frame
      crumbs={[workspaceSlug, "cloud", "cost", ...(selected ? [selected.name] : [])]}
      right={<Meta parts={["live provider billing"]} />}
      bodyClassName="p-0 sm:p-0 space-y-0"
    >
      {isLoading ? (
        <div className="flex h-40 items-center justify-center text-fg-subtle">
          <Loader2 className="size-5 animate-spin" />
        </div>
      ) : accounts.length === 0 ? (
        <NoCloudAccounts
          hint="Connect an account under Accounts to pull live billing and budgets."
          onConnect={onConnect}
        />
      ) : (
        <>
          <div className="border-b border-border px-3 py-2.5 sm:px-4">
            <AccountPicker accounts={accounts} selectedId={selectedId} onSelect={setSelId} />
          </div>
          {selected && (
            <div className="p-3 sm:p-4">
              <AccountCostView account={selected} />
            </div>
          )}
        </>
      )}
    </Frame>
  );
}
