"use client";

// docs/TEAMS.md §8 — the "Team" filter list pages share: All · Mine · Unowned ·
// each team. The value is passed to the list endpoint as `team=`.
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useTeams } from "@/hooks/api/useTeams";
import { cn } from "@/lib/utils";

const ALL = "__all";

export function TeamFilter({
  value,
  onChange,
  className,
}: {
  value: string | undefined;
  onChange: (team: string | undefined) => void;
  className?: string;
}) {
  const teams = useTeams();
  const list = teams.data?.items ?? [];
  // without teams there is nothing to filter by
  if (list.length === 0 && !value) return null;
  const items = [
    { value: ALL, label: "All teams" },
    { value: "mine", label: "My teams" },
    { value: "unowned", label: "Unowned" },
    ...list.map((t) => ({ value: t.slug, label: t.name })),
  ];
  return (
    <Select value={value ?? ALL} items={items} onValueChange={(v) => onChange(!v || v === ALL ? undefined : v)}>
      <SelectTrigger className={cn("h-8 w-40 text-sm", className)} aria-label="Team">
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
