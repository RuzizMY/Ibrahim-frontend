"use client";

// API tokens management (Settings → API Tokens). Plaintext token is shown once,
// on create; thereafter only metadata is available. Name and scopes stay editable
// — the secret does not change, and new scopes apply to the token's next request.
import { useState } from "react";
import {
  Copy,
  Check,
  KeyRound,
  Loader2,
  Pencil,
  Plus,
  Trash2,
  TriangleAlert,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Frame, StatusPill, confirmAction, type Status } from "@/components/ops";
import { QueryState } from "@/components/api/QueryState";
import { toast } from "@/components/api/toast";
import {
  useApiTokens,
  useCreateApiToken,
  useRevokeApiToken,
  useUpdateApiToken,
} from "@/hooks/api/useApiTokens";
import type { ApiToken, TokenScope } from "@/lib/api/endpoints/api-tokens";
import { isApiError } from "@/lib/api";
import { cn } from "@/lib/utils";

export const ALL_SCOPES: TokenScope[] = [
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
  "write:scim",
];

const lbl = "text-[11px] font-normal text-fg-subtle";

function tokenStatus(t: ApiToken): { label: string; tone: Status } {
  if (t.revokedAt) return { label: "revoked", tone: "error" };
  if (t.expiresAt && new Date(t.expiresAt).getTime() < Date.now())
    return { label: "expired", tone: "warn" };
  return { label: "active", tone: "ok" };
}

export function ScopePicker({
  value,
  onChange,
}: {
  value: TokenScope[];
  onChange: (next: TokenScope[]) => void;
}) {
  const toggle = (scope: TokenScope) =>
    onChange(value.includes(scope) ? value.filter((s) => s !== scope) : [...value, scope]);
  return (
    <div className="flex flex-wrap gap-1.5">
      {ALL_SCOPES.map((scope) => {
        const on = value.includes(scope);
        return (
          <button
            key={scope}
            type="button"
            aria-pressed={on}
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
  );
}

function CreateTokenForm({ onCreated }: { onCreated: (plaintext: string) => void }) {
  const create = useCreateApiToken();
  const [name, setName] = useState("");
  const [scopes, setScopes] = useState<TokenScope[]>(["read:*"]);
  const [expiresAt, setExpiresAt] = useState("");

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
    <Frame crumbs={["workspace", "settings", "api tokens", "New API token"]} bodyClassName="space-y-4">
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
        <ScopePicker value={scopes} onChange={setScopes} />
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

function TokenEditor({ token, onClose }: { token: ApiToken; onClose: () => void }) {
  const update = useUpdateApiToken();
  const [name, setName] = useState(token.name);
  const [scopes, setScopes] = useState<TokenScope[]>(token.scopes);

  const trimmed = name.trim();
  const scopesChanged =
    scopes.length !== token.scopes.length || scopes.some((s) => !token.scopes.includes(s));
  const dirty = trimmed !== token.name || scopesChanged;
  const canSave = dirty && trimmed.length > 0 && scopes.length > 0 && !update.isPending;

  const handleSave = async () => {
    if (!canSave) return;
    try {
      await update.mutateAsync({
        id: token.id,
        ...(trimmed !== token.name ? { name: trimmed } : {}),
        ...(scopesChanged ? { scopes } : {}),
      });
      toast.success(`Updated "${trimmed}".`);
      onClose();
    } catch (err) {
      toast.error(isApiError(err) ? err.message : "Could not update token.");
    }
  };

  return (
    <div className="space-y-3 px-2.5 pb-3 pt-1">
      <div className="space-y-1.5 sm:max-w-xs">
        <Label className={lbl}>Name</Label>
        <Input value={name} onChange={(e) => setName(e.target.value)} />
      </div>
      <div className="space-y-2">
        <Label className={lbl}>Scopes</Label>
        <ScopePicker value={scopes} onChange={setScopes} />
        <p className="text-[11px] text-fg-subtle">
          {scopes.length === 0
            ? "Pick at least one scope."
            : "The token value stays the same. New scopes apply on its next request."}
        </p>
      </div>
      <div className="flex justify-end gap-2">
        <Button variant="ghost" size="sm" onClick={onClose} disabled={update.isPending}>
          Cancel
        </Button>
        <Button size="sm" onClick={handleSave} disabled={!canSave}>
          {update.isPending && <Loader2 className="size-3.5 animate-spin" />}
          Save changes
        </Button>
      </div>
    </div>
  );
}

function TokenRow({ token }: { token: ApiToken }) {
  const revoke = useRevokeApiToken();
  const [editing, setEditing] = useState(false);
  const status = tokenStatus(token);
  const isRevoked = !!token.revokedAt;

  const handleRevoke = async () => {
    if (
      !(await confirmAction({
        title: `Revoke the token "${token.name}"?`,
        description: "Clients using it will stop working on their next request.",
        confirmLabel: "Revoke token",
        tone: "danger",
      }))
    )
      return;
    try {
      await revoke.mutateAsync(token.id);
      toast.success(`Revoked "${token.name}".`);
    } catch (err) {
      toast.error(isApiError(err) ? err.message : "Could not revoke token.");
    }
  };

  return (
    <li className="text-[13px]">
      <div className="flex min-h-[52px] items-center gap-3 px-2.5 py-2 transition-colors duration-200 hover:bg-elev-3">
        <StatusPill status={status.tone} className="w-[74px] justify-center">
          {status.label}
        </StatusPill>
        <div className="min-w-0 flex-1">
          <p className={cn("truncate", isRevoked ? "text-muted-foreground" : "text-foreground")}>{token.name}</p>
          <p className="truncate tabular-nums text-[11px] text-fg-subtle">{token.scopes.join(" · ")}</p>
        </div>
        {!isRevoked && (
          <>
            <Button
              variant="ghost"
              size="icon"
              className={cn("size-7 text-fg-subtle hover:text-foreground", editing && "bg-elev-3 text-foreground")}
              onClick={() => setEditing((open) => !open)}
              aria-expanded={editing}
              title="Edit name and scopes"
            >
              <Pencil className="size-3.5" />
            </Button>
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
          </>
        )}
      </div>
      {editing && !isRevoked && <TokenEditor token={token} onClose={() => setEditing(false)} />}
    </li>
  );
}

export function ApiTokensPanel() {
  const query = useApiTokens();
  const tokens = query.data?.items ?? [];
  const [plaintext, setPlaintext] = useState<string | null>(null);

  return (
    <div className="@container w-full space-y-3 p-3 sm:p-4">
      {plaintext && <PlaintextBanner token={plaintext} onDismiss={() => setPlaintext(null)} />}

      <CreateTokenForm onCreated={setPlaintext} />

      <Frame
        crumbs={["workspace", "settings", "API tokens"]}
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
