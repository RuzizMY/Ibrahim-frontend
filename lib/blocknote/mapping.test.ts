import { describe, expect, it } from "vitest";
import type { BlockRow, DocBlock } from "@/lib/api";
import { applyRebalance, diffSnapshot } from "./diff";
import { buildTree, extractText, flatten, hashBlock, rowsFromSnapshot, snapshotFromRows } from "./mapping";
import { knownInlineTypes } from "./schema";

/**
 * The document ⇄ rows contract. A bug here silently corrupts a user's page, and
 * the failure would only ever surface as data loss, so these are the assertions
 * everything else in the editor rests on.
 */

const text = (t: string): unknown => [{ type: "text", text: t, styles: {} }];

function para(id: string, t: string, children: DocBlock[] = []): DocBlock {
  return { id, type: "paragraph", props: {}, content: text(t), children };
}

/** Build a document, persist it, and return the snapshot the server would hold. */
function persist(doc: DocBlock[]) {
  const snapshot = flatten(doc, new Map());
  return { snapshot, rows: rowsFromSnapshot(snapshot) };
}

describe("buildTree / flatten round trip", () => {
  it("flatten(buildTree(rows)) reproduces the rows exactly", () => {
    const doc = [
      para("a", "one", [para("a1", "nested"), para("a2", "nested two")]),
      para("b", "two"),
      para("c", "three", [para("c1", "deep", [para("c1a", "deepest")])]),
    ];
    const { rows } = persist(doc);

    const rebuilt = buildTree(rows);
    const again = rowsFromSnapshot(flatten(rebuilt, snapshotFromRows(rows)));

    expect(again).toEqual(rows);
  });

  it("a commitRef inline node round-trips with a stable hash", () => {
    // Every prop is a string with a "" default precisely so this holds. An
    // optional or numeric prop that BlockNote omits when unset would make the
    // live node and the stored row hash differently, and the autosave would then
    // emit an upsert for this block on every save, forever.
    const commit = {
      type: "commitRef",
      props: {
        projectId: "9f3a1c2e-4b7d-4a11-9c8e-2d5f60ab1234",
        sha: "a1b2c3d4e5f60718293a4b5c6d7e8f9012345678",
        shortSha: "a1b2c3d",
        repo: "acme/web",
        branch: "main",
        message: "fix: guard the null cart total",
        author: "Rin",
        date: "2026-08-01T09:15:00.000Z",
        url: "https://github.test/acme/web/commit/a1b2c3d",
        runStatus: "ready",
        appName: "Shop",
      },
    };
    const doc: DocBlock[] = [
      {
        id: "p",
        type: "paragraph",
        props: {},
        content: [{ type: "text", text: "shipped in ", styles: {} }, commit],
        children: [],
      },
    ];
    const { snapshot, rows } = persist(doc);
    // the jsonb round trip: undefined dropped, key order not guaranteed
    const persisted = JSON.parse(JSON.stringify(rows)) as BlockRow[];

    const rebuilt = buildTree(persisted, undefined, knownInlineTypes);
    const next = flatten(rebuilt, snapshotFromRows(persisted));
    expect(diffSnapshot(snapshot, next).upserts).toHaveLength(0);
    expect(diffSnapshot(snapshotFromRows(persisted), next).upserts).toHaveLength(0);
  });

  it("extractText reads a commitRef's short sha and subject", () => {
    // must stay byte-identical to the backend's extractText, or page search and
    // plain_text silently disagree with what the editor shows
    expect(
      extractText([
        { type: "text", text: "shipped in ", styles: {} },
        { type: "commitRef", props: { shortSha: "a1b2c3d", message: "fix: null guard" }, content: undefined },
      ]),
    ).toBe("shipped in a1b2c3d fix: null guard");
  });

  it("downgrades an inline node this bundle cannot render instead of throwing", () => {
    const rows: BlockRow[] = [
      {
        id: "p",
        parentId: null,
        type: "paragraph",
        props: {},
        content: [{ type: "somethingFromTheFuture", props: { shortSha: "beef123" } }],
        position: "a0",
      },
    ];
    const tree = buildTree(rows, undefined, knownInlineTypes);
    expect(JSON.stringify(tree)).not.toContain("somethingFromTheFuture");
    expect(JSON.stringify(tree)).toContain("beef123");
  });

  it("never stores children inside a block's content", () => {
    const { rows } = persist([para("p", "parent", [para("kid", "child")])]);
    const parent = rows.find((r) => r.id === "p")!;
    expect(JSON.stringify(parent.content)).not.toContain("kid");
    expect(rows.find((r) => r.id === "kid")!.parentId).toBe("p");
  });

  it("re-attaches orphans at top level rather than dropping them", () => {
    const rows: BlockRow[] = [
      { id: "keep", parentId: null, type: "paragraph", props: {}, content: text("keep"), position: "a0" },
      { id: "lost", parentId: "vanished", type: "paragraph", props: {}, content: text("lost"), position: "a0" },
    ];
    expect(buildTree(rows).map((b) => b.id).sort()).toEqual(["keep", "lost"]);
  });

  it("downgrades unknown block types to paragraphs, keeping their text", () => {
    const rows: BlockRow[] = [
      { id: "x", parentId: null, type: "liveSql", props: { q: "select 1" }, content: text("body"), position: "a0" },
    ];
    const [block] = buildTree(rows, new Set(["paragraph", "heading"]));
    expect(block!.type).toBe("paragraph");
    expect(block!.content).toEqual(text("body"));
    // without the allow-list the custom type survives untouched
    expect(buildTree(rows)[0]!.type).toBe("liveSql");
  });

  it("orders siblings by position with an id tiebreak", () => {
    const rows: BlockRow[] = [
      { id: "b", parentId: null, type: "paragraph", props: {}, content: [], position: "a1" },
      { id: "a", parentId: null, type: "paragraph", props: {}, content: [], position: "a1" },
      { id: "c", parentId: null, type: "paragraph", props: {}, content: [], position: "a0" },
    ];
    expect(buildTree(rows).map((b) => b.id)).toEqual(["c", "a", "b"]);
  });
});

