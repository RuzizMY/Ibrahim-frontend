// TRACKER_SYNC.md steps 1–3 — external trackers (Jira, Notion, ClickUp) a case can open or
// link records in. One route set for every provider; the provider-shaped parts are
// the target (`JiraTarget` · `NotionTarget` · `ClickUpTarget`) and what `describe` answers.
import { del, get, post, put } from "../client";

export type TrackerKind = "jira" | "notion" | "clickup";
export type TrackerStatusCategory = "todo" | "in_progress" | "done";

export interface JiraTarget {
  projectKey: string;
  issueTypeId: string;
}

/** NOTION.md §6.2 — a row goes into a data source; the roles come from the connector */
export interface NotionTarget {
  dataSourceId: string;
}

/** CLICKUP.md §4 — a task goes into a list */
export interface ClickUpTarget {
  listId: string;
}

export type TrackerTargetShape = JiraTarget | NotionTarget | ClickUpTarget;

export interface TrackerConnector {
  id: string;
  name: string;
  provider: TrackerKind;
  /** human name of the provider ("Jira") */
  label: string;
  status: string;
  defaultTarget: TrackerTargetShape | null;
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

/** NOTION.md §6.1 — the roles a Notion property can play on a tracker row */
export type NotionRole = "status" | "priority" | "caseLink" | "severity" | "opened" | "caseNumber" | "key" | "assignee";

export interface NotionTargetDescription {
  dataSourceId: string;
  name: string;
  url: string | null;
  properties: Array<{ id: string; name: string; type: string }>;
  /** which Notion property types each role accepts */
  roleTypes: Record<NotionRole, string[]>;
  roles: Record<NotionRole, { id: string; name: string; type: string } | null>;
  title: { id: string; name: string };
  /** true = somebody saved a mapping for this database; false = detected by convention */
  stored: boolean;
  /** saved choices that no longer hold (a property deleted or retyped in Notion) */
  problems: string[];
  missing: NotionRole[];
  /** a create needs the case-link column */
  ready: boolean;
  caseLinkName: string;
  statusOptions: Array<{ id: string; name: string; category: TrackerStatusCategory }>;
  doneOptions: string[];
  priorityOptions: Array<{ id: string; name: string }>;
}

export interface ClickUpTargetDescription {
  listId: string;
  name: string;
  /** "Space / Folder / List" */
  path: string;
  statuses: Array<{ id: string; name: string; category: TrackerStatusCategory }>;
  /** every URL custom field on the list — what the case link may be mapped to */
  urlFields: Array<{ id: string; name: string }>;
  caseLinkField: { id: string; name: string } | null;
  /** true = somebody chose the field; false = found by its conventional name */
  stored: boolean;
  problems: string[];
  /** a create needs the case-link field */
  ready: boolean;
  caseLinkName: string;
  /** the Priority ClickApp is per space; off = tasks are created without a priority */
  prioritiesEnabled: boolean;
}

/** TRACKER_SYNC.md §5.1 — what syncs, and which status becomes which */
export interface TrackerSyncSettings {
  /** case status → remote status id */
  statusOut: Record<string, string>;
  /** remote status id → case status */
  statusIn: Record<string, string>;
  /** what a remote status in the done category does when nothing above maps it */
  onDone: "none" | "resolve" | "waiting_customer";
  onDoneFor: "incidents" | "all";
  /** poll: the tracker cannot reach this server, so the periodic sweep is the only way in */
  mode: "webhook" | "poll";
  pushNotes: boolean;
  pullComments: boolean;
  pollMinutes: number;
}

export interface TrackerSyncInfo {
  provider: TrackerKind;
  settings: TrackerSyncSettings;
  caseStatuses: string[];
  /** the default target's statuses — empty when the connector has no default target */
  statuses: Array<{ id: string; name: string; category: TrackerStatusCategory }>;
  statusesError: string | null;
  hasDefaultTarget: boolean;
  webhook: {
    url: string;
    /** a signing secret is present (its value never leaves the vault) */
    signed: boolean;
    /** the tracker's API can create the subscription for us (ClickUp) */
    canRegister: boolean;
    /** the tracker posts a one-time verification token (Notion) */
    hasHandshake: boolean;
    /** that token, for the few minutes after it arrived */
    handshakeToken: string | null;
  };
}

/** NOTION.md §8 — a case published as a Notion page. One way; re-publishing updates the same page. */
export interface CasePostmortem {
  id: string;
  connectorId: string;
  connectorName: string;
  url: string;
  title: string;
  publishedAt: string | null;
  publishedBy: string;
  version: number;
}

export interface CasePostmortemState {
  published: CasePostmortem[];
  /** Notion connectors; `configured` = a destination page or database is set on it */
  connectors: Array<{ id: string; name: string; configured: boolean }>;
}

export interface PostmortemPreview {
  title: string;
  /** exactly what a publish would write */
  markdown: string;
  options: { includeInternalNotes: boolean; includeCustomerName: boolean };
  configured: boolean;
}

export type NotionRolesInput = Partial<Record<NotionRole, string>> & { doneOptions?: string[] };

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
  target?: TrackerTargetShape;
  title?: string;
  /** answers to the target's required fields */
  fields?: Record<string, unknown>;
}

export const trackers = {
  connectors: () => get<{ items: TrackerConnector[] }>("/trackers/connectors"),
  targets: (connectorId: string, q?: string) =>
    get<{ items: TrackerTarget[] }>(`/trackers/${connectorId}/targets`, { query: { q } }),
  describe: <T = JiraTargetDescription>(connectorId: string, partial: Record<string, string>) =>
    get<T>(`/trackers/${connectorId}/targets/describe`, { query: partial }),
  /** Notion: add the "Ibrahim case" URL property to the database — a change to THEIR schema */
  prepareTarget: <T = NotionTargetDescription>(connectorId: string, partial: Record<string, string>) =>
    post<T>(`/trackers/${connectorId}/targets/prepare`, { body: partial }),
  /**
   * Per-target settings, validated against the remote. Notion: `{ dataSourceId, roles }`
   * (which property plays which role). ClickUp: `{ listId, caseLinkFieldId }`.
   */
  saveTargetSettings: <T = NotionTargetDescription>(connectorId: string, body: Record<string, unknown>) =>
    put<T>(`/trackers/${connectorId}/targets/settings`, { body }),
  search: (connectorId: string, q: string, advanced = false) =>
    get<{ items: TrackerRecord[] }>(`/trackers/${connectorId}/search`, {
      query: { q, advanced: advanced ? "true" : "false" },
    }),

  sync: (connectorId: string) => get<TrackerSyncInfo>(`/trackers/${connectorId}/sync`),
  saveSync: (connectorId: string, settings: TrackerSyncSettings) =>
    put<{ settings: TrackerSyncSettings }>(`/trackers/${connectorId}/sync`, { body: settings }),
  registerWebhook: (connectorId: string) => post<{ signed: boolean }>(`/trackers/${connectorId}/webhook/register`),
  reconcile: (connectorId: string) => post<{ events: number; handled: number }>(`/trackers/${connectorId}/reconcile`),

  postmortem: (caseId: string) => get<CasePostmortemState>(`/support/cases/${caseId}/postmortem`),
  postmortemPreview: (caseId: string, connectorId: string) =>
    get<PostmortemPreview>(`/support/cases/${caseId}/postmortem/preview`, { query: { connectorId } }),
  publishPostmortem: (caseId: string, connectorId: string) =>
    post<{ postmortem: CasePostmortem; republished: boolean; keptHumanBlocks: number }>(`/support/cases/${caseId}/postmortem`, {
      body: { connectorId },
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
