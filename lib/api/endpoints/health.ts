// Health & ops probes (root-mounted, public — no auth, no workspace header).
import { get } from "../client";

export const health = {
  healthz: () => get<{ ok: true }>("/healthz", { rootMounted: true, workspaceId: null }),
  readyz: () =>
    get<{ ready: boolean; checks: { db: boolean; redis: boolean; queue: boolean; eventStore: boolean } }>(
      "/readyz",
      { rootMounted: true, workspaceId: null },
    ),
};
