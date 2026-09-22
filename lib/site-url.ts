import { headers } from "next/headers";

const FALLBACK = "http://localhost:3003";

/**
 * Where this frontend is being served, resolved per REQUEST rather than per build.
 *
 * `NEXT_PUBLIC_SITE_URL` is inlined by `next build`, so one build can only ever claim
 * one origin — which is wrong the moment the same image answers on two domains. The
 * host the browser actually asked for is in the request, so read it there and treat
 * the env var as an override for the cases where the request cannot be trusted
 * (a proxy that rewrites Host, or a build that must hard-pin a canonical domain).
 *
 * Order: NEXT_PUBLIC_SITE_URL → x-forwarded-host / host → localhost.
 */
export async function resolveSiteUrl(): Promise<string> {
  const pinned = process.env.NEXT_PUBLIC_SITE_URL?.trim();
  if (pinned) return normalize(pinned);

  try {
    const h = await headers();
    // A chain of proxies appends, so the first entry is the client-facing one.
    const host = first(h.get("x-forwarded-host")) ?? first(h.get("host"));
    if (!host) return FALLBACK;
    const proto = first(h.get("x-forwarded-proto")) ?? (isLocal(host) ? "http" : "https");
    return normalize(`${proto}://${host}`);
  } catch {
    // Called outside a request scope (build-time prerender) — nothing to read.
    return FALLBACK;
  }
}

function first(value: string | null): string | undefined {
  const v = value?.split(",")[0]?.trim();
  return v || undefined;
}

function isLocal(host: string): boolean {
  const name = host.split(":")[0];
  return name === "localhost" || name === "127.0.0.1" || name === "[::1]";
}

function normalize(origin: string): string {
  const withScheme = /^https?:\/\//i.test(origin) ? origin : `https://${origin}`;
  try {
    return new URL(withScheme).origin;
  } catch {
    return FALLBACK;
  }
}
