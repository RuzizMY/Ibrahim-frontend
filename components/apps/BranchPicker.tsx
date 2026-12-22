"use client";

// PLAN_6 A2 — which branch the Deploy button builds.
//
// `POST /applications/:id/deploy` has always taken a `branch`; nothing sent one,
// so every manual deploy silently built the repository's default branch. This is
// that argument, and nothing more: the branch list comes from the provider
// through the app's own project, so there is no second repository binding.
//
// The empty choice is spelled "default branch" rather than left blank, because
// omitting the field is what the server reads as "use the project default" —
// a picker that could not express the server's own default would be lying.

import { useState } from "react";
import { GitBranch, List, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { useProjectBranches } from "@/hooks/api/usePipelines";

/** Sentinel for "send no branch" — an empty SelectItem value is not selectable. */
export const DEFAULT_BRANCH = "__default__";

/** The provider's branch list for an app's project, or [] until it arrives. */
export function useBranchNames(projectId: string | null | undefined) {
  const query = useProjectBranches(projectId ?? "");
  return { names: (query.data?.items ?? []).map((b) => b.name), isLoading: query.isLoading };
}

export function BranchPicker({
  projectId,
  defaultBranch,
  value,
  onChange,
  disabled,
  className,
  allowDefault = true,
  defaultSuffix = "default",
}: {
  projectId: string | null | undefined;
  /** the branch "send no branch" resolves to, shown so the fallback is not a mystery */
  defaultBranch?: string | null;
  /** who that branch belongs to — "default", or the environment that deploys it */
  defaultSuffix?: string;
  value: string;
  onChange: (next: string) => void;
  disabled?: boolean;
  className?: string;
  /**
   * false where the field IS the default branch (project settings): there is no
   * server-side fallback to defer to, so offering one would store a sentinel.
   */
  allowDefault?: boolean;
}) {
  const query = useProjectBranches(projectId ?? "");
  const branches = query.data?.items ?? [];
  // a branch chosen before the list arrived (or beyond the provider's first
  // page) still has to render as the selected row
  const names = Array.from(
    new Set([
      ...branches.map((b) => b.name),
      ...(value !== DEFAULT_BRANCH ? [value] : []),
    ]),
  );

  return (
    <Select
      value={value}
      disabled={disabled || !projectId}
      onValueChange={(v) => onChange(v ?? DEFAULT_BRANCH)}
    >
      <SelectTrigger
        // justify-start keeps the leading icon next to the branch name; the value
        // takes the slack so the chevron still sits at the right edge
        className={
          className ??
          "h-8 w-[190px] justify-start text-xs [&>[data-slot=select-value]]:flex-1 [&>[data-slot=select-value]]:text-left"
        }
        aria-label="Branch to deploy"
      >
        <GitBranch className="size-3.5 shrink-0 text-fg-subtle" />
        {query.isLoading ? (
          <Loader2 className="size-3.5 animate-spin text-fg-subtle" />
        ) : (
          <SelectValue />
        )}
      </SelectTrigger>
      <SelectContent>
        {allowDefault && (
          <SelectItem value={DEFAULT_BRANCH}>
            {defaultBranch ? `${defaultBranch} (${defaultSuffix})` : "Default branch"}
          </SelectItem>
        )}
        {names
          .filter((name) => !allowDefault || name !== defaultBranch)
          .map((name) => (
            <SelectItem key={name} value={name}>
              {name}
            </SelectItem>
          ))}
      </SelectContent>
    </Select>
  );
}

/** Sentinel for "type a pattern instead" in the branch-rule dropdown. */
const CUSTOM_PATTERN = "__pattern__";

export const isGlob = (pattern: string): boolean => /[*?[\]{}]/.test(pattern);

/** `release/*` → one path segment, `**` → any depth, `?` → one character. */
function globToRegExp(pattern: string): RegExp {
  let out = "";
  for (let i = 0; i < pattern.length; i++) {
    const c = pattern[i];
    if (c === "*" && pattern[i + 1] === "*") {
      out += ".*";
      i++;
    } else if (c === "*") out += "[^/]*";
    else if (c === "?") out += "[^/]";
    else out += c.replace(/[.+^${}()|[\]\\]/g, "\\$&");
  }
  return new RegExp(`^${out}$`);
}

/**
 * The environment a branch deploys to, by the same order the server derives
 * branch rules in (`branch-sync.ts`): an exact branch first, so `release/*` on
 * one environment cannot swallow `release/2` named by another; then globs, in
 * environment order. null when no environment names the branch.
 */
export function environmentForBranch<E extends { branchPattern: string; order?: number }>(
  environments: E[],
  branch: string,
): E | null {
  const sorted = [...environments].sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
  const exact = sorted.find((e) => e.branchPattern.trim() === branch);
  if (exact) return exact;
  return (
    sorted.find((e) => {
      const p = e.branchPattern.trim();
      return !!p && isGlob(p) && globToRegExp(p).test(branch);
    }) ?? null
  );
}

/**
 * A branch rule's pattern is a GLOB (`release/*`), so the provider's branch list
 * is a dropdown with a "Pattern…" escape hatch rather than the only allowed
 * answer — a plain Select would quietly delete the ability to write a pattern.
 */
export function BranchPatternInput({
  projectId,
  value,
  onChange,
  className,
  placeholder = "release/*",
  disabled,
}: {
  projectId: string | null | undefined;
  value: string;
  onChange: (next: string) => void;
  className?: string;
  placeholder?: string;
  disabled?: boolean;
}) {
  const { names, isLoading } = useBranchNames(projectId);
  // a stored glob opens as text; a plain branch stays in the list even before
  // the provider's list arrives (or when it is past the first page)
  const [typing, setTyping] = useState(() => isGlob(value));
  const options = Array.from(new Set([...names, ...(value && !typing ? [value] : [])]));

  if (typing || !projectId) {
    return (
      <div className="flex items-center gap-1">
        <Input
          value={value}
          autoFocus={typing && !value}
          placeholder={placeholder}
          disabled={disabled}
          className={className ?? "h-8 w-40 text-xs font-mono"}
          onChange={(e) => onChange(e.target.value)}
        />
        {projectId && (
          <Button
            variant="ghost"
            size="icon"
            className="h-7 w-7 text-fg-subtle"
            title="Pick a branch from the list"
            disabled={disabled}
            onClick={() => {
              setTyping(false);
              if (isGlob(value)) onChange("");
            }}
          >
            <List className="h-3.5 w-3.5" />
          </Button>
        )}
      </div>
    );
  }

  return (
    <Select
      value={value || null}
      disabled={disabled}
      onValueChange={(v) => {
        if (v === CUSTOM_PATTERN) {
          setTyping(true);
          onChange("");
        } else {
          onChange(v ?? "");
        }
      }}
    >
      <SelectTrigger
        className={
          className ??
          "h-8 w-40 justify-start text-xs [&>[data-slot=select-value]]:flex-1 [&>[data-slot=select-value]]:text-left"
        }
        aria-label="Branch"
      >
        <GitBranch className="size-3.5 shrink-0 text-fg-subtle" />
        {isLoading ? (
          <Loader2 className="size-3.5 animate-spin text-fg-subtle" />
        ) : (
          <SelectValue placeholder="branch" />
        )}
      </SelectTrigger>
      <SelectContent>
        {options.map((name) => (
          <SelectItem key={name} value={name}>
            {name}
          </SelectItem>
        ))}
        <SelectItem value={CUSTOM_PATTERN} className="text-fg-subtle">
          Pattern… (e.g. {placeholder})
        </SelectItem>
      </SelectContent>
    </Select>
  );
}
