"use client";

import { Suspense } from "react";
import { Menu, RotateCw } from "lucide-react";
import { usePathname } from "next/navigation";
import Image from "next/image";
import { KillSwitchIndicator } from "@/components/remediation/KillSwitch";
import { Button } from "@/components/ui/button";
import { AppLauncher } from "@/components/layout/AppLauncher";
import { AttentionMenu } from "@/components/layout/AttentionMenu";
import { NetworkStatus } from "@/components/layout/NetworkStatus";
import { entityForPath } from "@/components/layout/Sidebar";
import { WorkspaceSwitcher } from "@/components/layout/sidebar-parts";
import { useLayoutStore } from "@/lib/store";
import { cn } from "@/lib/utils";

export function Topbar() {
  const pathname = usePathname();
  // The open object, if this page belongs to one (an app, a node, a cluster, a zone).
  const entity = entityForPath(pathname);
  const assistantOpen = useLayoutStore((s) => s.isAssistantDockOpen);
  const toggleAssistant = useLayoutStore((s) => s.toggleAssistantDock);
  const setMobileNavOpen = useLayoutStore((s) => s.setMobileNavOpen);

  // One chrome with the sidebar: same surface, same tokens (`.app-chrome`). The
  // left is SCOPE, not a path: which workspace, and — on an object's pages — which
  // object, each a switcher. Where you are inside it is the sidebar's job.
  return (
    <header className="app-chrome app-type z-20 flex h-[50px] shrink-0 items-center justify-between gap-2 px-3 sm:gap-3 sm:px-4.5">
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
        <div className="flex min-w-0 items-center gap-1">
          <WorkspaceSwitcher />
          {entity && (
            <>
              <span aria-hidden className="select-none text-muted-foreground/50">
                /
              </span>
              <Suspense>
                <entity.nav.Crumb id={entity.id} />
              </Suspense>
            </>
          )}
        </div>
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
