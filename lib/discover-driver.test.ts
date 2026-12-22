import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * PLAN_7 T2 — the acceptance test for the `DiscoverView` driver refactor (D7).
 *
 * The risk in that refactor is not that the new telemetry driver is wrong; it is
 * that the *existing* Elasticsearch behaviour quietly changes on the way out of
 * the component. So the ES cases below pin the exact request bodies the shipped
 * `/elasticsearch/discover` used to build inline: same compiled query, same sort
 * fallback, same time-range shape, same "no time field means no histogram".
 */

const esSearch = vi.fn();
const esHistogram = vi.fn();
const esFields = vi.fn();
const logSearch = vi.fn();
const logHistogram = vi.fn();
const logFields = vi.fn();

vi.mock("@/lib/api", () => ({
  api: {
    query: {
      es: {
        search: (...args: unknown[]) => esSearch(...args),
        histogram: (...args: unknown[]) => esHistogram(...args),
        fields: (...args: unknown[]) => esFields(...args),
      },
    },
    telemetry: {
      logs: {
        search: (...args: unknown[]) => logSearch(...args),
        histogram: (...args: unknown[]) => logHistogram(...args),
        fields: (...args: unknown[]) => logFields(...args),
      },
    },
  },
}));

const { esDiscoverDriver, telemetryDiscoverDriver } = await import("./discover-driver");
const { newFilter, newSort } = await import("./query-filter");

const emptyEs = { hits: { hits: [], total: { value: 0 } } };

beforeEach(() => {
  vi.clearAllMocks();
  esSearch.mockResolvedValue(emptyEs);
  esHistogram.mockResolvedValue({ items: [] });
  esFields.mockResolvedValue({ items: ["@timestamp", "level", "message"] });
  logSearch.mockResolvedValue({ items: [], total: 0, took: 1 });
  logHistogram.mockResolvedValue({ items: [] });
  logFields.mockResolvedValue({ items: [{ name: "@timestamp", type: "date" }] });
});

const query = (over: Partial<Parameters<ReturnType<typeof esDiscoverDriver>["search"]>[0]> = {}) => ({
  text: "",
  filters: [],
  sorts: [],
  from: null,
  ...over,
});

describe("elasticsearch driver — unchanged behaviour", () => {
  const driver = esDiscoverDriver({ sourceId: "src-1", index: "logs-*" });

  it("picks the first candidate time field present in the mapping", () => {
    expect(driver.resolveTimeField([{ name: "message" }, { name: "@timestamp" }])).toBe("@timestamp");
    expect(driver.resolveTimeField([{ name: "createdAt" }])).toBe("createdAt");
    // no candidate present → no sort, no range, no histogram (the shard-exception guard)
    expect(driver.resolveTimeField([{ name: "message" }])).toBeNull();
  });

  it("sends match_all with no text and no filters, exactly as before", async () => {
    await driver.search(query(), { offset: 0, limit: 50 }, { fields: [], timeField: "@timestamp" });
    expect(esSearch).toHaveBeenCalledWith("src-1", {
      index: "logs-*",
      // no filters → the compiler returns the text part bare, exactly as before
      query: { match_all: {} },
      from: 0,
      size: 50,
      sort: [{ "@timestamp": { order: "desc", unmapped_type: "date" } }],
      // no `from` on the range → the backend skips the range filter entirely
      timeRange: { field: "@timestamp" },
    });
  });

  it("compiles the query bar into query_string and keeps the structured filters", async () => {
    const filters = [{ ...newFilter("level", "eq"), value: "error" }];
    await driver.search(
      query({ text: "timeout", filters }),
      { offset: 100, limit: 25 },
      { fields: [{ name: "level" }], timeField: "@timestamp" },
    );
    const body = esSearch.mock.calls[0]![1] as Record<string, unknown>;
    expect(body.from).toBe(100);
    expect(JSON.stringify(body.query)).toContain("query_string");
    expect(JSON.stringify(body.query)).toContain("error");
  });

  it("lets an explicit sort win over the time-field fallback", async () => {
    await driver.search(
      query({ sorts: [{ ...newSort("level", "asc") }] }),
      { offset: 0, limit: 10 },
      { fields: [{ name: "level" }], timeField: "@timestamp" },
    );
    const body = esSearch.mock.calls[0]![1] as { sort?: unknown };
    // the filter bar's sort, not the newest-first fallback on @timestamp
    expect(JSON.stringify(body.sort)).toContain('"level"');
    expect(JSON.stringify(body.sort)).toContain('"asc"');
    expect(JSON.stringify(body.sort)).not.toContain("@timestamp");
  });

  it("passes the relative range through and skips the histogram without a time field", async () => {
    await driver.histogram(query({ from: "now-1h" }), "2m", { fields: [], timeField: "@timestamp" });
    expect(esHistogram).toHaveBeenCalledWith("src-1", {
      index: "logs-*",
      query: expect.anything(),
      interval: "2m",
      timeRange: { field: "@timestamp", from: "now-1h" },
    });

    esHistogram.mockClear();
    expect(await driver.histogram(query(), "2m", { fields: [], timeField: null })).toEqual([]);
    expect(esHistogram).not.toHaveBeenCalled();
  });

  it("keeps saved searches bound to the data-source row", () => {
    expect(driver.savedSearch).toEqual({ sourceId: "src-1", indexPattern: "logs-*" });
  });
});

