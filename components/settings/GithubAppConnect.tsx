"use client";

// "Connect with GitHub" — the GitHub App flow (docs/CONNECT_APPS.md §3). One App
// per Ibrahim deployment; each workspace INSTALLS it on the accounts whose
// repositories it wants, so nobody pastes a token. Where no App exists yet, an
// owner can register one from here through GitHub's manifest flow (self-hosted);
// on a deployment that configures it in the environment, that card never shows.

import { useState } from "react";
import { ExternalLink, Loader2, TriangleAlert } from "lucide-react";
import { IntegrationMark } from "@/components/settings/IntegrationMark";
import { Notice, confirmAction } from "@/components/ops";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { toast } from "@/components/api/toast";
import { useGithubApp, useGithubAppInstall, useGithubAppManifest, useRemoveGithubApp } from "@/hooks/api/usePipelines";
import { useAuthStore } from "@/lib/auth-store";
import { isApiError } from "@/lib/api";

const lbl = "text-[11px] font-normal text-fg-subtle";

/** What a `?github_app_error=` code coming back from the callbacks means, in words. */
export const GITHUB_APP_ERRORS: Record<string, string> = {
  github_app_state_expired: "That GitHub sign-in took too long or was already used. Start again.",
  github_app_wrong_user: "GitHub sent back a different Ibrahim user than the one who started. Sign in as yourself and start again.",
  github_app_missing_code: "GitHub did not say who installed the App, so it was not connected.",
  github_app_missing_installation: "GitHub did not name an installation.",
  github_app_not_installer: "Your GitHub account cannot see that installation, so it was not connected.",
  github_app_installation_taken: "That GitHub installation is already connected to another workspace.",
  github_app_suspended: "The App is suspended on that GitHub account. Unsuspend it on GitHub first.",
  github_app_exists: "A GitHub App is already registered for this server.",
  github_app_self_setup_off: "This server does not register its own GitHub App.",
  github_app_cannot_verify: "The GitHub App has no client secret configured, so the installer cannot be verified.",
  github_app_manifest_error: "GitHub would not create the App. Try again.",
};

export function githubAppErrorText(code: string): string {
  return GITHUB_APP_ERRORS[code] ?? `GitHub connect failed (${code}).`;
}

function useIsOwner(): boolean {
  const workspaces = useAuthStore((s) => s.workspaces);
  const activeId = useAuthStore((s) => s.activeWorkspaceId);
  return workspaces.find((w) => w.id === activeId)?.role === "owner";
}

/** POST the manifest to GitHub the way its "register from a manifest" page expects: a top-level form. */
function submitManifest(action: string, manifest: string) {
  const form = document.createElement("form");
  form.method = "POST";
  form.action = action;
  const input = document.createElement("input");
  input.type = "hidden";
  input.name = "manifest";
  input.value = manifest;
  form.appendChild(input);
  document.body.appendChild(form);
  form.submit();
}

/**
 * The one-click way in. `returnTo` is the web path GitHub's redirect lands on
 * (defaults to this settings page).
 */
export function GithubAppConnect({ returnTo, compact = false }: { returnTo?: string; compact?: boolean }) {
  const q = useGithubApp();
  const install = useGithubAppInstall();
  const status = q.data;

  const connect = () =>
    install.mutate(
      { returnTo: returnTo ?? "/settings?tab=integrations" },
      {
        onSuccess: ({ url }) => window.location.assign(url),
        onError: (err) => toast.error(isApiError(err) ? err.message : "Could not start the GitHub connection"),
      },
    );

  if (q.isLoading) {
    return (
      <p className="flex items-center gap-2 text-xs text-fg-subtle">
        <Loader2 className="h-3.5 w-3.5 animate-spin" /> Checking GitHub App…
      </p>
    );
  }
  if (!status?.configured) return compact ? null : <GithubAppSetup />;

  return (
    <div className="space-y-2 rounded-md border border-border bg-card p-3">
      <div className="flex items-center gap-3">
        <div className="flex size-9 shrink-0 items-center justify-center rounded-md border border-border bg-elev-3">
          <IntegrationMark id="github" label="GitHub" className="size-4" />
        </div>
        <div className="min-w-0 flex-1">
          <p className="text-sm font-medium text-foreground">Connect with GitHub</p>
          <p className="text-[12px] text-muted-foreground">
            Install {status.name ?? "the Ibrahim App"} on your account or organization and pick the repositories. No token
            to copy, and pushes reach Ibrahim on their own.
          </p>
        </div>
        <Button size="sm" className="cta" disabled={install.isPending || !status.canVerifyInstaller} onClick={connect}>
          {install.isPending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <ExternalLink className="h-3.5 w-3.5" />}
          Connect
        </Button>
      </div>
      {!status.canVerifyInstaller && (
        <Notice tone="warn" icon={<TriangleAlert />}>
          The App has no OAuth client id/secret configured, so Ibrahim cannot check who installed it. Set
          GITHUB_APP_CLIENT_ID and GITHUB_APP_CLIENT_SECRET on the server.
        </Notice>
      )}
      {!status.publicUrl.ok && (
        <Notice tone="warn" icon={<TriangleAlert />}>
          {status.publicUrl.reason} GitHub cannot deliver pushes here, so builds start only from Deploy.
        </Notice>
      )}
      {!compact && status.source === "vault" && <GithubAppOwnerControls />}
    </div>
  );
}

