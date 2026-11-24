"use client";

// docs/APPS.md "Runtime → Cloud" — the cloud accounts and resources this
// environment actually routes through (an ALB listener rule driving its release
// traffic, today), with their live inventory, scoped to the account.

import { use } from "react";
import Link from "next/link";
import { Cloud } from "lucide-react";
import { Button } from "@/components/ui/button";
import { EmptyState, Frame, Meta } from "@/components/ops";
import { QueryState } from "@/components/api/QueryState";
import { AccountResourcesView } from "@/components/cloud/CloudResources";
import { AppServers } from "@/components/cloud/AppServers";
import { AppSection } from "@/components/apps/story/AppSection";
import { useScopedRelations } from "@/components/apps/story/useScopedRelations";
import { useCloudAccount } from "@/hooks/api/useCloudAccounts";
import type { AppRelation } from "@/lib/api/endpoints/applications";

export default function AppCloudPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const { query, items: accounts } = useScopedRelations(id, "cloud_account");
  const { items: resources } = useScopedRelations(id, "cloud_resource");

  return (
    <AppSection
      appId={id}
      eyebrow="runtime · cloud"
      title="Cloud"
      description="The cloud accounts and resources this environment runs through — linked by id from its configuration, not by a name or tag match."
    >
      <QueryState isLoading={query.isLoading} isError={query.isError} error={query.error}>
        {accounts.length === 0 ? (
          <EmptyState
            icon={<Cloud />}
            title="No cloud resource is linked to this environment"
            description="An AWS load balancer used for release traffic links its account here; anything else can be added as a relationship."
            action={
              <Button variant="outline" size="sm" render={<Link href={`/apps/${id}/relations`} />}>
                Add a relationship
              </Button>
            }
          />
        ) : (
          <>
            {resources.length > 0 && (
              <Frame crumbs={["cloud", "linked resources"]}>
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
        )}
      </QueryState>
      <AppServers appId={id} />
    </AppSection>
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
