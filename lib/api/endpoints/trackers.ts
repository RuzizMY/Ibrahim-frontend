// TRACKER_SYNC.md step 1 — external issue trackers (Jira) a case can open or link
// records in. One route set for every provider; the provider-shaped parts are the
// target (`JiraTarget`) and what `describe` answers (`JiraTargetDescription`).
import { del, get, post } from "../client";

export type TrackerKind = "jira";
export type TrackerStatusCategory = "todo" | "in_progress" | "done";

export interface JiraTarget {
  projectKey: string;
  issueTypeId: string;
}

export interface TrackerConnector {
  id: string;
  name: string;
  provider: TrackerKind;
  /** human name of the provider ("Jira") */
  label: string;
  status: string;
  defaultTarget: JiraTarget | null;
  deployment: "cloud" | "datacenter" | null;
}

export interface TrackerTarget {
  id: string;
  name: string;
  hint?: string;
}

export interface JiraFieldSpec {
  id: string;
  name: string;
  kind: "string" | "textarea" | "number" | "date" | "option" | "options" | "unsupported";
  allowedValues?: Array<{ id: string; name: string }>;
}

export interface JiraTargetDescription {
  projectKey: string;
  issueTypes: Array<{ id: string; name: string }>;
  /** null until an issue type is picked */
  requiredFields: JiraFieldSpec[] | null;
}

export interface TrackerRecord {
  remoteId: string;
  key: string | null;
  title: string;
  url: string;
  status: { id: string; name: string; category: TrackerStatusCategory } | null;
  priority: { id: string; name: string } | null;
  assignee: string | null;
  container: { id: string; name: string };
  updatedAt: string | null;
}

export interface TrackerLink {
  id: string;
  caseId: string;
  provider: TrackerKind;
  connectorId: string;
  connectorName: string;
  remoteId: string;
  key: string | null;
  title: string;
  url: string;
  container: { id: string; name: string } | null;
  status: string | null;
  statusCategory: TrackerStatusCategory | null;
  priority: string | null;
  assignee: string | null;
  /** did Ibrahim create it, or was an existing record linked */
  origin: "created" | "linked";
  syncedAt: string | null;
  /** the last refresh could not read the record (deleted, or the account lost access) */
  missing: boolean;
  lastError: { at: string; message: string } | null;
  createdBy: string | null;
  createdAt: string;
}

export interface CreateTrackerRecordInput {
  connectorId: string;
  /** absent = the connector's default target */
  target?: JiraTarget;
  title?: string;
  /** answers to the target's required fields */
  fields?: Record<string, unknown>;
}

export const trackers = {
  connectors: () => get<{ items: TrackerConnector[] }>("/trackers/connectors"),
  targets: (connectorId: string, q?: string) =>
    get<{ items: TrackerTarget[] }>(`/trackers/${connectorId}/targets`, { query: { q } }),
  describe: (connectorId: string, partial: { projectKey: string; issueTypeId?: string }) =>
    get<JiraTargetDescription>(`/trackers/${connectorId}/targets/describe`, { query: partial }),
  search: (connectorId: string, q: string, advanced = false) =>
    get<{ items: TrackerRecord[] }>(`/trackers/${connectorId}/search`, {
      query: { q, advanced: advanced ? "true" : "false" },
    }),

  caseLinks: (caseId: string) => get<{ items: TrackerLink[] }>(`/support/cases/${caseId}/trackers`),
  create: (caseId: string, body: CreateTrackerRecordInput) =>
    post<{ link: TrackerLink; reused: boolean }>(`/support/cases/${caseId}/trackers`, { body }),
  link: (caseId: string, body: { connectorId: string; ref: string }) =>
    post<{ link: TrackerLink; existed: boolean }>(`/support/cases/${caseId}/trackers/link`, { body }),
  refresh: (caseId: string, linkId: string) =>
    post<TrackerLink>(`/support/cases/${caseId}/trackers/${linkId}/refresh`),
  unlink: (caseId: string, linkId: string) => del<void>(`/support/cases/${caseId}/trackers/${linkId}`),
};
