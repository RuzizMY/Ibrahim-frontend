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
      <Frame>
        <h1 className="text-xl font-semibold tracking-tight">Support portal</h1>
        <p className="mt-2 text-sm text-muted-foreground">
          This link is missing the workspace it belongs to. Open the portal from the link your support
          team sent you, or ask them for a fresh one.
        </p>
      </Frame>
    );
  }

  if (settings.isLoading) {
    return (
      <Frame>
        <div className="flex items-center gap-2 text-sm text-muted-foreground">
          <Loader2 className="h-4 w-4 animate-spin" /> Loading…
        </div>
      </Frame>
    );
  }

  const config = settings.data;
  if (!config?.enabled) {
    return (
      <Frame>
        <h1 className="text-xl font-semibold tracking-tight">Support portal</h1>
        <p className="mt-2 text-sm text-muted-foreground">
          This support portal is not available right now. Please reply to your existing support email
          instead.
        </p>
      </Frame>
    );
  }

  const brand = config.brandName || "Support";

  if (sent) {
    return (
      <Frame accent={config.brandColor}>
        <div className="flex items-center gap-2">
          <MailCheck className="h-5 w-5 text-emerald-500" />
          <h1 className="text-xl font-semibold tracking-tight">Check your inbox</h1>
        </div>
        <p className="mt-2 text-sm text-muted-foreground">
          If <span className="text-foreground">{email}</span> is on file with {brand}, a sign-in link is
          on its way. The link works once and expires shortly.
        </p>
        <Button variant="outline" className="mt-6 w-full" onClick={() => setSent(false)}>
          Use a different address
        </Button>
      </Frame>
    );
  }

  return (
    <Frame accent={config.brandColor}>
      <h1 className="text-xl font-semibold tracking-tight">{brand}</h1>
      <p className="mt-1 text-sm text-muted-foreground">
        {config.welcomeMessage || "Sign in to see your support cases and reply to your team."}
      </p>

      {!config.signInAvailable && (
        <p className="mt-4 rounded-lg border border-amber-500/30 bg-amber-500/5 p-3 text-xs text-muted-foreground">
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
        {error && <p className="text-sm text-destructive">{error}</p>}
        <Button type="submit" className="w-full" disabled={busy || !config.signInAvailable}>
          {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : "Email me a sign-in link"}
        </Button>
      </form>

      <p className="mt-6 text-xs text-muted-foreground">
        We never ask for a password. Every sign-in is a fresh single-use link.
      </p>
    </Frame>
  );
}

function Frame({ children, accent }: { children: React.ReactNode; accent?: string }) {
  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-6 text-foreground">
      <div className="w-full max-w-sm">
        <div className="mb-6 flex items-center gap-2">
          <LifeBuoy className="h-6 w-6" style={accent ? { color: accent } : undefined} />
        </div>
        {children}
      </div>
    </div>
  );
}

export default function PortalSignInPage() {
  return (
    <Suspense
      fallback={
        <div className="flex min-h-screen items-center justify-center bg-background text-muted-foreground">
          <Loader2 className="h-5 w-5 animate-spin" />
        </div>
      }
    >
      <SignIn />
    </Suspense>
  );
}
