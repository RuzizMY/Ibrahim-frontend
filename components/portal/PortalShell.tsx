"use client";

// PLAN_10 Phase 7 — the customer portal's chrome and session plumbing.
//
// This is a second, much smaller front end living in the same Next app. It shares
// the design tokens and the `components/ui` primitives, and shares nothing else:
// no sidebar, no workspace switcher, no auth store. The signed-in identity here
// is a customer resolved from the portal cookie, and every call goes through
// `api.portal.*`, which never sends the staff workspace header.
import { createContext, useContext, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { BookOpen, LifeBuoy, LogOut, Ticket } from "lucide-react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { api, isApiError } from "@/lib/api";
import type { PortalSessionInfo } from "@/lib/api/endpoints/portal";

/**
 * The workspace a portal visitor belongs to. It arrives in the sign-in link as
 * `?workspace=`, and is remembered afterwards so a returning visitor lands on the
 * right tenant's sign-in screen. It is a public identifier and grants nothing —
 * every read still needs the session cookie.
 */
const WORKSPACE_KEY = "ibrahim.portal.workspace";

export function rememberPortalWorkspace(id: string) {
  try {
    window.localStorage.setItem(WORKSPACE_KEY, id);
  } catch {
    // private mode / storage disabled — the URL parameter still works
  }
}

export function usePortalWorkspaceId(): string | null {
  const params = useSearchParams();
  const [stored, setStored] = useState<string | null>(null);
  const fromUrl = params.get("workspace");

  useEffect(() => {
    if (fromUrl) {
      rememberPortalWorkspace(fromUrl);
      setStored(fromUrl);
      return;
    }
    try {
      setStored(window.localStorage.getItem(WORKSPACE_KEY));
    } catch {
      setStored(null);
    }
  }, [fromUrl]);

  return fromUrl ?? stored;
}

interface PortalContextValue {
  session: PortalSessionInfo | null;
  isLoading: boolean;
  brandName: string;
  brandColor: string;
  showTasks: boolean;
}

const PortalContext = createContext<PortalContextValue>({
  session: null,
  isLoading: true,
  brandName: "Support",
  brandColor: "",
  showTasks: false,
});

export const usePortal = () => useContext(PortalContext);

/** The session query. 401 is the normal signed-out answer, so it is never retried. */
export function usePortalSession() {
  return useQuery({
    queryKey: ["portal-session"],
    queryFn: () => api.portal.session(),
    retry: false,
    refetchOnWindowFocus: false,
  });
}

export function usePortalLogout() {
  const qc = useQueryClient();
  const router = useRouter();
  return useMutation({
    mutationFn: () => api.portal.logout(),
    onSuccess: () => {
      qc.clear();
      router.replace("/portal/support");
    },
  });
}

/**
 * Wraps every signed-in portal page: header, nav, and the redirect to the sign-in
 * screen when there is no session. Pages render their own content and never worry
 * about auth state.
 */
export function PortalShell({
  children,
  active,
}: {
  children: React.ReactNode;
  active?: "cases" | "knowledge";
}) {
  const router = useRouter();
  const sessionQuery = usePortalSession();
  const logout = usePortalLogout();

  const session = sessionQuery.data ?? null;
  const unauthenticated = sessionQuery.isError && isApiError(sessionQuery.error) && sessionQuery.error.status === 401;

  useEffect(() => {
    if (unauthenticated) router.replace("/portal/support");
  }, [unauthenticated, router]);

  const brandName = session?.settings.brandName || "Support";
  const accent = session?.settings.brandColor || "";

  if (sessionQuery.isLoading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-background text-muted-foreground">
        Loading…
      </div>
    );
  }
  if (!session) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-background text-muted-foreground">
        Redirecting to sign in…
      </div>
    );
  }

  return (
    <PortalContext.Provider
      value={{
        session,
        isLoading: false,
        brandName,
        brandColor: accent,
        showTasks: session.showTasks,
      }}
    >
      <div className="min-h-screen bg-background text-foreground">
        <header className="border-b border-border/60">
          <div className="mx-auto flex max-w-4xl items-center justify-between gap-4 px-6 py-4">
            <div className="flex items-center gap-2">
              <LifeBuoy className="h-5 w-5" style={accent ? { color: accent } : undefined} />
              <span className="font-semibold tracking-tight">{brandName}</span>
            </div>
            <nav className="flex items-center gap-1">
              <Link href="/portal/support/cases">
                <Button size="sm" variant={active === "cases" ? "default" : "ghost"} className="h-8">
                  <Ticket className="h-4 w-4" />
                  <span className="ml-1 hidden sm:inline">My cases</span>
                </Button>
              </Link>
              {session.settings.knowledgeEnabled && (
                <Link href="/portal/support/knowledge">
                  <Button size="sm" variant={active === "knowledge" ? "default" : "ghost"} className="h-8">
                    <BookOpen className="h-4 w-4" />
                    <span className="ml-1 hidden sm:inline">Help articles</span>
                  </Button>
                </Link>
              )}
              <Button
                size="sm"
                variant="ghost"
                className="h-8"
                onClick={() => logout.mutate()}
                disabled={logout.isPending}
              >
                <LogOut className="h-4 w-4" />
                <span className="ml-1 hidden sm:inline">Sign out</span>
              </Button>
            </nav>
          </div>
        </header>
        <main className="mx-auto max-w-4xl px-6 py-8">{children}</main>
        <footer className="mx-auto max-w-4xl px-6 pb-8 text-xs text-muted-foreground">
          Signed in as {session.identity.email}
        </footer>
      </div>
    </PortalContext.Provider>
  );
}

/** Customer-facing status labels — the internal status set never reaches here. */
export const PORTAL_STATUS_LABEL: Record<string, string> = {
  received: "Received",
  in_progress: "In progress",
  waiting_on_you: "Waiting on you",
  resolved: "Resolved",
  closed: "Closed",
};

export function PortalStatusBadge({ status }: { status: string }) {
  const cls =
    status === "resolved" || status === "closed"
      ? "border-emerald-500 text-emerald-500"
      : status === "waiting_on_you"
        ? "border-amber-500 text-amber-500"
        : "border-border/60 text-muted-foreground";
  return (
    <span className={`inline-flex rounded-full border px-2 py-0.5 text-xs ${cls}`}>
      {PORTAL_STATUS_LABEL[status] ?? status}
    </span>
  );
}