describe("telemetry driver", () => {
  it("always has a time field — every telemetry document carries @timestamp by contract", () => {
    expect(telemetryDiscoverDriver().resolveTimeField([])).toBe("@timestamp");
  });

  it("sends the structured query, never Elasticsearch DSL", async () => {
    const driver = telemetryDiscoverDriver();
    await driver.search(
      query({
        text: "connection refused",
        filters: [{ ...newFilter("severity", "eq"), value: "ERROR" }],
        sorts: [{ ...newSort("@timestamp", "asc") }],
        from: "now-15m",
      }),
      { offset: 50, limit: 25 },
      { fields: [], timeField: "@timestamp" },
    );
    expect(logSearch).toHaveBeenCalledWith({
      q: "connection refused",
      filters: [{ field: "severity", op: "eq", value: "ERROR" }],
      sorts: [{ field: "@timestamp", direction: "asc" }],
      from: "now-15m",
      offset: 50,
      limit: 25,
    });
  });

  it("translates the UI-only `is` operator, which has no server-side equivalent", async () => {
    const driver = telemetryDiscoverDriver();
    await driver.search(
      query({
        filters: [
          { ...newFilter("trace_id", "is"), value: "NOT NULL" },
          { ...newFilter("appId", "is"), value: "NULL" },
          { ...newFilter("late", "is"), value: "TRUE" },
        ],
      }),
      { offset: 0, limit: 10 },
      { fields: [], timeField: "@timestamp" },
    );
    expect((logSearch.mock.calls[0]![0] as { filters: unknown }).filters).toEqual([
      { field: "trace_id", op: "exists" },
      { field: "appId", op: "missing" },
      { field: "late", op: "eq", value: "true" },
    ]);
  });

  it("pins the page's scope filters ahead of the user's own", async () => {
    const driver = telemetryDiscoverDriver({ scope: [{ field: "nodeId", op: "eq", value: "node-1" }] });
    await driver.search(
      query({ filters: [{ ...newFilter("severity", "eq"), value: "ERROR" }] }),
      { offset: 0, limit: 10 },
      { fields: [], timeField: "@timestamp" },
    );
    expect((logSearch.mock.calls[0]![0] as { filters: unknown }).filters).toEqual([
      { field: "nodeId", op: "eq", value: "node-1" },
      { field: "severity", op: "eq", value: "ERROR" },
    ]);
  });

  it("has no saved-search source — platform telemetry is not a data_sources row", () => {
    expect(telemetryDiscoverDriver().savedSearch).toBeUndefined();
  });

  it("normalises both stores onto one document shape", async () => {
    esSearch.mockResolvedValue({
      hits: { hits: [{ _id: "1", _index: "logs-2026", _source: { a: 1 } }], total: { value: 1 } },
    });
    logSearch.mockResolvedValue({ items: [{ id: "2", source: { b: 2 } }], total: 1, took: 1 });

    const es = await esDiscoverDriver({ sourceId: "s", index: "i" }).search(
      query(),
      { offset: 0, limit: 1 },
      { fields: [], timeField: null },
    );
    const telemetry = await telemetryDiscoverDriver().search(
      query(),
      { offset: 0, limit: 1 },
      { fields: [], timeField: "@timestamp" },
    );

    expect(es.docs).toEqual([{ id: "1", index: "logs-2026", source: { a: 1 } }]);
    expect(telemetry.docs).toEqual([{ id: "2", index: "", source: { b: 2 } }]);
  });
});
