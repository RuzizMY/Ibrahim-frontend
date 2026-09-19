import type { DbOptionColor } from "@/lib/api";

// Option pill colors. Tinted backgrounds with a readable foreground in both
// themes — the app is dark-first, so the dark variants are the tuned ones.
//
// These are CATEGORICAL, user-chosen label colours (Notion-style), not state:
// a "green" option means whatever the user decided, never "healthy". So they
// deliberately do not use the ok/warn/error tokens — a status colour here would
// make a label read as a verdict.

export const OPTION_PILL: Record<DbOptionColor, string> = {
  default: "bg-elev-3 text-foreground/90",
  gray: "bg-zinc-500/20 text-zinc-700 dark:text-zinc-300",
  brown: "bg-amber-900/15 text-amber-900 dark:bg-amber-700/25 dark:text-amber-200",
  orange: "bg-orange-500/20 text-orange-700 dark:text-orange-300",
  yellow: "bg-yellow-500/20 text-yellow-800 dark:text-yellow-200",
  green: "bg-emerald-500/20 text-emerald-700 dark:text-emerald-300",
  blue: "bg-sky-500/20 text-sky-700 dark:text-sky-300",
  purple: "bg-violet-500/20 text-violet-700 dark:text-violet-300",
  pink: "bg-pink-500/20 text-pink-700 dark:text-pink-300",
  red: "bg-red-500/20 text-red-700 dark:text-red-300",
};

/** Solid swatches for the color chooser and calendar/timeline bars. */
export const OPTION_DOT: Record<DbOptionColor, string> = {
  default: "bg-fg-subtle",
  gray: "bg-zinc-500",
  brown: "bg-amber-800",
  orange: "bg-orange-500",
  yellow: "bg-yellow-500",
  green: "bg-emerald-500",
  blue: "bg-sky-500",
  purple: "bg-violet-500",
  pink: "bg-pink-500",
  red: "bg-red-500",
};

const CYCLE: DbOptionColor[] = ["blue", "green", "orange", "purple", "pink", "yellow", "red", "brown", "gray"];

/** Color for a newly created option — cycles so neighbours differ. */
export const nextOptionColor = (count: number): DbOptionColor => CYCLE[count % CYCLE.length];

/** Short random id for client-minted select options (the backend accepts any 1–64 char id). */
export function newOptionId(): string {
  return typeof crypto !== "undefined" && "randomUUID" in crypto
    ? crypto.randomUUID().slice(0, 8)
    : Math.random().toString(36).slice(2, 10);
}
