"use client";

// The SQL API Builder is no longer its own page. A generated endpoint is a route
// on a mock server — same list, same method + path editor — with a `sql` mode
// that swaps the canned body for a data source, a query and the deploy policy
// (components/api/SqlRouteEditor.tsx). Two screens for "an endpoint the platform
// serves" was one too many.
//
// The route stays as a redirect because saved SQL requests in the sidebar tree
// still link here; the mock page picks the selected request up from the layout
// store and opens it as a route.

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { Loader2 } from "lucide-react";

export default function SqlApiBuilderRedirectPage() {
  const router = useRouter();

  useEffect(() => {
    router.replace("/api/mock");
  }, [router]);

  return (
    <div className="flex h-full flex-col items-center justify-center gap-3 p-6 text-center">
      <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
      <p className="text-sm text-muted-foreground">
        SQL APIs are built on the Mock Servers screen now — taking you there.
      </p>
    </div>
  );
}
