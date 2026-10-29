"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  ArrowLeftRight,
  BarChart3,
  BookMarked,
  Bot,
  Boxes,
  BrainCircuit,
  CalendarClock,
  CalendarDays,
  Cloud,
  Cpu,
  Crosshair,
  FileText,
  FlaskConical,
  Grip,
  History,
  LayoutDashboard,
  ListChecks,
  Package,
  ShieldAlert,
  ShieldCheck,
  Table2,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { cn } from "@/lib/utils";

type LauncherItem = {
  href: string;
  label: string;
  icon: LucideIcon;
  /** Custom active test; defaults to `pathname.startsWith(href)`. */
  match?: (pathname: string) => boolean;
};

type LauncherGroup = { title: string; items: LauncherItem[] };

/**
 * Authoring and secondary surfaces — kept out of the sidebar so it stays on
 * operations, and reached from the topbar's app grid instead.
 */
const LAUNCHER_GROUPS: LauncherGroup[] = [
  {
    title: "Workspace",
    items: [
      { href: "/pages", label: "Pages", icon: FileText },
      // deployments, tickets and alerts on one time axis
      { href: "/calendar", label: "Calendar", icon: CalendarDays },
      { href: "/integrations", label: "Integrations", icon: Package },
      { href: "/docs", label: "Documentation", icon: BookMarked },
    ],
  },
  {
    // Dashboards + the chart builder — one home for everything that renders data.
    title: "Visualization",
    items: [
      { href: "/dashboards", label: "Dashboards", icon: LayoutDashboard },
      {
        href: "/visualize",
        label: "Charts",
        icon: BarChart3,
        match: (p) => p === "/visualize" || p.startsWith("/visualize/"),
      },
    ],
  },
  {
    title: "Build",
    items: [
      {
        href: "/datasets",
        label: "Datasets",
        icon: Table2,
        match: (p) => p === "/datasets" || (p.startsWith("/datasets/") && !p.startsWith("/datasets/lab")),
      },
      { href: "/datasets/lab", label: "Datasets Lab", icon: FlaskConical },
      { href: "/object-storage", label: "Object Storage", icon: Cloud },
      { href: "/features", label: "Feature Store", icon: Boxes },
      // PLAN_9 — runs on a registry model, so it sits beside the registry
      { href: "/assistant", label: "Assistant", icon: Bot },
    ],
  },
  {
    // BURPSUITE Phase 3 — scoped, approved security testing: target → plan → run → finding
    title: "Security",
    items: [
      {
        href: "/security",
        label: "Targets",
        icon: Crosshair,
        match: (p) => p === "/security" || p.startsWith("/security/targets"),
      },
      { href: "/security/plans", label: "Plans", icon: ListChecks },
      { href: "/security/runs", label: "Runs", icon: History },
      { href: "/security/traffic", label: "Traffic", icon: ArrowLeftRight },
      { href: "/security/findings", label: "Findings", icon: ShieldAlert },
      { href: "/security/schedules", label: "Schedules", icon: CalendarClock },
      { href: "/security/gates", label: "Gates", icon: ShieldCheck },
    ],
  },
  {
    title: "ML",
    items: [
      { href: "/experiments", label: "Experiments", icon: FlaskConical },
      { href: "/training", label: "Training Jobs", icon: Cpu },
      { href: "/models", label: "Model Registry", icon: BrainCircuit },
    ],
  },
];

function isActive(pathname: string, item: LauncherItem): boolean {
  return item.match ? item.match(pathname) : pathname.startsWith(item.href);
}

/** Topbar app grid — a dropdown of tiles, grouped, one tile per destination. */
export function AppLauncher() {
  const pathname = usePathname();
  const anyActive = LAUNCHER_GROUPS.some((g) => g.items.some((item) => isActive(pathname, item)));

  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={
          <button
            type="button"
            title="Apps"
            aria-label="Apps"
            className={cn(
              "inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-md text-fg-subtle outline-none transition-colors hover:bg-elev-3 hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring data-[popup-open]:bg-elev-3 data-[popup-open]:text-foreground",
              anyActive && "text-foreground",
            )}
          />
        }
      >
        <Grip className="size-4" />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" sideOffset={8} className="app-type max-h-[80vh] w-80 overflow-y-auto p-2">
        {LAUNCHER_GROUPS.map((group) => (
          <div key={group.title} className="mb-1 last:mb-0">
            <DropdownMenuLabel className="rail-section px-2 pb-1 pt-1.5 text-muted-foreground">
              {group.title}
            </DropdownMenuLabel>
            <div className="grid grid-cols-3 gap-1">
              {group.items.map((item) => {
                const Icon = item.icon;
                const active = isActive(pathname, item);
                return (
                  <DropdownMenuItem
                    key={item.href}
                    className={cn(
                      "flex h-[72px] cursor-pointer flex-col items-center justify-center gap-1.5 rounded-lg px-1 text-center",
                      active && "bg-elev-3 font-medium text-foreground",
                    )}
                    render={<Link href={item.href} />}
                  >
                    <Icon className="size-5 shrink-0" />
                    <span className="line-clamp-2 text-[11px] leading-tight">{item.label}</span>
                  </DropdownMenuItem>
                );
              })}
            </div>
          </div>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
