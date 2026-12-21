"use client";

// Git connections are workspace-scoped credentials, not a property of any one
// pipeline — they belong beside the other connectors rather than buried in an
// import wizard. Adding one here is what makes repositories pickable in
// /apps/new. One connection is an ACCOUNT, not a repository: every repo the
// token can see becomes importable, which is why the tile shows the login and
// the granted scopes rather than a repo name.

import { useState } from "react";
import { ChevronDown, ExternalLink, Link2, Loader2, Plus, RefreshCw, Trash2, TriangleAlert, Webhook } from "lucide-react";
import { IntegrationMark } from "@/components/settings/IntegrationMark";
import { Frame, Meta, Notice, Pill, StatusPill } from "@/components/ops";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { QueryState } from "@/components/api/QueryState";
import { toast } from "@/components/api/toast";
import {
  useCreateGitConnection,
  useDeleteGitConnection,
  useGitConnectionWebhooks,
  useGitConnections,
} from "@/hooks/api/usePipelines";
import type { GitConnection } from "@/lib/api/endpoints/pipelines";
import { InstallWebhookButton, WebhookReason, WebhookStatusPill } from "@/components/apps/WebhookSetup";
import { isApiError } from "@/lib/api";
import { GithubAppConnect } from "@/components/settings/GithubAppConnect";
import { OAuthConnect } from "@/components/settings/OAuthConnect";
import { useConnectProviders } from "@/hooks/api/usePipelines";
import { cn } from "@/lib/utils";

type Provider = GitConnection["provider"];

const lbl = "text-[11px] font-normal text-fg-subtle";

const PROVIDER_HINTS: Record<Provider, string> = {
  github: "ghp_… — needs repo, read:org and admin:repo_hook",
  gitlab: "glpat-… — needs read_api and read_repository",
  bitbucket: "ATATT… — API token with read:user, read:repository and webhook scopes",
};

const PROVIDER_META: Record<Provider, { label: string }> = {
  github: { label: "GitHub" },
  gitlab: { label: "GitLab" },
  bitbucket: { label: "Bitbucket" },
};

/**
 * "Will a push reach us" for one connection: the token, the address the provider
 * has to call, then every application's repository. Fetched only once opened —
 * it is one provider call per repository.
 */
function ConnectionWebhooks({ connectionId }: { connectionId: string }) {
  const q = useGitConnectionWebhooks(connectionId, true);
  const check = q.data;

  if (q.isLoading) {
    return (
      <p className="mt-2 flex items-center gap-2 pl-10 text-xs text-fg-subtle">
        <Loader2 className="h-3.5 w-3.5 animate-spin" /> Asking the provider…
      </p>
    );
  }
  if (q.isError || !check) {
    return (
      <Notice tone="warn" icon={<TriangleAlert />} className="mt-2 ml-10">
        {isApiError(q.error) ? q.error.message : "Could not check webhooks."}
      </Notice>
    );
  }

  return (
    <div className="mt-2 space-y-2 pl-10">
      {!check.token.ok && (
        <Notice tone="error" icon={<TriangleAlert />}>
          {check.token.reason}
        </Notice>
      )}
      {!check.publicUrl.ok && (
        <Notice tone="error" icon={<TriangleAlert />}>
          {check.publicUrl.reason}
        </Notice>
      )}
      {check.token.ok && check.token.canManageHooks === false && (
        <Notice tone="warn" icon={<TriangleAlert />}>
          This token&apos;s scopes do not include webhooks, so installing will be refused. Add admin:repo_hook (or repo)
          and reconnect.
        </Notice>
      )}

      {check.token.ok && check.projects.length === 0 && (
        <p className="text-xs text-fg-subtle">
          No application uses this account yet. The webhook is installed when one is created
          {check.publicUrl.ok ? " — the token and this server’s address both look right." : "."}
        </p>
      )}

      {check.projects.length > 0 && (
        <ul className="divide-y divide-border rounded-md border border-border bg-card">
          {check.projects.map((p) => (
            <li key={p.projectId} className="space-y-2 px-2.5 py-2">
              <div className="flex items-center gap-2">
                <div className="min-w-0 flex-1">
                  <p className="truncate text-xs text-foreground" title={p.name}>
                    {p.name}
                  </p>
                  <p className="truncate text-[11px] text-fg-subtle" title={p.repo}>
                    {p.repo}
                  </p>
                </div>
                <WebhookStatusPill status={p} className="w-[74px] justify-center" />
                <InstallWebhookButton projectId={p.projectId} status={p} size="xs" />
              </div>
              <WebhookReason status={p} />
            </li>
          ))}
        </ul>
      )}
      {check.truncated && (
        <p className="text-[11px] text-fg-subtle">Showing the first {check.projects.length} applications.</p>
      )}

      <div className="flex justify-end">
        <Button
          variant="ghost"
          size="sm"
          className="h-7 px-2 text-xs text-fg-subtle"
          disabled={q.isFetching}
          onClick={() => q.refetch()}
        >
          {q.isFetching ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <RefreshCw className="h-3.5 w-3.5" />}
          Check again
        </Button>
      </div>
    </div>
  );
}

