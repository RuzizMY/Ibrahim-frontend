"use client";

// PLAN_6 §32 — the application's own navigation. Each tab is a question a
// beginner can ask in their own words: what it is, what it did, what it said,
// how it is doing, how it ships, how it is configured, where it answers, how big
// it is. The operator depth (pipelines, deploy targets, kubernetes) stays one hop
// away under Advanced, never here.
//
// PLAN_13 S4 — eleven of those in one scrolling row was not a layout problem, it
// was the absence of grouping: three of them answered "how is it doing", three
// answered "how is it configured", and the row scrolled sideways rather than
// saying so. Six groups now, with the members of the open one on a second row.
//
// Nothing was removed and no route changed — every deep link still resolves, and
// a group is just which tab lights up when you are on one of its pages.

import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  Activity,
  Cog,
  GitBranch,
  Globe,
  Home,
  Rocket,
} from "lucide-react";
import { cn } from "@/lib/utils";

interface TabGroup {
  label: string;
  icon: typeof Home;
  /** the first is where the group's own tab links to */
  segments: { segment: string; label: string }[];
}

const GROUPS: TabGroup[] = [
  { label: "Overview", icon: Home, segments: [{ segment: "", label: "Overview" }] },
  {
    label: "Deployments",
    icon: Rocket,
    // PLAN_11 §7/§22 — what CAN be deployed, next to what HAS been
    segments: [
      { segment: "deployments", label: "History" },
      { segment: "releases", label: "Releases" },
    ],
  },
  {
    label: "Observability",
    icon: Activity,
    segments: [
      { segment: "logs", label: "Logs" },
      { segment: "metrics", label: "Metrics" },
      { segment: "traffic", label: "Traffic" },
    ],
  },
  {
    label: "Pipeline",
    icon: GitBranch,
    // docs/CI.md — how it is configured, next to how it has been behaving
    segments: [
      { segment: "pipeline", label: "Pipeline" },
      { segment: "ci", label: "CI health" },
    ],
  },
  { label: "Domains", icon: Globe, segments: [{ segment: "domains", label: "Domains" }] },
  {
    label: "Settings",
    icon: Cog,
    segments: [
      { segment: "settings", label: "Build & repo" },
      { segment: "environment", label: "Environments" },
      { segment: "scaling", label: "Scaling" },
    ],
  },
];

export function AppTabs({ appId }: { appId: string }) {
  const pathname = usePathname();
  const base = `/apps/${appId}`;
  // the active segment is the one after the id — "" for the overview itself
  const current = pathname.startsWith(base)
    ? pathname.slice(base.length).replace(/^\//, "").split("/")[0]
    : "";

  const activeGroup =
    GROUPS.find((g) => g.segments.some((s) => s.segment === current)) ?? GROUPS[0]!;

  const href = (segment: string) => (segment ? `${base}/${segment}` : base);

  return (
    <div className="space-y-2">
      <nav className="app-type -mx-1 flex items-center gap-0.5 overflow-x-auto border-b border-border px-1 [scrollbar-width:none] [-ms-overflow-style:none] [&::-webkit-scrollbar]:hidden">
        {GROUPS.map((group) => {
          const active = group === activeGroup;
          const Icon = group.icon;
          return (
            <Link
              key={group.label}
              href={href(group.segments[0]!.segment)}
              className={cn(
                "relative -mb-px inline-flex shrink-0 items-center gap-2 border-b-2 px-3 py-2.5 text-[13px] font-medium transition-colors duration-200",
                active
                  ? "border-primary text-foreground"
                  : "border-transparent text-fg-subtle hover:text-foreground",
              )}
            >
              <Icon className={cn("size-4", active ? "text-foreground" : "text-fg-subtle")} />
              {group.label}
            </Link>
          );
        })}
      </nav>

      {/* Only a group with somewhere else to go gets a second row — a lone tab
          would render a row of one, which reads as a control that does nothing. */}
      {activeGroup.segments.length > 1 && (
        <nav className="flex items-center gap-1.5 overflow-x-auto [scrollbar-width:none] [-ms-overflow-style:none] [&::-webkit-scrollbar]:hidden">
          {activeGroup.segments.map((s) => (
            <Link
              key={s.segment}
              href={href(s.segment)}
              className={cn(
                "shrink-0 rounded-md px-2 py-1 text-xs transition-colors duration-200",
                current === s.segment
                  ? "bg-elev-3 text-foreground"
                  : "text-fg-subtle hover:text-foreground",
              )}
            >
              {s.label}
            </Link>
          ))}
        </nav>
      )}
    </div>
  );
}
