"use client";

// One sidebar entry, "Runs", covers three routes: a plan is what a run executes and
// a schedule is a run on a timer. Each keeps its own URL; this row links them.
import Link from "next/link";
import { usePathname } from "next/navigation";
import { cn } from "@/lib/utils";

const TABS = [
  { href: "/security/runs", label: "History" },
  { href: "/security/plans", label: "Plans" },
  { href: "/security/schedules", label: "Regular checks" },
] as const;

export function RunsTabs() {
  const pathname = usePathname();
  return (
    <nav aria-label="Runs" className="flex min-w-0 items-center gap-1.5 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
      {TABS.map((t) => {
        const active = pathname === t.href || pathname.startsWith(`${t.href}/`);
        return (
          <Link
            key={t.href}
            href={t.href}
            aria-current={active ? "page" : undefined}
            className={cn(
              "inline-flex h-7 shrink-0 items-center whitespace-nowrap rounded-md border px-2 text-sm transition-colors duration-150",
              active
                ? "border-border bg-background font-medium text-foreground shadow-xs dark:bg-input/30"
                : "border-transparent text-muted-foreground hover:bg-muted/60 hover:text-foreground",
            )}
          >
            {t.label}
          </Link>
        );
      })}
    </nav>
  );
}