describe("hashBlock", () => {
  it("ignores key order but reacts to value changes", () => {
    expect(hashBlock("p", { a: 1, b: 2 }, [])).toBe(hashBlock("p", { b: 2, a: 1 }, []));
    expect(hashBlock("p", { a: 1 }, [])).not.toBe(hashBlock("p", { a: 2 }, []));
    expect(hashBlock("p", {}, text("x"))).not.toBe(hashBlock("p", {}, text("y")));
    expect(hashBlock("p", {}, [])).not.toBe(hashBlock("heading", {}, []));
  });
});

describe("diffSnapshot", () => {
  it("a single text edit in a 500-block page is one upsert and zero moves", () => {
    const doc = Array.from({ length: 500 }, (_, i) => para(`b${i}`, `line ${i}`));
    const { snapshot } = persist(doc);

    const edited = doc.map((b) => (b.id === "b250" ? para("b250", "line 250!") : b));
    const next = flatten(edited, snapshot);
    const ops = diffSnapshot(snapshot, next);

    expect(ops.upserts).toHaveLength(1);
    expect(ops.upserts[0]!.id).toBe("b250");
    expect(ops.moves).toEqual([]);
    expect(ops.deletes).toEqual([]);
    // the edited block keeps its key — an edit is not a move
    expect(next.get("b250")!.position).toBe(snapshot.get("b250")!.position);
  });

  it("produces nothing at all when the document is untouched", () => {
    const doc = [para("a", "one", [para("a1", "child")]), para("b", "two")];
    const { snapshot } = persist(doc);
    const ops = diffSnapshot(snapshot, flatten(doc, snapshot));
    expect(ops).toEqual({ upserts: [], moves: [], deletes: [] });
  });

  it("moving one block in a 100-block page renumbers only that block", () => {
    const doc = Array.from({ length: 100 }, (_, i) => para(`b${i}`, `line ${i}`));
    const { snapshot } = persist(doc);

    // drag b3 to the front
    const moved = [doc[3]!, ...doc.filter((_, i) => i !== 3)];
    const next = flatten(moved, snapshot);
    const ops = diffSnapshot(snapshot, next);

    expect(ops.upserts).toEqual([]);
    expect(ops.deletes).toEqual([]);
    expect(ops.moves).toHaveLength(1);
    expect(ops.moves[0]!.id).toBe("b3");

    // and the resulting order is correct under plain string compare
    const order = [...next.values()].sort((x, y) => (x.position < y.position ? -1 : 1)).map((b) => b.id);
    expect(order).toEqual(moved.map((b) => b.id));
  });

  it("inserting in the middle touches only the new block", () => {
    const doc = Array.from({ length: 20 }, (_, i) => para(`b${i}`, `line ${i}`));
    const { snapshot } = persist(doc);

    const withNew = [...doc.slice(0, 10), para("new", "inserted"), ...doc.slice(10)];
    const next = flatten(withNew, snapshot);
    const ops = diffSnapshot(snapshot, next);

    expect(ops.upserts.map((u) => u.id)).toEqual(["new"]);
    expect(ops.moves).toEqual([]);
    expect(next.get("new")!.position > next.get("b9")!.position).toBe(true);
    expect(next.get("new")!.position < next.get("b10")!.position).toBe(true);
  });

  it("deleting a parent reports the whole subtree", () => {
    const doc = [para("p", "parent", [para("k1", "a"), para("k2", "b", [para("k3", "c")])]), para("keep", "keep")];
    const { snapshot } = persist(doc);

    const next = flatten([para("keep", "keep")], snapshot);
    const ops = diffSnapshot(snapshot, next);

    expect(ops.deletes.sort()).toEqual(["k1", "k2", "k3", "p"]);
    expect(ops.upserts).toEqual([]);
  });

  it("re-parenting a block re-keys it and reports it as a move", () => {
    const doc = [para("a", "a"), para("b", "b")];
    const { snapshot } = persist(doc);

    const nested = [{ ...para("a", "a"), children: [para("b", "b")] }];
    const next = flatten(nested, snapshot);
    const ops = diffSnapshot(snapshot, next);

    expect(ops.upserts).toEqual([]);
    expect(ops.moves).toEqual([{ id: "b", parentId: "a", position: next.get("b")!.position }]);
  });

  it("a block that both changed and moved appears only in upserts", () => {
    const doc = [para("a", "a"), para("b", "b"), para("c", "c")];
    const { snapshot } = persist(doc);

    const next = flatten([para("b", "edited"), para("a", "a"), para("c", "c")], snapshot);
    const ops = diffSnapshot(snapshot, next);

    expect(ops.upserts.map((u) => u.id)).toEqual(["b"]);
    expect(ops.moves.map((m) => m.id)).not.toContain("b");
  });

  it("survives a reversal without duplicate or unordered keys", () => {
    const doc = Array.from({ length: 30 }, (_, i) => para(`b${i}`, `line ${i}`));
    const { snapshot } = persist(doc);

    const reversed = [...doc].reverse();
    const next = flatten(reversed, snapshot);

    const positions = reversed.map((b) => next.get(b.id)!.position);
    expect(new Set(positions).size).toBe(positions.length);
    expect(positions.every((p, i) => i === 0 || positions[i - 1]! < p)).toBe(true);
  });
});

describe("applyRebalance", () => {
  it("folds server positions in so the next mint is based on live keys", () => {
    const doc = [para("a", "a"), para("b", "b")];
    const { snapshot } = persist(doc);

    applyRebalance(snapshot, [
      { id: "a", position: "a0" },
      { id: "b", position: "a1" },
    ]);
    expect(snapshot.get("a")!.position).toBe("a0");
    expect(snapshot.get("b")!.position).toBe("a1");

    // an insert between them now uses the server's keys, not the discarded ones
    const next = flatten([para("a", "a"), para("mid", "mid"), para("b", "b")], snapshot);
    expect(next.get("mid")!.position > "a0").toBe(true);
    expect(next.get("mid")!.position < "a1").toBe(true);
  });

  it("ignores ids that are no longer present", () => {
    const { snapshot } = persist([para("a", "a")]);
    expect(() => applyRebalance(snapshot, [{ id: "gone", position: "a5" }])).not.toThrow();
    expect(snapshot.has("gone")).toBe(false);
  });
});
