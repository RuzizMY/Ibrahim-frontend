// Payload endpoint backing the topbar connectivity widget.
//
// GET  /net-check?bytes=N  → N bytes of incompressible random data (download test)
// HEAD /net-check          → empty 200 (latency probe)
//
// Bytes are random, not zero-filled: a zero buffer compresses to ~nothing over
// the wire and would report a fantasy throughput number.

export const dynamic = "force-dynamic";

const DEFAULT_BYTES = 1_000_000; // 1 MB
const MAX_BYTES = 8_000_000;
const CHUNK = 65_536; // crypto.getRandomValues() per-call ceiling

const NO_STORE = {
  "Cache-Control": "no-store, no-cache, must-revalidate, max-age=0",
  "Content-Encoding": "identity",
} as const;

function randomBytes(size: number): Uint8Array {
  const buf = new Uint8Array(size);
  for (let offset = 0; offset < size; offset += CHUNK) {
    crypto.getRandomValues(buf.subarray(offset, Math.min(offset + CHUNK, size)));
  }
  return buf;
}

export async function GET(request: Request) {
  const requested = Number(new URL(request.url).searchParams.get("bytes"));
  const size = Number.isFinite(requested) && requested > 0
    ? Math.min(Math.floor(requested), MAX_BYTES)
    : DEFAULT_BYTES;

  return new Response(randomBytes(size) as unknown as BodyInit, {
    headers: {
      ...NO_STORE,
      "Content-Type": "application/octet-stream",
      "Content-Length": String(size),
    },
  });
}

export async function HEAD() {
  return new Response(null, { status: 200, headers: NO_STORE });
}
