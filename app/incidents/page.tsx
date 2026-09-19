"use client";

// DATADOG_IMPLT_2 O4 — incidents are support cases of type `incident` (D10): the same
// timeline, tasks, links, SLA, assignment, AI investigation and workflow triggers. An alert
// rule with "Open an incident when this fires" opens one; repeated firings add to it while it
// is open. Access rides the support scopes.
import { CaseListView } from "@/components/support/CaseListView";

export default function IncidentsPage() {
  return (
    <CaseListView
      eyebrow="reliability · incidents"
      title="Incidents"
      description="Support cases of type incident — opened by alert rules or by hand."
      fixedType="incident"
      showAlertColumn
      emptyTitle="No incidents"
      emptyText="Turn on “Open an incident when this fires” on an alert rule, or open one by hand."
      newLabel="New incident"
    />
  );
}
