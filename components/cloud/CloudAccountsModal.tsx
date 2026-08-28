"use client";

// Cloud provider credentials — connect / test / reveal / delete.
// Credentials are written to the backend vault; responses are masked.

import { useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { cn } from "@/lib/utils";
import {
  Cloud,
  Eye,
  EyeOff,
  KeyRound,
  Loader2,
  ShieldCheck,
  Trash2,
  X,
} from "lucide-react";
import {
  useCloudAccounts,
  useDeleteCloudAccount,
  useTestCloudAccount,
  useRevealCloudAccount,
} from "@/hooks/api/useCloudAccounts";
import type { CloudAccount } from "@/lib/api/endpoints/cloud-accounts";
import { CLOUD_PROVIDERS, CLOUD_STATUS_DOT } from "@/components/cloud/shared";
import { CloudConnectForm } from "@/components/cloud/CloudConnectForm";

export function CloudAccountRow({ account }: { account: CloudAccount }) {
  const spec = CLOUD_PROVIDERS.find((p) => p.key === account.provider);
  const deleteM = useDeleteCloudAccount();
  const testM = useTestCloudAccount();
  const revealM = useRevealCloudAccount();
  const [revealed, setRevealed] = useState<Record<string, string> | null>(null);
  const [show, setShow] = useState(false);

  const handleReveal = () => {
    if (revealed) { setShow((s) => !s); return; }
    revealM.mutate(account.id, { onSuccess: (res) => { setRevealed(res.secrets); setShow(true); } });
  };

  return (
    <div className="rounded-lg border border-border/60 bg-muted/20 p-3 space-y-2">
      <div className="flex items-center gap-2">
        <div className={cn("h-2 w-2 rounded-full shrink-0", CLOUD_STATUS_DOT[account.status] ?? "bg-amber-500")} />
        <span className="text-xs font-semibold text-foreground truncate">{account.name}</span>
        <Badge className={cn("text-[10px] border shrink-0", spec?.badge)}>{spec?.label ?? account.provider}</Badge>
        <div className="ml-auto flex items-center gap-1">
          <Button
            variant="ghost"
            size="sm"
            className="h-6 px-2 text-[11px]"
            disabled={testM.isPending}
            onClick={() => testM.mutate(account.id)}
          >
            {testM.isPending ? <Loader2 className="h-3 w-3 animate-spin" /> : "Test"}
          </Button>
          <Button
            variant="ghost"
            size="sm"
            className="h-6 px-2 text-[11px] gap-1"
            disabled={revealM.isPending}
            onClick={handleReveal}
          >
            {revealM.isPending ? <Loader2 className="h-3 w-3 animate-spin" /> : show ? <EyeOff className="h-3 w-3" /> : <Eye className="h-3 w-3" />}
            {show ? "Hide" : "Reveal"}
          </Button>
          <Button
            variant="ghost"
            size="icon"
            className="h-6 w-6 text-muted-foreground hover:text-destructive"
            onClick={() => {
              if (window.confirm(`Delete cloud account "${account.name}"? Stored credentials are removed from the vault.`)) {
                deleteM.mutate(account.id);
              }
            }}
          >
            <Trash2 className="h-3 w-3" />
          </Button>
        </div>
      </div>

      {account.statusMessage && (
        <div className="text-[10px] text-muted-foreground">{account.statusMessage}</div>
      )}

      {/* Masked secret keys */}
      <div className="flex flex-wrap gap-1">
        {Object.keys(account.secrets).map((k) => (
          <span key={k} className="text-[10px] font-mono bg-muted px-1.5 py-0.5 rounded text-muted-foreground flex items-center gap-1">
            <KeyRound className="h-2.5 w-2.5" /> {k}: ••••
          </span>
        ))}
      </div>

      {/* Revealed plaintext */}
      {show && revealed && (
        <div className="rounded-md border border-amber-500/30 bg-amber-500/5 p-2 space-y-1">
          <div className="flex items-center gap-1 text-[10px] text-amber-400 font-semibold uppercase tracking-wider">
            <ShieldCheck className="h-3 w-3" /> Revealed credentials
          </div>
          {Object.entries(revealed).map(([k, v]) => (
            <div key={k} className="text-[11px] font-mono break-all">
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
  const { data, isLoading } = useCloudAccounts();
  const accounts = data?.items ?? [];

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-background/60 backdrop-blur-sm">
      <Card className="w-[760px] max-h-[86vh] flex flex-col bg-card border border-border shadow-2xl overflow-hidden">
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-4 border-b border-border shrink-0">
          <div className="flex items-center gap-2">
            <Cloud className="h-4 w-4 text-primary" />
            <div>
              <div className="text-sm font-semibold">Cloud Accounts</div>
              <div className="text-xs text-muted-foreground">Connect provider credentials to view resources &amp; billing</div>
            </div>
          </div>
          <Button variant="ghost" size="icon" className="h-7 w-7" onClick={onClose}>
            <X className="h-4 w-4" />
          </Button>
        </div>

        <div className="flex flex-1 min-h-0 overflow-hidden">
          {/* Connect form */}
          <div className="w-[380px] shrink-0 border-r border-border overflow-y-auto p-4 space-y-4">
            <div className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">Connect new</div>
            <CloudConnectForm />
          </div>

          {/* Connected list */}
          <div className="flex-1 overflow-y-auto p-4 space-y-2">
            <div className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground mb-1">
              Connected ({accounts.length})
            </div>
            {isLoading ? (
              <div className="flex items-center justify-center h-40 text-muted-foreground">
                <Loader2 className="h-5 w-5 animate-spin" />
              </div>
            ) : accounts.length === 0 ? (
              <div className="flex flex-col items-center justify-center h-40 text-muted-foreground">
                <Cloud className="h-8 w-8 mb-2 opacity-30" />
                <div className="text-xs">No cloud accounts connected yet</div>
              </div>
            ) : (
              accounts.map((acc) => <CloudAccountRow key={acc.id} account={acc} />)
            )}
          </div>
        </div>

        {/* Footer */}
        <div className="flex items-center justify-end px-5 py-3 border-t border-border shrink-0 bg-muted/20">
          <Button size="sm" className="h-7 text-xs" onClick={onClose}>Done</Button>
        </div>
      </Card>
    </div>
  );
}
