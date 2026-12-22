"use client";

// docs/TEAMS.md §8 — the owning team of one object. Ownership hides nothing from
// anyone: it is who is responsible (My-team filters, incident assignment through
// the team's on-call). Setting it needs "manage" on the module, admin, or being a
// maintainer of the receiving team — the server decides and says why.
import { Users } from "lucide-react";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { toast } from "@/components/api/toast";
import { useOwner, useSetOwner, useTeams } from "@/hooks/api/useTeams";
import { isApiError } from "@/lib/api";
import type { OwnableType } from "@/lib/api/endpoints/teams";
import { cn } from "@/lib/utils";
import { useActorRole } from "./shared";

const NONE = "__none";

export function OwnerChip({
  resourceType,
  resourceId,
  className,
}: {
  resourceType: OwnableType;
  resourceId: string | null | undefined;
  className?: string;
}) {
  const owner = useOwner(resourceType, resourceId);
  const teams = useTeams();
  const set = useSetOwner();
  const role = useActorRole();
  const team = owner.data ?? null;

  if (!resourceId) return null;

  const items = [{ value: NONE, label: "No owner" }, ...(teams.data?.items ?? []).map((t) => ({ value: t.id, label: t.name }))];

  if (role === "viewer" || (teams.data?.items ?? []).length === 0) {
    return (
      <span className={cn("inline-flex items-center gap-1.5 text-[12px] text-muted-foreground", className)}>
        <Users className="size-3.5 text-fg-subtle" />
        {team ? <span className="text-foreground">{team.name}</span> : "No owner"}
      </span>
    );
  }

  return (
    <Select
      value={team?.teamId ?? NONE}
      items={items}
      onValueChange={(v) => {
        const next = !v || v === NONE ? null : v;
        if (next === (team?.teamId ?? null)) return;
        set.mutate(
          { resourceType, resourceId, teamId: next },
          { onError: (err) => toast.error(isApiError(err) ? err.message : "Could not change the owner.") },
        );
      }}
    >
      <SelectTrigger className={cn("h-7 gap-1.5 text-xs", className)} title="Owning team">
        <Users className="size-3.5 text-fg-subtle" />
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        {items.map((i) => (
          <SelectItem key={i.value} value={i.value}>
            {i.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}
