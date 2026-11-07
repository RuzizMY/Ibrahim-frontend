"use client";

// Load testing section nav, mounted once in the section layout. It follows the
// questions a person asks — can my app cope, test one, what happened, what did I
// save — rather than the engine's objects. Where the traffic comes from and which
// destinations are approved are safeguards an admin sets once, so they sit
// behind "Advanced" instead of competing with the main flow.
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { ChevronDown, FlaskConical, Gauge, History, Library, Server, ShieldCheck, Wrench } from "lucide-react";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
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

export function LoadTestingTabs() {
  const pathname = usePathname();
  const router = useRouter();
  const current = TABS.find((tab) => tab.match(pathname));
  const advanced = ADVANCED.find((a) => pathname.startsWith(a.href));

  return (
    <div className="flex flex-wrap items-center gap-2">
      {/* Same segmented tabs as /apps — the value follows the route, each tab is a link. */}
      <Tabs value={current?.href ?? null}>
        <TabsList>
          {TABS.map((tab) => {
            const Icon = tab.icon;
            return (
              <TabsTrigger key={tab.href} value={tab.href} nativeButton={false} render={<Link href={tab.href} />}>
                <Icon className="size-3.5" />
                {tab.label}
              </TabsTrigger>
            );
          })}
        </TabsList>
      </Tabs>
      <DropdownMenu>
        <DropdownMenuTrigger
          render={<Button variant={advanced ? "secondary" : "outline"} size="sm" className="ml-auto" />}
        >
          <Wrench className="size-3.5" />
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
    </div>
  );
}
