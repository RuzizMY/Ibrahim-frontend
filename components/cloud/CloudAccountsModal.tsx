"use client";

// Cloud provider credentials — connect / test / reveal / delete.
// Credentials are written to the backend vault; responses are masked.

import { useState } from "react";
import { Button } from "@/components/ui/button";
import {
  Cloud,
  Eye,
  EyeOff,
  KeyRound,
  Loader2,
  Server,
  ShieldCheck,
  Trash2,
  X,
} from "lucide-react";
import {
  useInfraCloudAccounts,
  useDeleteCloudAccount,
  useTestCloudAccount,
  useRevealCloudAccount,
} from "@/hooks/api/useCloudAccounts";
import type { CloudAccount } from "@/lib/api/endpoints/cloud-accounts";
import Link from "next/link";
import { CLOUD_PROVIDERS, INFRA_CLOUD_PROVIDERS } from "@/components/cloud/shared";
import { EmptyState, Pill, StatusDot, StatusPill, confirmAction, statusTone } from "@/components/ops";
import { CloudConnectForm } from "@/components/cloud/CloudConnectForm";
import { CreateServerWizard } from "@/components/cloud/CreateServerWizard";
import { useServerAccounts, useServerCapability } from "@/hooks/api/useCloudServers";

/**
 * docs/BARE_HOST.md C1 — "Create server" on an account connected for it, offered per
 * capability: hidden when the account may not create (the wizard names what to grant).
 */
function CreateServerButton({ accountId }: { accountId: string }) {
  const servers = useServerAccounts();
  const ready = (servers.data?.items ?? []).some((a) => a.id === accountId && a.provisioningReady);
  const cap = useServerCapability(ready ? accountId : null);
  const [open, setOpen] = useState(false);
  if (!ready || !cap.data || cap.data.capability.state === "denied") return null;
  return (
    <>
      <Button variant="ghost" size="sm" className="h-6 gap-1 px-2 text-[11px]" onClick={() => setOpen(true)}>
        <Server className="size-3" /> Create server
      </Button>
      <CreateServerWizard open={open} onOpenChange={setOpen} defaultAccountId={accountId} />
    </>
  );
}

