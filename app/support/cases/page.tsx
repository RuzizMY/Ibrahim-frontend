"use client";

// PLAN_10 Phase 1 — full case list with filters. The list itself is `CaseListView`, shared
// with /incidents (DATADOG_IMPLT_2 O4).
import { CaseListView } from "@/components/support/CaseListView";

export default function SupportCasesPage() {
  return <CaseListView title="Cases" description="Every support case in this workspace, open or closed." />;
}
