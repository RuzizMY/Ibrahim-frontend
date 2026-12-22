// What to type, per kind of source.
//
// Every connection is asked in its own language — SQL in five dialects, a JSON
// find for MongoDB, a JSON search for Elasticsearch, a JSON request for an HTTP
// API — and the differences are exactly the parts nobody guesses: how "the
// first 100" or "the last 7 days" is spelled. This is that knowledge as data,
// so the dataset editor, the connector list and the SQL console all show the
// same answer, written for someone who has not written a query before.

export type QueryHelpFamily =
  | "postgresql"
  | "mysql"
  | "mssql"
  | "oracle"
  | "firebird"
  | "mongodb"
  | "elasticsearch"
  | "http";

/**
 * Where the query is being written. A dataset is a saved, read-only question
 * with the platform's own additions (variables, relative dates in JSON); the
 * console sends the statement to the database as typed.
 */
export type QueryHelpContext = "dataset" | "console";

export interface QueryExample {
  title: string;
  /** what to change to make it yours */
  note?: string;
  snippet: string;
}

export interface QueryGuide {
  family: QueryHelpFamily;
  /** the name a reader knows the system by */
  name: string;
  language: "SQL" | "JSON";
  summary: string;
  /** the pieces of a query, in the order they are written */
  parts: { term: string; meaning: string }[];
  examples: QueryExample[];
  mistakes: string[];
}

const FAMILY_OF: Record<string, QueryHelpFamily> = {
  postgresql: "postgresql",
  supabase: "postgresql",
  cockroachdb: "postgresql",
  timescaledb: "postgresql",
  mysql: "mysql",
  mariadb: "mysql",
  mssql: "mssql",
  oracle: "oracle",
  firebird: "firebird",
  sql_account: "firebird",
  mongodb: "mongodb",
  elasticsearch: "elasticsearch",
  bearer: "http",
};

export function queryHelpFamily(type: string | null | undefined): QueryHelpFamily | null {
  return type ? (FAMILY_OF[type] ?? null) : null;
}

// ── SQL ─────────────────────────────────────────────────────────────────────

interface SqlDialect {
  name: string;
  /** a whole SELECT with "at most n rows" spelled this engine's way */
  select: (columns: string, rest: string, n: number) => string;
  daysAgo: (n: number) => string;
  month: (column: string) => string;
  contains: (column: string, text: string) => string;
  limitNote: string;
}

const tail = (columns: string, rest: string, suffix: string) => `SELECT ${columns}\n${rest}\n${suffix}`;

const SQL_DIALECTS: Record<"postgresql" | "mysql" | "mssql" | "oracle" | "firebird", SqlDialect> = {
  postgresql: {
    name: "PostgreSQL",
    select: (c, r, n) => tail(c, r, `LIMIT ${n}`),
    daysAgo: (n) => `NOW() - INTERVAL '${n} days'`,
    month: (c) => `DATE_TRUNC('month', ${c})`,
    contains: (c, t) => `${c} ILIKE '%${t}%'`,
    limitNote: "LIMIT goes at the very end.",
  },
  mysql: {
    name: "MySQL",
    select: (c, r, n) => tail(c, r, `LIMIT ${n}`),
    daysAgo: (n) => `NOW() - INTERVAL ${n} DAY`,
    month: (c) => `DATE_FORMAT(${c}, '%Y-%m-01')`,
    contains: (c, t) => `LOWER(${c}) LIKE '%${t}%'`,
    limitNote: "LIMIT goes at the very end.",
  },
  mssql: {
    name: "SQL Server",
    select: (c, r, n) => `SELECT TOP ${n} ${c}\n${r}`,
    daysAgo: (n) => `DATEADD(day, -${n}, GETDATE())`,
    month: (c) => `FORMAT(${c}, 'yyyy-MM')`,
    contains: (c, t) => `LOWER(${c}) LIKE '%${t}%'`,
    limitNote: "There is no LIMIT — write TOP n straight after SELECT.",
  },
  oracle: {
    name: "Oracle",
    select: (c, r, n) => tail(c, r, `FETCH FIRST ${n} ROWS ONLY`),
    daysAgo: (n) => `SYSDATE - ${n}`,
    month: (c) => `TRUNC(${c}, 'MM')`,
    contains: (c, t) => `LOWER(${c}) LIKE '%${t}%'`,
    limitNote: "There is no LIMIT — end with FETCH FIRST n ROWS ONLY.",
  },
  firebird: {
    name: "Firebird",
    select: (c, r, n) => `SELECT FIRST ${n} ${c}\n${r}`,
    daysAgo: (n) => `DATEADD(-${n} DAY TO CURRENT_TIMESTAMP)`,
    month: (c) => `EXTRACT(YEAR FROM ${c}) || '-' || EXTRACT(MONTH FROM ${c})`,
    contains: (c, t) => `LOWER(${c}) LIKE '%${t}%'`,
    limitNote: "There is no LIMIT — write FIRST n straight after SELECT.",
  },
};

