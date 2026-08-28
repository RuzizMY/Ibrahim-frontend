"use client";

// PLAN_6 A2 — where an application actually runs.
//
// `app_environments.targetId` is the only thing that decides which deploy driver
// (kubernetes · ssh · docker_swarm · vercel · railway) the first deploy provisions
// against, and nothing in the product asked for it: the wizard created every
// environment with `targetId: null` and the first Deploy came back
// `target_required`. This is that question, asked in the two places it is
// answerable — the New Application wizard and the environment's deploy rules.
//
// The list is the shipped `/deploy-targets` registry. No target type is special
// here: a target is a name and a driver, and the driver is the deploy target's
// business, not the application's.

import Link from "next/link";
import { Loader2, TriangleAlert } from "lucide-react";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { useDeployTargets } from "@/hooks/api/useDeployments";
import type { TargetType } from "@/lib/api/endpoints/deployments";
import { cn } from "@/lib/utils";

/** What each driver does with an image, in the words a beginner needs. */
const TARGET_HINT: Record<TargetType, string> = {
  kubernetes: "Rolling update of a Deployment in your cluster",
  docker_swarm: "Service update on your Swarm manager",
  ssh: "Pull and restart the container over SSH",
  vercel: "Deployment on Vercel, aliased when promoted",
  railway: "Deployment on your Railway service",
  agent: "Pull and restart the container on a Fleet Agent host — no SSH needed",
};

/** Sentinel — `@base-ui/react` cannot carry `null` as an item value. */
const NONE = "__none__";

export function targetHint(type: TargetType | undefined): string {
  return type ? TARGET_HINT[type] : "";
}

export function DeployTargetPicker({
  value,
  onChange,
  disabled,
  allowNone = false,
  className,
}: {
  value: string | null;
  onChange: (targetId: string | null) => void;
  disabled?: boolean;
  /** Show a "Not set yet" option — the wizard, where deciding later is allowed. */
  allowNone?: boolean;
  className?: string;
}) {
  const query = useDeployTargets({ limit: 100 });
  const targets = query.data?.items ?? [];

  if (query.isLoading) {
    return (
      <div className="flex items-center gap-2 text-xs text-muted-foreground">
        <Loader2 className="h-3.5 w-3.5 animate-spin" />
        Loading deploy targets…
      </div>
    );
  }

  if (targets.length === 0) {
    return (
      <div className="flex items-start gap-2 rounded-lg border border-amber-500/40 bg-amber-500/5 p-3 text-xs">
        <TriangleAlert className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-500" />
        <span className="text-muted-foreground">
          No deploy target exists yet, so there is nowhere to run this. Create one on{" "}
          <Link href="/deployments?tab=targets" className="text-primary hover:underline">
            Deployments → Targets → New target
          </Link>{" "}
          — a Kubernetes cluster, a Docker host over SSH, a Swarm manager, Vercel or Railway.
        </span>
      </div>
    );
  }

  const selected = targets.find((t) => t.id === value) ?? null;

  return (
    <div className={cn("space-y-1.5", className)}>
      <Select
        // never `undefined` — base-ui would read that as uncontrolled and warn the
        // moment a target is picked. With no "Decide later" item to select, an
        // empty picker is `null`, which shows the placeholder.
        value={value ?? (allowNone ? NONE : null)}
        disabled={disabled}
        onValueChange={(v) => onChange(!v || v === NONE ? null : v)}
      >
        <SelectTrigger className="h-8 w-full max-w-sm text-sm">
          <SelectValue placeholder="Pick where it runs" />
        </SelectTrigger>
        <SelectContent>
          {allowNone && <SelectItem value={NONE}>Decide later</SelectItem>}
          {targets.map((t) => (
            // plain text: the trigger renders the selected item's own children,
            // and a Badge in there reads as a second control
            <SelectItem key={t.id} value={t.id}>
              {t.name} · {t.type}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      {selected && <p className="text-xs text-muted-foreground">{targetHint(selected.type)}.</p>}
    </div>
  );
}
