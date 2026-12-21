"use client";

// Starting a deploy lands on that attempt's own page, wherever it was started
// from. One hook, so every Deploy / Promote / Roll back / Build again button
// goes to the same place.

import { useCallback } from "react";
import { useRouter } from "next/navigation";

/** What a deploy, a rollback or a rebuild answers with. */
export interface StartedAttempt {
  deploymentId?: string | null;
  runId?: string | null;
}

/**
 * The page of a started attempt, or null when nothing started (a gated
 * environment answers with an approval request). The deployment wins over the
 * run: a promotion also names the OLD build its release came from. A build's
 * page becomes its deployment's by itself once there is one.
 */
export function attemptHref(appId: string, started: StartedAttempt | null | undefined): string | null {
  const ref = started?.deploymentId ?? started?.runId;
  return ref ? `/apps/${appId}/deployments/${ref}` : null;
}

export function useOpenAttempt(appId: string) {
  const router = useRouter();
  return useCallback(
    (started: StartedAttempt | null | undefined) => {
      const href = attemptHref(appId, started);
      if (href) router.push(href);
    },
    [appId, router],
  );
}
