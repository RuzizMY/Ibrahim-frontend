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
import { StatusPill, type Status } from "@/components/ops";
import { cn } from "@/lib/utils";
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
      <div className="flex min-h-screen items-center justify-center bg-background text-[13px] text-muted-foreground">
        Loading…
      </div>
    );
  }
  if (!session) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-background text-[13px] text-muted-foreground">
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
        <header className="border-b border-border bg-card">
          <div className="mx-auto flex h-14 max-w-4xl items-center justify-between gap-4 px-4 sm:px-6">
            <div className="flex min-w-0 items-center gap-2">
              <LifeBuoy
                className={cn("size-5 shrink-0", !accent && "text-fg-subtle")}
                style={accent ? { color: accent } : undefined}
              />
              <span className="truncate text-sm font-semibold tracking-tight text-foreground">{brandName}</span>
            </div>
            <nav className="flex items-center gap-1">
              <Link href="/portal/support/cases" className={navClass(active === "cases")}>
                <Ticket className="size-3.5" />
                <span className="hidden sm:inline">My cases</span>
              </Link>
              {session.settings.knowledgeEnabled && (
                <Link href="/portal/support/knowledge" className={navClass(active === "knowledge")}>
                  <BookOpen className="size-3.5" />
                  <span className="hidden sm:inline">Help articles</span>
                </Link>
              )}
              <Button
                size="sm"
                variant="ghost"
                className="h-8 text-xs text-muted-foreground hover:text-foreground"
                onClick={() => logout.mutate()}
                disabled={logout.isPending}
              >
                <LogOut className="size-3.5" />
                <span className="hidden sm:inline">Sign out</span>
              </Button>
            </nav>
          </div>
        </header>
        <main className="mx-auto max-w-4xl px-4 py-8 text-[13px] sm:px-6">{children}</main>
        <footer className="mx-auto max-w-4xl px-4 pb-8 text-[11px] text-fg-subtle sm:px-6">
          Signed in as {session.identity.email}
        </footer>
      </div>
    </PortalContext.Provider>
  );
}

/** Portal nav entry — the filter-chip look: active = elev-3 fill, inactive = subtle text. */
function navClass(active: boolean) {
  return cn(
    "inline-flex h-8 items-center gap-1.5 rounded-md px-2.5 text-xs transition-colors",
    active ? "bg-elev-3 text-foreground" : "text-fg-subtle hover:bg-elev-2 hover:text-foreground",
  );
}

/** Customer-facing status labels — the internal status set never reaches here. */
export const PORTAL_STATUS_LABEL: Record<string, string> = {
  received: "received",
  in_progress: "in progress",
  waiting_on_you: "waiting on you",
  resolved: "resolved",
  closed: "closed",
};

const PORTAL_STATUS_TONE: Record<string, Status> = {
  received: "neutral",
  in_progress: "info",
  waiting_on_you: "warn",
  resolved: "ok",
  closed: "ok",
};

export function PortalStatusBadge({ status, className }: { status: string; className?: string }) {
  return (
    <StatusPill status={PORTAL_STATUS_TONE[status] ?? "neutral"} className={cn("w-[104px] shrink-0 justify-center", className)}>
      {PORTAL_STATUS_LABEL[status] ?? status}
    </StatusPill>
  );
}
