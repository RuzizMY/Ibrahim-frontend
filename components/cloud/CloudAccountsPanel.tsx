"use client";

// Cloud account panes for /settings → Integrations. The list lives in the
// shared integrations rail beside every other connector; these are the two
// right-hand panes it opens. Credentials go to the vault.

import type { CloudAccount, CloudAccountProvider } from "@/lib/api/endpoints/cloud-accounts";
import { Panel } from "@/components/ops";
import { CloudAccountRow } from "@/components/cloud/CloudAccountsModal";
import { OAuthConnect } from "@/components/settings/OAuthConnect";
import { CloudConnectForm } from "@/components/cloud/CloudConnectForm";

export function CloudConnectPane({
  initialProvider,
  onCreated,
}: {
  initialProvider?: CloudAccountProvider;
  onCreated?: (account: CloudAccount) => void;
}) {
  return (
    <div className="mx-auto max-w-2xl px-4 py-5 sm:px-8 sm:py-7">
      <h2 className="mb-1 text-base font-semibold">Connect Cloud Account</h2>
      <p className="mb-6 text-[13px] text-muted-foreground">
        Pick a provider and enter its credentials. Connected accounts drive resource inventory, topology and cloud
        spend.
      </p>
      <CloudConnectForm key={initialProvider} initialProvider={initialProvider} onCreated={onCreated} />
    </div>
  );
}

export function CloudAccountDetail({ account }: { account: CloudAccount }) {
  const connected = account.config?.connectedVia === "oauth";
  const stack = account.config?.connectedVia === "cloudformation";
  return (
    <div className="mx-auto max-w-2xl px-4 py-5 sm:px-8 sm:py-7">
      <h2 className="mb-1 text-base font-semibold">{account.name}</h2>
      <p className="mb-6 text-[13px] text-muted-foreground">
        {stack
          ? "Test or remove this account. It reads through a role made by a CloudFormation stack; run Connect AWS again to replace the role."
          : connected
          ? "Test or remove this account. To renew or widen its access, sign in again below."
          : "Validate, reveal or remove the stored credentials for this account."}
      </p>
      <CloudAccountRow account={account} />
      {connected && (account.provider === "cloudflare" || account.provider === "digitalocean") && (
        <div className="mt-4">
          <OAuthConnect provider={account.provider} />
        </div>
      )}
      {Object.keys(account.config ?? {}).length > 0 && (
        <Panel title="Configuration" className="mt-4">
          <dl className="space-y-1">
            {Object.entries(account.config).filter(([k]) => k !== "connectedVia").map(([k, v]) => (
              <div key={k} className="flex gap-2 break-all text-xs">
                <dt className="shrink-0 text-fg-subtle">{k}</dt>
                <dd className="tabular-nums text-foreground">{String(v)}</dd>
              </div>
            ))}
          </dl>
        </Panel>
      )}
    </div>
  );
}
