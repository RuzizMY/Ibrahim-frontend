"use client";

// PLAN_13 S2 — the deploy machine registry, where every other credential is
// already asked for.
//
// Targets and secret groups are workspace furniture: configured once, by whoever
// runs the infrastructure, and never touched again on the way to a deploy. They
// spent their life as two tabs of a top-level page that a beginner had to walk
// past to ship anything. Nothing about them changed — same components, same API,
// same rows — only the address.
//
// Deploy SERVICES stay behind an Advanced disclosure. A service belongs to an
// application and is edited there; this copy exists for the ones no Application
// wraps (adopted rows, anything created before PLAN_6), which would otherwise
// have no editor at all.

import { useState, type ReactNode } from "react";
import { ChevronDown, ChevronRight } from "lucide-react";
import { SecretsTab, ServicesTab, TargetsTab } from "@/components/deployments/panels";

/** Section header: title fg/500 left, meta subtle right, muted description under it. */
function SectionHeader({ title, meta, children }: { title: ReactNode; meta?: ReactNode; children: ReactNode }) {
  return (
    <div className="space-y-1">
      <div className="flex items-center justify-between gap-3">
        <h2 className="text-base font-semibold text-foreground">{title}</h2>
        {meta != null && <span className="shrink-0 tabular-nums text-[11px] text-fg-subtle">{meta}</span>}
      </div>
      <p className="max-w-3xl text-[13px] text-muted-foreground">{children}</p>
    </div>
  );
}

export function InfrastructurePanel() {
  const [showServices, setShowServices] = useState(false);

  return (
    <div className="flex-1 overflow-y-auto">
      <div className="space-y-8 p-6">
        <section className="space-y-3">
          <SectionHeader title="Deploy targets">
            The machines and accounts this workspace can deploy onto. Applications pick one of these; the default is
            preselected so nobody has to answer this twice.
          </SectionHeader>
          <TargetsTab />
        </section>

        <section className="space-y-3">
          <SectionHeader title="Shared secrets">
            Secret groups attached to deployments by scope. An application&apos;s own variables live on its
            Environment tab.
          </SectionHeader>
          <SecretsTab />
        </section>

        <section className="space-y-3 border-t border-border pt-6">
          <div className="space-y-1">
            <button
              type="button"
              aria-expanded={showServices}
              onClick={() => setShowServices((v) => !v)}
              className="flex items-center gap-1.5 text-base font-semibold text-foreground transition-colors hover:text-primary"
            >
              {showServices ? (
                <ChevronDown className="h-4 w-4 text-fg-subtle" />
              ) : (
                <ChevronRight className="h-4 w-4 text-fg-subtle" />
              )}
              Deploy services
            </button>
            <p className="max-w-3xl text-[13px] text-muted-foreground">
              The raw deploy record behind each application. Edit an application&apos;s on its Environment tab — this
              is here for services no application wraps.
            </p>
          </div>
          {showServices && <ServicesTab />}
        </section>
      </div>
    </div>
  );
}
