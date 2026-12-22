"use client";

// The standalone CI page is gone — an Application is the single entry point for
// everything a pipeline used to own. Its parts moved rather than disappeared:
//
//   projects list / import   → /apps  (+ "Import existing" for unwrapped ones)
//   repository + commits     → /apps/[id]  (Latest changes) and /apps/[id]/pipeline
//   runs, cancel, retry      → /apps/[id]/deployments  (each attempt's page)
//   analytics                → /apps/[id]/traffic
//   domains                  → /apps/[id]/domains
//   build config + secrets   → /apps/[id]/settings
//   git connections          → /settings → Git
//   firewall                 → /settings → Firewall
//
// The route stays as a redirect so old links and bookmarks keep landing
// somewhere useful.

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { Loader2 } from "lucide-react";

export default function PipelinesRedirectPage() {
  const router = useRouter();

  useEffect(() => {
    router.replace("/apps");
  }, [router]);

  return (
    <div className="flex h-full flex-col items-center justify-center gap-3 p-6 text-center">
      <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
      <p className="text-sm text-muted-foreground">
        Pipelines now live inside each application — taking you to My Apps.
      </p>
    </div>
  );
}
