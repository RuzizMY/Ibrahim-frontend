"use client";

import type { PresenceEntry } from "@/hooks/api/usePageStream";

const MAX_SHOWN = 4;

const initials = (name: string, userId: string): string =>
  name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? "")
    .join("") || userId.slice(0, 2).toUpperCase();

/** Avatar stack of everyone else currently on the page. */
export function PresenceBar({ items }: { items: PresenceEntry[] }) {
  if (items.length === 0) return null;

  const shown = items.slice(0, MAX_SHOWN);
  const overflow = items.length - shown.length;

  return (
    <div className="flex items-center -space-x-2">
      {shown.map((p) => (
        <div
          key={p.userId}
          title={p.name || p.userId}
          className="flex h-6 w-6 items-center justify-center rounded-full border border-background bg-primary/15 text-[10px] font-medium text-primary"
        >
          {initials(p.name, p.userId)}
        </div>
      ))}
      {overflow > 0 && (
        <div className="flex h-6 w-6 items-center justify-center rounded-full border border-background bg-muted text-[10px] text-muted-foreground">
          +{overflow}
        </div>
      )}
    </div>
  );
}
