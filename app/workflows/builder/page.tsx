"use client";

// Legacy route. The visual builder now lives inside the create/edit flow
// (/workflows/new → Visual Builder, /workflows/:id/edit). Redirect for any
// old bookmarks or links.
import { Suspense, useEffect } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { Loader2 } from "lucide-react";

function Redirect() {
  const router = useRouter();
  const id = useSearchParams().get("id");
  useEffect(() => {
    router.replace(id ? `/workflows/${id}/edit` : "/workflows/new");
  }, [id, router]);
  return (
    <div className="flex flex-1 items-center justify-center bg-background">
      <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
    </div>
  );
}

export default function WorkflowBuilderRedirect() {
  return (
    <Suspense
      fallback={
        <div className="flex flex-1 items-center justify-center bg-background">
          <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
        </div>
      }
    >
      <Redirect />
    </Suspense>
  );
}
