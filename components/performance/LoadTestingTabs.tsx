"use client";

// Load testing section nav, mounted once in the section layout. It follows the
// questions a person asks — can my app cope, test one, what happened, what did I
// save — rather than the engine's objects. Where the traffic comes from and which
// destinations are approved are safeguards an admin sets once, so they sit
// behind "Advanced" instead of competing with the main flow.
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { ChevronDown, FlaskConical, Gauge, History, Library, Server, ShieldCheck, Wrench } from "lucide-react";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { cn } from "@/lib/utils";

interface Tab {
  href: string;
  label: string;
  icon: typeof Gauge;
  match: (p: string) => boolean;
}

const TABS: Tab[] = [
  { href: "/performance", label: "Can my app cope?", icon: Gauge, match: (p) => p === "/performance" },
  { href: "/performance/new", label: "Test an app", icon: FlaskConical, match: (p) => p.startsWith("/performance/new") },
  { href: "/performance/runs", label: "Results", icon: History, match: (p) => p.startsWith("/performance/runs") },
  { href: "/performance/tests", label: "Saved tests", icon: Library, match: (p) => p.startsWith("/performance/tests") },
];

const ADVANCED: Array<{ href: string; label: string; hint: string; icon: typeof Gauge }> = [
  { href: "/performance/sources", label: "Where traffic comes from", hint: "The machines that simulate visitors", icon: Server },
  { href: "/performance/destinations", label: "Approved test destinations", hint: "Addresses this workspace may test", icon: ShieldCheck },
];

const tabClass = (active: boolean) =>
  cn(
    "relative -mb-px inline-flex shrink-0 items-center gap-2 border-b-2 px-3 py-2.5 text-[13px] font-medium transition-colors duration-200",
    active ? "border-primary text-foreground" : "border-transparent text-fg-subtle hover:text-foreground",
  );

export function LoadTestingTabs() {
  const pathname = usePathname();
  const router = useRouter();
  const current = TABS.find((tab) => tab.match(pathname));
  const advanced = ADVANCED.find((a) => pathname.startsWith(a.href));

  return (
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
          {advanced ? advanced.label : "Advanced"}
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
  );
}
