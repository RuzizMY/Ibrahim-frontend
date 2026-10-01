// KUBERNETES.md §28 CS4 — the workspace's container registry.
//
// Resolution on the server: this workspace's registry → the deployment's
// `REGISTRY_*` default → none. The password is write-only: no response carries it.
import { del, get, post, put } from "../client";

export interface RegistryView {
  source: "workspace" | "env" | "none";
  server: string;
  pathPrefix: string;
  username: string;
  hasPassword: boolean;
  /** what an app called `my-app` would be pushed as */
  imageExample: string;
}

export interface SaveRegistryInput {
  server: string;
  pathPrefix?: string;
  username?: string;
  /** blank on an edit keeps the stored one (same server only) */
  password?: string;
}

/** Pull secrets rewritten after a save, per Kubernetes target. */
export interface PullSecretRefresh {
  targetId: string;
  target: string;
  namespaces: string[];
  error: string | null;
}

export interface RegistrySaved {
  registry: RegistryView;
  pullSecrets: PullSecretRefresh[];
}

export const registry = {
  get: () => get<RegistryView>("/registry"),
  /** `GET /v2/` against the registry with these credentials — nothing is stored. */
  test: (body: SaveRegistryInput) => post<{ ok: boolean; message: string }>("/registry/test", { body }),
  save: (body: SaveRegistryInput) => put<RegistrySaved>("/registry", { body }),
  remove: () => del<RegistrySaved>("/registry"),
};
