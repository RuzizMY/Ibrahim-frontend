"use client";

// Security section nav. Once you are inside Security you should move between
// Targets, Plans, Runs and the rest without going back up to the launcher each
// time — so every page under /security carries this strip (mounted once in the
// section layout).
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  ArrowLeftRight,
  CalendarClock,
  Crosshair,
  History,
  ListChecks,
  Settings2,
  ShieldAlert,
  ShieldCheck,
} from "lucide-react";
import { cn } from "@/lib/utils";

interface Tab {
  href: string;
  label: string;
  icon: typeof Crosshair;
  /** owns the active state for these path prefixes (beyond its own href) */
  match: (p: string) => boolean;
}

const TABS: Tab[] = [
  {
    href: "/security",
    label: "Targets",
    icon: Crosshair,
    match: (p) => p === "/security" || p.startsWith("/security/targets"),
  },
  { href: "/security/plans", label: "Plans", icon: ListChecks, match: (p) => p.startsWith("/security/plans") },
  { href: "/security/runs", label: "Runs", icon: History, match: (p) => p.startsWith("/security/runs") },
  { href: "/security/traffic", label: "Traffic", icon: ArrowLeftRight, match: (p) => p.startsWith("/security/traffic") },
  { href: "/security/findings", label: "Findings", icon: ShieldAlert, match: (p) => p.startsWith("/security/findings") },
  { href: "/security/schedules", label: "Schedules", icon: CalendarClock, match: (p) => p.startsWith("/security/schedules") },
  { href: "/security/gates", label: "Gates", icon: ShieldCheck, match: (p) => p.startsWith("/security/gates") },
  { href: "/security/settings", label: "Settings", icon: Settings2, match: (p) => p.startsWith("/security/settings") },
];

export function SecurityTabs() {
  const pathname = usePathname();
  return (
    <nav className="app-type -mx-1 flex items-center gap-0.5 overflow-x-auto border-b border-border px-1 [scrollbar-width:none] [-ms-overflow-style:none] [&::-webkit-scrollbar]:hidden">
      {TABS.map((tab) => {
        const active = tab.match(pathname);
        const Icon = tab.icon;
        return (
          <Link
            key={tab.href}
            href={tab.href}
            className={cn(
              "relative -mb-px inline-flex shrink-0 items-center gap-2 border-b-2 px-3 py-2.5 text-[13px] font-medium transition-colors duration-200",
              active
                ? "border-primary text-foreground"
                : "border-transparent text-fg-subtle hover:text-foreground",
            )}
          >
            <Icon className={cn("size-4", active ? "text-foreground" : "text-fg-subtle")} />
            {tab.label}
          </Link>
        );
      })}
    </nav>
  );
}
