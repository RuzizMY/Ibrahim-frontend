"use client";

import { Suspense } from "react";
import { Menu } from "lucide-react";
import { usePathname } from "next/navigation";
import Image from "next/image";
import { KillSwitchIndicator } from "@/components/remediation/KillSwitch";
import { Button } from "@/components/ui/button";
import { AppLauncher } from "@/components/layout/AppLauncher";
import { NetworkStatus } from "@/components/layout/NetworkStatus";
import { RefreshDataButton } from "@/components/layout/RefreshDataButton";
import { DashboardRangePicker } from "@/components/layout/DashboardRangePicker";
import { pathUsesDashboardRange } from "@/lib/dashboard-range";
import { entityForPath } from "@/components/layout/Sidebar";
import { ServiceCrumb, serviceIdFromPath } from "@/components/observe/ServiceCrumb";
import { DataCrumb, dataCrumbKey } from "@/components/query/DataCrumb";
import { ApiCrumb, apiCrumbKey } from "@/components/api/ApiCrumb";
import { MockCrumb, mockCrumbKey } from "@/components/api/MockCrumb";
import { CloudCrumb, cloudCrumbKey } from "@/components/cloud/CloudCrumb";
import {
  WorkflowCrumb,
  WorkflowRunCrumb,
  workflowIdFromPath,
  workflowRunIdFromPath,
} from "@/components/workflow/WorkflowCrumb";
import { WorkspaceSwitcher } from "@/components/layout/sidebar-parts";
import { useLayoutStore } from "@/lib/store";
import { cn } from "@/lib/utils";

type ObjectCrumb = (props: { id: string }) => React.ReactNode;

/**
 * Objects with a topbar switcher but no sidebar panel of their own (their page
 * keeps its tabs). An object with a sidebar view is an EntityNavDescriptor in
 * Sidebar's ENTITY_NAVS instead, and supplies its Crumb there.
 */
const CRUMB_ONLY: { idFromPath: (pathname: string) => string | null; Crumb: ObjectCrumb }[] = [
  { idFromPath: serviceIdFromPath, Crumb: ServiceCrumb },
  { idFromPath: workflowIdFromPath, Crumb: WorkflowCrumb },
  { idFromPath: workflowRunIdFromPath, Crumb: WorkflowRunCrumb },
  // data pages: connection ⌄ / table ⌄ (the "id" is the path; the crumb reads its own scope)
  { idFromPath: dataCrumbKey, Crumb: DataCrumb },
  // API Client + a collection's home: collection ⌄ / request ⌄
  { idFromPath: apiCrumbKey, Crumb: ApiCrumb },
  // mock-server editor + a server's home: server ⌄ / route ⌄
  { idFromPath: mockCrumbKey, Crumb: MockCrumb },
  // /cloud: which connected account every tab looks at
  { idFromPath: cloudCrumbKey, Crumb: CloudCrumb },
];

function crumbForPath(pathname: string): { Crumb: ObjectCrumb; id: string } | null {
  const entity = entityForPath(pathname);
  if (entity) return { Crumb: entity.nav.Crumb, id: entity.id };
  for (const c of CRUMB_ONLY) {
    const id = c.idFromPath(pathname);
    if (id) return { Crumb: c.Crumb, id };
  }
  return null;
}

export function Topbar() {
  const pathname = usePathname();
  // The open object, if this page belongs to one (an app, a node, a cluster, a zone).
  const crumb = crumbForPath(pathname);
  const assistantOpen = useLayoutStore((s) => s.isAssistantDockOpen);
  const toggleAssistant = useLayoutStore((s) => s.toggleAssistantDock);
  const setMobileNavOpen = useLayoutStore((s) => s.setMobileNavOpen);

  // One chrome with the sidebar: same surface, same tokens (`.app-chrome`). The
  // left is SCOPE, not a path: which workspace, and — on an object's pages — which
  // object, each a switcher. Where you are inside it is the sidebar's job.
  return (
    <header className="app-chrome app-type z-20 flex h-[50px] shrink-0 items-center justify-between gap-2 px-3 sm:gap-3 sm:px-4.5">
      <div className="flex min-w-0 flex-1 items-center gap-2 sm:gap-4">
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
          {crumb && (
            <>
              <span aria-hidden className="select-none text-muted-foreground/50">
                /
              </span>
              <Suspense>
                <crumb.Crumb id={crumb.id} />
              </Suspense>
            </>
          )}
        </div>
      </div>

      <div className="flex shrink-0 items-center justify-end gap-1 sm:gap-2">
        {/* PLAN_2 §2.6: only rendered while automated actuation is halted, so its
            presence is the signal — an always-on "actuation: live" chip would be noise. */}
        <KillSwitchIndicator />

        <NetworkStatus />

        {/* The window `/`, `/observe` and a service page measure over — picked here,
            once, so their numbers agree (lib/dashboard-range.ts). */}
        {pathUsesDashboardRange(pathname) && (
          <Suspense>
            <DashboardRangePicker />
          </Suspense>
        )}

        {/* Re-fetches the data on screen — not a page reload. */}
        <RefreshDataButton />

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
            src="/brand/svg/ibrahim-symbol-small.svg"
            alt=""
            width={64}
            height={64}
            className="h-5 w-5"
          />
        </Button>

        {/* Pages, Integrations, Build, Visualization, ML and Docs live here, not in the sidebar. */}
        <AppLauncher />

      </div>
    </header>
  );
}
