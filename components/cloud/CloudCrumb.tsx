"use client";

// Topbar scope on /cloud:   workspace / Production AWS ⌄
// Picks which connected account every /cloud tab looks at. "All accounts" is
// the overview across them; tabs that show one account (Resources, Costs,
// Architecture) fall back to the first. Edge providers (Cloudflare) are not
// listed — they live in /cloudflare.

import { useState } from "react";
import { Check, ChevronsUpDown, Cloud, Layers, Settings2 } from "lucide-react";
import { Popover } from "@/components/pages/database/ui/Popover";
import { SearchMenu, crumbButton } from "@/components/layout/crumb-menu";
import { StatusDot, statusTone } from "@/components/ops";
import { IntegrationMark } from "@/components/settings/IntegrationMark";
import { CLOUD_PROVIDERS } from "@/components/cloud/shared";
import { useInfraCloudAccounts } from "@/hooks/api/useCloudAccounts";
import { useCloudScope } from "@/lib/cloud-scope";

/** Routes that show the cloud-account scope. */
export function cloudCrumbKey(pathname: string): string | null {
  return pathname === "/cloud" ? pathname : null;
}

const providerLabel = (p: string) => CLOUD_PROVIDERS.find((x) => x.key === p)?.label ?? p;

const ALL = "__all__";

export function CloudCrumb(_props: { id: string }) {
  const { data, isLoading } = useInfraCloudAccounts();
  const accounts = data?.items ?? [];
  const { accountId, setAccountId, setAccountsOpen } = useCloudScope();
  const [open, setOpen] = useState(false);
  const current = accounts.find((a) => a.id === accountId) ?? null;

  const items = [
    { key: ALL, label: "All accounts", group: null as string | null, account: null },
    ...accounts.map((a) => ({ key: a.id, label: a.name, group: providerLabel(a.provider), account: a })),
  ];

  return (
    <Popover
      open={open}
      onOpenChange={setOpen}
      className="w-max min-w-72 max-w-[min(28rem,calc(100vw-1rem))] p-0"
      trigger={
        <button type="button" aria-label="Switch cloud account" className={crumbButton}>
          {current ? (
            <IntegrationMark
              id={current.provider}
              label={providerLabel(current.provider)}
              className="size-3.5"
              fallback={<Cloud aria-hidden className="size-3.5 shrink-0 text-muted-foreground" />}
            />
          ) : (
            <Layers aria-hidden className="size-3.5 shrink-0 text-muted-foreground" />
          )}
          <span className="truncate">{current?.name ?? "All accounts"}</span>
          {current && current.status !== "connected" && (
            <StatusDot status={statusTone(current.status)} />
          )}
          <ChevronsUpDown aria-hidden className="size-3.5 shrink-0 opacity-50" />
        </button>
      }
    >
      <SearchMenu
        items={items}
        isLoading={isLoading}
        placeholder="Find a cloud account"
        empty="No connected account matches."
        onPick={(it) => {
          setOpen(false);
          setAccountId(it.key === ALL ? "" : it.key);
        }}
        render={(it) => (
          <>
            {it.account ? (
              <IntegrationMark
                id={it.account.provider}
                label={providerLabel(it.account.provider)}
                className="size-3.5"
                fallback={<Cloud aria-hidden className="size-3.5 shrink-0 text-muted-foreground" />}
              />
            ) : (
              <Layers aria-hidden className="size-3.5 shrink-0 text-muted-foreground" />
            )}
            <span className="min-w-0 flex-1 truncate">{it.label}</span>
            {it.account && <StatusDot status={statusTone(it.account.status)} />}
            {(it.key === ALL ? !current : it.key === current?.id) && (
              <Check aria-hidden className="size-4 shrink-0" />
            )}
          </>
        )}
        footer={
          <button
            type="button"
            onClick={() => {
              setOpen(false);
              setAccountsOpen(true);
            }}
            className="flex h-8 w-full items-center gap-2 rounded-md px-2 text-sm hover:bg-accent"
          >
            <Settings2 aria-hidden className="size-4" />
            Manage accounts
          </button>
        }
      />
    </Popover>
  );
}
