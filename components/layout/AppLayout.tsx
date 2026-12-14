"use client";

import { ConfirmHost } from "@/components/ops/confirm";
import { useEffect } from "react";
import { usePathname, useRouter } from "next/navigation";
import { Loader2, X } from "lucide-react";
import { Sidebar } from "./Sidebar";
import { Topbar } from "./Topbar";
import { AssistantDock } from "@/components/assistant/AssistantDock";
import { FloatingPanels } from "@/components/dashboards/FloatingPanels";
import { useLayoutStore } from "@/lib/store";
import { useAuth } from "@/components/providers/AuthProvider";
import { Button } from "@/components/ui/button";
import { ModuleRestricted } from "@/components/teams/ModuleRestricted";
import { useMyAccess } from "@/hooks/api/useTeams";
import { moduleForPath } from "@/lib/module-routes";
import { LoginSplash } from "@/components/brand/LoginSplash";
import { IdleAquarium } from "@/components/brand/IdleAquarium";

// Routes that render without the app shell (sidebar/topbar) and without an auth
// guard — the sign-in surfaces themselves.
const AUTH_ROUTES = new Set(["/login", "/register"]);

// PLAN_10 Phase 7 — the customer portal. Its visitors are customers, not
// workspace members: there is no staff session to wait for, no sidebar to draw,
// and bouncing them to /login would send them to the wrong product entirely.
const isPortalRoute = (pathname: string) => pathname === "/portal" || pathname.startsWith("/portal/");

// PLAN_12 D4 §18 — an embedded dashboard. It runs in an iframe inside someone
// else's product, authenticated by a signed token rather than a session: there
// is nothing to bounce to /login, and drawing our sidebar inside their page
// would be the opposite of white-label.
const isEmbedRoute = (pathname: string) => pathname === "/embed" || pathname.startsWith("/embed/");

// A public share link — anyone holding the URL, no session, same reasoning as an embed.
const isSharedRoute = (pathname: string) => pathname.startsWith("/shared/");

// Product documentation is public: somebody deciding whether to sign up must be
// able to read it. A signed-in member still gets the full shell around it.
const isDocsRoute = (pathname: string) => pathname === "/docs" || pathname.startsWith("/docs/");

