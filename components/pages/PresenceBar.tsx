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
          className="flex h-6 w-6 items-center justify-center rounded-full border-2 border-background bg-elev-3 text-[11px] font-medium text-foreground"
        >
          {initials(p.name, p.userId)}
        </div>
      ))}
      {overflow > 0 && (
        <div className="flex h-6 w-6 items-center justify-center rounded-full border-2 border-background bg-elev-2 text-[11px] tabular-nums text-fg-subtle">
          +{overflow}
        </div>
      )}
    </div>
  );
}