/** One git connection: who it is, its scopes, the webhook check, and remove. */
export function GitConnectionDetail({
  connection: c,
  onDeleted,
}: {
  connection: GitConnection;
  onDeleted?: () => void;
}) {
  const deleteM = useDeleteGitConnection();
  const [confirming, setConfirming] = useState(false);
  const [showWebhooks, setShowWebhooks] = useState(false);
  const meta = PROVIDER_META[c.provider] ?? PROVIDER_META.github;
  const isApp = c.authType === "app";

  const remove = () => {
    setConfirming(false);
    deleteM.mutate(c.id, {
      onSuccess: () => {
        toast.success("Connection removed");
        onDeleted?.();
      },
      onError: (err) => toast.error(isApiError(err) ? err.message : "Delete failed"),
    });
  };

  return (
    <div className="@container w-full space-y-3 p-3 sm:p-4">
      <Frame crumbs={["workspace", "settings", "git", c.accountLogin]}>
        <div className="flex items-center gap-3">
          <div className="flex size-9 shrink-0 items-center justify-center rounded-md border border-border bg-elev-3">
            <IntegrationMark id={c.provider} label={meta.label} className="size-4" />
          </div>
          <div className="min-w-0 flex-1">
            <p className="truncate text-base font-semibold text-foreground" title={c.accountLogin}>
              {c.accountLogin}
            </p>
            <Meta
              parts={[meta.label, isApp ? "GitHub App" : c.authType, `added ${new Date(c.createdAt).toLocaleDateString()}`]}
              className="block truncate"
            />
          </div>
          <StatusPill status="ok" className="w-[74px] justify-center">
            connected
          </StatusPill>
        </div>
        <p className="text-[13px] text-muted-foreground">
          {isApp
            ? "Every repository the App is installed on is importable as an application. Pick which ones on GitHub; pushes arrive through the App's own webhook."
            : "Every repository this account can see is importable as an application — a connection is the account, not one repo."}
        </p>

        {(c.baseUrl || c.scopes.length > 0) && (
          <div className="flex flex-wrap items-center gap-1.5">
            {c.baseUrl && (
              <span className="mr-1 inline-flex min-w-0 items-center gap-1.5 text-[11px] text-fg-subtle">
                <Link2 className="size-3 shrink-0" />
                <span className="truncate tabular-nums" title={c.baseUrl}>
                  {c.baseUrl}
                </span>
              </span>
            )}
            {c.scopes.map((scope) => (
              <Pill key={scope} className="px-2 py-0 text-[11px]">
                {scope}
              </Pill>
            ))}
          </div>
        )}

        <div className="flex flex-wrap justify-end gap-2">
          {c.manageUrl && (
            <Button variant="outline" size="sm" render={<a href={c.manageUrl} target="_blank" rel="noreferrer" />}>
              <ExternalLink className="h-3.5 w-3.5" />
              Manage on GitHub
            </Button>
          )}
          <Button
            variant="outline"
            size="sm"
            aria-expanded={showWebhooks}
            onClick={() => setShowWebhooks((v) => !v)}
          >
            <Webhook className="h-3.5 w-3.5" />
            Test webhooks
          </Button>
          <Button
            variant="outline"
            size="sm"
            className="text-error hover:bg-error/12 hover:text-error"
            disabled={deleteM.isPending}
            onClick={() => setConfirming((v) => !v)}
          >
            <Trash2 className="h-3.5 w-3.5" />
            Remove
          </Button>
        </div>

        {showWebhooks && <ConnectionWebhooks connectionId={c.id} />}

        {confirming && (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-md bg-error/12 px-2.5 py-2 pl-3">
            <span className="text-xs text-error">
              {isApp
                ? "Remove this connection? Applications already using it block the delete. The App stays installed on GitHub until you uninstall it there."
                : "Remove this account? Applications already using it block the delete."}
            </span>
            <div className="flex gap-2">
              <Button variant="ghost" size="sm" onClick={() => setConfirming(false)}>
                Cancel
              </Button>
              <Button
                variant="outline"
                size="sm"
                className="text-error hover:bg-error/12 hover:text-error"
                disabled={deleteM.isPending}
                onClick={remove}
              >
                {deleteM.isPending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : "Remove"}
              </Button>
            </div>
          </div>
        )}
      </Frame>
    </div>
  );
}