export function AppLayout({ children }: { children: React.ReactNode }) {
  const { rightPanelContent, rightPanelTitle, rightPanelWidth, isRightPanelOpen, closeRightPanel, isMobileNavOpen, setMobileNavOpen } = useLayoutStore();
  const pathname = usePathname();
  const router = useRouter();
  const { isAuthenticated, isLoading } = useAuth();
  const isBare = AUTH_ROUTES.has(pathname) || isPortalRoute(pathname) || isEmbedRoute(pathname) || isSharedRoute(pathname);
  const isPublic = isDocsRoute(pathname);
  // docs/TEAMS.md §6.5 — the route's module, when /me/access says this member has none of it
  const myAccess = useMyAccess(isAuthenticated && !isBare);
  const pathModule = moduleForPath(pathname);
  const restrictedModule = pathModule && myAccess.data?.modules[pathModule] === "none" ? pathModule : null;

  // Close the drawer on Escape while it's open.
  useEffect(() => {
    if (!isRightPanelOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") closeRightPanel();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [isRightPanelOpen, closeRightPanel]);

  // Same for the mobile nav drawer, and drop it once the window widens past
  // `md`, where the rail takes over — otherwise it would reappear on the next shrink.
  useEffect(() => {
    if (!isMobileNavOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setMobileNavOpen(false);
    };
    const mq = window.matchMedia("(min-width: 768px)");
    const onWide = () => {
      if (mq.matches) setMobileNavOpen(false);
    };
    mq.addEventListener("change", onWide);
    window.addEventListener("keydown", onKey);
    return () => {
      mq.removeEventListener("change", onWide);
      window.removeEventListener("keydown", onKey);
    };
  }, [isMobileNavOpen, setMobileNavOpen]);

  // Guard: bounce unauthenticated users to /login once the session resolves.
  useEffect(() => {
    if (!isBare && !isPublic && !isLoading && !isAuthenticated) {
      router.replace("/login");
    }
  }, [isBare, isPublic, isLoading, isAuthenticated, router]);

  // Auth pages, the customer portal and embeds: bare, no shell, no staff guard.
  if (isBare) {
    return <div className="min-h-screen bg-background text-foreground">{children}</div>;
  }

  // Still resolving the session, or redirecting an unauthenticated visitor.
  if (isLoading) {
    return (
      <div className="flex h-screen w-full items-center justify-center bg-background text-foreground">
        <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
      </div>
    );
  }
  // A public page for a visitor with no session: bare, the page draws its own header.
  if (!isAuthenticated && isPublic) {
    return <div className="min-h-screen bg-background text-foreground">{children}</div>;
  }
  if (!isAuthenticated) return null;

  return (
    <div className="flex h-screen w-full overflow-hidden bg-sidebar text-foreground">
      {/* Left Panel — the dark sidebar from `md` up; below it the sidebar is a
          drawer opened from the topbar, since 250px is most of a phone. */}
      <div className="hidden md:flex">
        <Sidebar />
      </div>

      {isMobileNavOpen && (
        <div className="md:hidden">
          <div
            className="fixed inset-0 z-40 bg-black/50 animate-in fade-in duration-200"
            onClick={() => setMobileNavOpen(false)}
          />
          <nav
            aria-label="Main navigation"
            className="fixed inset-y-0 left-0 z-50 flex w-72 max-w-[85vw] animate-in slide-in-from-left-8 duration-200"
          >
            <Sidebar variant="mobile" />
          </nav>
        </div>
      )}

      {/* Center Panel — the topbar continues the sidebar as one chrome, and the
          page is a panel set into it: its own surface, a hairline, and a rounded
          top-left corner where the two bars meet (STYLING.md §3.3). */}
      <div className="flex flex-1 min-w-0 flex-col overflow-hidden">
        <Topbar />
        <main className="show-scrollbar flex flex-1 min-h-0 flex-col overflow-y-auto border-t border-border bg-background md:rounded-tl-xl md:border-l">
          {/* docs/TEAMS.md §6.5 — a page whose module this member may not use says so, once */}
          {restrictedModule ? <ModuleRestricted module={restrictedModule} className="m-4" /> : children}
        </main>
      </div>

      {/* The docked assistant — non-modal by design: it floats over the shell so a
          question can be asked while the page underneath stays readable, which is
          the point of asking about the page. */}
      <AssistantDock />

      {/* brand splash, once, right after a sign-in (lib/splash.ts) */}
      <LoginSplash />

      {/* screensaver — an aquarium after a stretch with no input; any input ends it */}
      <IdleAquarium />

      {/* the one confirmation prompt — confirmAction() from @/components/ops */}
      <ConfirmHost />

      {/* Pinned dashboard panels — below the modal layers, so a drawer or a
          dialog still covers them. */}
      <FloatingPanels />

      {/* Right Panel — a floating sheet (STYLING.md §5.13): inset 1rem from the
          window edges, rounded, over a backdrop that blocks the page until closed. */}
      {isRightPanelOpen && rightPanelContent && (
        <>
          <div
            className="fixed inset-0 z-40 bg-black/40 animate-in fade-in duration-200"
            onClick={closeRightPanel}
          />
          <div className={`fixed inset-y-0 right-0 z-50 ${rightPanelWidth} flex max-w-full flex-col overflow-hidden border-l border-border bg-popover text-popover-foreground shadow-lg animate-in slide-in-from-right-8 duration-200 sm:inset-y-4 sm:right-4 sm:h-[calc(100svh-2rem)] sm:max-w-[calc(100vw-2rem)] sm:rounded-xl sm:border`}>
            <div className="flex shrink-0 items-center justify-between gap-3 border-b border-border px-4 py-3">
              <h2 className="truncate text-sm font-semibold">{rightPanelTitle}</h2>
              <Button variant="ghost" size="icon-sm" aria-label="Close panel" onClick={closeRightPanel}>
                <X className="size-4 text-muted-foreground" />
              </Button>
            </div>
            <div className="flex-1 overflow-y-auto">
              {rightPanelContent}
            </div>
          </div>
        </>
      )}
    </div>
  );
}
