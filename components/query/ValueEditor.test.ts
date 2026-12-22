import { describe, expect, it } from "vitest";

import { decodeBufferJson, encodeBufferJson, toMutateValue } from "./ValueEditor";

/**
 * A BLOB / bytea cell arrives as Buffer JSON, is edited as decoded text, and
 * goes back to the mutate route as `{ $binary: <base64> }`.
 */
describe("binary cell round trip", () => {
  it("encodes edited text back into the Buffer JSON it came as", () => {
    const text = '{"name":"Ibrahim","note":"café ✓"}';
    const encoded = encodeBufferJson(text);
    expect(decodeBufferJson(encoded)).toEqual({
      text,
      encoding: "utf-8",
      bytes: new TextEncoder().encode(text).length,
    });
  });

  it("turns Buffer JSON into a base64 $binary wire value", () => {
    const text = 'C:\\tmp "quoted" ✓';
    const wire = toMutateValue(encodeBufferJson(text)) as { $binary: string };
    const bytes = Uint8Array.from(atob(wire.$binary), (c) => c.charCodeAt(0));
    expect(new TextDecoder().decode(bytes)).toBe(text);
  });

  it("leaves every other value alone", () => {
    expect(toMutateValue("plain")).toBe("plain");
    expect(toMutateValue('{"type":"Other"}')).toBe('{"type":"Other"}');
    expect(toMutateValue(42)).toBe(42);
    expect(toMutateValue(null)).toBe(null);
  });
});
