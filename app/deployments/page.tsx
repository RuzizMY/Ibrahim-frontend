"use client";

// PLAN_13 S2 — the standalone Deployments page is gone.
//
// It was a second noun for the thing `/apps` already is: deploy history appeared
// on both, and its Services tab exposed a third entity nobody asked to create —
// the `services_deploy` row the platform writes on the user's behalf. A beginner
// met a machine registry on the way to a first deploy, and an operator edited an
// application's deploy script on a page that never named the application.
//
// Its parts moved rather than disappeared. No API changed and no row was touched:
//
//   deploy targets      → /settings → Infrastructure
//   secret groups       → /settings → Infrastructure
//   deploy services     → /settings → Infrastructure (Advanced), and per app in
//                         /apps/[id]/environment → How it runs
//   deployment history  → /apps → Activity
//
// The route stays as a redirect because every "create a deploy target first"
// pointer in the product links here with `?tab=`.

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { Loader2 } from "lucide-react";

export default function DeploymentsRedirectPage() {
  const router = useRouter();

  useEffect(() => {
    // Read after mount rather than through `useSearchParams`, which would force
    // this page behind a Suspense boundary for one query parameter.
    const tab = new URLSearchParams(window.location.search).get("tab");
    // only the deploy FEED belongs with the app list; targets, services and
    // secrets are all workspace furniture and land on /settings → Deploy targets
    router.replace(tab && tab !== "deployments" ? "/settings?tab=deploy" : "/apps?tab=activity");
  }, [router]);

  return (
    <div className="flex h-full flex-col items-center justify-center gap-3 p-6 text-center">
      <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
      <p className="text-sm text-muted-foreground">
        Deploy targets moved into Settings, and deploy history into My Apps — taking you there.
      </p>
    </div>
  );
}
