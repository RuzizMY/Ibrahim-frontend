"use client";

// docs/TEAMS.md — pieces every team / access surface shares: level words, the
// subject picker (a team or a person), and "is the caller an admin here".
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useMembers } from "@/hooks/api/useWorkspaces";
import { useTeams } from "@/hooks/api/useTeams";
import { useAuthStore } from "@/lib/auth-store";
import type { AccessLevel, SubjectKind } from "@/lib/api/endpoints/teams";
import type { Member } from "@/lib/api/endpoints/workspaces";
import type { Status } from "@/components/ops";

export const LEVEL_WORDS: Record<AccessLevel, string> = {
  none: "no access",
  view: "view",
  operate: "operate",
  manage: "manage",
};

export const LEVEL_HINT: Record<Exclude<AccessLevel, "none">, string> = {
  view: "Read everything in the module",
  operate: "Day-to-day changes: deploy, acknowledge, run, reply",
  manage: "Configure the module itself: targets, policies, connectors",
};

/** Colour means state: none is the only level that blocks something. */
export const levelTone = (l: AccessLevel): Status => (l === "none" ? "error" : l === "view" ? "info" : "ok");

export function useActorRole() {
  return useAuthStore((s) => s.workspaces.find((w) => w.id === s.activeWorkspaceId)?.role ?? null);
}

export function useIsAdmin() {
  const role = useActorRole();
  return role === "admin" || role === "owner";
}

/** Workspace members who are people — a team's service account is never pickable. */
export function usePeople(): { people: Member[]; isLoading: boolean } {
  const workspaceId = useAuthStore((s) => s.activeWorkspaceId);
  const q = useMembers(workspaceId ?? "");
  return { people: (q.data?.items ?? []).filter((m) => !m.serviceTeamId), isLoading: q.isLoading };
}

export interface Subject {
  kind: SubjectKind;
  id: string;
}

/** One Select over teams and people: values are `team:<id>` / `user:<id>`. */
export function SubjectPicker({
  value,
  onChange,
  exclude = [],
  allowUsers = true,
  className,
}: {
  value: Subject | null;
  onChange: (s: Subject | null) => void;
  exclude?: string[];
  allowUsers?: boolean;
  className?: string;
}) {
  const teams = useTeams();
  const { people } = usePeople();
  const items = [
    ...(teams.data?.items ?? []).map((t) => ({ value: `team:${t.id}`, label: `Team · ${t.name}` })),
    ...(allowUsers ? people.map((p) => ({ value: `user:${p.userId}`, label: `${p.name || p.email}` })) : []),
  ].filter((i) => !exclude.includes(i.value));
  return (
    <Select
      value={value ? `${value.kind}:${value.id}` : ""}
      onValueChange={(v) => {
        if (!v) return onChange(null);
        const [kind, id] = v.split(":") as [SubjectKind, string];
        onChange({ kind, id });
      }}
      items={items}
    >
      <SelectTrigger className={className ?? "h-8 w-56 text-xs"}>
        <SelectValue placeholder={allowUsers ? "A team or a person" : "A team"} />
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

export const fmtDate = (iso: string | null | undefined) =>
  iso ? new Date(iso).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" }) : "—";

/** `<input type="datetime-local">` value ↔ ISO */
export const toLocalInput = (iso: string) => {
  const d = new Date(iso);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
};
export const fromLocalInput = (v: string) => (v ? new Date(v).toISOString() : "");
