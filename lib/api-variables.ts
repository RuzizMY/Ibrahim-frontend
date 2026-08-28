// API-builder variables & environments — Postman-style variable resolution.
//
// Scopes, in resolution precedence (highest → lowest):
//   1. environment  — the active environment's values
//   2. collection   — variables scoped to a single collection
//   3. global       — workspace-wide variables
//
// Anything wrapped in {{key}} in a request URL, header, query param, body or
// auth field is substituted at send time. Values can also be *written* back
// from a response (post-response extraction, e.g. data.access_token) into any
// scope, which is how a Login request feeds {{token}} to later requests.
//
// Persistence is local (zustand `persist` → localStorage) so it works with the
// mock backend today. The matching backend contract is documented in
// API_IBRAHIM.md under "API Builder — Environments & Variables".

"use client";

import { create } from "zustand";
import { persist } from "zustand/middleware";

export type VarScope = "global" | "collection" | "environment";

export interface Variable {
  key: string;
  value: string;
  /** Masked in the UI (tokens, secrets). Still substituted normally. */
  secret?: boolean;
  enabled: boolean;
}

export interface ApiEnvironment {
  id: string;
  name: string;
  values: Variable[];
}

/** A rule to pull a value out of a response body into a variable. */
export interface ExtractRule {
  /** Variable name to write (without the {{}}). */
  varName: string;
  scope: VarScope;
  /** Dot / bracket path into the JSON body, e.g. `data.access_token`, `items[0].id`. */
  path: string;
}

interface VarState {
  globals: Variable[];
  environments: ApiEnvironment[];
  activeEnvId: string | null;
  /** Per-collection variables, keyed by collection id. */
  collectionVars: Record<string, Variable[]>;

  // ── environment management ──
  createEnvironment: (name: string) => string;
  renameEnvironment: (id: string, name: string) => void;
  deleteEnvironment: (id: string) => void;
  setActiveEnv: (id: string | null) => void;

  // ── value editing ──
  setGlobals: (vars: Variable[]) => void;
  setEnvValues: (envId: string, vars: Variable[]) => void;
  setCollectionVars: (collectionId: string, vars: Variable[]) => void;

  /** Upsert a single variable into a scope (used by post-response extraction). */
  upsertVar: (scope: VarScope, key: string, value: string, collectionId?: string) => void;
}

const emptyVar = (): Variable => ({ key: "", value: "", enabled: true });

function upsert(list: Variable[], key: string, value: string): Variable[] {
  const idx = list.findIndex((v) => v.key === key);
  if (idx === -1) return [...list, { key, value, enabled: true }];
  return list.map((v, i) => (i === idx ? { ...v, value, enabled: true } : v));
}

export const useVarStore = create<VarState>()(
  persist(
    (set, get) => ({
      globals: [],
      environments: [
        { id: "env-local", name: "Local", values: [{ key: "base_url", value: "http://localhost:3000", enabled: true }] },
        { id: "env-prod", name: "Production", values: [{ key: "base_url", value: "https://api.ibrahim.dev", enabled: true }] },
      ],
      activeEnvId: "env-local",
      collectionVars: {},

      createEnvironment: (name) => {
        const id = `env-${crypto.randomUUID().slice(0, 8)}`;
        set((s) => ({ environments: [...s.environments, { id, name, values: [] }], activeEnvId: id }));
        return id;
      },
      renameEnvironment: (id, name) =>
        set((s) => ({ environments: s.environments.map((e) => (e.id === id ? { ...e, name } : e)) })),
      deleteEnvironment: (id) =>
        set((s) => ({
          environments: s.environments.filter((e) => e.id !== id),
          activeEnvId: s.activeEnvId === id ? null : s.activeEnvId,
        })),
      setActiveEnv: (id) => set({ activeEnvId: id }),

      setGlobals: (vars) => set({ globals: vars }),
      setEnvValues: (envId, vars) =>
        set((s) => ({ environments: s.environments.map((e) => (e.id === envId ? { ...e, values: vars } : e)) })),
      setCollectionVars: (collectionId, vars) =>
        set((s) => ({ collectionVars: { ...s.collectionVars, [collectionId]: vars } })),

      upsertVar: (scope, key, value, collectionId) => {
        if (scope === "global") {
          set((s) => ({ globals: upsert(s.globals, key, value) }));
        } else if (scope === "collection" && collectionId) {
          set((s) => ({
            collectionVars: { ...s.collectionVars, [collectionId]: upsert(s.collectionVars[collectionId] ?? [], key, value) },
          }));
        } else if (scope === "environment") {
          const envId = get().activeEnvId;
          if (!envId) return;
          set((s) => ({
            environments: s.environments.map((e) => (e.id === envId ? { ...e, values: upsert(e.values, key, value) } : e)),
          }));
        }
      },
    }),
    { name: "ibrahim-api-vars" },
  ),
);

export { emptyVar };

// ─── Resolution ─────────────────────────────────────────────────────────────

/** Flatten the active scopes into a single key→value map (env > collection > global). */
export function buildVarMap(collectionId?: string): Record<string, string> {
  const { globals, environments, activeEnvId, collectionVars } = useVarStore.getState();
  const map: Record<string, string> = {};
  const apply = (vars: Variable[]) => {
    for (const v of vars) if (v.enabled && v.key) map[v.key] = v.value;
  };
  apply(globals);
  if (collectionId) apply(collectionVars[collectionId] ?? []);
  const env = environments.find((e) => e.id === activeEnvId);
  if (env) apply(env.values);
  return map;
}

/** Substitute every {{key}} in `text` from the map; unknown keys are left as-is. */
export function resolveVars(text: string, map: Record<string, string>): string {
  if (!text) return text;
  return text.replace(/\{\{\s*([\w.-]+)\s*\}\}/g, (whole, key: string) =>
    Object.prototype.hasOwnProperty.call(map, key) ? map[key] : whole,
  );
}

/** List the {{keys}} referenced in a string. */
export function referencedVars(text: string): string[] {
  const out = new Set<string>();
  for (const m of (text ?? "").matchAll(/\{\{\s*([\w.-]+)\s*\}\}/g)) out.add(m[1]);
  return [...out];
}

// ─── Response value extraction ──────────────────────────────────────────────

/** Read a value out of a parsed JSON object by dot/bracket path. */
export function getPath(obj: unknown, path: string): unknown {
  if (!path) return undefined;
  const parts = path.replace(/\[(\w+)\]/g, ".$1").split(".").filter(Boolean);
  let cur: unknown = obj;
  for (const p of parts) {
    if (cur == null) return undefined;
    if (Array.isArray(cur)) cur = cur[Number(p)];
    else if (typeof cur === "object") cur = (cur as Record<string, unknown>)[p];
    else return undefined;
  }
  return cur;
}

/** Run extraction rules against a response body string; returns applied {var,value}. */
export function applyExtractions(
  rules: ExtractRule[] | undefined,
  body: string,
  collectionId?: string,
): { varName: string; scope: VarScope; value: string }[] {
  if (!rules?.length) return [];
  let json: unknown;
  try {
    json = JSON.parse(body);
  } catch {
    return [];
  }
  const applied: { varName: string; scope: VarScope; value: string }[] = [];
  const { upsertVar } = useVarStore.getState();
  for (const rule of rules) {
    if (!rule.varName || !rule.path) continue;
    const raw = getPath(json, rule.path);
    if (raw === undefined) continue;
    const value = typeof raw === "string" ? raw : JSON.stringify(raw);
    upsertVar(rule.scope, rule.varName, value, collectionId);
    applied.push({ varName: rule.varName, scope: rule.scope, value });
  }
  return applied;
}
