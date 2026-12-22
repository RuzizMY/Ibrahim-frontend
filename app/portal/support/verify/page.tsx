"use client";

// PLAN_10 Phase 7 — where the emailed sign-in link lands. Exchanges the one-time
// token for a portal session cookie, then gets out of the way.
import { Suspense, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { AlertCircle, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { api, isApiError } from "@/lib/api";
import { rememberPortalWorkspace } from "@/components/portal/PortalShell";

function Verify() {
  const router = useRouter();
  const params = useSearchParams();
  const [error, setError] = useState<string | null>(null);
  // React 18 double-invokes effects in dev; the token is single-use, so a second
  // exchange would consume nothing and report a false failure
  const attempted = useRef(false);

  const workspaceId = params.get("workspace");
  const token = params.get("token");

  useEffect(() => {
    if (attempted.current) return;
    attempted.current = true;

    if (!workspaceId || !token) {
      setError("This sign-in link is incomplete. Request a new one.");
      return;
    }
    rememberPortalWorkspace(workspaceId);
    api.portal
      .verify(workspaceId, token)
      .then(() => router.replace("/portal/support/cases"))
      .catch((err) =>
        setError(isApiError(err) ? err.message : "This sign-in link is no longer valid."),
      );
  }, [workspaceId, token, router]);

  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-4 text-foreground sm:px-6">
      <div className="surface-highlight w-full max-w-sm rounded-lg border border-border bg-card p-6 text-center">
        {error ? (
          <>
            <AlertCircle className="mx-auto size-6 text-error" />
            <h1 className="mt-3 text-base font-semibold tracking-tight text-foreground">Sign-in failed</h1>
            <p className="mt-1 text-[13px] text-muted-foreground">{error}</p>
            <Link href={workspaceId ? `/portal/support?workspace=${workspaceId}` : "/portal/support"}>
              <Button variant="outline" className="mt-6 w-full">
                Request a new link
              </Button>
            </Link>
          </>
        ) : (
          <div className="flex items-center justify-center gap-2 text-[13px] text-muted-foreground">
            <Loader2 className="size-4 animate-spin" /> Signing you in…
          </div>
        )}
      </div>
    </div>
  );
}

export default function PortalVerifyPage() {
  return (
    <Suspense
      fallback={
        <div className="flex min-h-screen items-center justify-center bg-background text-fg-subtle">
          <Loader2 className="size-5 animate-spin" />
        </div>
      }
    >
      <Verify />
    </Suspense>
  );
}
