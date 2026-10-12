// Reading a SQL source's shape, and quoting an identifier from it.
//
// The introspection routes (`/data-sources/:id/sql/schemas`,
// `/data-sources/:id/sql/tables/:schema/:table`) answer a driver-shaped payload:
// postgres, mysql and the ES adapter each spell a column slightly differently,
// so every reader has to be tolerant of the spelling. That tolerance lived
// inside the chart builder; it is here because the dataset editor needs exactly
// the same reading, and two copies would drift the first time a driver renamed a
// key.

import type { ConnectorType } from "@/lib/api/types";

/**
 * The connector types that speak SQL, mapped to the dialect their statements are
 * written in — Supabase is Postgres, so it is one entry here rather than a
 * branch in every picker. Mirrors `SQL_SOURCE_DIALECTS` in the backend registry;
 * a new SQL-shaped connector goes in both and nowhere else.
 */
export const SQL_SOURCE_DIALECTS: Partial<Record<ConnectorType, "postgresql" | "mysql">> = {
  postgresql: "postgresql",
  mysql: "mysql",
  supabase: "postgresql",
  mariadb: "mysql",
  cockroachdb: "postgresql",
  timescaledb: "postgresql",
};

/**
 * Engines with a SQL of their own — SQL Server, Oracle, Firebird (and SQL
 * Account, which is Firebird). The backend runs a read-only statement against
 * them and lists their tables, but compiles nothing for them, so they are
 * queryable from Query Labs and absent from every picker that builds SQL.
 * Mirrors `READONLY_SQL_ENGINES` in the backend registry.
 */
export const READONLY_SQL_ENGINES: Partial<Record<ConnectorType, "mssql" | "oracle" | "firebird">> = {
  mssql: "mssql",
  oracle: "oracle",
  firebird: "firebird",
  sql_account: "firebird",
};

/** Can a statement be typed against it at all — a dialect source or a read-only engine? */
export function isSqlConsoleType(type: string | null | undefined): boolean {
  return isSqlSourceType(type) || (!!type && type in READONLY_SQL_ENGINES);
}

/** The ones that speak SQL — an ES dataset carries a search body, not a statement. */
export const SQL_SOURCE_TYPES = new Set<ConnectorType>(Object.keys(SQL_SOURCE_DIALECTS) as ConnectorType[]);

/** Datasets and visualizations both refuse a source they cannot query as a table. */
export const TABULAR_SOURCE_TYPES: ConnectorType[] = [...SQL_SOURCE_TYPES, "elasticsearch"];

/**
 * Connections a dataset reads as documents — a Mongo collection, a JSON API —
 * with a JSON query instead of a statement. Mirrors `DOCUMENT_SOURCE_TYPES` in
 * the backend's `datasets/documents.ts`; the analytics broker always answers
 * these, so a join onto one is never "one statement".
 */
export const DOCUMENT_SOURCE_TYPES: ConnectorType[] = ["mongodb", "bearer"];

/**
 * What a DATASET can sit on. Wider than `TABULAR_SOURCE_TYPES`, which also
 * gates the chart builder's custom-query mode — that editor writes SQL or an
 * ES body and has nothing to say to a Mongo collection yet.
 */
export const DATASET_SOURCE_TYPES: ConnectorType[] = [...TABULAR_SOURCE_TYPES, ...DOCUMENT_SOURCE_TYPES];

/** Which dialect to write for, or null when the type is not a SQL source at all. */
export function sqlDialectOf(type: string | null | undefined): "postgresql" | "mysql" | null {
  return (type && SQL_SOURCE_DIALECTS[type as ConnectorType]) || null;
}

/** Is this a source a SQL editor can be pointed at? */
export function isSqlSourceType(type: string | null | undefined): boolean {
  return sqlDialectOf(type) !== null;
}

export interface SqlReference {
  schema?: string;
  table: string;
  column: string;
}

export interface SqlColumnMeta {
  name: string;
  isPrimaryKey: boolean;
  isForeignKey: boolean;
  references?: SqlReference;
}

export interface SqlTableMeta {
  name: string;
  schema: string;
  columns: SqlColumnMeta[];
}

