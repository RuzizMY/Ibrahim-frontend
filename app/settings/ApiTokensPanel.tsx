"use client";

// API tokens management (Settings → API Tokens). Plaintext token is shown once,
// on create; thereafter only metadata is available.
import { useState } from "react";
import {
  Copy,
  Check,
  KeyRound,
  Loader2,
  Plus,
  Trash2,
  TriangleAlert,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { QueryState } from "@/components/api/QueryState";
import { toast } from "@/components/api/toast";
import {
  useApiTokens,
  useCreateApiToken,
  useRevokeApiToken,
} from "@/hooks/api/useApiTokens";
import type { ApiToken, TokenScope } from "@/lib/api/endpoints/api-tokens";
import { isApiError } from "@/lib/api";
import { cn } from "@/lib/utils";

const ALL_SCOPES: TokenScope[] = [
  "read:*",
  "write:workflows",
  "run:workflows",
  "write:connectors",
  "read:alerts",
  "write:alerts",
  "run:pipelines",
  "deploy:*",
  "predict:models",
  "invoke:apis",
  "write:state-machines",
  "write:infra",
  "write:pages",
  "ingest:telemetry",
  "write:assistant",
  "write:support",
  "ingest:support",
];

function tokenStatus(t: ApiToken): { label: string; className: string } {
  if (t.revokedAt) return { label: "revoked", className: "border-destructive text-destructive" };
  if (t.expiresAt && new Date(t.expiresAt).getTime() < Date.now())
    return { label: "expired", className: "border-amber-500 text-amber-500" };
  return { label: "active", className: "border-emerald-500 text-emerald-500" };
}

function CreateTokenForm({ onCreated }: { onCreated: (plaintext: string) => void }) {
  const create = useCreateApiToken();
  const [name, setName] = useState("");
  const [scopes, setScopes] = useState<TokenScope[]>(["read:*"]);
  const [expiresAt, setExpiresAt] = useState("");

  const toggle = (scope: TokenScope) =>
    setScopes((prev) =>
      prev.includes(scope) ? prev.filter((s) => s !== scope) : [...prev, scope],
    );

  const canCreate = name.trim().length > 0 && scopes.length > 0 && !create.isPending;

  const handleCreate = async () => {
    if (!canCreate) return;
    try {
      const created = await create.mutateAsync({
        name: name.trim(),
        scopes,
        expiresAt: expiresAt ? new Date(expiresAt).toISOString() : undefined,
      });
      onCreated(created.token);
      setName("");
      setScopes(["read:*"]);
      setExpiresAt("");
      toast.success(`Created token "${created.name}".`);
    } catch (err) {
      toast.error(isApiError(err) ? err.message : "Could not create token.");
    }
  };

  return (
    <div className="rounded-xl border border-border/60 p-5 space-y-4">
      <div className="flex items-center gap-2">
        <Plus className="h-4 w-4 text-primary" />
        <h3 className="text-sm font-semibold">New API Token</h3>
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <div className="space-y-1.5">
          <Label className="text-xs">Name</Label>
          <Input
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="CI deploy token"
          />
        </div>
        <div className="space-y-1.5">
          <Label className="text-xs">Expires (optional)</Label>
          <Input type="date" value={expiresAt} onChange={(e) => setExpiresAt(e.target.value)} />
        </div>
      </div>

      <div className="space-y-2">
        <Label className="text-xs">Scopes</Label>
        <div className="flex flex-wrap gap-2">
          {ALL_SCOPES.map((scope) => {
            const on = scopes.includes(scope);
            return (
              <button
                key={scope}
                type="button"
                onClick={() => toggle(scope)}
                className={cn(
                  "rounded-md border px-2.5 py-1 font-mono text-xs transition-colors",
                  on
                    ? "border-primary bg-primary/10 text-primary"
                    : "border-border/60 text-muted-foreground hover:text-foreground",
                )}
              >
                {scope}
              </button>
            );
          })}
        </div>
      </div>

      <Button onClick={handleCreate} disabled={!canCreate}>
        {create.isPending && <Loader2 className="h-4 w-4 animate-spin" />}
        Create token
      </Button>
    </div>
  );
}

function PlaintextBanner({ token, onDismiss }: { token: string; onDismiss: () => void }) {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    await navigator.clipboard.writeText(token);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };
  return (
    <div className="rounded-xl border border-amber-500/40 bg-amber-500/5 p-4 space-y-2">
      <div className="flex items-center gap-2 text-amber-500">
        <TriangleAlert className="h-4 w-4" />
        <p className="text-sm font-medium">Copy this token now — it won't be shown again.</p>
      </div>
      <div className="flex items-center gap-2">
        <code className="flex-1 truncate rounded-md bg-muted/50 px-3 py-2 font-mono text-xs">
          {token}
        </code>
        <Button variant="outline" size="sm" onClick={copy}>
          {copied ? <Check className="h-3.5 w-3.5 text-emerald-500" /> : <Copy className="h-3.5 w-3.5" />}
          {copied ? "Copied" : "Copy"}
        </Button>
        <Button variant="ghost" size="sm" onClick={onDismiss}>
          Done
        </Button>
      </div>
    </div>
  );
}

