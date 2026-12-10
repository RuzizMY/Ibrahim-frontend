"use client";

// The spend view rendered by the Cost tab of /cloud:
//   CloudSpend · real provider billing per connected account

import { Loader2 } from "lucide-react";
import { Frame, Meta } from "@/components/ops";
import { useWorkspaceSlug } from "@/lib/auth-store";
import { useInfraCloudAccounts } from "@/hooks/api/useCloudAccounts";
import { NoCloudAccounts } from "@/components/cloud/shared";
import { AccountCostView } from "@/components/cloud/CloudCost";

export function CloudSpend({
  onConnect,
  accountId,
}: {
  onConnect?: () => void;
  /** the topbar switcher's account (or `?account=`); "" = all, which shows the first */
  accountId: string;
}) {
  const { data, isLoading } = useInfraCloudAccounts();
  const accounts = data?.items ?? [];
  const selected = accounts.find((a) => a.id === accountId) ?? accounts[0];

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
        selected && (
          <div className="p-3 sm:p-4">
            <AccountCostView account={selected} />
          </div>
        )
      )}
    </Frame>
  );
}
