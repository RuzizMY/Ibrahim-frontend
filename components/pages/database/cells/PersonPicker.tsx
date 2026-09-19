"use client";

import { useMemo } from "react";
import { useAuthStore } from "@/lib/auth-store";
import { FILTER_ME } from "@/lib/page-database/operators";
import { useWorkspaceMembers } from "../useWorkspaceMembers";
import { Initials, PersonChip } from "./chips";
import { PickerList } from "./PickerList";

/** Re-exported for existing imports; the constant lives in lib so non-UI code can use it. */
export const ME = FILTER_ME;

/** Workspace members picker. `allowMe` adds the "Me" entry filters use (value `"@me"`). */
export function PersonPicker({
  value,
  multi,
  onChange,
  allowMe,
}: {
  value: string[];
  multi: boolean;
  onChange: (ids: string[]) => void;
  allowMe?: boolean;
}) {
  const { members, isLoading, nameOf } = useWorkspaceMembers();
  const me = useAuthStore((s) => s.user?.id);
  const selected = useMemo(() => new Set(value), [value]);

  const items = [
    ...(allowMe ? [{ id: ME, label: "Me", render: <PersonChip name="Me (current user)" /> }] : []),
    ...members.map((m) => ({
      id: m.userId,
      label: `${m.name} ${m.email}`,
      render: (
        <span className="flex min-w-0 items-center gap-2">
          <Initials name={m.name || m.email} />
          <span className="truncate">{m.name || m.email}</span>
          {m.userId === me && <span className="text-xs text-muted-foreground">(you)</span>}
        </span>
      ),
    })),
  ];

  const toggle = (id: string) => {
    if (multi) onChange(selected.has(id) ? value.filter((v) => v !== id) : [...value, id]);
    else onChange(selected.has(id) ? [] : [id]);
  };

  return (
    <PickerList
      multi={multi}
      items={items}
      selected={selected}
      onToggle={toggle}
      placeholder="Search people…"
      loading={isLoading}
      emptyText="No members found"
      header={
        multi && value.length > 0 ? (
          <div className="flex flex-wrap gap-2 px-1 pt-1">
            {value.map((id) => (
              <button
                key={id}
                type="button"
                onClick={() => toggle(id)}
                className="rounded px-1 hover:bg-elev-3"
                aria-label={`Remove ${nameOf(id) ?? "user"}`}
              >
                <PersonChip name={id === ME ? "Me" : (nameOf(id) ?? "Unknown user")} />
              </button>
            ))}
          </div>
        ) : undefined
      }
    />
  );
}
