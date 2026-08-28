"use client";

import { Suspense } from "react";
import { AssistantShell } from "@/components/assistant/AssistantShell";

/**
 * PLAN_9 N1 — the assistant's own page. N7's scoped drawers are the same sessions
 * seen from another surface, and they hand a conversation back here as
 * `?session=<id>` — which is why the shell reads search params, and why it needs a
 * Suspense boundary to stay statically prerenderable.
 */
export default function AssistantPage() {
  return (
    <Suspense fallback={null}>
      <AssistantShell />
    </Suspense>
  );
}
