// docs/PLATFORM_SETTINGS.md (ibrahim-service) — deployment-wide settings (P0) and the
// build-host registry (P1). Types mirror `src/modules/platform-settings/routes.ts`.
// Every route is for a platform admin: a signed-in workspace owner (and, where the
// server sets PLATFORM_ADMIN_EMAILS, one of those people).

import { del, get, patch, post, put } from "../client";

export interface PlatformAccess {
  admin: boolean;
  /** why not, in a sentence the page can show */
  reason: string | null;
  /** break-glass: the server ignores database settings and the build-host registry */
  ignoreDb: boolean;
}

export type PlatformSettingSource = "env" | "database" | "default";

export interface PlatformSetting {
  key: string;
  group: string;
  label: string;
  description: string;
  apply: "live" | "restart";
  input: "number" | "boolean" | "text" | "select";
  options: string[] | null;
  unit: "ms" | "seconds" | "minutes" | "MB" | "CPUs" | "lines" | "runs" | "builds" | null;
  /** effective value, in env form */
  value: string;
  source: PlatformSettingSource;
  default: string;
  /** set in the server's environment — read-only here */
  pinned: boolean;
  /** a stored value that fails validation (never applied) */
  invalid: string | null;
}

export interface PlatformSettingsList {
  ignoreDb: boolean;
  loadError: string | null;
  groups: string[];
  settings: PlatformSetting[];
}

export interface PlatformSettingChange {
  id: string;
  oldValue: string | null;
  /** null = reset to the default */
  newValue: string | null;
  changedAt: string;
  changedBy: { id: string; name: string | null; email: string | null } | null;
}

export interface BuildHostCheck {
  ok: boolean;
  at: string;
  error?: string;
  serverVersion?: string;
  os?: string;
  cpus?: number;
  memoryBytes?: number;
  /** null = no network named; false = named but missing on the host */
  buildkitNetwork?: boolean | null;
  buildkitContainer?: string | null;
}

export interface BuildHost {
  id: string;
  name: string;
  dockerHost: string;
  /** the machine part of the address, never the username */
  machine: string;
  enabled: boolean;
  draining: boolean;
  maxRuns: number;
  buildSlots: number;
  buildkitAddr: string;
  buildkitNetwork: string;
  buildkitConcurrency: number | null;
  /** the key never comes back; only whether one is stored */
  sshKeySet: boolean;
  runsInUse: number;
  lastCheck: BuildHostCheck | null;
  createdAt: string;
  updatedAt: string;
}

export interface BuildHostList {
  hosts: BuildHost[];
  ignoreDb: boolean;
  /** where runs go while no registry host is enabled: the server's DOCKER_HOST */
  fallback: { machine: string; configured: boolean; inUse: boolean };
  workerConcurrency: number;
  totalRunSlots: number;
}

export interface BuildHostInput {
  name?: string;
  dockerHost?: string;
  enabled?: boolean;
  draining?: boolean;
  maxRuns?: number;
  buildSlots?: number;
  buildkitAddr?: string;
  buildkitNetwork?: string;
  buildkitConcurrency?: number | null;
  /** a string replaces the stored key; null (edit only) removes it; absent keeps it */
  sshPrivateKey?: string | null;
  sshPassphrase?: string | null;
}

export const platform = {
  access: () => get<PlatformAccess>("/platform/access"),
  settings: {
    list: () => get<PlatformSettingsList>("/platform/settings"),
    set: (key: string, value: string) => put<{ setting: PlatformSetting }>(`/platform/settings/${encodeURIComponent(key)}`, { body: { value } }),
    reset: (key: string) => del<{ setting: PlatformSetting }>(`/platform/settings/${encodeURIComponent(key)}`),
    history: (key: string) => get<{ history: PlatformSettingChange[] }>(`/platform/settings/${encodeURIComponent(key)}/history`),
  },
  buildHosts: {
    list: () => get<BuildHostList>("/platform/build-hosts"),
    create: (body: BuildHostInput) => post<{ host: BuildHost }>("/platform/build-hosts", { body }),
    update: (id: string, body: BuildHostInput) => patch<{ host: BuildHost }>(`/platform/build-hosts/${id}`, { body }),
    remove: (id: string) => del<void>(`/platform/build-hosts/${id}`),
    /** test what is in the form; with `id` and no key, the stored key is used */
    testDraft: (body: BuildHostInput & { id?: string }) => post<{ check: BuildHostCheck }>("/platform/build-hosts/test", { body }),
    test: (id: string) => post<{ check: BuildHostCheck }>(`/platform/build-hosts/${id}/test`),
  },
};
