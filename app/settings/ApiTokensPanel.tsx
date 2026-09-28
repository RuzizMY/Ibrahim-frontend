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
import { Frame, StatusPill, type Status } from "@/components/ops";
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

const lbl = "text-[11px] font-normal text-fg-subtle";

function tokenStatus(t: ApiToken): { label: string; tone: Status } {
  if (t.revokedAt) return { label: "revoked", tone: "error" };
  if (t.expiresAt && new Date(t.expiresAt).getTime() < Date.now())
    return { label: "expired", tone: "warn" };
  return { label: "active", tone: "ok" };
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
    <Frame crumbs={["workspace", "settings", "api tokens", "new"]} bodyClassName="space-y-4">
      <div>
        <p className="flex items-center gap-2 text-xs font-medium text-foreground">
          <Plus className="size-4 text-fg-subtle" />
          New API token
        </p>
        <p className="mt-0.5 text-[13px] text-muted-foreground">
          Authenticates scripts and CI against the API. The value is shown once, when it is created.
        </p>
      </div>

      <div className="grid gap-3 sm:grid-cols-2">
        <div className="space-y-1.5">
          <Label className={lbl}>Name</Label>
          <Input
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="CI deploy token"
          />
        </div>
        <div className="space-y-1.5">
          <Label className={lbl}>Expires (optional)</Label>
          <Input type="date" value={expiresAt} onChange={(e) => setExpiresAt(e.target.value)} />
        </div>
      </div>

      <div className="space-y-2">
        <Label className={lbl}>Scopes</Label>
        <div className="flex flex-wrap gap-1.5">
          {ALL_SCOPES.map((scope) => {
            const on = scopes.includes(scope);
            return (
              <button
                key={scope}
                type="button"
                onClick={() => toggle(scope)}
                className={cn(
                  "rounded-md border px-2 py-1 text-xs transition-colors duration-200",
                  on
                    ? "border-border-strong bg-elev-3 text-foreground"
                    : "border-border text-fg-subtle hover:text-foreground",
                )}
              >
                {scope}
              </button>
            );
          })}
        </div>
      </div>

      <div className="flex justify-end">
        <Button size="sm" onClick={handleCreate} disabled={!canCreate}>
          {create.isPending && <Loader2 className="size-3.5 animate-spin" />}
          Create token
        </Button>
      </div>
    </Frame>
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
    <div className="space-y-2 rounded-lg border border-border bg-card p-3.5">
      <p className="flex items-center gap-2 rounded-md bg-warn/12 px-2.5 py-2 text-xs text-warn">
        <TriangleAlert className="size-3.5 shrink-0" />
        Copy this token now — it won&apos;t be shown again.
      </p>
      <div className="flex items-center gap-2">
        <code className="flex-1 truncate rounded-md border border-border bg-elev-2 px-3 py-2 font-mono text-xs text-foreground">
          {token}
        </code>
        <Button variant="outline" size="sm" onClick={copy}>
          {copied ? <Check className="h-3.5 w-3.5 text-ok" /> : <Copy className="h-3.5 w-3.5" />}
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
    <li className="flex min-h-[52px] items-center gap-3 px-2.5 py-2 text-[13px] transition-colors duration-200 hover:bg-elev-3">
      <StatusPill status={status.tone} className="w-[74px] justify-center">
        {status.label}
      </StatusPill>
      <div className="min-w-0 flex-1">
        <p className={cn("truncate", isRevoked ? "text-muted-foreground" : "text-foreground")}>{token.name}</p>
        <p className="truncate tabular-nums text-[11px] text-fg-subtle">{token.scopes.join(" · ")}</p>
      </div>
      {!isRevoked && (
        <Button
          variant="ghost"
          size="icon"
          className="size-7 text-fg-subtle hover:text-error"
          onClick={handleRevoke}
          disabled={revoke.isPending}
          title="Revoke token"
        >
          {revoke.isPending ? <Loader2 className="size-3.5 animate-spin" /> : <Trash2 className="size-3.5" />}
        </Button>
      )}
    </li>
  );
}

export function ApiTokensPanel() {
  const query = useApiTokens();
  const tokens = query.data?.items ?? [];
  const [plaintext, setPlaintext] = useState<string | null>(null);

  return (
    <div className="max-w-3xl space-y-3 p-4 sm:p-6">
      {plaintext && <PlaintextBanner token={plaintext} onDismiss={() => setPlaintext(null)} />}

      <CreateTokenForm onCreated={setPlaintext} />

      <Frame
        crumbs={["workspace", "settings", "api tokens"]}
        right={
          tokens.length > 0 ? (
            <span className="tabular-nums text-[11px] text-fg-subtle">
              {tokens.length} {tokens.length === 1 ? "token" : "tokens"}
            </span>
          ) : undefined
        }
      >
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
          <ul className="-mx-1 divide-y divide-border">
            {tokens.map((t) => (
              <TokenRow key={t.id} token={t} />
            ))}
          </ul>
        </QueryState>
      </Frame>
    </div>
  );
}
