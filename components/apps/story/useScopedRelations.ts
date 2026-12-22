"use client";

import { useAppRelations } from "@/hooks/api/useApplications";
import type { AppRelation, RelationEntityType } from "@/lib/api/endpoints/applications";
import { useAppScope } from "@/lib/app-context";

/** This app's relationships of one entity type, in the environment the context bar names. */
export function useScopedRelations(appId: string, type: RelationEntityType) {
  const scope = useAppScope(appId);
  const query = useAppRelations(appId, scope.environmentId);
  const items: AppRelation[] = (query.data?.relations ?? []).filter((r) => r.entity.type === type);
  return { query, items };
}
