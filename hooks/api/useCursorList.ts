// Cursor-pagination helper. Wraps a paginated fetcher into an infinite query and
// flattens accumulated pages, exposing loadMore/hasMore for "Load more" UIs.
//
//   const { items, loadMore, hasMore, isLoading } = useCursorList(
//     queryKeys.dataSources(args),
//     (cursor) => api.dataSources.list({ ...args, cursor }),
//   );
"use client";

import { useInfiniteQuery, type QueryKey } from "@tanstack/react-query";
import type { Page } from "@/lib/api/types";

export function useCursorList<T>(
  queryKey: QueryKey,
  fetchPage: (cursor: string | undefined) => Promise<Page<T>>,
  options?: { enabled?: boolean; staleTime?: number },
) {
  const query = useInfiniteQuery({
    queryKey,
    queryFn: ({ pageParam }) => fetchPage(pageParam as string | undefined),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last) => last.nextCursor ?? undefined,
    enabled: options?.enabled,
    staleTime: options?.staleTime,
  });

  const items = query.data?.pages.flatMap((p) => p.items) ?? [];

  return {
    ...query,
    items,
    loadMore: () => query.fetchNextPage(),
    hasMore: query.hasNextPage,
    isLoadingMore: query.isFetchingNextPage,
  };
}