function sqlGuide(family: keyof typeof SQL_DIALECTS, context: QueryHelpContext): QueryGuide {
  const d = SQL_DIALECTS[family];
  const examples: QueryExample[] = [
    {
      title: "Look at a table",
      note: "Replace orders with your table. Always start here to see what columns exist.",
      snippet: d.select("*", "FROM orders", 100),
    },
    {
      title: "Only some columns",
      note: "List the columns you want, separated by commas.",
      snippet: d.select("id, customer_name, total, created_at", "FROM orders", 100),
    },
    {
      title: "Only rows that match",
      note: "Text goes in single quotes. Numbers do not.",
      snippet: d.select("*", "FROM orders\nWHERE status = 'paid'\n  AND total > 100", 100),
    },
    {
      title: "Text that contains a word",
      note: "% means “anything here”.",
      snippet: d.select("*", `FROM customers\nWHERE ${d.contains("name", "ali")}`, 100),
    },
    {
      title: "The last 7 days",
      note: "Change 7 to any number of days.",
      snippet: d.select("*", `FROM orders\nWHERE created_at >= ${d.daysAgo(7)}\nORDER BY created_at DESC`, 500),
    },
    {
      title: "Count per group",
      note: "One row per status, with how many orders each has.",
      snippet: "SELECT status, COUNT(*) AS orders\nFROM orders\nGROUP BY status\nORDER BY orders DESC",
    },
    {
      title: "Total and average per group — top 10",
      note: "SUM adds up, AVG averages. The sort puts the biggest first.",
      snippet: d.select(
        "branch, SUM(total) AS revenue, AVG(total) AS average_order",
        "FROM orders\nGROUP BY branch\nORDER BY revenue DESC",
        10,
      ),
    },
    {
      title: "Per month",
      note: "Turns every date into its month, then counts.",
      snippet: `SELECT ${d.month("created_at")} AS month, COUNT(*) AS orders\nFROM orders\nGROUP BY ${d.month("created_at")}\nORDER BY 1`,
    },
    {
      title: "Combine two tables",
      note: "o and c are short names for the tables. ON says which columns match.",
      snippet: d.select(
        "o.id, o.total, c.name AS customer",
        "FROM orders o\nJOIN customers c ON c.id = o.customer_id",
        100,
      ),
    },
    {
      title: "In one table but missing from another",
      note: "Orders from the last 50 days with no row in shipments.",
      snippet: `SELECT o.*\nFROM orders o\nWHERE o.created_at >= ${d.daysAgo(50)}\n  AND NOT EXISTS (\n    SELECT 1 FROM shipments s WHERE s.order_id = o.id\n  )`,
    },
  ];
  if (context === "dataset") {
    examples.push({
      title: "A value chosen later (variable)",
      note: "$status is filled in when the dataset runs — from a dashboard filter, for example.",
      snippet: "SELECT *\nFROM orders\nWHERE status = $status",
    });
  }
  return {
    family,
    name: d.name,
    language: "SQL",
    summary:
      "A SQL query reads like a sentence: which columns, from which table, which rows, in what order. Only the SELECT and FROM lines are required.",
    parts: [
      { term: "SELECT", meaning: "Which columns to show. * means all of them." },
      { term: "FROM", meaning: "Which table to read." },
      { term: "WHERE", meaning: "Which rows to keep. Join conditions with AND / OR." },
      { term: "GROUP BY", meaning: "Collapse rows into one per value, to count or total them." },
      { term: "ORDER BY", meaning: "Sort. Add DESC for biggest or newest first." },
      { term: "Row limit", meaning: d.limitNote },
    ],
    examples,
    mistakes: [
      "Text needs single quotes: status = 'paid', not status = paid and not \"paid\".",
      "Every column in SELECT that is not inside COUNT/SUM/AVG must also be in GROUP BY.",
      "Compare with nothing using IS NULL, never = NULL.",
      d.limitNote,
      ...(context === "dataset"
        ? [
            "A dataset only reads: a query that starts with anything but SELECT (or WITH) is refused.",
            "No semicolon-separated second statement — one dataset is one query.",
          ]
        : ["Select part of the editor to run only that statement."]),
    ],
  };
}

