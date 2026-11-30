"use client";

// The header every application view starts with. The app's navigation used to be
// two tab rows here (PLAN_13 S4's six groups); it now lives in the sidebar —
// opening an app drills the sidebar into it (components/apps/AppNav.tsx), so
// what is left on the page is the shared context bar (app / environment / live
// version / range). The name is kept so every app page keeps its one import.

import { AppContextBar } from "@/components/apps/AppContextBar";

export function AppTabs({ appId }: { appId: string }) {
  return <AppContextBar appId={appId} />;
}
