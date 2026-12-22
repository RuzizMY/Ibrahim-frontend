// Bridge between the client and the active-workspace selection. The auth store
// (lib/auth-store.ts) registers a getter here so the client can inject
// X-Workspace-Id without importing React/Zustand into the request path.

let activeWorkspaceGetter: () => string | null = () => null;

export function registerWorkspaceGetter(getter: () => string | null): void {
  activeWorkspaceGetter = getter;
}

export function getActiveWorkspaceId(): string | null {
  return activeWorkspaceGetter();
}
