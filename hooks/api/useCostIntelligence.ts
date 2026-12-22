// Cost Intelligence hooks (docs/CCC.md). Estimates and diffs are POSTs that
// change nothing on the server — mutations only because they carry a body of
// Terraform source — so nothing is invalidated after them.
"use client";

import { useMutation, useQuery } from "@tanstack/react-query";
import { api } from "@/lib/api";
import type { CiEstimateOptions, CiSourceFile } from "@/lib/api/endpoints/cost-intelligence";
import { queryKeys } from "./queryKeys";

export function useCostIntelligenceStatus() {
  return useQuery({
    queryKey: queryKeys.costIntelligenceStatus(),
    queryFn: () => api.costIntelligence.status(),
    staleTime: 30_000,
  });
}

export function useCostRegions() {
  return useQuery({
    queryKey: queryKeys.costIntelligenceRegions(),
    queryFn: () => api.costIntelligence.regions(),
    staleTime: Infinity,
  });
}

export function useTerraformEstimate() {
  return useMutation({
    mutationFn: (body: CiEstimateOptions & { files: CiSourceFile[] }) => api.costIntelligence.estimate(body),
  });
}

export function useTerraformDiff() {
  return useMutation({
    mutationFn: (
      body: CiEstimateOptions & {
        before: CiSourceFile[];
        after: CiSourceFile[];
      },
    ) => api.costIntelligence.diff(body),
  });
}
