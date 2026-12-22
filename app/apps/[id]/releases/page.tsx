"use client";

// Releases is a view of the Deployments page now (History · Releases), under
// "Where each version runs". One page answers "what runs where, and how do I
// move it" — two sidebar entries listing versions with their own Deploy buttons
// was the same question asked twice. The route stays so old links land.

import { use, useEffect } from "react";
import { useRouter } from "next/navigation";
import { Loader2 } from "lucide-react";

export default function AppReleasesRedirect({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const router = useRouter();
  useEffect(() => {
    router.replace(`/apps/${id}/deployments?view=releases`);
  }, [id, router]);
  return (
    <div className="flex h-full items-center justify-center p-10">
      <Loader2 className="size-5 animate-spin text-muted-foreground" />
    </div>
  );
}
