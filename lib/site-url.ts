const FALLBACK = "http://localhost:3003";

/**
 * Where this frontend is served — the base for OpenGraph / canonical URLs.
 *
 * Read from `NEXT_PUBLIC_SITE_URL` (inlined by `next build`), never from the
 * request: reading request headers in the root layout made every route dynamic,
 * so each client navigation waited on a server round trip and nothing could be
 * prerendered or prefetched. One build therefore advertises one origin — set the
 * variable per deployment when the same app answers on several domains.
 */
export function siteUrl(): string {
  const pinned = process.env.NEXT_PUBLIC_SITE_URL?.trim();
  return pinned ? normalize(pinned) : FALLBACK;
}

function normalize(origin: string): string {
  const withScheme = /^https?:\/\//i.test(origin) ? origin : `https://${origin}`;
  try {
    return new URL(withScheme).origin;
  } catch {
    return FALLBACK;
  }
}
