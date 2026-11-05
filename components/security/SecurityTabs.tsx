"use client";

// Security section nav. Once you are inside Security you should move between
// its screens without going back up to the launcher each time — so every page
// under /security carries this strip (mounted once in the section layout).
//
// The strip is organised around what a person is trying to do, not around the
// objects underneath: the health overview, the apps being protected, the issues
// to resolve, the checks that ran, and what runs by itself. Request history,
// check plans and settings are troubleshooting tools, so they sit behind
// "Advanced tools" rather than competing with the main flow.
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  ArrowLeftRight,
  CalendarClock,
  ChevronDown,
  History,
  LayoutDashboard,
  ListChecks,
  Settings2,
  ShieldAlert,
  ShieldCheck,
  Wrench,
} from "lucide-react";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { cn } from "@/lib/utils";

interface Tab {
  href: string;
  label: string;
  icon: typeof ShieldCheck;
  /** owns the active state for these path prefixes (beyond its own href) */
  match: (p: string) => boolean;
  /** a second strip shown while this tab is active */
  children?: Array<{ href: string; label: string; match: (p: string) => boolean }>;
}

const TABS: Tab[] = [
  { href: "/security", label: "Security health", icon: LayoutDashboard, match: (p) => p === "/security" },
  { href: "/security/targets", label: "Protected apps", icon: ShieldCheck, match: (p) => p.startsWith("/security/targets") },
  { href: "/security/findings", label: "Issues", icon: ShieldAlert, match: (p) => p.startsWith("/security/findings") },
  { href: "/security/runs", label: "Checks", icon: History, match: (p) => p.startsWith("/security/runs") },
  {
    href: "/security/schedules",
    label: "Automation",
    icon: CalendarClock,
    match: (p) => p.startsWith("/security/schedules") || p.startsWith("/security/gates"),
    children: [
      { href: "/security/schedules", label: "Regular checks", match: (p) => p.startsWith("/security/schedules") },
      { href: "/security/gates", label: "Release checks", match: (p) => p.startsWith("/security/gates") },
    ],
  },
];

const ADVANCED: Array<{ href: string; label: string; hint: string; icon: typeof ShieldCheck }> = [
  { href: "/security/traffic", label: "Request history", hint: "Captured and replayed requests", icon: ArrowLeftRight },
  { href: "/security/plans", label: "Check plans", hint: "Exactly what each check would test", icon: ListChecks },
  { href: "/security/settings", label: "Settings", hint: "Engines and production access", icon: Settings2 },
];

const tabClass = (active: boolean) =>
  cn(
    "relative -mb-px inline-flex shrink-0 items-center gap-2 border-b-2 px-3 py-2.5 text-[13px] font-medium transition-colors duration-200",
    active ? "border-primary text-foreground" : "border-transparent text-fg-subtle hover:text-foreground",
  );

export function SecurityTabs() {
  const pathname = usePathname();
  const router = useRouter();
  const current = TABS.find((tab) => tab.match(pathname));
  const advanced = ADVANCED.find((a) => pathname.startsWith(a.href));

  return (
    <div className="space-y-2">
      <nav className="app-type -mx-1 flex items-center gap-0.5 overflow-x-auto border-b border-border px-1 [scrollbar-width:none] [-ms-overflow-style:none] [&::-webkit-scrollbar]:hidden">
        {TABS.map((tab) => {
          const active = tab === current;
          const Icon = tab.icon;
          return (
            <Link key={tab.href} href={tab.href} className={tabClass(active)}>
              <Icon className={cn("size-4", active ? "text-foreground" : "text-fg-subtle")} />
              {tab.label}
            </Link>
          );
        })}
        <DropdownMenu>
          <DropdownMenuTrigger className={cn(tabClass(!!advanced), "ml-auto outline-none")}>
            <Wrench className={cn("size-4", advanced ? "text-foreground" : "text-fg-subtle")} />
            {advanced ? advanced.label : "Advanced tools"}
            <ChevronDown className="size-3.5 text-fg-subtle" />
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-64">
            {ADVANCED.map((item) => {
              const Icon = item.icon;
              return (
                <DropdownMenuItem key={item.href} onClick={() => router.push(item.href)} className="items-start gap-2.5 py-2">
                  <Icon className="mt-0.5 size-4 text-fg-subtle" />
                  <span className="min-w-0">
                    <span className="block text-[13px] text-foreground">{item.label}</span>
                    <span className="block text-[11px] text-fg-subtle">{item.hint}</span>
                  </span>
                </DropdownMenuItem>
              );
            })}
          </DropdownMenuContent>
        </DropdownMenu>
      </nav>
      {current?.children && (
        <div className="flex items-center gap-1">
          {current.children.map((child) => {
            const active = child.match(pathname);
            return (
              <Link
                key={child.href}
                href={child.href}
                className={cn(
                  "rounded-md px-2.5 py-1 text-xs transition-colors",
                  active ? "bg-elev-3 text-foreground" : "text-fg-subtle hover:text-foreground",
                )}
              >
                {child.label}
              </Link>
            );
          })}
        </div>
      )}
    </div>
  );
}