export interface SqlSchemaMeta {
  name: string;
  tables: SqlTableMeta[];
}

export function firstStr(...vals: unknown[]): string {
  for (const v of vals) if (typeof v === "string" && v.trim() !== "") return v;
  for (const v of vals) if (typeof v === "number" || typeof v === "boolean") return String(v);
  return "";
}

export function firstBool(...vals: unknown[]): boolean | undefined {
  for (const v of vals) {
    if (typeof v === "boolean") return v;
    if (typeof v === "number") return v !== 0;
    if (v === "YES" || v === "yes" || v === "true") return true;
    if (v === "NO" || v === "no" || v === "false") return false;
  }
  return undefined;
}

/** Doubling the closing quote is what makes a hostile table name inert. */
export function quoteIdent(name: string, sourceType?: ConnectorType): string {
  if (sourceType === "mysql") return "`" + name.replace(/`/g, "``") + "`";
  return '"' + name.replace(/"/g, '""') + '"';
}

export function sqlTableRef(schema: string, table: string, sourceType?: ConnectorType): string {
  return `${quoteIdent(schema, sourceType)}.${quoteIdent(table, sourceType)}`;
}

export function parseSqlReference(v: unknown): SqlReference | undefined {
  if (!v || typeof v !== "object") return undefined;
  const o = v as Record<string, unknown>;
  const rawTable = firstStr(o.table, o.referencedTable, o.foreignTable, o.refTable);
  const column = firstStr(o.column, o.referencedColumn, o.foreignColumn, o.refColumn);
  if (!rawTable) return undefined;
  const dot = rawTable.indexOf(".");
  const schema = firstStr(o.schema, o.referencedSchema, o.foreignSchema, o.refSchema);
  return dot > 0
    ? { schema: rawTable.slice(0, dot), table: rawTable.slice(dot + 1), column }
    : { schema: schema || undefined, table: rawTable, column };
}

export function parseSqlColumns(desc: unknown): SqlColumnMeta[] {
  let arr: unknown[] = [];
  if (Array.isArray(desc)) arr = desc;
  else if (desc && typeof desc === "object") {
    const o = desc as Record<string, unknown>;
    const c = o.columns ?? o.fields ?? o.schema ?? o.cols;
    if (Array.isArray(c)) arr = c;
  }
  return arr
    .map((it): SqlColumnMeta | null => {
      if (typeof it === "string") {
        return { name: it, isPrimaryKey: false, isForeignKey: false };
      }
      if (!it || typeof it !== "object") return null;
      const o = it as Record<string, unknown>;
      const name = firstStr(o.name, o.column, o.field, o.columnName, o.column_name);
      if (!name) return null;
      const references = parseSqlReference(o.references ?? o.ref ?? o.foreignKey);
      return {
        name,
        isPrimaryKey: firstBool(o.isPrimaryKey, o.primaryKey, o.pk, o.is_primary_key) ?? false,
        isForeignKey: (firstBool(o.isForeignKey, o.foreignKey, o.fk) ?? false) || !!references,
        references,
      };
    })
    .filter((c): c is SqlColumnMeta => c !== null);
}

export function parseSqlSchemas(items: unknown[]): SqlSchemaMeta[] {
  return items
    .map((it): SqlSchemaMeta | null => {
      if (typeof it === "string") return { name: it, tables: [] };
      if (!it || typeof it !== "object") return null;
      const o = it as Record<string, unknown>;
      const name = firstStr(o.name, o.schema, o.database);
      if (!name) return null;
      const tablesRaw = Array.isArray(o.tables) ? o.tables : [];
      const tables = tablesRaw
        .map((t): SqlTableMeta | null => {
          if (typeof t === "string") return { name: t, schema: name, columns: [] };
          if (!t || typeof t !== "object") return null;
          const to = t as Record<string, unknown>;
          const tableName = firstStr(to.name, to.table);
          if (!tableName) return null;
          return {
            name: tableName,
            schema: name,
            columns: to.columns !== undefined ? parseSqlColumns(to) : [],
          };
        })
        .filter((t): t is SqlTableMeta => t !== null);
      return { name, tables };
    })
    .filter((s): s is SqlSchemaMeta => s !== null);
}
