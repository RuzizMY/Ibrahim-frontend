"use client";

// BURPSUITE Phase 3 — the plan builder: pick a target, read what a run would
// check and why, switch checks off, run. Nothing is sent to build a plan.
import { RunsTabs } from "@/components/security/RunsTabs";
import { Suspense } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { ListChecks } from "lucide-react";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { EmptyState, Frame, PageHeader } from "@/components/ops";
import { useSecurityTarget, useSecurityTargets } from "@/hooks/api/useSecurity";
import { isApiError } from "@/lib/api/errors";
import { useWorkspaceSlug } from "@/lib/auth-store";
import { PlanBuilder } from "@/components/security/PlanBuilder";
import { ApprovalPill } from "@/components/security/shared";

function Plans() {
  const slug = useWorkspaceSlug();
  const router = useRouter();
  const targetId = useSearchParams().get("target") ?? "";
  const targets = useSecurityTargets({ limit: 200 });
  const items = (targets.data?.items ?? []).filter((t) => t.approvalStatus !== "archived" || t.id === targetId);
  const target = useSecurityTarget(targetId || null);

  return (
    <div className="p-3 sm:p-4 space-y-4">
      <RunsTabs />
      <PageHeader
        title="Check plans"
        description="Exactly what a check would test, and why, before anything runs. A plan is read from the API description — building one sends nothing to the app."
        empty={!targets.isLoading && !targets.error && items.length === 0}
        actions={
          <div className="w-72">
            <Select value={targetId} onValueChange={(v) => router.replace(v ? `/security/plans?target=${v}` : "/security/plans")}>
              <SelectTrigger className="w-full">
                <SelectValue placeholder={targets.isLoading ? "Loading…" : "Choose a target"}>
                  {(v: string) => items.find((t) => t.id === v)?.name ?? "Choose a target"}
                </SelectValue>
              </SelectTrigger>
              <SelectContent>
                {items.map((t) => (
                  <SelectItem key={t.id} value={t.id}>
                    {t.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        }
      />

      <Frame
        crumbs={[slug, "security", "plans", target.data?.name ?? "Choose a target"]}
        bodyClassName="p-0 space-y-0 sm:p-0"
        right={
          target.data ? (
            <>
              <ApprovalPill status={target.data.approvalStatus} />
              <Link href={`/security/targets/${target.data.id}`} className="text-fg-subtle hover:text-foreground">
                Open target
              </Link>
            </>
          ) : undefined
        }
      >
        {!targetId ? (
          <EmptyState
            icon={<ListChecks />}
            title={items.length === 0 && !targets.isLoading ? "No apps to plan for" : "Choose an app"}
            description={
              items.length === 0 && !targets.isLoading ? (
                <>
                  Add one under{" "}
                  <Link href="/security/targets" className="underline underline-offset-2">
                    Protected apps
                  </Link>{" "}
                  first.
                </>
              ) : (
                "Pick a target above to see every check a run would make against it."
              )
            }
          />
        ) : target.isLoading ? (
          <p className="p-4 text-xs text-fg-subtle">Loading…</p>
        ) : target.error || !target.data ? (
          <p className="p-4 text-xs text-error">{isApiError(target.error) ? target.error.message : "Could not load the target"}</p>
        ) : (
          // keyed by target so switching targets starts from "everything selected"
          <PlanBuilder key={target.data.id} target={target.data} />
        )}
      </Frame>
    </div>
  );
}

export default function SecurityPlansPage() {
  return (
    <Suspense fallback={<p className="p-6 text-xs text-fg-subtle">Loading…</p>}>
      <Plans />
    </Suspense>
  );
}
