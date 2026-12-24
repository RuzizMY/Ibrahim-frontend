"use client";

import { Boxes, Database, Server } from "lucide-react";

import type { Status } from "@/components/ops";
import { IntegrationMark } from "@/components/settings/IntegrationMark";
import { isApiError } from "@/lib/api";
import type { DatabasePlace, ManagedDatabase } from "@/lib/api/endpoints/databases";
import type { DatabaseEngineId } from "@/lib/api/endpoints/infra";

export const errText = (err: unknown, fallback: string) => (isApiError(err) ? err.message : fallback);

/** the id IntegrationMark knows each engine by */
const MARK: Record<DatabaseEngineId, string> = {
  postgres: "postgresql",
  mysql: "mysql",
  mariadb: "mariadb",
  mongodb: "mongodb",
  redis: "redis",
  elasticsearch: "elasticsearch",
  clickhouse: "clickhouse",
};

export function EngineMark({ engine, label }: { engine: DatabaseEngineId; label: string }) {
  return <IntegrationMark id={MARK[engine]} label={label} className="size-4" fallback={<Database />} />;
}

export const DB_STATE: Record<ManagedDatabase["state"], { tone: Status; label: string }> = {
  creating: { tone: "info", label: "creating" },
  starting: { tone: "info", label: "starting" },
  running: { tone: "ok", label: "running" },
  unhealthy: { tone: "warn", label: "unhealthy" },
  stopped: { tone: "neutral", label: "stopped" },
  failed: { tone: "error", label: "failed" },
  missing: { tone: "error", label: "missing" },
  unknown: { tone: "neutral", label: "unknown" },
};

export const DB_NAME_RE = /^[a-z][a-z0-9-]{0,27}$/;

/** "web-1" or "prod / shop" — where a database runs, in the fewest words */
export const placeName = (p: DatabasePlace): string => (p.kind === "node" ? p.nodeName : `${p.clusterName} / ${p.namespace}`);
/** the noun for the thing it runs on, for sentences */
export const placeNoun = (p: DatabasePlace): string => (p.kind === "node" ? "server" : "cluster");
/** the page that place has of its own */
export const placeHref = (p: DatabasePlace): string =>
  p.kind === "node" ? `/infrastructure/nodes/${p.nodeId}/databases` : `/kubernetes/clusters/${p.clusterId}`;

export function PlaceIcon({ place, className = "size-3.5" }: { place: Pick<DatabasePlace, "kind">; className?: string }) {
  return place.kind === "node" ? <Server className={className} aria-hidden /> : <Boxes className={className} aria-hidden />;
}
