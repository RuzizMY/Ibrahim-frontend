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

import { useId } from "react";
import { GitBranch, Loader2 } from "lucide-react";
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
}: {
  projectId: string | null | undefined;
  /** the repository default, shown so the fallback is not a mystery */
  defaultBranch?: string | null;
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
        <GitBranch className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
        {query.isLoading ? (
          <Loader2 className="h-3.5 w-3.5 animate-spin text-muted-foreground" />
        ) : (
          <SelectValue />
        )}
      </SelectTrigger>
      <SelectContent>
        {allowDefault && (
          <SelectItem value={DEFAULT_BRANCH}>
            {defaultBranch ? `${defaultBranch} (default)` : "Default branch"}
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

/**
 * A branch rule's pattern is a GLOB (`release/*`), so this stays a text field and
 * the branch list is a suggestion list rather than the only allowed answer —
 * turning it into a Select would quietly delete the ability to write a pattern.
 */
export function BranchPatternInput({
  projectId,
  value,
  onChange,
  className,
  placeholder = "release/*",
}: {
  projectId: string | null | undefined;
  value: string;
  onChange: (next: string) => void;
  className?: string;
  placeholder?: string;
}) {
  const listId = useId();
  const { names } = useBranchNames(projectId);

  return (
    <>
      <Input
        value={value}
        list={listId}
        placeholder={placeholder}
        className={className ?? "h-8 w-40 font-mono text-xs"}
        onChange={(e) => onChange(e.target.value)}
      />
      <datalist id={listId}>
        {names.map((name) => (
          <option key={name} value={name} />
        ))}
      </datalist>
    </>
  );
}