export function CloudAccountRow({ account }: { account: CloudAccount }) {
  const spec = CLOUD_PROVIDERS.find((p) => p.key === account.provider);
  const deleteM = useDeleteCloudAccount();
  const testM = useTestCloudAccount();
  const revealM = useRevealCloudAccount();
  const [revealed, setRevealed] = useState<Record<string, string> | null>(null);
  const [show, setShow] = useState(false);

  // made by signing in: there is no key to reveal, and access is renewed by signing in again
  const stack = account.config?.connectedVia === "cloudformation";
  const connected = account.config?.connectedVia === "oauth" || stack;

  const handleReveal = () => {
    if (revealed) { setShow((s) => !s); return; }
    revealM.mutate(account.id, { onSuccess: (res) => { setRevealed(res.secrets); setShow(true); } });
  };

  return (
    <div className="space-y-2.5 rounded-lg border border-border bg-elev-2 p-3.5">
      <div className="flex items-center gap-2.5">
        <StatusDot status={statusTone(account.status)} />
        <span className="min-w-0 truncate text-[13px] font-medium text-foreground">{account.name}</span>
        <Pill className="shrink-0 px-2 py-0 text-[11px]">{spec?.label ?? account.provider}</Pill>
        <div className="ml-auto flex items-center gap-1">
          <StatusPill status={statusTone(account.status)} className="mr-1 hidden w-[74px] justify-center sm:inline-flex">
            {account.status}
          </StatusPill>
          <CreateServerButton accountId={account.id} />
          <Button
            variant="ghost"
            size="sm"
            className="h-6 px-2 text-[11px]"
            disabled={testM.isPending}
            onClick={() => testM.mutate(account.id)}
          >
            {testM.isPending ? <Loader2 className="size-3 animate-spin" /> : "Test"}
          </Button>
          {!connected && <Button
            variant="ghost"
            size="sm"
            className="h-6 gap-1 px-2 text-[11px]"
            disabled={revealM.isPending}
            onClick={handleReveal}
          >
            {revealM.isPending ? <Loader2 className="size-3 animate-spin" /> : show ? <EyeOff className="size-3" /> : <Eye className="size-3" />}
            {show ? "Hide" : "Reveal"}
          </Button>}
          <Button
            variant="ghost"
            size="icon"
            className="size-6 text-fg-subtle hover:bg-error/12 hover:text-error"
            aria-label="Delete account"
            onClick={async () => {
              if (
                await confirmAction({
                  title: `Delete cloud account ${account.name}?`,
                  description: "Its stored credentials are removed from the vault. This cannot be undone.",
                  confirmLabel: "Delete account",
                  tone: "danger",
                  typed: account.name,
                })
              ) {
                deleteM.mutate(account.id);
              }
            }}
          >
            <Trash2 className="size-3" />
          </Button>
        </div>
      </div>

      {account.statusMessage && (
        <p className="text-[11px] text-fg-subtle">{account.statusMessage}</p>
      )}

      {/* Masked secret keys */}
      <div className="flex flex-wrap gap-1">
        {connected && (
          <span className="text-[11px] text-muted-foreground">
            {stack
              ? "Connected with a CloudFormation stack: a read-only role, no key stored. Delete the stack in AWS to revoke."
              : "Connected by signing in. No key is stored to copy."}
          </span>
        )}
        {!connected && Object.keys(account.secrets).map((k) => (
          <span key={k} className="inline-flex items-center gap-1 rounded-md bg-elev-3 px-1.5 py-0.5 text-[11px] text-muted-foreground">
            <KeyRound className="size-3 text-fg-subtle" /> {k}: ••••
          </span>
        ))}
      </div>

      {/* Revealed plaintext */}
      {show && revealed && (
        <div className="space-y-1 rounded-md bg-warn/12 p-2.5">
          <div className="flex items-center gap-1.5 text-[11px] font-medium text-warn">
            <ShieldCheck className="size-3" /> Revealed credentials
          </div>
          {Object.entries(revealed).map(([k, v]) => (
            <div key={k} className="break-all font-mono text-[11px]">
              <span className="text-muted-foreground">{k}:</span>{" "}
              <span className="text-foreground">{v}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

export function CloudAccountsModal({ onClose }: { onClose: () => void }) {
  const { data, isLoading } = useInfraCloudAccounts();
  const accounts = data?.items ?? [];

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-background/60 backdrop-blur-sm">
      <div className="surface-highlight flex max-h-[86vh] w-[760px] max-w-[calc(100vw-2rem)] flex-col overflow-hidden rounded-xl border border-border bg-card">
        {/* Header */}
        <div className="flex shrink-0 items-center justify-between border-b border-border px-5 py-4">
          <div className="flex items-center gap-2.5">
            <Cloud className="size-4 text-fg-subtle" />
            <div>
              <div className="text-sm font-semibold text-foreground">Cloud accounts</div>
              <div className="text-[13px] text-muted-foreground">Connect provider credentials to view resources &amp; billing</div>
            </div>
          </div>
          <Button variant="ghost" size="icon" className="size-7" aria-label="Close" onClick={onClose}>
            <X className="size-4" />
          </Button>
        </div>

        <div className="flex min-h-0 flex-1 flex-col overflow-y-auto md:flex-row md:overflow-hidden">
          {/* Connect form */}
          <div className="w-full shrink-0 space-y-4 border-b border-border p-4 md:w-[380px] md:overflow-y-auto md:border-b-0 md:border-r">
            <div className="text-xs font-medium text-foreground">Connect new</div>
            <CloudConnectForm providers={INFRA_CLOUD_PROVIDERS} />
            <p className="text-xs text-muted-foreground">
              Cloudflare is edge and DNS, not infrastructure — connect and manage it under{" "}
              <Link href="/cloudflare" className="text-foreground underline-offset-2 hover:underline" onClick={onClose}>
                Cloudflare
              </Link>
              .
            </p>
          </div>

          {/* Connected list */}
          <div className="flex-1 space-y-2 p-4 md:overflow-y-auto">
            <div className="mb-1 flex items-center justify-between text-xs">
              <span className="font-medium text-foreground">Connected</span>
              <span className="tabular-nums text-[11px] text-fg-subtle">{accounts.length}</span>
            </div>
            {isLoading ? (
              <div className="flex h-40 items-center justify-center text-fg-subtle">
                <Loader2 className="size-5 animate-spin" />
              </div>
            ) : accounts.length === 0 ? (
              <EmptyState icon={<Cloud />} title="No cloud accounts connected yet" className="py-10" />
            ) : (
              accounts.map((acc) => <CloudAccountRow key={acc.id} account={acc} />)
            )}
          </div>
        </div>

        {/* Footer */}
        <div className="flex shrink-0 items-center justify-end border-t border-border bg-elev-2 px-5 py-3">
          <Button size="sm" className="h-7 text-xs" onClick={onClose}>Done</Button>
        </div>
      </div>
    </div>
  );
}
