"use client";

import { Fragment } from "react";
import { ChevronRight, Menu, RotateCw } from "lucide-react";
import Image from "next/image";
import { usePathname } from "next/navigation";
import { KillSwitchIndicator } from "@/components/remediation/KillSwitch";
import { Button } from "@/components/ui/button";
import { AppLauncher } from "@/components/layout/AppLauncher";
import { AttentionMenu } from "@/components/layout/AttentionMenu";
import { NetworkStatus } from "@/components/layout/NetworkStatus";
import { navCrumbs } from "@/components/layout/Sidebar";
import { useLayoutStore } from "@/lib/store";
import { cn } from "@/lib/utils";

export function Topbar() {
  const pathname = usePathname();
  const crumbs = navCrumbs(pathname);
  const assistantOpen = useLayoutStore((s) => s.isAssistantDockOpen);
  const toggleAssistant = useLayoutStore((s) => s.toggleAssistantDock);
  const setMobileNavOpen = useLayoutStore((s) => s.setMobileNavOpen);

  return (
    <header className="app-type sticky top-0 z-20 flex h-[50px] shrink-0 items-center justify-between gap-2 bg-background px-3 sm:gap-3 sm:px-4.5">
      <div className="flex min-w-0 items-center gap-2 sm:gap-4 md:flex-1">
        <Button
          variant="ghost"
          size="icon"
          title="Open menu"
          aria-label="Open menu"
          onClick={() => setMobileNavOpen(true)}
          className="h-8 w-8 text-muted-foreground hover:bg-muted hover:text-foreground md:hidden"
        >
          <Menu className="size-5" />
        </Button>
        {/* Where you are, named the way the sidebar names it. */}
        {crumbs.length > 0 && (
          <nav aria-label="Breadcrumb" className="hidden min-w-0 items-center gap-1.5 text-sm sm:flex">
            {crumbs.map((c, i) => (
              <Fragment key={i}>
                {i > 0 && <ChevronRight className="size-3.5 shrink-0 text-muted-foreground" />}
                <span className={cn("truncate", i === crumbs.length - 1 ? "font-medium text-foreground" : "text-muted-foreground")}>{c}</span>
              </Fragment>
            ))}
          </nav>
        )}
      </div>

      <div className="flex min-w-0 flex-1 items-center justify-end gap-1 sm:gap-2">
        {/* PLAN_2 §2.6: only rendered while automated actuation is halted, so its
            presence is the signal — an always-on "actuation: live" chip would be noise. */}
        <KillSwitchIndicator />

        <NetworkStatus />

        {/* Full page reload — re-runs every query and resets client state. */}
        <Button
          variant="ghost"
          size="icon"
          title="Refresh page"
          aria-label="Refresh page"
          onClick={() => window.location.reload()}
          className="h-8 w-8 text-muted-foreground hover:bg-muted hover:text-foreground"
        >
          <RotateCw className="size-4" />
        </Button>

        {/* Needs attention — firing alerts, open incidents, open cases. */}
        <AttentionMenu />

        {/* The assistant, docked in the corner. It carries the page it was opened
            from as its scope (see AssistantDock), so it is the same scoped
            conversation an "Explain this" button opens — not a second one. */}
        <Button
          variant="ghost"
          size="icon"
          title="Ask Ibrahim about this page"
          aria-label="Ask Ibrahim about this page"
          aria-pressed={assistantOpen}
          onClick={toggleAssistant}
          className={cn(
            "h-8 w-8 hover:bg-muted",
            assistantOpen && "bg-muted ring-1 ring-border-strong",
          )}
        >
          <Image
            src="/logo_ibrahim.png"
            alt=""
            width={64}
            height={64}
            className="h-5 w-5 rounded-md object-cover"
          />
        </Button>

        {/* Pages, Integrations, Build, Visualization, ML and Docs live here, not in the sidebar. */}
        <AppLauncher />

      </div>
    </header>
  );
}
