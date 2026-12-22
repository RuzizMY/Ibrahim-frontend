"use client";

// "Connect with GitLab / Bitbucket" — a plain OAuth authorization-code flow
// (docs/CONNECT_APPS.md §4). One OAuth application per Ibrahim deployment per
// provider: the hosted edition sets it in the environment; on a self-hosted server
// an owner registers it here once (§2 answer A), and after that every member
// connects with one click instead of pasting a token. The token form stays.

import { useState } from "react";
import { ExternalLink, Loader2, TriangleAlert } from "lucide-react";
import { IntegrationMark } from "@/components/settings/IntegrationMark";
import { CopyBlock } from "@/components/telemetry/CopyBlock";
import { Notice, confirmAction } from "@/components/ops";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { toast } from "@/components/api/toast";
import {
  useConnectPick,
  useConnectPickChoices,
  useConnectProviders,
  useConnectStart,
  useRegisterConnectApp,
  useRemoveConnectApp,
} from "@/hooks/api/usePipelines";
import { useAuthStore } from "@/lib/auth-store";
import { isApiError } from "@/lib/api";
import type { ConnectProviderId, ConnectProviderStatus } from "@/lib/api/endpoints/pipelines";

const lbl = "text-[11px] font-normal text-fg-subtle";

export const CONNECT_LABELS: Record<ConnectProviderId, string> = {
  gitlab: "GitLab",
  bitbucket: "Bitbucket",
  slack: "Slack",
  jira: "Jira Cloud",
  notion: "Notion",
  clickup: "ClickUp",
  cloudflare: "Cloudflare",
  digitalocean: "DigitalOcean",
};

/** What the sign-in asks of the person, for providers that end up as a connector or a cloud account. */
const CONNECTOR_BLURBS: Partial<Record<ConnectProviderId, string>> = {
  slack: "Add Ibrahim to Slack and pick the channel on Slack's own screen. No token or webhook URL to copy.",
  jira: "Sign in to Atlassian and allow Ibrahim. No API token to copy, and Ibrahim renews access on its own.",
  notion: "Sign in to Notion and pick the pages and databases Ibrahim may use. No token to copy.",
  clickup: "Sign in to ClickUp and pick the workspaces Ibrahim may use. No token to copy.",
  cloudflare: "Sign in to Cloudflare and pick the accounts Ibrahim may use. No API token to copy, and Ibrahim renews access on its own.",
  digitalocean:
    "Sign in to DigitalOcean and pick the team Ibrahim may read. No API token to copy, and Ibrahim renews access on its own.",
};

/** What a `?connect_error=` code coming back from the callback means, in words. */
const CONNECT_ERRORS: Record<string, (label: string) => string> = {
  connect_state_expired: (l) => `That ${l} sign-in took too long or was already used. Start again.`,
  connect_wrong_user: (l) => `${l} sent back a different Ibrahim user than the one who started. Sign in as yourself and start again.`,
  connect_denied: (l) => `${l} access was not granted.`,
  connect_provider_error: (l) => `${l} reported an error on its sign-in page. Start again.`,
  connect_missing_code: (l) => `${l} did not send a sign-in code back, so nothing was connected.`,
  connect_app_not_configured: (l) => `No ${l} application is registered on this server any more.`,
  oauth_invalid_grant: (l) => `${l} would not accept the sign-in code. Start again.`,
  oauth_token_error: (l) => `${l} refused the token request. Check the application's client id, secret and callback URL.`,
  connect_whoami_failed: (l) => `${l} accepted the sign-in but would not name the account. Check the application's scopes.`,
  connect_no_channel: (l) => `${l} did not say which channel to post in. Add the incoming-webhook scope to the ${l} app.`,
  connect_unexpected_answer: (l) => `${l} gave an answer Ibrahim did not expect. Check the app's scopes and start again.`,
  connect_no_site: (l) => `That ${l} account cannot reach any Jira Cloud site with the permissions granted.`,
  connect_no_workspace: (l) => `That sign-in was not given any ${l} workspace. Start again and pick one.`,
  connect_no_account: (l) => `That sign-in was not given any ${l} account. Start again and pick one.`,
  connect_no_refresh_token: (l) =>
    l === "Cloudflare"
      ? `${l} gave access that cannot be renewed. Add the Refresh Token grant type to the OAuth client, then start again.`
      : `${l} gave access that cannot be renewed, so nothing was connected. Start again.`,
  connect_scope_refused: (l) => `${l} refused one of the permissions asked for. The scopes saved here must all be selected on the OAuth client.`,
  module_restricted: () => "You don't have access to add cloud accounts in this workspace. Ask a workspace admin.",
  connect_bad_choice: () => "Pick one of the listed items.",
};

