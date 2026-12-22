"use client";

// The cloud part of an application's Hosting page: the cloud accounts and
// resources this environment actually routes through (an ALB listener rule
// driving its release traffic, today), with their live inventory, scoped to the
// account. Linked by id from configuration, never by a name or tag match.
// Renders nothing when no account is linked.

import { Frame, Meta } from "@/components/ops";
import { QueryState } from "@/components/api/QueryState";
import { AccountResourcesView } from "@/components/cloud/CloudResources";
import { useScopedRelations } from "@/components/apps/story/useScopedRelations";
import { useCloudAccount } from "@/hooks/api/useCloudAccounts";
import type { AppRelation } from "@/lib/api/endpoints/applications";

export function CloudHosting({ appId }: { appId: string }) {
  const { items: accounts } = useScopedRelations(appId, "cloud_account");
  const { items: resources } = useScopedRelations(appId, "cloud_resource");
  if (accounts.length === 0) return null;
  return (
    <>
      {resources.length > 0 && (
        <Frame crumbs={["cloud", "Linked cloud resources"]}>
          <ul className="space-y-1.5 text-xs">
            {resources.map((r) => (
              <li key={r.key}>
                <span className="text-foreground">{r.entity.name}</span>
                <Meta className="block truncate text-[11px]" parts={[r.entity.id, r.entity.ref.region ?? "", r.evidence]} />
              </li>
            ))}
          </ul>
        </Frame>
      )}
      {accounts.map((a) => (
        <AccountBlock key={a.key} rel={a} />
      ))}
    </>
  );
}

function AccountBlock({ rel }: { rel: AppRelation }) {
  const account = useCloudAccount(rel.entity.id);
  return (
    <QueryState isLoading={account.isLoading} isError={account.isError} error={account.error}>
      {account.data && <AccountResourcesView account={account.data} />}
    </QueryState>
  );
}
