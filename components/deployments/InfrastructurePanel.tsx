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

import { useState } from "react";
import { ChevronDown, ChevronRight } from "lucide-react";
import { SecretsTab, ServicesTab, TargetsTab } from "@/components/deployments/panels";

export function InfrastructurePanel() {
  const [showServices, setShowServices] = useState(false);

  return (
    <div className="flex-1 overflow-y-auto">
      <div className="p-6 space-y-8">
        <section className="space-y-3">
          <div>
            <h2 className="text-sm font-semibold">Deploy targets</h2>
            <p className="text-xs text-muted-foreground">
              The machines and accounts this workspace can deploy onto. Applications pick one of these; the
              default is preselected so nobody has to answer this twice.
            </p>
          </div>
          <TargetsTab />
        </section>

        <section className="space-y-3">
          <div>
            <h2 className="text-sm font-semibold">Shared secrets</h2>
            <p className="text-xs text-muted-foreground">
              Secret groups attached to deployments by scope. An application&apos;s own variables live on its
              Environment tab.
            </p>
          </div>
          <SecretsTab />
        </section>

        <section className="space-y-3">
          <button
            type="button"
            onClick={() => setShowServices((v) => !v)}
            className="flex items-center gap-1.5 text-sm font-semibold hover:text-primary"
          >
            {showServices ? <ChevronDown className="h-4 w-4" /> : <ChevronRight className="h-4 w-4" />}
            Deploy services
          </button>
          <p className="-mt-1 text-xs text-muted-foreground">
            The raw deploy record behind each application. Edit an application&apos;s on its Environment tab —
            this is here for services no application wraps.
          </p>
          {showServices && <ServicesTab />}
        </section>
      </div>
    </div>
  );
}
