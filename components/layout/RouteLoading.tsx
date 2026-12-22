import { PageSkeleton } from "@/components/ops/skeleton";

/**
 * Route-level loading fallback (`loading.tsx`). Renders inside the app shell,
 * so the rail and topbar stay put and only the content area waits — as a
 * page-shaped skeleton rather than a lone spinner, so the layout does not jump
 * when the route's payload lands.
 */
export function RouteLoading() {
  return <PageSkeleton />;
}
