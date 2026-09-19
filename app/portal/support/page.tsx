"use client";

// PLAN_10 Phase 7 — the customer portal's front door: sign in, or bounce a
// visitor who already has a session straight to their cases.
import { Suspense, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { useQuery } from "@tanstack/react-query";
import { LifeBuoy, Loader2, MailCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { api, isApiError } from "@/lib/api";
import { usePortalSession, usePortalWorkspaceId } from "@/components/portal/PortalShell";

function SignIn() {
  const router = useRouter();
  const workspaceId = usePortalWorkspaceId();
  const sessionQuery = usePortalSession();
  const [email, setEmail] = useState("");
  const [sent, setSent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // an existing session skips the form entirely
  useEffect(() => {
    if (sessionQuery.data) router.replace("/portal/support/cases");
  }, [sessionQuery.data, router]);

  const settings = useQuery({
    queryKey: ["portal-public-settings", workspaceId],
    queryFn: () => api.portal.publicSettings(workspaceId!),
    enabled: Boolean(workspaceId),
    retry: false,
  });

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!workspaceId) return;
    setBusy(true);
    setError(null);
    try {
      await api.portal.requestLink(workspaceId, email.trim());
      setSent(true);
    } catch (err) {
      setError(isApiError(err) ? err.message : "Could not send the sign-in link. Try again shortly.");
    } finally {
      setBusy(false);
    }
  };

  if (!workspaceId) {
    return (
      <SignInCard>
        <h1 className="text-xl font-semibold tracking-tight text-foreground">Support portal</h1>
        <p className="mt-2 text-[13px] text-muted-foreground">
          This link is missing the workspace it belongs to. Open the portal from the link your support
          team sent you, or ask them for a fresh one.
        </p>
      </SignInCard>
    );
  }

  if (settings.isLoading) {
    return (
      <SignInCard>
        <div className="flex items-center gap-2 text-[13px] text-muted-foreground">
          <Loader2 className="size-4 animate-spin" /> Loading…
        </div>
      </SignInCard>
    );
  }

  const config = settings.data;
  if (!config?.enabled) {
    return (
      <SignInCard>
        <h1 className="text-xl font-semibold tracking-tight text-foreground">Support portal</h1>
        <p className="mt-2 text-[13px] text-muted-foreground">
          This support portal is not available right now. Please reply to your existing support email
          instead.
        </p>
      </SignInCard>
    );
  }

  const brand = config.brandName || "Support";

  if (sent) {
    return (
      <SignInCard accent={config.brandColor}>
        <div className="flex items-center gap-2">
          <MailCheck className="size-5 text-ok" />
          <h1 className="text-xl font-semibold tracking-tight text-foreground">Check your inbox</h1>
        </div>
        <p className="mt-2 text-[13px] text-muted-foreground">
          If <span className="text-foreground">{email}</span> is on file with {brand}, a sign-in link is
          on its way. The link works once and expires shortly.
        </p>
        <Button variant="outline" className="mt-6 w-full" onClick={() => setSent(false)}>
          Use a different address
        </Button>
      </SignInCard>
    );
  }

  return (
    <SignInCard accent={config.brandColor}>
      <h1 className="text-xl font-semibold tracking-tight text-foreground">{brand}</h1>
      <p className="mt-1 text-[13px] text-muted-foreground">
        {config.welcomeMessage || "Sign in to see your support cases and reply to your team."}
      </p>

      {!config.signInAvailable && (
        <p className="mt-4 rounded-md bg-warn/12 px-3 py-2 text-xs text-warn">
          Sign-in links are not configured for this portal yet. Contact your support team directly.
        </p>
      )}

      <form onSubmit={submit} className="mt-6 space-y-4">
        <div className="space-y-1.5">
          <Label htmlFor="portal-email">Email address</Label>
          <Input
            id="portal-email"
            type="email"
            required
            autoComplete="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="you@company.com"
          />
        </div>
        {error && <p className="text-[13px] text-error">{error}</p>}
        <Button type="submit" className="w-full" disabled={busy || !config.signInAvailable}>
          {busy ? <Loader2 className="size-4 animate-spin" /> : "Email me a sign-in link"}
        </Button>
      </form>

      <p className="mt-6 text-[11px] text-fg-subtle">
        We never ask for a password. Every sign-in is a fresh single-use link.
      </p>
    </SignInCard>
  );
}

function SignInCard({ children, accent }: { children: React.ReactNode; accent?: string }) {
  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-4 text-foreground sm:px-6">
      <div className="w-full max-w-sm">
        <div className="mb-4 flex items-center gap-2">
          <LifeBuoy
            className={accent ? "size-6" : "size-6 text-fg-subtle"}
            style={accent ? { color: accent } : undefined}
          />
        </div>
        <div className="surface-highlight rounded-lg border border-border bg-card p-6">{children}</div>
      </div>
    </div>
  );
}

export default function PortalSignInPage() {
  return (
    <Suspense
      fallback={
        <div className="flex min-h-screen items-center justify-center bg-background text-fg-subtle">
          <Loader2 className="size-5 animate-spin" />
        </div>
      }
    >
      <SignIn />
    </Suspense>
  );
}
