// App marketplace hooks.
"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api";
import type { AppInstall } from "@/lib/api/endpoints/apps";
import type { ListQuery } from "@/lib/api/types";
import { queryKeys } from "./queryKeys";

export function useAppCatalog() {
  return useQuery({ queryKey: queryKeys.apps(), queryFn: () => api.apps.catalog() });
}

export function useAppInstalls(args?: ListQuery & { status?: AppInstall["status"] }) {
  return useQuery({
    queryKey: queryKeys.appInstalls(args),
    queryFn: () => api.apps.installs.list(args),
  });
}

export function useInstallApp() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: { appId: string; dataSourceId: string; schemaName: string }) =>
      api.apps.install(body),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["app-installs"] }),
  });
}

export function useUninstallApp() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, dropSchema }: { id: string; dropSchema?: boolean }) =>
      api.apps.installs.uninstall(id, { dropSchema }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["app-installs"] }),
  });
}

export function useUpgradeApp() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api.apps.installs.upgrade(id),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["app-installs"] }),
  });
}
