"use client";

// PLAN_13 S2 — the deploy machine registry. Lives in /settings → Deploy targets with
// the other workspace settings (`/apps?tab=settings` and `/settings?tab=infrastructure`
// both land there).
//
// Targets and secret groups are workspace furniture: configured once, by whoever
// runs the infrastructure, and never touched again on the way to a deploy. They
// spent their life as two tabs of a top-level page that a beginner had to walk
// past to ship anything. Nothing about them changed — same components, same API,
// same rows — only the address.
//
// Deploy SERVICES are not listed here: a service belongs to an application and
// is edited there. One no Application wraps is adopted from /apps → Import.

import type { ReactNode } from "react";
import { SecretsTab, TargetsTab } from "@/components/deployments/panels";

/** Section header: title fg/500 left, meta subtle right, muted description under it. */
function SectionHeader({
  title,
  meta,
  children,
}: {
  title: ReactNode;
  meta?: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className="space-y-1">
      <div className="flex items-center justify-between gap-3">
        <h2 className="text-base font-semibold text-foreground">{title}</h2>
        {meta != null && (
          <span className="shrink-0 tabular-nums text-[11px] text-fg-subtle">
            {meta}
          </span>
        )}
      </div>
      <p className="max-w-3xl text-[13px] text-muted-foreground">{children}</p>
    </div>
  );
}

export function InfrastructurePanel() {
  return (
    <div className="@container w-full space-y-8 p-3 sm:p-4">
      <section className="space-y-3">
        <SectionHeader title="Deploy targets">
          The machines and accounts this workspace can deploy onto. Applications
          pick one of these; the default is preselected so nobody has to answer
          this twice.
        </SectionHeader>
        <TargetsTab />
      </section>

      <section className="space-y-3">
        <SectionHeader title="Shared secrets">
          Secret groups attached to deployments by scope. An application&apos;s
          own variables live on its Environment tab.
        </SectionHeader>
        <SecretsTab />
      </section>
    </div>
  );
}