/** Owner-only: forget an App registered from Settings (refused while connections use it). */
function GithubAppOwnerControls() {
  const isOwner = useIsOwner();
  const q = useGithubApp();
  const remove = useRemoveGithubApp();
  if (!isOwner || !q.data) return null;

  const forget = async () => {
    const ok = await confirmAction({
      title: "Forget this server's GitHub App?",
      description:
        "Ibrahim deletes its copy of the App's key. The App stays on GitHub; delete it there too. Connections that use it must be removed first.",
      confirmLabel: "Forget App",
      tone: "danger",
    });
    if (!ok) return;
    remove.mutate(undefined, {
      onSuccess: () => toast.success("GitHub App forgotten"),
      onError: (err) => toast.error(isApiError(err) ? err.message : "Could not remove the App"),
    });
  };

  return (
    <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border pt-2 text-[11px] text-fg-subtle">
      <span>
        App {q.data.slug}
        {q.data.owner ? ` · owned by ${q.data.owner} on GitHub` : ""}
      </span>
      <div className="flex gap-1">
        {q.data.htmlUrl && (
          <Button variant="ghost" size="sm" className="h-7 px-2 text-xs" render={<a href={q.data.htmlUrl} target="_blank" rel="noreferrer" />}>
            <ExternalLink className="h-3.5 w-3.5" /> View on GitHub
          </Button>
        )}
        <Button variant="ghost" size="sm" className="h-7 px-2 text-xs text-error" disabled={remove.isPending} onClick={forget}>
          Forget
        </Button>
      </div>
    </div>
  );
}

/** No App yet: an owner registers one through GitHub's manifest flow; others are told whom to ask. */
function GithubAppSetup() {
  const q = useGithubApp();
  const isOwner = useIsOwner();
  const manifest = useGithubAppManifest();
  const [org, setOrg] = useState("");
  const [isPublic, setIsPublic] = useState(false);
  const status = q.data;

  if (!status) return null;
  if (!status.selfSetup) {
    return (
      <Notice tone="info">
        Connect with GitHub is not set up on this server. Use a personal access token below, or ask whoever runs Ibrahim
        to set the GITHUB_APP_* variables.
      </Notice>
    );
  }
  if (!isOwner) {
    return (
      <Notice tone="info">
        A workspace owner can turn on Connect with GitHub here once. Until then, use a personal access token below.
      </Notice>
    );
  }

  const start = () =>
    manifest.mutate(
      { org: org.trim() || undefined, public: isPublic },
      {
        onSuccess: (r) => submitManifest(r.action, r.manifest),
        onError: (err) => toast.error(isApiError(err) ? err.message : "Could not prepare the GitHub App"),
      },
    );

  return (
    <div className="space-y-3 rounded-md border border-border bg-card p-3">
      <div>
        <p className="text-sm font-medium text-foreground">Set up Connect with GitHub</p>
        <p className="mt-0.5 text-[12px] text-muted-foreground">
          Creates a GitHub App for this server, once. After that, anyone in any workspace connects GitHub with one click
          instead of pasting a token. GitHub asks you to confirm the name, then sends you back here.
        </p>
      </div>
      {!status.publicUrl.ok && (
        <Notice tone="warn" icon={<TriangleAlert />}>
          {status.publicUrl.reason} The App can still be created, but GitHub will not be able to deliver pushes.
        </Notice>
      )}
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="space-y-1.5">
          <Label className={lbl}>GitHub organization that owns the App (optional)</Label>
          <Input value={org} placeholder="your personal account" className="text-xs" onChange={(e) => setOrg(e.target.value)} />
        </div>
        <label className="flex items-start gap-2 self-end pb-1 text-xs text-muted-foreground">
          <input type="checkbox" className="mt-0.5" checked={isPublic} onChange={(e) => setIsPublic(e.target.checked)} />
          <span>
            Let other GitHub accounts install it
            <span className="block text-[11px] text-fg-subtle">Off = only the owning account can install it.</span>
          </span>
        </label>
      </div>
      <Notice tone="warn" icon={<TriangleAlert />}>
        Whoever owns this App on GitHub can create keys that read every repository it is installed on. Pick an account
        you trust with all of them, and do not do this on a server shared by unrelated teams.
      </Notice>
      <div className="flex justify-end">
        <Button size="sm" disabled={manifest.isPending} onClick={start}>
          {manifest.isPending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <ExternalLink className="h-3.5 w-3.5" />}
          Create the App on GitHub
        </Button>
      </div>
    </div>
  );
}
