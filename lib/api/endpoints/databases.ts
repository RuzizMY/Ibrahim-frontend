// One-click databases as their own thing: one list over every place one runs — a server
// (a Docker container, agent-go/database.go) or a Kubernetes cluster (a StatefulSet with
// its own disk) — and "attach", which hands a database's address to an application.
//
// Creating and operating a database stays on its place's own routes, so each keeps its
// module gate and permission rule; `place` on every item says which routes those are.
import { get, post } from "../client";
import type { DatabaseCredentials, DatabaseEngine, DatabaseInput, HostDatabase } from "./infra";
import { infra } from "./infra";

export type DatabasePlace =
  | { kind: "node"; nodeId: string; nodeName: string }
  | { kind: "cluster"; clusterId: string; clusterName: string; namespace: string };

export interface ManagedDatabase extends Omit<HostDatabase, "nodeId"> {
  nodeId: string | null;
  place: DatabasePlace;
  /** the disk asked for — Kubernetes only */
  storageGb: number | null;
  /** the name apps in the cluster use — Kubernetes only */
  address: string | null;
  /** why it is not running yet, when the cluster said so */
  detail: string | null;
}

export interface ManagedEngine extends DatabaseEngine {
  defaultStorageGb: number;
  /** the setting name an app usually reads this engine from */
  defaultEnvKey: string;
}

export interface DatabaseHostPlace {
  nodeId: string;
  name: string;
  supported: boolean;
  block: { code: string; message: string; missingActions?: string[] } | null;
}

export interface DatabasesOverview {
  /** a half the reader may not see is left out of everything below */
  allowed: { hosts: boolean; clusters: boolean };
  engines: ManagedEngine[];
  places: {
    hosts: DatabaseHostPlace[];
    clusters: { clusterId: string; name: string; status: string }[];
  };
  items: ManagedDatabase[];
}

export interface ClusterDatabaseOptions {
  reachable: boolean;
  error: string | null;
  namespaces: string[];
  storageClasses: { name: string; isDefault: boolean }[];
  defaultStorageClass: string | null;
}

export interface ClusterDatabaseInput {
  name: string;
  engine: DatabaseInput["engine"];
  namespace: string;
  version?: string;
  memoryMb?: number;
  storageGb?: number;
  storageClass?: string;
}

export interface ManagedDatabaseCredentials extends Omit<DatabaseCredentials, "connections"> {
  connections: { from: string; title: string; detail: string; urls: { label: string; url: string }[] }[];
}

export interface AttachInput {
  applicationId: string;
  environmentId: string;
  key?: string;
  dryRun?: boolean;
  overwrite?: boolean;
  confirmEnvironment?: string;
}

export interface AttachResult {
  attached: boolean;
  reachable: boolean;
  /** why this environment cannot reach the database, in a sentence */
  reason: string | null;
  host: string | null;
  port: number | null;
  note: string | null;
  key: string;
  /** the environment already has a setting of this name */
  exists: boolean;
  environment: { id: string; name: string; slot: string };
  pendingRestart?: boolean;
}

type Logs = { lines: string[]; state: string | null; health: string | null; detail?: string | null };
/** what a retry or a start/stop answers with, wherever the database runs */
export type DatabaseOutcome = Pick<ManagedDatabase, "state" | "lastError">;
type Removed = { deleted: boolean; removedOnHost: boolean; detail: string[] };

const cluster = (id: string) => `/k8s/clusters/${id}/databases`;

export const managedDatabases = {
  list: () => get<DatabasesOverview>("/databases"),
  attach: (dbId: string, body: AttachInput) => post<AttachResult>(`/databases/${dbId}/attach`, { body }),
  clusterOptions: (clusterId: string) => get<ClusterDatabaseOptions>(`${cluster(clusterId)}/options`),
  createInCluster: (clusterId: string, body: ClusterDatabaseInput) => post<ManagedDatabase>(cluster(clusterId), { body }),

  // one database, wherever it runs — `place` picks the routes
  retry: (db: ManagedDatabase): Promise<DatabaseOutcome> =>
    db.place.kind === "node" ? infra.databases.retry(db.place.nodeId, db.id) : post<ManagedDatabase>(`${cluster(db.place.clusterId)}/${db.id}/retry`),
  credentials: (db: ManagedDatabase): Promise<ManagedDatabaseCredentials> =>
    db.place.kind === "node"
      ? infra.databases.credentials(db.place.nodeId, db.id)
      : get<ManagedDatabaseCredentials>(`${cluster(db.place.clusterId)}/${db.id}/credentials`),
  control: (db: ManagedDatabase, op: "start" | "stop" | "restart"): Promise<DatabaseOutcome> =>
    db.place.kind === "node"
      ? infra.databases.control(db.place.nodeId, db.id, op)
      : post<ManagedDatabase>(`${cluster(db.place.clusterId)}/${db.id}/control`, { body: { op } }),
  logs: (db: ManagedDatabase, tail = 200): Promise<Logs> =>
    db.place.kind === "node"
      ? infra.databases.logs(db.place.nodeId, db.id, tail)
      : get<Logs>(`${cluster(db.place.clusterId)}/${db.id}/logs`, { query: { tail } }),
  remove: (db: ManagedDatabase, body: { confirm: string; forget?: boolean }): Promise<Removed> =>
    db.place.kind === "node"
      ? infra.databases.remove(db.place.nodeId, db.id, body)
      : post<Removed>(`${cluster(db.place.clusterId)}/${db.id}/delete`, { body }),
};
