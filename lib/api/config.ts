// API endpoint configuration. The backend origin is injected at BUILD time via
// NEXT_PUBLIC_IBRAHIM_API_URL (Next inlines NEXT_PUBLIC_* into the bundle — a value
// set only on the running container is never seen); everything under /api/v1 hangs
// off API_BASE, while root-mounted routes (health, /shared/*, /x/*) use API_ORIGIN
// directly.
//
// `||`, not `??`: a hosting platform that declares the variable but leaves it blank
// yields "", and "" is not nullish. With `??` that built an API_BASE of "/api/v1" —
// relative — so every call went to the frontend's own host and got Next's 404 page.
// A blank value is treated as unset, and the trailing-slash strip keeps
// "https://api.example.com/prefix/" and "https://api.example.com/prefix" equal.

export const API_ORIGIN = (
  process.env.NEXT_PUBLIC_IBRAHIM_API_URL?.trim() || "http://localhost:3000"
).replace(/\/+$/, "");

export const API_BASE = `${API_ORIGIN}/api/v1`;
