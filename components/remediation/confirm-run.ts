// The one prompt before "Run now" on an Auto-Fix policy — shared by the policy
// list (/remediation) and the policy page so both ask the same question.

import { confirmAction } from "@/components/ops";
import type { RemediationPolicy } from "@/lib/api/endpoints/remediation";

function scope(policy: RemediationPolicy): string {
  const t = policy.target;
  if (t.kind === "node")
    return `the ${t.nodeIds.length} node${t.nodeIds.length === 1 ? "" : "s"} it names`;
  if (t.kind === "roleTag") return `online nodes tagged ${t.tags.join(", ")}`;
  return "every online node";
}

function actions(policy: RemediationPolicy): string {
  const names = [
    ...new Set(
      policy.steps.flatMap((s) => (s.type === "command" ? [s.action] : [])),
    ),
  ];
  return names.length ? names.join(", ") : "its steps";
}

/** Resolves true when the reader confirmed running the policy now. */
export function confirmRunPolicy(policy: RemediationPolicy): Promise<boolean> {
  const where = `${scope(policy)} (at most ${policy.maxNodes})`;
  if (policy.dryRun) {
    return confirmAction({
      title: `Run ${policy.name} now?`,
      description: `Shadow mode: the run is logged in full for ${where} and issues nothing.`,
      confirmLabel: "Run now",
    });
  }
  return confirmAction({
    title: `Run ${policy.name} now?`,
    description: `Sends ${actions(policy)} as signed commands to ${where}, right now, outside its trigger.`,
    confirmLabel: "Run now",
    tone: "danger",
    typed: policy.name,
  });
}