export function connectErrorText(code: string, provider: string | null): string {
  const label = CONNECT_LABELS[provider as ConnectProviderId] ?? "The provider";
  return CONNECT_ERRORS[code]?.(label) ?? `${label} connect failed (${code}).`;
}

function useIsOwner(): boolean {
  const workspaces = useAuthStore((s) => s.workspaces);
  const activeId = useAuthStore((s) => s.activeWorkspaceId);
  return workspaces.find((w) => w.id === activeId)?.role === "owner";
}

/**
 * The one-click way in for one provider. `returnTo` is the web path the callback
 * lands on (defaults to this settings page). `compact` renders nothing until an
 * application is registered — for places like the New Application wizard.
 */
export function OAuthConnect({
  provider,
  returnTo,
  compact = false,
}: {
  provider: ConnectProviderId;
  returnTo?: string;
  compact?: boolean;
}) {
  const q = useConnectProviders();
  const start = useConnectStart();
  const status = q.data?.items.find((p) => p.id === provider);
  const label = status?.label ?? CONNECT_LABELS[provider];

  const connect = () =>
    start.mutate(
      { provider, returnTo: returnTo ?? "/settings?tab=integrations" },
      {
        onSuccess: ({ url }) => window.location.assign(url),
        onError: (err) => toast.error(isApiError(err) ? err.message : `Could not start the ${label} connection`),
      },
    );

  if (q.isLoading) {
    return compact ? null : (
      <p className="flex items-center gap-2 text-xs text-fg-subtle">
        <Loader2 className="h-3.5 w-3.5 animate-spin" /> Checking {label}…
      </p>
    );
  }
  if (!status) return null;
  if (!status.configured) return compact ? null : <OAuthAppSetup status={status} />;

  return (
    <div className="space-y-2 rounded-md border border-border bg-card p-3">
      <div className="flex items-center gap-3">
        <div className="flex size-9 shrink-0 items-center justify-center rounded-md border border-border bg-elev-3">
          <IntegrationMark id={provider} label={label} className="size-4" />
        </div>
        <div className="min-w-0 flex-1">
          <p className="text-sm font-medium text-foreground">Connect with {label}</p>
          <p className="text-[12px] text-muted-foreground">
            {status.target !== "git" ? (
              CONNECTOR_BLURBS[provider] ?? `Sign in to ${label} and allow Ibrahim. No token to copy.`
            ) : (
              <>
                Sign in to {status.hostConfigurable ? hostName(status.host) : label} and allow Ibrahim. No token to copy,
                and Ibrahim renews access on its own.
              </>
            )}
          </p>
        </div>
        <Button size="sm" className="cta" disabled={start.isPending} onClick={connect}>
          {start.isPending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <ExternalLink className="h-3.5 w-3.5" />}
          Connect
        </Button>
      </div>
      {!compact && status.source === "vault" && <OAuthAppOwnerControls status={status} />}
    </div>
  );
}

const hostName = (url: string) => {
  try {
    return new URL(url).host;
  } catch {
    return url;
  }
};

