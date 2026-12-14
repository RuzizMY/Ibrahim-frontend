"use client";

import { useCallback, useMemo, useSyncExternalStore } from "react";

/**
 * "Hide for 7 days" on the overview's Needs you list — a known problem the team
 * lives with stops reappearing every morning. Kept in THIS browser only (per
 * workspace), so it is a reading preference, never a change to the problem:
 * nothing is acknowledged, silenced or resolved by hiding it.
 *
 * Entries are keyed by what the problem IS at this moment (the caller includes
 * its start time), so a new outage of the same server shows again.
 */

const PREFIX = "ibrahim:overview-hidden:";
export const HIDE_MS = 7 * 86_400_000;

const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());

function subscribe(cb: () => void) {
  listeners.add(cb);
  const onStorage = (e: StorageEvent) => {
    if (e.key?.startsWith(PREFIX)) cb();
  };
  window.addEventListener("storage", onStorage);
  return () => {
    listeners.delete(cb);
    window.removeEventListener("storage", onStorage);
  };
}

function read(storageKey: string): string {
  try {
    return window.localStorage.getItem(storageKey) ?? "{}";
  } catch {
    return "{}";
  }
}

function parse(raw: string): Record<string, number> {
  try {
    const v = JSON.parse(raw) as unknown;
    return v && typeof v === "object" ? (v as Record<string, number>) : {};
  } catch {
    return {};
  }
}

export function useHiddenItems(workspaceId: string | null | undefined, now: number) {
  const storageKey = PREFIX + (workspaceId ?? "none");
  const raw = useSyncExternalStore(
    subscribe,
    () => read(storageKey),
    () => "{}",
  );

  /** key → hidden until (ms); expired entries are ignored */
  const hidden = useMemo(() => {
    const out: Record<string, number> = {};
    for (const [k, until] of Object.entries(parse(raw))) if (until > now) out[k] = until;
    return out;
  }, [raw, now]);

  const write = useCallback(
    (next: Record<string, number>) => {
      try {
        window.localStorage.setItem(storageKey, JSON.stringify(next));
      } catch {
        /* storage full or blocked — hiding is a convenience, not worth an error */
      }
      emit();
    },
    [storageKey],
  );

  const hide = useCallback(
    (key: string) => {
      const live = Object.fromEntries(Object.entries(parse(read(storageKey))).filter(([, u]) => u > Date.now()));
      write({ ...live, [key]: Date.now() + HIDE_MS });
    },
    [storageKey, write],
  );

  const unhide = useCallback(
    (key: string) => {
      const next = parse(read(storageKey));
      delete next[key];
      write(next);
    },
    [storageKey, write],
  );

  return { hidden, hide, unhide };
}
