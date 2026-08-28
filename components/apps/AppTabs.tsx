"use client";

// PLAN_6 §32 — the application's own navigation. Each tab is a question a
// beginner can ask in their own words: what it is, what it did, what it said,
// how it is doing, how it ships, how it is configured, where it answers, how big
// it is. The operator depth (pipelines, deploy targets, kubernetes) stays one hop
// away under Advanced, never here.

import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  Activity,
  BarChart2,
  Cog,
  GitBranch,
  Globe,
  Home,
  Package,
  Rocket,
  ScrollText,
  Scale,
  SlidersHorizontal,
} from "lucide-react";
import { cn } from "@/lib/utils";

const TABS = [
  { segment: "", label: "Overview", icon: Home },
  { segment: "deployments", label: "Deployments", icon: Rocket },
  // PLAN_11 §7/§22 — what CAN be deployed, next to what HAS been
  { segment: "releases", label: "Releases", icon: Package },
  { segment: "logs", label: "Logs", icon: ScrollText },
  { segment: "metrics", label: "Metrics", icon: Activity },
  { segment: "traffic", label: "Traffic", icon: BarChart2 },
  { segment: "pipeline", label: "Pipeline", icon: GitBranch },
  { segment: "environment", label: "Environment", icon: SlidersHorizontal },
  { segment: "domains", label: "Domains", icon: Globe },
  { segment: "scaling", label: "Scaling", icon: Scale },
  { segment: "settings", label: "Settings", icon: Cog },
] as const;

export function AppTabs({ appId }: { appId: string }) {
  const pathname = usePathname();
  const base = `/apps/${appId}`;
  // the active tab is the segment after the id — "" for the overview itself
  const current = pathname.startsWith(base) ? pathname.slice(base.length).replace(/^\//, "").split("/")[0] : "";

  return (
    <nav className="flex flex-wrap items-center gap-1 border-b border-border/60 pb-px">
      {TABS.map((tab) => {
        const active = current === tab.segment;
        const Icon = tab.icon;
        return (
          <Link
            key={tab.segment || "overview"}
            href={tab.segment ? `${base}/${tab.segment}` : base}
            className={cn(
              "inline-flex items-center gap-1.5 rounded-t-md border-b-2 px-3 py-2 text-xs transition-colors",
              active
                ? "border-primary text-foreground"
                : "border-transparent text-muted-foreground hover:text-foreground",
            )}
          >
            <Icon className="h-3.5 w-3.5" />
            {tab.label}
          </Link>
        );
      })}
    </nav>
  );
}