/** Owner-only: rotate the secret, or forget an application registered from Settings. */
function OAuthAppOwnerControls({ status }: { status: ConnectProviderStatus }) {
  const isOwner = useIsOwner();
  const remove = useRemoveConnectApp();
  const [rotating, setRotating] = useState(false);
  if (!isOwner) return null;

  const forget = async () => {
    const ok = await confirmAction({
      title: `Forget this server's ${status.label} application?`,
      description:
        status.target === "data_source"
          ? `Ibrahim deletes its copy of the client secret. Channels already connected keep posting; nobody can connect a new one until an app is registered again.`
          : `Ibrahim deletes its copy of the client secret. The application stays on ${status.label}; delete it there too. Connections made with it must be removed first.`,
      confirmLabel: "Forget application",
      tone: "danger",
    });
    if (!ok) return;
    remove.mutate(status.id, {
      onSuccess: () => toast.success(`${status.label} application forgotten`),
      onError: (err) => toast.error(isApiError(err) ? err.message : "Could not remove the application"),
    });
  };

  return (
    <div className="space-y-2 border-t border-border pt-2">
      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-fg-subtle">
        <span>
          Application {status.clientId} · {hostName(status.host)}
        </span>
        <div className="flex gap-1">
          <Button variant="ghost" size="sm" className="h-7 px-2 text-xs" onClick={() => setRotating((v) => !v)}>
            {status.scopesConfigurable ? "Edit" : "Change secret"}
          </Button>
          <Button variant="ghost" size="sm" className="h-7 px-2 text-xs text-error" disabled={remove.isPending} onClick={forget}>
            Forget
          </Button>
        </div>
      </div>
      {rotating && <OAuthAppForm status={status} rotate onDone={() => setRotating(false)} />}
    </div>
  );
}

/** No application yet: an owner registers one; others are told whom to ask. */
function OAuthAppSetup({ status }: { status: ConnectProviderStatus }) {
  const isOwner = useIsOwner();
  if (!status.selfSetup) {
    return (
      <Notice tone="info">
        Connect with {status.label} is not set up on this server. Use a token below, or ask whoever runs Ibrahim to set
        the {status.id.toUpperCase()}_OAUTH_CLIENT_ID and _SECRET variables.
      </Notice>
    );
  }
  if (!isOwner) {
    return (
      <Notice tone="info">
        A workspace owner can turn on Connect with {status.label} here once. Until then, use a token below.
      </Notice>
    );
  }
  return (
    <div className="space-y-3 rounded-md border border-border bg-card p-3">
      <div>
        <p className="text-sm font-medium text-foreground">Set up Connect with {status.label}</p>
        <p className="mt-0.5 text-[12px] text-muted-foreground">
          Register Ibrahim as an application on {status.label}, once for this server. After that, anyone in any workspace
          connects {status.label} with one click instead of pasting a token.
        </p>
      </div>
      <ol className="list-decimal space-y-2 pl-4 text-[12px] text-muted-foreground">
        <li>
          Open{" "}
          <a className="text-foreground underline underline-offset-2" href={status.registerUrl} target="_blank" rel="noreferrer">
            {status.label}&apos;s application settings
          </a>
          . {status.registerHint}
        </li>
        <li>
          Use this as the callback / redirect URL:
          <CopyBlock text={status.callbackUrl} className="mt-1" />
        </li>
        <li>Paste the application id and secret {status.label} shows you below.</li>
      </ol>
      <OAuthAppForm status={status} />
      <Notice tone="warn" icon={<TriangleAlert />}>
        This application is shared by every workspace on this server. Do not register one on a server shared by unrelated
        teams.
      </Notice>
    </div>
  );
}

