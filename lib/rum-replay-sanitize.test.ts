import { describe, expect, it } from "vitest";
import { cleanAttr, reduceUrl, sanitizeEvent } from "../sdk/rum/replay-sanitize.js";

/**
 * docs/ANALYTICS.md R4 §7.6 — the attribute pass rrweb does not do. The real-browser check
 * (a recorded fixture page, nothing readable) is `lib/rum-replay-exit.test.ts`.
 */

describe("replay sanitizer", () => {
  it("cuts URLs to origin + path and drops script URLs", () => {
    expect(reduceUrl("https://shop.test/reset?token=abc#x")).toBe("https://shop.test/reset");
    expect(reduceUrl("/a/b?c=d")).toBe("/a/b");
    expect(reduceUrl("javascript:alert(1)")).toBe("");
    expect(reduceUrl("data:image/png;base64,AAAA")).toBe("");
  });

  it("keeps layout attributes, masks the rest, drops handlers and values", () => {
    expect(cleanAttr("class", "btn primary", false)).toBe("btn primary");
    expect(cleanAttr("title", "Alice Smith", false)).toBe("***** *****");
    expect(cleanAttr("placeholder", "Card number", false)).toBe("**** ******");
    expect(cleanAttr("data-email", "a@b.co", false)).toBe("******");
    expect(cleanAttr("onerror", "alert(1)", false)).toBeUndefined();
    expect(cleanAttr("ONCLICK", "x()", true)).toBeUndefined();
    expect(cleanAttr("value", "4111 1111", true)).toBeUndefined();
    expect(cleanAttr("srcset", "a.png 1x", false)).toBeUndefined();
    // an unmasked region keeps its words — never its handlers
    expect(cleanAttr("title", "Alice", true)).toBe("Alice");
  });

  it("walks a full snapshot: attributes, comments, script bodies", () => {
    const ev = {
      type: 2,
      timestamp: 1,
      data: {
        node: {
          type: 0,
          id: 1,
          childNodes: [
            {
              type: 2,
              id: 2,
              tagName: "img",
              attributes: { src: "https://cdn.test/u/42.png?sig=s", alt: "Alice", onerror: "steal()" },
              childNodes: [],
            },
            { type: 5, id: 3, textContent: "user=alice" },
            { type: 2, id: 4, tagName: "script", attributes: {}, childNodes: [{ type: 3, id: 5, textContent: "x" }] },
          ],
        },
      },
    };
    const out = sanitizeEvent(ev, () => false) as any;
    const [img, comment, script] = out.data.node.childNodes;
    expect(img.attributes).toEqual({ src: "https://cdn.test/u/42.png", alt: "*****" });
    expect(comment.textContent).toBe("");
    expect(script.childNodes).toEqual([]);
  });

  it("cleans mutation attributes and added nodes, and never reports a ticked box", () => {
    const mut = sanitizeEvent(
      {
        type: 3,
        timestamp: 2,
        data: {
          source: 0,
          adds: [{ parentId: 1, nextId: null, node: { type: 2, id: 9, tagName: "a", attributes: { href: "/r?t=1", "aria-label": "Bob" }, childNodes: [] } }],
          attributes: [{ id: 9, attributes: { title: "Bob", onload: "x()", style: { color: "red" } } }],
          texts: [],
          removes: [],
        },
      },
      () => false,
    ) as any;
    expect(mut.data.adds[0].node.attributes).toEqual({ href: "/r", "aria-label": "***" });
    expect(mut.data.attributes[0].attributes).toEqual({ title: "***", style: { color: "red" } });

    const input = sanitizeEvent({ type: 3, timestamp: 3, data: { source: 5, id: 4, text: "*", isChecked: true } }) as any;
    expect(input.data.isChecked).toBe(false);
  });

  it("reduces the Meta href and drops event kinds the recorder never sends", () => {
    expect((sanitizeEvent({ type: 4, timestamp: 1, data: { href: "https://a.test/p?q=1", width: 1, height: 1 } }) as any).data.href).toBe(
      "https://a.test/p",
    );
    expect(sanitizeEvent({ type: 5, timestamp: 1, data: { tag: "x", payload: {} } })).toBeNull();
    expect(sanitizeEvent({ type: 6, timestamp: 1, data: {} })).toBeNull();
  });
});
