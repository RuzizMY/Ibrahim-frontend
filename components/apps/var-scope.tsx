"use client";

// Where a variable is needed — the one question the New Application wizard and
// the Environments tab both ask beside a value. A running application reads its
// environment, a build reads build secrets, and anything a bundler inlines
// (NEXT_PUBLIC_* and friends) is needed by both. One toggle, one rule for the
// default, used in both places so the two screens cannot drift.

import type { AppVarScope } from "@/lib/api/endpoints/applications";
import { cn } from "@/lib/utils";

/** Prefixes a bundler inlines at build time — the value must exist during the build too. */
const BUILD_INLINED = /^(NEXT_PUBLIC_|NUXT_PUBLIC_|VITE_|REACT_APP_|PUBLIC_|GATSBY_|EXPO_PUBLIC_)/;

export const suggestedScope = (key: string, canBuild: boolean): AppVarScope =>
  canBuild && BUILD_INLINED.test(key) ? "both" : "runtime";

export const VAR_SCOPES: { id: AppVarScope; label: string; title: string }[] = [
  { id: "runtime", label: "Runtime", title: "Given to the running application" },
  { id: "build", label: "Build", title: "A build secret — available while the pipeline builds, not to the running app" },
  { id: "both", label: "Both", title: "Needed while building and while running, e.g. NEXT_PUBLIC_* values" },
];

/** "auto" keeps the per-key prefix rule; the rest apply one scope to every imported row. */
export type ImportScope = "auto" | AppVarScope;

const IMPORT_SCOPES: { id: ImportScope; label: string; title: string }[] = [
  { id: "auto", label: "By name", title: "NEXT_PUBLIC_*, VITE_* and similar go to both; everything else to runtime" },
  ...VAR_SCOPES,
];

export function VarScopeToggle({
  value,
  onChange,
  canBuild,
  disabled,
}: {
  value: AppVarScope;
  onChange: (scope: AppVarScope) => void;
  /** false when there is no pipeline: a build secret would have nothing to reach */
  canBuild: boolean;
  disabled?: boolean;
}) {
  return (
    <div className="flex overflow-hidden rounded-md border border-border">
      {VAR_SCOPES.map((s) => (
        <button
          key={s.id}
          type="button"
          title={canBuild || s.id === "runtime" ? s.title : "No repository is connected, so there is no build"}
          disabled={disabled || (!canBuild && s.id !== "runtime")}
          onClick={() => onChange(s.id)}
          className={cn(
            "px-2 py-1 text-[11px] transition-colors disabled:cursor-not-allowed disabled:opacity-40",
            value === s.id ? "bg-elev-3 text-foreground" : "text-fg-subtle hover:text-foreground",
          )}
        >
          {s.label}
        </button>
      ))}
    </div>
  );
}

/** The "Use these for" strip inside the import dialog. */
export function ImportScopePicker({ value, onChange }: { value: ImportScope; onChange: (s: ImportScope) => void }) {
  return (
    <div className="flex flex-wrap items-center gap-2 text-xs">
      <span className="text-muted-foreground">Use these for</span>
      <div className="flex overflow-hidden rounded-md border border-border">
        {IMPORT_SCOPES.map((s) => (
          <button
            key={s.id}
            type="button"
            title={s.title}
            onClick={() => onChange(s.id)}
            className={cn(
              "px-2 py-1 text-[11px] transition-colors",
              value === s.id ? "bg-elev-3 text-foreground" : "text-fg-subtle hover:text-foreground",
            )}
          >
            {s.label}
          </button>
        ))}
      </div>
      <span className="text-fg-subtle">
        {value === "build"
          ? "Build secrets only — the running app will not see them."
          : value === "both"
            ? "Given to the build and to the running app."
            : value === "runtime"
              ? "The running app only."
              : "Each row can still be changed after import."}
      </span>
    </div>
  );
}

/** The scope an imported row lands with. */
export const importedScope = (pick: ImportScope, key: string, canBuild: boolean): AppVarScope =>
  pick === "auto" || !canBuild ? suggestedScope(key, canBuild) : pick;