// ── JSON sources ────────────────────────────────────────────────────────────

const json = (value: unknown) => JSON.stringify(value, null, 2);

function mongoGuide(): QueryGuide {
  return {
    family: "mongodb",
    name: "MongoDB",
    language: "JSON",
    summary:
      "A MongoDB query is one JSON object: which collection, and optionally which documents (filter), which fields (projection), what order (sort) and how many (limit).",
    parts: [
      { term: "collection", meaning: "Required. The collection to read, as text." },
      { term: "filter", meaning: "Which documents to keep. Leave it out for all of them." },
      { term: "projection", meaning: "Which fields to return: 1 to include, 0 to leave out." },
      { term: "sort", meaning: "Field and direction: 1 oldest/smallest first, -1 newest/biggest first." },
      { term: "limit", meaning: "At most this many documents." },
      { term: "pipeline", meaning: "Instead of the four above: a list of aggregation steps, for counting and grouping." },
    ],
    examples: [
      {
        title: "Look at a collection",
        note: "Replace orders with your collection. Newest first.",
        snippet: json({ collection: "orders", sort: { createdAt: -1 }, limit: 100 }),
      },
      {
        title: "Only documents that match",
        note: "Field on the left, the value it must equal on the right.",
        snippet: json({ collection: "orders", filter: { status: "paid" } }),
      },
      {
        title: "The last 3 days",
        note: 'Dates must be written as { "$date": … }. "now-3d" means three days ago; h, d, w, M and y work.',
        snippet: json({
          collection: "orders",
          filter: { createdAt: { $gte: { $date: "now-3d" } } },
          sort: { createdAt: -1 },
        }),
      },
      {
        title: "Between two dates",
        snippet: json({
          collection: "orders",
          filter: { createdAt: { $gte: { $date: "2026-01-01T00:00:00Z" }, $lt: { $date: "2026-02-01T00:00:00Z" } } },
        }),
      },
      {
        title: "One of several values, and a number range",
        note: "$in = any of these. $gt / $gte / $lt / $lte = greater / less than.",
        snippet: json({ collection: "orders", filter: { status: { $in: ["paid", "shipped"] }, total: { $gt: 100 } } }),
      },
      {
        title: "Text that contains a word",
        note: '"i" makes it ignore upper and lower case.',
        snippet: json({ collection: "customers", filter: { name: { $regex: "ali", $options: "i" } } }),
      },
      {
        title: "Only some fields",
        snippet: json({ collection: "orders", projection: { status: 1, total: 1, createdAt: 1 }, limit: 100 }),
      },
      {
        title: "One document by its id",
        note: 'An id must be written as { "$oid": … } with its 24 characters.',
        snippet: json({ collection: "orders", filter: { _id: { $oid: "65f1c2a4b7e9d3a1c0f4e812" } } }),
      },
      {
        title: "Count per group",
        note: "A pipeline replaces filter/projection/sort — put them inside as $match / $project / $sort.",
        snippet: json({
          collection: "orders",
          pipeline: [
            { $match: { createdAt: { $gte: { $date: "now-30d" } } } },
            { $group: { _id: "$status", orders: { $sum: 1 }, revenue: { $sum: "$total" } } },
            { $sort: { orders: -1 } },
          ],
        }),
      },
      {
        title: "A value chosen later (variable)",
        note: 'A value that is exactly "$name" is filled in when the dataset runs.',
        snippet: json({ collection: "orders", filter: { status: "$status" } }),
      },
    ],
    mistakes: [
      "Everything is in double quotes — field names too. Single quotes are not valid JSON.",
      'A date written as plain text ("2026-01-01") is compared as text and matches nothing. Wrap it: { "$date": "2026-01-01T00:00:00Z" }.',
      "If a date filter returns nothing, the field may be stored as text in the database rather than as a date.",
      "No comma after the last item in a list or object.",
      "With a pipeline, do not also send filter, projection or sort — the query is refused.",
    ],
  };
}

