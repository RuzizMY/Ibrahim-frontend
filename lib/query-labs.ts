// Which connections Query Labs can be pointed at, and what each one is asked in.
//
// The engine decides the editor: a SQL source takes statements, Elasticsearch a
// request body, Mongo a find or a pipeline, and a Drive connection a sheet tab —
// there is no one query language across them, so the page switches panes rather
// than pretending there is.

import type { ConnectorType } from "@/lib/api/types";
import { isSqlConsoleType } from "@/lib/sql-introspect";

export type LabEngine = "sql" | "elasticsearch" | "mongodb" | "sheets";

export function labEngineOf(type: string | null | undefined): LabEngine | null {
  if (isSqlConsoleType(type)) return "sql";
  if (type === "elasticsearch") return "elasticsearch";
  if (type === "mongodb") return "mongodb";
  if (type === "google_drive") return "sheets";
  return null;
}

/** Picker groups, in the order they are listed. */
export const LAB_ENGINES: { engine: LabEngine; label: string }[] = [
  { engine: "sql", label: "SQL" },
  { engine: "elasticsearch", label: "Elasticsearch" },
  { engine: "mongodb", label: "MongoDB" },
  { engine: "sheets", label: "Google Sheets" },
];

/** The short tag beside a connection's name. */
export const LAB_TYPE_LABEL: Partial<Record<ConnectorType, string>> = {
  postgresql: "postgres",
  mysql: "mysql",
  supabase: "supabase",
  mariadb: "mariadb",
  cockroachdb: "cockroachdb",
  timescaledb: "timescaledb",
  mssql: "sql server",
  oracle: "oracle",
  firebird: "firebird",
  sql_account: "sql account",
  elasticsearch: "elasticsearch",
  mongodb: "mongodb",
  google_drive: "google drive",
};