function OAuthAppForm({ status, rotate = false, onDone }: { status: ConnectProviderStatus; rotate?: boolean; onDone?: () => void }) {
  const register = useRegisterConnectApp();
  const [clientId, setClientId] = useState(rotate ? (status.clientId ?? "") : "");
  const [clientSecret, setClientSecret] = useState("");
  const [host, setHost] = useState(status.hostConfigurable ? status.host : "");
  const [scopes, setScopes] = useState(status.scopes.join(" "));
  // the server keeps the stored secret when a scope edit leaves it blank
  const secretOptional = rotate && status.scopesConfigurable;

  const save = () =>
    register.mutate(
      {
        provider: status.id,
        clientId: clientId.trim(),
        clientSecret: clientSecret.trim() || undefined,
        scopes: status.scopesConfigurable ? scopes.split(/[\s,]+/).filter(Boolean) : undefined,
        host: status.hostConfigurable ? host.trim() || undefined : undefined,
      },
      {
        onSuccess: () => {
          setClientSecret("");
          toast.success(rotate ? (secretOptional ? "Application updated" : "Secret updated") : `Connect with ${status.label} is on`);
          onDone?.();
        },
        onError: (err) => toast.error(isApiError(err) ? err.message : "Could not save the application"),
      },
    );

  return (
    <div className="space-y-3">
      <div className="grid gap-3 sm:grid-cols-2">
        {status.hostConfigurable && !rotate && (
          <div className="space-y-1.5 sm:col-span-2">
            <Label className={lbl}>{status.label} address (change it for a self-managed instance)</Label>
            <Input value={host} placeholder={status.host} className="text-xs" onChange={(e) => setHost(e.target.value)} />
          </div>
        )}
        <div className="space-y-1.5">
          <Label className={lbl}>
            {status.id === "bitbucket" ? "Key" : status.target !== "git" ? "Client ID" : "Application ID"}
          </Label>
          <Input value={clientId} disabled={rotate} className="text-xs" onChange={(e) => setClientId(e.target.value)} />
        </div>
        <div className="space-y-1.5">
          <Label className={lbl}>{secretOptional ? "Secret (blank keeps the current one)" : status.id === "slack" ? "Client secret" : "Secret"}</Label>
          <Input type="password" value={clientSecret} className="text-xs" onChange={(e) => setClientSecret(e.target.value)} />
        </div>
        {status.scopesConfigurable && (
          <div className="space-y-1.5 sm:col-span-2">
            <Label className={lbl}>Scopes (separated by spaces)</Label>
            <Input value={scopes} className="text-xs" onChange={(e) => setScopes(e.target.value)} />
            <p className="text-[11px] text-fg-subtle">
              Must match what is selected on the {status.label} client: one it does not have fails every sign-in. To use cache purge,
              firewall, SSL or Workers here, select them on the client and add their scope ids. People already connected sign in again
              to get new ones.
            </p>
          </div>
        )}
      </div>
      <div className="flex justify-end">
        <Button size="sm" disabled={register.isPending || !clientId.trim() || (!clientSecret.trim() && !secretOptional)} onClick={save}>
          {register.isPending && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
          {rotate ? (secretOptional ? "Save" : "Save secret") : "Turn on Connect"}
        </Button>
      </div>
    </div>
  );
}

/**
 * After a sign-in that reached several things (a Jira account on more than one
 * site), the callback lands with `connect=choose&pick=…`: the person picks one.
 * The list is read again from the provider by the server, never from the URL.
 */
export function ConnectPickDialog({
  provider,
  pick,
  onDone,
  onClose,
}: {
  provider: ConnectProviderId;
  pick: string;
  /** the connector or cloud account it made */
  onDone: (made: { sourceId: string | null; accountId: string | null; created: boolean }) => void;
  onClose: () => void;
}) {
  const label = CONNECT_LABELS[provider] ?? provider;
  const q = useConnectPickChoices(provider, pick);
  const choose = useConnectPick();
  const [picked, setPicked] = useState<string | null>(null);

  const go = (choice: string) => {
    setPicked(choice);
    choose.mutate(
      { provider, pick, choice },
      {
        onSuccess: (r) => onDone(r),
        onError: (err) => toast.error(isApiError(err) ? connectErrorText(err.code ?? "", provider) : "Could not connect"),
      },
    );
  };

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="text-foreground">Which {label} {provider === "clickup" ? "workspace" : provider === "cloudflare" ? "account" : "site"}?</DialogTitle>
          <DialogDescription>Your account can reach more than one. Pick the one to connect; you can connect another later.</DialogDescription>
        </DialogHeader>
        {q.isLoading && (
          <p className="flex items-center gap-2 text-xs text-fg-subtle">
            <Loader2 className="h-3.5 w-3.5 animate-spin" /> Asking {label}…
          </p>
        )}
        {q.isError && (
          <Notice tone="warn" icon={<TriangleAlert />}>
            {isApiError(q.error) ? connectErrorText(q.error.code ?? "", provider) : "Could not list what this account can reach."} Start the
            connection again.
          </Notice>
        )}
        <div className="space-y-1.5">
          {(q.data?.choices ?? []).map((c) => (
            <button
              key={c.id}
              type="button"
              disabled={choose.isPending}
              onClick={() => go(c.id)}
              className="flex w-full items-center gap-3 rounded-md border border-border bg-card px-3 py-2 text-left hover:bg-muted/40 disabled:opacity-60"
            >
              <IntegrationMark id={provider} label={label} className="size-4" />
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm font-medium text-foreground">{c.label}</span>
                {c.detail && <span className="block truncate text-[12px] text-muted-foreground">{c.detail}</span>}
              </span>
              {choose.isPending && picked === c.id && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
            </button>
          ))}
        </div>
      </DialogContent>
    </Dialog>
  );
}