function esGuide(): QueryGuide {
  return {
    family: "elasticsearch",
    name: "Elasticsearch",
    language: "JSON",
    summary:
      "An Elasticsearch query is one JSON object: which index, and optionally a query (which documents), a size (how many) and a sort. Each matching document becomes one row.",
    parts: [
      { term: "index", meaning: "Required. The index or pattern to search — logs-* matches every index starting with logs-." },
      { term: "query", meaning: "Which documents to keep. Leave it out for all of them." },
      { term: "size", meaning: "At most this many documents." },
      { term: "sort", meaning: "A list of fields with asc or desc." },
    ],
    examples: [
      {
        title: "Look at an index",
        note: "Replace logs-app-* with your index. Newest first.",
        snippet: json({ index: "logs-app-*", size: 100, sort: [{ "@timestamp": "desc" }] }),
      },
      {
        title: "Text search",
        note: "match finds the words anywhere in the field.",
        snippet: json({ index: "logs-app-*", size: 100, query: { match: { message: "payment failed" } } }),
      },
      {
        title: "Exact value",
        note: "term matches the whole value exactly — use it for statuses, ids and codes.",
        snippet: json({ index: "logs-app-*", size: 100, query: { term: { level: "error" } } }),
      },
      {
        title: "The last 7 days",
        note: '"now-7d" is understood by Elasticsearch itself. m, h, d, w, M and y work.',
        snippet: json({ index: "logs-app-*", size: 500, query: { range: { "@timestamp": { gte: "now-7d" } } } }),
      },
      {
        title: "Several conditions at once",
        note: "Everything under filter must be true. must_not removes matches.",
        snippet: json({
          index: "logs-app-*",
          size: 500,
          query: {
            bool: {
              filter: [{ term: { level: "error" } }, { range: { "@timestamp": { gte: "now-24h" } } }],
              must_not: [{ term: { service: "healthcheck" } }],
            },
          },
        }),
      },
      {
        title: "One of several values",
        snippet: json({ index: "logs-app-*", size: 500, query: { terms: { level: ["error", "warn"] } } }),
      },
      {
        title: "A value chosen later (variable)",
        note: 'A value that is exactly "$name" is filled in when the dataset runs.',
        snippet: json({ index: "logs-app-*", size: 500, query: { term: { service: "$service" } } }),
      },
    ],
    mistakes: [
      'The "index" must be there and must be text — without it the query is refused.',
      "Everything is in double quotes — field names too.",
      "term on a long text field usually finds nothing; use match for sentences, term for exact codes.",
      "Aggregations (aggs) do not come back as rows here. Read the documents, then count and total them with the dataset's fields.",
      "No comma after the last item in a list or object.",
    ],
  };
}

function httpGuide(): QueryGuide {
  return {
    family: "http",
    name: "HTTP API",
    language: "JSON",
    summary:
      "An API query is one JSON object describing a request to the connection's address. The connection adds its own token; you say which path to call and where the list of rows sits in the answer.",
    parts: [
      { term: "path", meaning: "The part of the address after the connection's base URL, starting with /." },
      { term: "method", meaning: "GET (the default) or POST. Nothing that changes data." },
      { term: "query", meaning: "The ?key=value parts of the address, as an object." },
      { term: "body", meaning: "What to send with a POST." },
      { term: "rowsPath", meaning: "Where the list is inside the answer, with dots: data.items. Leave it out when the answer is the list." },
    ],
    examples: [
      {
        title: "Read a list",
        note: "The answer is itself a list of records.",
        snippet: json({ path: "/v1/orders" }),
      },
      {
        title: "The list is inside the answer",
        note: 'For an answer like { "data": { "items": [ … ] } }.',
        snippet: json({ path: "/v1/orders", rowsPath: "data.items" }),
      },
      {
        title: "With address parameters",
        note: "Becomes /v1/orders?status=paid&limit=200.",
        snippet: json({ path: "/v1/orders", query: { status: "paid", limit: 200 }, rowsPath: "data" }),
      },
      {
        title: "A search sent as POST",
        snippet: json({
          method: "POST",
          path: "/v1/orders/search",
          body: { status: ["paid", "shipped"], from: "2026-01-01" },
          rowsPath: "results",
        }),
      },
      {
        title: "A value chosen later (variable)",
        note: 'A value that is exactly "$name" is filled in when the dataset runs.',
        snippet: json({ path: "/v1/orders", query: { status: "$status" }, rowsPath: "data" }),
      },
    ],
    mistakes: [
      "Do not put the full address in path — only the part after the connection's base URL.",
      "Do not add the token or an Authorization header; the connection attaches it.",
      "If the result is refused as “not a list”, rowsPath is pointing at the wrong place in the answer.",
      "Only GET and POST are allowed.",
    ],
  };
}

export function queryGuide(type: string | null | undefined, context: QueryHelpContext): QueryGuide | null {
  const family = queryHelpFamily(type);
  if (!family) return null;
  if (family === "mongodb") return mongoGuide();
  if (family === "elasticsearch") return esGuide();
  if (family === "http") return httpGuide();
  return sqlGuide(family, context);
}
