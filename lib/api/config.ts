// API endpoint configuration. The backend origin is injected at build time via
// NEXT_PUBLIC_IBRAHIM_API_URL; everything under /api/v1 hangs off API_BASE, while
// root-mounted routes (health, /shared/*, /x/*) use API_ORIGIN directly.

export const API_ORIGIN = (
  process.env.NEXT_PUBLIC_IBRAHIM_API_URL ?? "http://localhost:3000"
).replace(/\/+$/, "");

export const API_BASE = `${API_ORIGIN}/api/v1`;
