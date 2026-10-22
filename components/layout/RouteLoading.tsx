import { Loader2 } from "lucide-react";

/**
 * Route-level loading fallback (`loading.tsx`). Instant feedback while a
 * route's payload is on its way; it renders inside the app shell, so the rail
 * and topbar stay put and only the content area waits.
 */
export function RouteLoading() {
  return (
    <div className="flex flex-1 items-center justify-center">
      <Loader2 className="size-5 animate-spin text-muted-foreground" />
    </div>
  );
}
