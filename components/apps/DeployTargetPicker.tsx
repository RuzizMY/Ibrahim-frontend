"use client";

// PLAN_6 A2 — where an application actually runs.
//
// `app_environments.targetId` decides which deploy driver the first deploy
// provisions against, and nothing in the product used to ask for it: the wizard
// created every environment with `targetId: null` and the first Deploy came back
// `target_required`. This is that question, asked in the two places it is
// answerable — the New Application wizard and the environment's deploy rules.
//
// It is asked as QUIETLY as it can honestly be asked. A hosted platform never
// asks "which machine" because it owns them all; we own none, so the host has to
// be named once — but once per WORKSPACE. The workspace default is preselected,
// a workspace with one target has only one possible answer, and a workspace with
// no target at all but an enrolled Fleet Agent is offered that node directly,
// because an agent target needs no credential to create.

import { useEffect, useState } from "react";
import Link from "next/link";
import { Loader2, Server, TriangleAlert } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { toast } from "@/components/api/toast";
import { useCreateDeployTarget, useDeployTargets } from "@/hooks/api/useDeployments";
import { useInfraNodes } from "@/hooks/api/useInfra";
import { isApiError } from "@/lib/api";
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
  autoSelectDefault = false,
  className,
}: {
  value: string | null;
  onChange: (targetId: string | null) => void;
  disabled?: boolean;
  /** Show a "Decide later" option — the wizard, where deciding later is allowed. */
  allowNone?: boolean;
  /**
   * Preselect the workspace default. Only for a form holding LOCAL state: on the
   * environment tab every change is a PATCH, and answering a question the user
   * never opened would be a silent write to a running application.
   */
  autoSelectDefault?: boolean;
  className?: string;
}) {
  const query = useDeployTargets({ limit: 100 });
  const targets = query.data?.items ?? [];
  const fallback = targets.find((t) => t.isDefault) ?? (targets.length === 1 ? targets[0]! : null);

  useEffect(() => {
    if (!autoSelectDefault || value || !fallback) return;
    onChange(fallback.id);
    // `onChange` is an inline arrow in every caller; depending on it would re-run
    // this on each render and fight a user who deliberately chose "Decide later"
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autoSelectDefault, value, fallback?.id]);

  if (query.isLoading) {
    return (
      <div className="flex items-center gap-2 text-xs text-muted-foreground">
        <Loader2 className="h-3.5 w-3.5 animate-spin" />
        Loading deploy targets…
      </div>
    );
  }

  if (targets.length === 0) return <NoTargets onCreated={onChange} />;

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
              {t.isDefault ? " · default" : ""}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      {selected && (
        <p className="text-xs text-muted-foreground">
          {targetHint(selected.type)}
          {selected.isDefault ? " — this workspace's default" : ""}.
        </p>
      )}
    </div>
  );
}

/**
 * Nothing to deploy onto yet.
 *
 * If a Fleet Agent is already enrolled, that IS a server this workspace can
 * deploy to, and an agent target takes no credential — so the honest thing is to
 * offer it in one click rather than send someone to a form to re-describe a host
 * the platform is already talking to. Everything else still needs its own
 * credentials, so it stays a link.
 */
function NoTargets({ onCreated }: { onCreated: (targetId: string) => void }) {
  const nodesQuery = useInfraNodes({ limit: 100 });
  const create = useCreateDeployTarget();
  const [creating, setCreating] = useState(false);
  const node = (nodesQuery.data?.items ?? []).find((n) => n.enrolled && n.status !== "offline") ?? null;

  const useThisServer = async () => {
    if (!node) return;
    setCreating(true);
    try {
      const target = await create.mutateAsync({
        name: node.name,
        type: "agent",
        config: { nodeId: node.id },
      });
      onCreated(target.id);
      toast.success(`${node.name} is now this workspace's deploy target`);
    } catch (err) {
      toast.error(isApiError(err) ? err.message : "Could not use that server");
    } finally {
      setCreating(false);
    }
  };

  return (
    <div className="space-y-2 rounded-lg border border-amber-500/40 bg-amber-500/5 p-3 text-xs">
      <div className="flex items-start gap-2">
        <TriangleAlert className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-500" />
        <span className="text-muted-foreground">
          This workspace has nowhere to deploy yet.
          {node
            ? " You already run a Fleet Agent, so that server can be it — no SSH key, no config."
            : " Add a Kubernetes cluster, a Docker host over SSH, a Swarm manager, Vercel or Railway."}
        </span>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        {node && (
          <Button size="sm" disabled={creating} onClick={useThisServer}>
            {creating ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Server className="h-3.5 w-3.5" />}
            Use {node.name}
          </Button>
        )}
        <Link
          href="/settings?tab=infrastructure"
          className="text-primary hover:underline"
        >
          {node ? "or set one up by hand" : "Settings → Infrastructure → New target"}
        </Link>
      </div>
      {node && (
        <p className="text-muted-foreground">
          The node&apos;s policy must allow <span className="font-mono">run-script</span> before a deploy can run on
          it — Test the target afterwards and it will tell you.
        </p>
      )}
    </div>
  );
}
