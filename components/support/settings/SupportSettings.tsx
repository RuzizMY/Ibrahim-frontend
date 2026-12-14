"use client";

// /settings → Support. The three workspace-wide support settings that used to be
// three sidebar pages (/support/settings, /support/sla, /support/portal) — each
// keeps its own save, because each writes its own object. Channels stay in the
// Support section: agents open them day to day to test one or copy a webhook URL.
import { SupportPolicySection } from "./SupportPolicySection";
import { SlaPoliciesSection } from "./SlaPoliciesSection";
import { PortalSection } from "./PortalSection";

export function SupportSettings() {
  return (
    <div className="@container w-full space-y-5 p-3 sm:p-4">
      <SupportPolicySection />
      <SlaPoliciesSection />
      <PortalSection />
    </div>
  );
}