function TokenRow({ token }: { token: ApiToken }) {
  const revoke = useRevokeApiToken();
  const status = tokenStatus(token);
  const isRevoked = !!token.revokedAt;

  const handleRevoke = async () => {
    if (!window.confirm(`Revoke token "${token.name}"? Clients using it will stop working.`)) return;
    try {
      await revoke.mutateAsync(token.id);
      toast.success(`Revoked "${token.name}".`);
    } catch (err) {
      toast.error(isApiError(err) ? err.message : "Could not revoke token.");
    }
  };

  return (
    <div className="flex items-center gap-3 rounded-lg border border-border/60 px-4 py-3">
      <div className="flex h-9 w-9 items-center justify-center rounded-md bg-muted">
        <KeyRound className="h-4 w-4 text-muted-foreground" />
      </div>
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-2">
          <p className="truncate text-sm font-medium">{token.name}</p>
          <Badge variant="outline" className={status.className}>
            {status.label}
          </Badge>
        </div>
        <div className="mt-1 flex flex-wrap gap-1">
          {token.scopes.map((s) => (
            <span key={s} className="font-mono text-[10px] text-muted-foreground">
              {s}
            </span>
          ))}
        </div>
      </div>
      {!isRevoked && (
        <Button
          variant="ghost"
          size="icon"
          className="text-muted-foreground hover:text-destructive"
          onClick={handleRevoke}
          disabled={revoke.isPending}
          title="Revoke token"
        >
          {revoke.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Trash2 className="h-4 w-4" />}
        </Button>
      )}
    </div>
  );
}

export function ApiTokensPanel() {
  const query = useApiTokens();
  const tokens = query.data?.items ?? [];
  const [plaintext, setPlaintext] = useState<string | null>(null);

  return (
    <div className="mx-auto max-w-2xl space-y-5 px-8 py-7">
      {plaintext && <PlaintextBanner token={plaintext} onDismiss={() => setPlaintext(null)} />}

      <CreateTokenForm onCreated={setPlaintext} />

      <div className="space-y-2">
        <p className="text-[10px] font-bold uppercase tracking-[0.18em] text-muted-foreground">
          Existing Tokens
        </p>
        <QueryState
          isLoading={query.isLoading}
          isError={query.isError}
          error={query.error}
          isEmpty={tokens.length === 0}
          emptyIcon={KeyRound}
          emptyTitle="No API tokens"
          emptyText="Create a token to authenticate scripts and CI against the API."
          onRetry={() => query.refetch()}
        >
          <div className="space-y-2">
            {tokens.map((t) => (
              <TokenRow key={t.id} token={t} />
            ))}
          </div>
        </QueryState>
      </div>
    </div>
  );
}
