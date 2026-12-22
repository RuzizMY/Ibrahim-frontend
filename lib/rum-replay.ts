// docs/ANALYTICS.md R4 — turning stored replay segments back into rrweb events, in the
// reader's browser. The API never decompresses a recording; this does, and hands the events
// to the sandboxed player (`public/rum/player.html`) with postMessage.

export type ReplayEvent = { type: number; timestamp: number; data?: unknown };

const isGzip = (b: Uint8Array) => b.length > 2 && b[0] === 0x1f && b[1] === 0x8b;

export async function decodeSegment(buf: ArrayBuffer): Promise<ReplayEvent[]> {
  const bytes = new Uint8Array(buf);
  let text: string;
  if (isGzip(bytes)) {
    if (typeof DecompressionStream === "undefined") throw new Error("This browser cannot decompress recordings");
    const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream("gzip"));
    text = await new Response(stream).text();
  } else {
    text = new TextDecoder().decode(bytes);
  }
  const parsed: unknown = JSON.parse(text);
  if (!Array.isArray(parsed)) throw new Error("A segment is not a list of events");
  // only the shape the player needs: anything without a number type + timestamp is dropped
  return parsed.filter(
    (e): e is ReplayEvent =>
      !!e && typeof e === "object" && typeof (e as ReplayEvent).type === "number" && typeof (e as ReplayEvent).timestamp === "number",
  );
}

/** the stop marker the recorder writes as its last event, if any */
export function stopMarker(events: ReplayEvent[]): { at: number; reason: string } | null {
  for (let i = events.length - 1; i >= 0; i--) {
    const e = events[i]!;
    const d = e.data as { tag?: string; payload?: { reason?: string } } | undefined;
    if (e.type === 5 && d?.tag === "rum-stop") return { at: e.timestamp, reason: String(d.payload?.reason ?? "") };
  }
  return null;
}

export const STOP_REASON: Record<string, string> = {
  duration: "Recording stopped at the 30-minute limit",
  size: "Recording stopped at the per-session size limit",
  quota: "Recording stopped: the application's daily replay quota ran out",
  hidden: "Recording stopped while the tab was hidden",
};
