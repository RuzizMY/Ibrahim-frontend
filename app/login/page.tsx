"use client";

import { Suspense, useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import Link from "next/link";
import { Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { AuthSplitLayout } from "@/components/auth/AuthSplitLayout";
import { useAuthProviders, useLogin } from "@/hooks/api/useAuth";
import { api, isApiError } from "@/lib/api";
import { markSplash } from "@/lib/splash";

// Why the provider round trip ended back here. The backend sends a code, never the
// provider's own message, so every sentence a person reads is one we wrote.
const SSO_ERRORS: Record<string, string> = {
  sso_email_unverified:
    "Your identity provider has not verified your email address, so it cannot be matched to an account. Ask your administrator to verify it.",
  sso_signup_disabled: "No account exists for your email, and sign-up through single sign-on is turned off.",
  sso_no_role: "Your account has none of the roles that grant access to this platform.",
  sso_workspace_missing: "The workspace has not been set up yet. An administrator has to sign in first.",
  sso_no_email: "Your identity provider sent no email address for your account.",
  sso_unreachable: "The identity provider could not be reached. Try again in a moment.",
};
const SSO_ERROR_FALLBACK = "Single sign-on failed. Try again, or ask your administrator.";

export default function LoginPage() {
  // useSearchParams needs a Suspense boundary to prerender
  return (
    <Suspense fallback={null}>
      <LoginForm />
    </Suspense>
  );
}

function LoginForm() {
  const router = useRouter();
  const params = useSearchParams();
  const login = useLogin();
  const providers = useAuthProviders();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  // why this visit happened: the return from a failed sign-in, or from a sign-out
  const ssoCode = params.get("sso_error");
  const arrival = {
    ssoError: ssoCode ? (SSO_ERRORS[ssoCode] ?? SSO_ERROR_FALLBACK) : null,
    signedOut: params.has("signedOut"),
  };

  // An older backend has no /auth/providers: fall back to the password form it does have.
  const options =
    providers.data ??
    (providers.isError ? { passwordLogin: true, registration: true, autoLogin: null, providers: [] } : null);
  // never straight back out after a sign-out or a refusal — that would be a loop
  const autoLogin = options && !arrival.ssoError && !arrival.signedOut ? options.autoLogin : null;

  useEffect(() => {
    if (!autoLogin) return;
    markSplash();
    window.location.replace(api.auth.oidcStartUrl(autoLogin));
  }, [autoLogin]);

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    try {
      await login.mutateAsync({ email, password });
      markSplash();
      router.push("/");
    } catch (err) {
      setError(isApiError(err) ? err.message : "Login failed. Try again.");
    }
  }

  return (
    <AuthSplitLayout>
      <div className="space-y-6">
        <div className="space-y-1.5">
          <h1 className="text-2xl font-semibold tracking-tight">Sign in to Ibrahim</h1>
          <p className="text-sm text-muted-foreground">Access your workspaces and operations.</p>
        </div>

        {arrival.ssoError && <p className="text-sm text-error">{arrival.ssoError}</p>}
        {arrival.signedOut && !arrival.ssoError && (
          <p className="text-sm text-muted-foreground">You have been signed out.</p>
        )}

        {!options || autoLogin ? (
          <div className="flex items-center gap-2 text-sm text-muted-foreground">
            <Loader2 className="size-4 animate-spin" />
            {autoLogin ? "Redirecting to your identity provider…" : "Loading…"}
          </div>
        ) : (
          <div className="space-y-4">
            {options.passwordLogin && (
              <form onSubmit={onSubmit} className="space-y-4">
                <div className="space-y-1.5">
                  <Label htmlFor="email">Email</Label>
                  <Input
                    id="email"
                    type="email"
                    autoComplete="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="password">Password</Label>
                  <Input
                    id="password"
                    type="password"
                    autoComplete="current-password"
                    required
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                  />
                </div>

                {error && <p className="text-sm text-error">{error}</p>}

                <Button type="submit" className="cta w-full" disabled={login.isPending}>
                  {login.isPending && <Loader2 className="size-4 animate-spin" />}
                  Sign in
                </Button>
              </form>
            )}

            {options.passwordLogin && options.providers.length > 0 && (
              <div className="flex items-center gap-3 text-xs text-fg-subtle">
                <span className="h-px flex-1 bg-border" />
                or
                <span className="h-px flex-1 bg-border" />
              </div>
            )}

            {options.providers.length > 0 && (
              <div className="space-y-2">
                {options.providers.map((p) => (
                  <Button
                    key={p.id}
                    type="button"
                    // the only way in gets the one blue button; beside a password form it is secondary
                    variant={options.passwordLogin ? "outline" : "default"}
                    className={options.passwordLogin ? "w-full" : "cta w-full"}
                    onClick={() => {
                      markSplash();
                      window.location.href = api.auth.oidcStartUrl(p.id);
                    }}
                  >
                    Sign in with {p.name}
                  </Button>
                ))}
              </div>
            )}

            <p className="text-center text-sm text-muted-foreground">
              {options.registration && (
                <>
                  No account?{" "}
                  <Link href="/register" className="text-primary hover:underline">
                    Create one
                  </Link>
                  {" · "}
                </>
              )}
              <Link href="/docs" className="text-primary hover:underline">
                Read the docs
              </Link>
            </p>
          </div>
        )}
      </div>
    </AuthSplitLayout>
  );
}