/** The add form for one git connection; the token goes to the vault. */
export function GitConnectPane({
  initialProvider = "github",
  onCreated,
}: {
  initialProvider?: Provider;
  onCreated?: (connection: GitConnection) => void;
}) {
  const createM = useCreateGitConnection();

  const [provider, setProvider] = useState<Provider>(initialProvider);
  const [token, setToken] = useState("");
  const [username, setUsername] = useState("");
  const [baseUrl, setBaseUrl] = useState("");
  // GitHub: the App is the way in; GitLab/Bitbucket: "Connect with" once the server
  // has an OAuth application (docs/CONNECT_APPS.md §4). A token is the fallback, one click away.
  const connectQ = useConnectProviders();
  const oauthReady = (p: Provider) => p !== "github" && Boolean(connectQ.data?.items.find((c) => c.id === p)?.configured);
  const hasOneClick = (p: Provider) => p === "github" || oauthReady(p);
  const [showToken, setShowToken] = useState(false);
  // a provider whose status is still loading keeps the token form open rather than flashing it shut
  const tokenOpen = showToken || (provider !== "github" && (connectQ.isLoading || !oauthReady(provider)));

  const connect = () => {
    if (!token.trim()) return;
    createM.mutate(
      {
        provider,
        authType: "pat",
        token: token.trim(),
        username: provider === "bitbucket" ? username.trim() || undefined : undefined,
        baseUrl: baseUrl.trim() || undefined,
      },
      {
        onSuccess: (created) => {
          setToken("");
          setUsername("");
          setBaseUrl("");
          toast.success("Git connection added");
          onCreated?.(created);
        },
        onError: (err) => toast.error(isApiError(err) ? err.message : "Could not connect"),
      },
    );
  };

  return (
    <div className="@container w-full space-y-3 p-3 sm:p-4">
      <Frame crumbs={["workspace", "settings", "git", "New connection"]}>
        {provider === "github" ? <GithubAppConnect /> : <OAuthConnect provider={provider} />}
        {hasOneClick(provider) && (
          <button
            type="button"
            className="flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground"
            aria-expanded={showToken}
            onClick={() => setShowToken((v) => !v)}
          >
            <ChevronDown className={cn("size-3.5 transition-transform", !showToken && "-rotate-90")} />
            Use a personal access token instead
          </button>
        )}
        {tokenOpen && (
        <>
        <div>
          <p className="text-xs font-medium text-foreground">Add a connection with a token</p>
          <p className="mt-0.5 text-[13px] text-muted-foreground">
            The token is stored in the backend vault — it never reaches the browser again.
          </p>
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label className={lbl}>Provider</Label>
            <Select value={provider} onValueChange={(v) => setProvider((v ?? "github") as Provider)}>
              <SelectTrigger className="text-sm">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="github">GitHub</SelectItem>
                <SelectItem value="gitlab">GitLab</SelectItem>
                <SelectItem value="bitbucket">Bitbucket</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1.5">
            <Label className={lbl}>Base URL (self-hosted only)</Label>
            <Input
              value={baseUrl}
              placeholder="https://git.internal"
              className="text-xs"
              onChange={(e) => setBaseUrl(e.target.value)}
            />
          </div>
        </div>
        {provider === "bitbucket" && (
          <div className="space-y-1.5">
            <Label className={lbl}>Atlassian account email</Label>
            <Input
              value={username}
              type="email"
              autoComplete="off"
              placeholder="you@company.com"
              className="text-xs"
              onChange={(e) => setUsername(e.target.value)}
            />
            <p className="text-[11px] text-fg-subtle">
              An API token is sent together with the email of the account that created it. Leave this blank only for a
              repository or workspace access token.
            </p>
          </div>
        )}
        <div className="space-y-1.5">
          <Label className={lbl}>Access token</Label>
          <Input
            value={token}
            type="password"
            placeholder={PROVIDER_HINTS[provider]}
            className="font-mono text-xs"
            onChange={(e) => setToken(e.target.value)}
          />
        </div>
        <div className="flex justify-end">
          <Button size="sm" disabled={!token.trim() || createM.isPending} onClick={connect}>
            {createM.isPending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Plus className="h-3.5 w-3.5" />}
            Connect
          </Button>
        </div>
        </>
        )}
      </Frame>
    </div>
  );
}
