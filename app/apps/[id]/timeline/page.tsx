"use client";

// The application timeline page is gone. What it listed is now reached from the
// attempt it belongs to: Deployments lists every build and deployment, and each
// one's page carries its own timeline plus what happened around it. The route
// stays as a redirect so old links and bookmarks land somewhere useful.

import { use, useEffect } from "react";
import { useRouter } from "next/navigation";
import { Loader2 } from "lucide-react";

export default function AppTimelineRedirect({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const router = useRouter();
  useEffect(() => {
    router.replace(`/apps/${id}/deployments`);
  }, [id, router]);
  return (
    <div className="flex h-full items-center justify-center p-10">
      <Loader2 className="size-5 animate-spin text-muted-foreground" />
    </div>
  );
}
