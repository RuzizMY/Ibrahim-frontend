// docs/BARE_HOST.md BK — backups of a host's databases and files to the workspace's own
// S3-compatible storage. Types mirror ibrahim-service `src/modules/backups/routes.ts`.

import { del, get, patch, post } from "../client";

export type BackupProvider = "s3" | "r2" | "wasabi" | "minio";
export type BackupKind = "mysql" | "postgres" | "files";

export interface BackupTestStep {
  step: "connect" | "write" | "read" | "delete";
  ok: boolean;
  detail: string;
}

export interface BackupDestination {
  id: string;
  name: string;
  provider: BackupProvider;
  endpoint: string | null;
  bucket: string;
  prefix: string;
  region: string;
  forcePathStyle: boolean;
  /** the key never comes back; only whether one is stored */
  hasKey: boolean;
  lastTest: { at: string; ok: boolean; steps: BackupTestStep[] } | null;
  usedBy?: Array<{ id: string; name: string; nodeId: string; nodeName: string | null }>;
  createdAt: string;
  updatedAt: string;
}

export interface BackupDestinationInput {
  name?: string;
  provider?: BackupProvider;
  endpoint?: string | null;
  bucket?: string;
  prefix?: string;
  region?: string;
  forcePathStyle?: boolean;
  accessKeyId?: string;
  secretAccessKey?: string;
}

export interface BackupTarget {
  database?: string;
  paths?: string[];
}

export interface BackupPolicy {
  id: string;
  nodeId: string;
  destinationId: string;
  name: string;
  kind: BackupKind;
  target: BackupTarget;
  cron: string;
  keepLast: number | null;
  keepDays: number | null;
  encryptTo: string | null;
  enabled: boolean;
  nextRunAt: string | null;
  lastSuccessAt: string | null;
  createdAt: string;
}

export interface BackupPolicyInput {
  name?: string;
  destinationId?: string;
  kind?: BackupKind;
  target?: BackupTarget;
  cron?: string;
  keepLast?: number | null;
  keepDays?: number | null;
  encryptTo?: string | null;
  enabled?: boolean;
}

export type BackupRunStatus = "running" | "succeeded" | "failed" | "deleted";

export interface BackupRun {
  id: string;
  policyId: string;
  kind: BackupKind;
  target: BackupTarget;
  trigger: "schedule" | "manual";
  status: BackupRunStatus;
  objectKey: string;
  sizeBytes: number | null;
  sha256: string | null;
  encrypted: boolean;
  format: string | null;
  error: string | null;
  startedAt: string;
  finishedAt: string | null;
  durationMs: number | null;
}

export type RestoreStatus = "pending_approval" | "running" | "restored" | "failed" | "rejected" | "swapping" | "swapped";

export interface BackupRestore {
  id: string;
  runId: string;
  kind: BackupKind;
  status: RestoreStatus;
  requestedBy: string;
  approvedBy: string | null;
  into: string[] | null;
  error: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface BackupSupport {
  ok: boolean;
  block: { code: string; message: string; missingActions?: string[] } | null;
  minVersion: string;
}

export interface NodeBackups {
  support: BackupSupport;
  policies: BackupPolicy[];
  runs: BackupRun[];
  restores: BackupRestore[];
}

const n = (nodeId: string) => `/infra/nodes/${encodeURIComponent(nodeId)}/backups`;

export const backups = {
  destinations: {
    list: () => get<{ items: BackupDestination[] }>("/backup-destinations"),
    create: (body: BackupDestinationInput) => post<BackupDestination>("/backup-destinations", { body }),
    update: (id: string, body: BackupDestinationInput) => patch<BackupDestination>(`/backup-destinations/${id}`, { body }),
    remove: (id: string) => del<void>(`/backup-destinations/${id}`),
    test: (id: string) => post<NonNullable<BackupDestination["lastTest"]>>(`/backup-destinations/${id}/test`),
  },
  node: (nodeId: string) => get<NodeBackups>(n(nodeId)),
  createPolicy: (nodeId: string, body: BackupPolicyInput) => post<BackupPolicy>(`${n(nodeId)}/policies`, { body }),
  updatePolicy: (nodeId: string, pid: string, body: BackupPolicyInput) => patch<BackupPolicy>(`${n(nodeId)}/policies/${pid}`, { body }),
  deletePolicy: (nodeId: string, pid: string) => del<void>(`${n(nodeId)}/policies/${pid}`),
  runNow: (nodeId: string, pid: string) => post<BackupRun>(`${n(nodeId)}/policies/${pid}/run`),
  download: (nodeId: string, runId: string) =>
    get<{ url: string; expiresInSeconds: number; encrypted: boolean }>(`${n(nodeId)}/runs/${runId}/download`),
  restore: (nodeId: string, runId: string, confirm: string) => post<BackupRestore>(`${n(nodeId)}/runs/${runId}/restore`, { body: { confirm } }),
  decide: (nodeId: string, rid: string, decision: "approve" | "reject", confirm = "") =>
    post<BackupRestore>(`${n(nodeId)}/restores/${rid}/${decision}`, { body: { confirm } }),
  swap: (nodeId: string, rid: string, confirm: string) => post<BackupRestore>(`${n(nodeId)}/restores/${rid}/swap`, { body: { confirm } }),
};
