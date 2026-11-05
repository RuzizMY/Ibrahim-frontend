"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import type { ReactNode } from "react";
import { Bell, Server, Siren, Ticket, type LucideIcon } from "lucide-react";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { useAlerts } from "@/hooks/api/useAlerts";
import { useSupportCases } from "@/hooks/api/useSupport";
import { useInfraNodes } from "@/hooks/api/useInfra";
import { cn } from "@/lib/utils";

const PAGE = 100;

type CountTone = "ok" | "info" | "warn" | "error";

const countTone: Record<CountTone, string> = {
  ok: "border-ok/25 bg-ok/15 text-ok",
  info: "border-info/25 bg-info/15 text-info",
  warn: "border-warn/25 bg-warn/15 text-warn",
  error: "border-error/25 bg-error/15 text-error",
};

function CountBadge({ tone, children }: { tone: CountTone; children: ReactNode }) {
  return (
    <span
      className={cn(
        "inline-flex h-5 min-w-5 shrink-0 items-center justify-center rounded-sm border px-1.25 text-xs font-medium tabular-nums",
        countTone[tone],
      )}
    >
      {children}
    </span>
  );
}

type Row = {
  href: string;
  label: string;
  icon: LucideIcon;
  tone: CountTone;
  /** Items on the first page; null while loading. */
  n: number | null;
  /** True when there is more than one page, so `n` is a floor. */
  more: boolean;
};

/** A page-bounded count: the list routes carry no total, so past a page it reads "99+". */
const label = (n: number, more: boolean) => (more || n >= PAGE ? "99+" : String(n));

/**
 * The topbar bell: the four standing questions that used to sit in the sidebar
 * as "Needs attention". The number on the bell is what is waiting on somebody —
 * open cases, open incidents and firing alerts; agents online is healthy, so it
 * is listed in the dropdown but never counted on the bell.
 */
export function AttentionMenu() {
  const pathname = usePathname();
  const nodes = useInfraNodes({ limit: 200 });
  const cases = useSupportCases({ open: true, type: "ticket", limit: PAGE });
  const incidents = useSupportCases({ open: true, type: "incident", limit: PAGE });
  const alerts = useAlerts({ status: "active", limit: PAGE });

  const page = <T,>(d: { items: T[]; nextCursor: string | null } | undefined) => ({
    n: d ? d.items.length : null,
    more: d ? d.nextCursor != null : false,
  });

  const rows: Row[] = [
    {
      href: "/alerts",
      label: "Firing alerts",
      icon: Bell,
      tone: "error",
      ...page(alerts.data),
    },
    {
      href: "/incidents",
      label: "Open incidents",
      icon: Siren,
      tone: "warn",
      ...page(incidents.data),
    },
    {
      href: "/support/cases",
      label: "Open cases",
      icon: Ticket,
      tone: "info",
      ...page(cases.data),
    },
  ];
  const online = nodes.data ? nodes.data.items.filter((n) => n.status === "online").length : null;

  const total = rows.reduce((s, r) => s + (r.n ?? 0), 0);
  const totalMore = rows.some((r) => r.more);
  // The bell takes the tone of the worst thing it counts.
  const worst = rows.find((r) => (r.n ?? 0) > 0);

  const ariaLabel = total > 0 ? `Needs attention, ${label(total, totalMore)} items` : "Needs attention";

  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={
          <button
            type="button"
            title="Needs attention"
            aria-label={ariaLabel}
            className="relative inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-md text-fg-subtle outline-none transition-colors hover:bg-elev-3 hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring data-[popup-open]:bg-elev-3 data-[popup-open]:text-foreground"
          />
        }
      >
        <Bell className="size-4" />
        {total > 0 && worst && (
          <span
            aria-hidden
            className={cn(
              "absolute -top-0.5 -right-0.5 inline-flex h-4 min-w-4 items-center justify-center rounded-full px-1 text-[10px] font-semibold leading-none tabular-nums text-white ring-2 ring-background",
              worst.tone === "error" ? "bg-error" : worst.tone === "warn" ? "bg-warn" : "bg-info",
            )}
          >
            {label(total, totalMore)}
          </span>
        )}
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" sideOffset={8} className="app-type w-64 p-1.5">
        <DropdownMenuLabel className="px-2 pb-1 pt-1.5 text-muted-foreground">Needs attention</DropdownMenuLabel>
        {rows.map((r) => (
          <AttentionItem
            key={r.href}
            href={r.href}
            label={r.label}
            icon={r.icon}
            tone={r.tone}
            count={r.n == null ? null : label(r.n, r.more)}
            active={pathname.startsWith(r.href)}
          />
        ))}
        <DropdownMenuSeparator />
        <AttentionItem
          href="/infrastructure"
          label="Agents online"
          icon={Server}
          tone="ok"
          count={online == null ? null : String(online)}
          active={pathname.startsWith("/infrastructure")}
        />
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function AttentionItem({
  href,
  label,
  icon: Icon,
  tone,
  count,
  active,
}: {
  href: string;
  label: string;
  icon: LucideIcon;
  tone: CountTone;
  count: string | null;
  active: boolean;
}) {
  return (
    <DropdownMenuItem
      className={cn("flex h-8 cursor-pointer items-center gap-2 rounded-md px-2", active && "bg-elev-3 font-medium")}
      render={<Link href={href} />}
    >
      <Icon className="size-4 shrink-0 opacity-70" />
      <span className="min-w-0 flex-1 truncate text-sm">{label}</span>
      {count != null && <CountBadge tone={tone}>{count}</CountBadge>}
    </DropdownMenuItem>
  );
}
