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
//
// docs/APPS.md — Apps is the service home, so the groups follow the questions
// a person brings to a service: is it OK (Operate), what shipped (Deliver), is it
// safe and fast (Protect & test), where does it run (Runtime), how is it set up
// (Configure). Every pre-existing route keeps its segment; the new ones —
// timeline, security, performance, kubernetes, cloud, edge, relations — are views
// of the specialist modules already scoped to this application.

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Activity, Cog, Home, Rocket, Server, ShieldCheck } from "lucide-react";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { AppContextBar } from "@/components/apps/AppContextBar";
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
    label: "Operate",
    icon: Activity,
    segments: [
      { segment: "metrics", label: "Health" },
      { segment: "logs", label: "Logs & traces" },
      { segment: "traffic", label: "Traffic" },
    ],
  },
  {
    label: "Deliver",
    icon: Rocket,
    // PLAN_11 §7/§22 — what CAN be deployed, next to what HAS been; docs/CI.md —
    // how it is configured, next to how it has been behaving
    segments: [
      { segment: "timeline", label: "Timeline" },
      { segment: "deployments", label: "Deployments" },
      { segment: "releases", label: "Releases" },
      { segment: "pipeline", label: "Pipeline" },
      { segment: "ci", label: "CI health" },
    ],
  },
  {
    label: "Protect & test",
    icon: ShieldCheck,
    segments: [
      { segment: "security", label: "Security" },
      { segment: "performance", label: "Performance" },
    ],
  },
  {
    label: "Runtime",
    icon: Server,
    segments: [
      { segment: "kubernetes", label: "Kubernetes" },
      { segment: "cloud", label: "Cloud" },
      { segment: "edge", label: "Edge" },
    ],
  },
  {
    label: "Configure",
    icon: Cog,
    segments: [
      { segment: "domains", label: "Domains" },
      { segment: "environment", label: "Environments" },
      { segment: "scaling", label: "Scaling" },
      { segment: "relations", label: "Relationships" },
      { segment: "settings", label: "Build & repo" },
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
      <AppContextBar appId={appId} />
      {/* Same segmented tabs as /apps — the value follows the route, each tab is a link. */}
      <Tabs value={activeGroup.label}>
        <TabsList>
          {GROUPS.map((group) => {
            const Icon = group.icon;
            const to = href(group.segments[0]!.segment);
            return (
              <TabsTrigger key={group.label} value={group.label} nativeButton={false} render={<Link href={to} />}>
                <Icon className="size-3.5" />
                {group.label}
              </TabsTrigger>
            );
          })}
        </TabsList>
      </Tabs>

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
